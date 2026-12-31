import * as NodeURL from "node:url"

import { NodeServices } from "@effect/platform-node"
import { assert, expect } from "@effect/vitest"
import { assertNone, assertTrue } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { constant, pipe } from "effect/Function"
import * as Match from "effect/Match"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Runtime from "effect/Runtime"
import * as S from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as TestClock from "effect/testing/TestClock"
import * as TestConsole from "effect/testing/TestConsole"

import type { CiRelevanceLane } from "@beep/repo-cli/commands/Ci"
import {
  CI_LANE_DESCRIPTORS,
  CiOperationalPatterns,
  ciBinaryCommand,
  ciBootstrapCommands,
  ciCommand,
  ciOperationalPatterns,
  isHeavyDocsOnlyPath,
  workflowJobContexts,
  workflowPolicyDiagnostics
} from "@beep/repo-cli/commands/Ci"
import { withChecksBehindGate } from "@beep/repo-cli/commands/Pr/internal/BehindGate"
import { hostedOsvScannerVersion } from "@beep/repo-cli/commands/Quality/Quality.command"
import { coverageNodeVersion } from "@beep/repo-cli/test/Quality"
import { findRepoRoot } from "@beep/repo-utils/Root"
import { it } from "@beep/test-runner"
import { A } from "@beep/utils"

import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts"

const SETUP_MONOREPO_ACTION = "./.github/actions/setup-monorepo-ci"
const LANE_GATED = "steps.lane-gate.outputs.should_run == 'true'"
const LANE_SKIPPED = "steps.lane-gate.outputs.should_run != 'true'"
type TierOneGates = { readonly setup: string; readonly skip: string }
const TIER_ONE_GATES: Readonly<Record<string, TierOneGates>> = {
  verify: {
    setup: `${LANE_GATED} || steps.lane-gate.outputs.docs_path == 'true'`,
    skip: `${LANE_SKIPPED} && steps.lane-gate.outputs.docs_path != 'true'`
  }
}
const tierOneGates = (jobId: string): TierOneGates =>
  O.getOrElse(R.get(TIER_ONE_GATES, jobId), () => ({ setup: LANE_GATED, skip: LANE_SKIPPED }))
const laneRow = (lane: CiRelevanceLane): string =>
  O.getOrElse(O.fromUndefinedOr(ciOperationalPatterns.lanes?.[lane]), () => "")

const TURBO_SECRET_INPUTS: ReadonlyArray<readonly [string, string]> = [
  ["turbo-token", "TURBO_TOKEN"],
  ["turbo-read-token", "TURBO_READ_TOKEN"]
]
const TURBO_CALLER_SECRETS: Readonly<Record<string, string>> = {
  TURBO_TOKEN: "TURBO_CACHE_WRITE_TOKEN",
  TURBO_READ_TOKEN: "TURBO_CACHE_READ_TOKEN"
}
const callerSecret = (slot: string): string => O.getOrElse(R.get(TURBO_CALLER_SECRETS, slot), () => slot)
const APP_SECRET_INPUTS: ReadonlyArray<readonly [string, string]> = [
  ["email-resend-api-key", "EMAIL_RESEND_API_KEY"],
  ["auth-secret", "AUTH_SECRET"],
  ["better-auth-secret", "BETTER_AUTH_SECRET"],
  ["better-auth-url", "BETTER_AUTH_URL"],
  ["security-trusted-origins", "SECURITY_TRUSTED_ORIGINS"],
  ["liveblocks-secret-key", "LIVEBLOCKS_SECRET_KEY"]
]
const SECRET_INPUTS: ReadonlyArray<readonly [string, string]> = [...TURBO_SECRET_INPUTS, ...APP_SECRET_INPUTS]
const secretReference = (name: string): string =>
  name === "TURBO_CACHE_READ_TOKEN"
    ? `\${{ secrets.${name} }}`
    : `\${{ github.event_name == 'push' && secrets.${name} || '' }}`
const secretInputLine = ([input, name]: readonly [string, string]): string =>
  `${input}: ${secretReference(callerSecret(name))}`
const LANE_WRITE_TOKEN =
  "${{ github.event_name == 'push' && env.BEEP_CI_LANE_USES_TURBO == 'true' && secrets.TURBO_CACHE_WRITE_TOKEN || '' }}"
const SECRET_INPUT_LINES = [...A.map(SECRET_INPUTS, secretInputLine), `turbo-token: ${LANE_WRITE_TOKEN}`]
const SECRET_REFERENCES = A.map(SECRET_INPUTS, ([, name]) => `secrets.${callerSecret(name)}`)
const HEAVY_VERIFY_IF =
  "${{ !cancelled() && inputs.admitted && !contains(format(',{0},', inputs.lane_skips), ',lint-policy,') && (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) }}"

const WorkflowStep = S.Struct({
  name: S.optionalKey(S.String),
  if: S.optionalKey(S.String),
  run: S.optionalKey(S.String),
  uses: S.optionalKey(S.String),
  with: S.optionalKey(S.Record(S.String, S.Unknown)),
  env: S.optionalKey(S.Record(S.String, S.Unknown))
})
type WorkflowStep = typeof WorkflowStep.Type
const WorkflowJobs = S.Record(
  S.String,
  S.Struct({
    permissions: S.optionalKey(S.Record(S.String, S.String)),
    steps: WorkflowStep.pipe(S.Array, S.optionalKey)
  })
)
type WorkflowJobs = typeof WorkflowJobs.Type
const decodeWorkflowSteps = S.decodeUnknownEffect(S.Array(WorkflowStep))
const decodeWorkflowJobs = S.decodeUnknownEffect(WorkflowJobs)
const encodeJobsFixture = S.encodeEffect(S.fromJsonString(S.Unknown))
const decodeYamlRecord = S.decodeUnknownEffect(S.Record(S.String, S.Unknown))
const decodeBranchProtectionContexts = S.decodeUnknownEffect(
  S.fromJsonString(S.Struct({ requiredStatusChecks: S.Array(S.String) }))
)

const workflowJobs = Effect.fnUntraced(function* (document: unknown) {
  return yield* decodeWorkflowJobs(yamlAt(document, ["jobs"]))
})

const isYamlSequence = S.is(S.Array(S.Unknown))
const heavyLaneParameters = (document: unknown) =>
  decodeYamlRecord(yamlAt(document, ["jobs"]) ?? {}).pipe(
    Effect.flatMap((jobs) =>
      Effect.forEach(
        R.keys(jobs),
        (job) =>
          decodeYamlRecord(yamlAt(document, ["jobs", job, "env"]) ?? {}).pipe(
            Effect.map((env) => {
              const entries = O.fromUndefinedOr(yamlAt(document, ["jobs", job, "strategy", "matrix", "include"])).pipe(
                O.map((value) => {
                  assertTrue(isYamlSequence(value))
                  return value
                }),
                O.getOrElse(A.empty)
              )
              return {
                job,
                id: env.BEEP_CI_LANE_ID,
                ids: [job, env.BEEP_CI_LANE_ID, ...A.map(entries, (entry) => yamlAt(entry, ["id"]))],
                name: env.BEEP_CI_LANE_NAME,
                uses_turbo: env.BEEP_CI_LANE_USES_TURBO
              }
            })
          ),
        { concurrency: 1 }
      )
    )
  )

const HEAVY_LANE_IDS = ["build", "check", "doctest", "lint-policy"]

const jobSteps = (jobs: WorkflowJobs, jobId: string): ReadonlyArray<WorkflowStep> =>
  O.getOrThrowWith(
    O.flatMap(R.get(jobs, jobId), (job) => O.fromUndefinedOr(job.steps)),
    () => new Error(`Job ${jobId} declares no steps.`)
  )

const stepIndexByName = (steps: ReadonlyArray<WorkflowStep>, name: string): number =>
  O.getOrThrowWith(
    A.findFirstIndex(steps, (step) => step.name === name),
    () => new Error(`Step "${name}" is not declared.`)
  )

const stepByName = (steps: ReadonlyArray<WorkflowStep>, name: string): WorkflowStep =>
  O.getOrThrowWith(
    A.findFirst(steps, (step) => step.name === name),
    () => new Error(`Step "${name}" is not declared.`)
  )

const stepRun = (steps: ReadonlyArray<WorkflowStep>, name: string): string =>
  O.getOrThrowWith(
    O.fromUndefinedOr(stepByName(steps, name).run),
    () => new Error(`Step "${name}" declares no run script.`)
  )

const PRUNE_APT_SOURCES = "beep ci prune-apt"
const assertPrunesAptSourcesBefore = (run: string, command: string): void => {
  assert.match(run, /^[\t ]*beep[\t ]+ci[\t ]+prune-apt[\t ]*$/mu)
  assert.include(run, command)
  assert.isBelow(
    O.getOrElse(Str.indexOf(PRUNE_APT_SOURCES)(run), constant(-1)),
    O.getOrElse(Str.indexOf(command)(run), constant(-1))
  )
}

const APT_INSTALL_ACTION = "./.github/actions/apt-install"
const assertUsesAptInstall = (step: WorkflowStep, packages: ReadonlyArray<string>): void => {
  assert.strictEqual(step.uses, APT_INSTALL_ACTION, step.name)
  assert.isUndefined(step.run, step.name)
  assert.deepStrictEqual(Str.split(Str.trim(String(step.with?.packages ?? "")), /\s+/u), [...packages], step.name)
}

const setupMonorepoStep = (jobs: WorkflowJobs, jobId: string): WorkflowStep =>
  O.getOrThrowWith(
    A.findFirst(jobSteps(jobs, jobId), (step) => step.uses === SETUP_MONOREPO_ACTION),
    () => new Error(`Job ${jobId} does not call ${SETUP_MONOREPO_ACTION}.`)
  )

const stepInputs = (step: WorkflowStep): Readonly<Record<string, unknown>> => step.with ?? {}

const stepEnvironment = (step: WorkflowStep): Readonly<Record<string, unknown>> => step.env ?? {}

const setupMonorepoInputs = (jobs: WorkflowJobs, jobId: string): Readonly<Record<string, unknown>> =>
  stepInputs(setupMonorepoStep(jobs, jobId))

const stepsReferencing = Effect.fnUntraced(function* (jobs: WorkflowJobs, needle: string) {
  const labelled = A.flatMap(R.toEntries(jobs), ([jobId, job]) =>
    A.map(job.steps ?? [], (step) => [`${jobId}/${step.name ?? ""}`, step] as const)
  )
  const encoded = yield* Effect.forEach(
    labelled,
    ([label, step]) => Effect.map(encodeJobsFixture(step), (text) => [label, text] as const),
    { concurrency: 1 }
  )
  return A.map(
    A.filter(encoded, ([, text]) => Str.includes(needle)(text)),
    ([label]) => label
  )
})

const cacheSaveSteps = (jobs: WorkflowJobs): ReadonlyArray<string> =>
  A.flatMap(R.toEntries(jobs), ([jobId, job]) =>
    pipe(
      job.steps ?? [],
      A.filter((step) =>
        A.some(["actions/cache@", "actions/cache/save@"], (prefix) => Str.startsWith(prefix)(step.uses ?? ""))
      ),
      A.map((step) => `${jobId}/${step.name ?? ""}`)
    )
  )

const githubEnvBlock = /^([A-Za-z_][A-Za-z0-9_]*)<<(.+)\n([\s\S]*?)\n\2$/gmu
const parseGithubEnv = (text: string): Readonly<Record<string, string>> =>
  pipe(
    Str.matchAll(githubEnvBlock)(text),
    A.fromIterable,
    A.map((block) => [block[1] ?? "", block[3] ?? ""] as const),
    R.fromEntries
  )

const parseProfileOutput = (text: string): Readonly<Record<string, string>> =>
  pipe(
    Str.split(text, "\n"),
    A.map(Str.trim),
    A.filter(Str.isNonEmpty),
    A.map((line) => {
      const separator = Str.indexOf("=")(line)
      return O.match(separator, {
        onNone: () => [line, ""] as const,
        onSome: (index) => [Str.slice(0, index)(line), Str.slice(index + 1)(line)] as const
      })
    }),
    R.fromEntries
  )

const gitIn =
  (cwd: string) =>
  (args: ReadonlyArray<string>): string => {
    const result = Bun.spawnSync(["git", ...args], { cwd, stderr: "pipe", stdout: "pipe" })
    assert.strictEqual(result.exitCode, 0, result.stderr.toString())
    return Str.trim(result.stdout.toString())
  }

const CI_ENTRY = "packages/tooling/tool/cli/src/bin-ci.ts"
const FETCH_BEEP_CI_ACTION = "./.github/actions/fetch-beep-ci"

const runCi = Command.runWith(ciBinaryCommand, { version: "0.0.0" })
const consoleText = Effect.map(
  Effect.all([TestConsole.logLines, TestConsole.errorLines], { concurrency: 1 }),
  ([logged, errors]) => ({ stdout: A.map(logged, String), stderr: A.map(errors, String) })
)

const runCiInProcess = Effect.fnUntraced(function* (
  args: ReadonlyArray<string>,
  environment: Readonly<Record<string, string>>
) {
  const before = yield* consoleText
  const exitCode = yield* runCi(["ci", ...args]).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(environment)),
    Effect.match({ onFailure: Runtime.getErrorExitCode, onSuccess: () => 0 })
  )
  const after = yield* consoleText
  return {
    exitCode,
    stdout: A.join(A.drop(after.stdout, A.length(before.stdout)), "\n"),
    stderr: A.join(A.drop(after.stderr, A.length(before.stderr)), "\n")
  }
})

const spawningIn =
  (cwd: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(Effect.service(ChildProcessSpawner.ChildProcessSpawner), (spawner) =>
      Effect.provideService(
        effect,
        ChildProcessSpawner.ChildProcessSpawner,
        ChildProcessSpawner.make((command) => spawner.spawn(ChildProcess.setCwd(command, cwd)))
      )
    )

const profileIn = Effect.fnUntraced(function* (
  cwd: string,
  refs: ReadonlyArray<string>,
  environment: Readonly<Record<string, string>>
) {
  const result = yield* runCiInProcess(["change-profile", ...refs], environment).pipe(spawningIn(cwd))
  assert.strictEqual(result.exitCode, 0, result.stderr)
  return parseProfileOutput(result.stdout)
})

const syntheticProc = Effect.fnUntraced(function* (tempRoot: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const proc = path.join(tempRoot, "proc")
  yield* fs.makeDirectory(proc)
  yield* fs.writeFileString(path.join(proc, "meminfo"), "MemTotal: 2097152 kB\nMemAvailable: 1048576 kB\n")
  yield* fs.writeFileString(path.join(proc, "stat"), "cpu 100 0 100 800 0 0 0 0\n")
  yield* fs.writeFileString(path.join(proc, "vmstat"), "pswpin 5\npswpout 7\n")
  return proc
})

const changeProfile = (cwd: string, eventName: string, outputPath = "") =>
  profileIn(cwd, ["origin/main", "HEAD"], { GITHUB_EVENT_NAME: eventName, GITHUB_OUTPUT: outputPath })

const readCredentialPolicySources = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const repoRoot = yield* findRepoRoot()
  const readText = (relative: string) => fs.readFileString(path.join(repoRoot, relative))
  const workflowText = yield* readText(".github/workflows/check.yml")
  const heavyWorkflowText = yield* readText(".github/workflows/heavy.yml")
  const actionText = yield* readText(".github/actions/setup-monorepo-ci/action.yml")
  const jobEnvScriptText = yield* readText("packages/tooling/tool/cli/src/commands/Ci/CiOperational.service.ts")

  return {
    workflowText,
    heavyWorkflowText,
    actionText,
    jobEnvScriptText,
    workflow: parseWorkflowYaml(workflowText),
    heavyWorkflow: parseWorkflowYaml(heavyWorkflowText),
    action: parseWorkflowYaml(actionText)
  }
})

const assertNoInlineCredentialTuple = (name: string, text: string): void => {
  const lines = Str.split(text, "\n")
  assert.lengthOf(A.filter(lines, Str.includes("TURBO_TOKEN:")), 0, name)
  assert.lengthOf(A.filter(lines, Str.includes("TURBO_CACHE:")), 0, name)
  assert.lengthOf(A.filter(lines, Str.includes("TURBO_API:")), 0, name)
  assert.notInclude(text, "toJSON(secrets)", name)
  assert.notInclude(text, "repository-secrets", name)
  assert.notInclude(text, "secrets.TURBO_TEAM", name)
  const secretLines = A.filter(lines, (line) => A.some(SECRET_REFERENCES, (reference) => Str.includes(reference)(line)))
  for (const line of secretLines) {
    assert.include(SECRET_INPUT_LINES, Str.trim(line), `${name}: ${Str.trim(line)}`)
  }
}

const turboJobTable = Effect.fnUntraced(function* (documents: {
  readonly workflow: unknown
  readonly heavyWorkflow: unknown
}) {
  const check = yield* workflowJobs(documents.workflow)

  return [
    [check, "lint-shard", true],
    [check, "laws", true],
    [check, "test-unit-shard", true],
    [check, "property-laws-shard", true],
    [check, "fallow-advisory", false],
    [yield* workflowJobs(documents.heavyWorkflow), "verify", true]
  ] satisfies ReadonlyArray<readonly [WorkflowJobs, string, boolean]>
})

const assertTurboJobSetup = (jobs: WorkflowJobs, jobId: string, appSecrets: boolean): void => {
  const inputs = setupMonorepoInputs(jobs, jobId)
  assert.strictEqual(
    inputs["turbo-remote-cache"],
    jobId === "verify" ? "${{ env.BEEP_CI_LANE_USES_TURBO }}" : "true",
    jobId
  )
  assert.strictEqual(inputs["turbo-api"], "${{ vars.TURBO_CACHE_API }}", jobId)
  assert.strictEqual(inputs["turbo-team"], "${{ vars.TURBO_CACHE_TEAM }}", jobId)
  assert.isUndefined(inputs["repository-secrets"], jobId)
  assert.strictEqual(
    inputs["turbo-token"],
    jobId === "verify" ? LANE_WRITE_TOKEN : secretReference("TURBO_CACHE_WRITE_TOKEN"),
    `${jobId} turbo-token`
  )
  assert.strictEqual(inputs["turbo-read-token"], secretReference("TURBO_CACHE_READ_TOKEN"), `${jobId} turbo-read-token`)
  for (const [input, name] of APP_SECRET_INPUTS) {
    assert.strictEqual(inputs[input], appSecrets ? secretReference(name) : undefined, `${jobId} ${input}`)
  }
  assert.strictEqual(inputs["app-secrets"], appSecrets ? "true" : undefined, jobId)
}

const ALLOWED_PIN_PUSHES = [
  'git -C "$WORKTREE" -c core.hooksPath=/dev/null push "https://x-access-token:${PUSH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/${PIN_BRANCH}"',
  'git -c core.hooksPath=/dev/null push --force-with-lease="refs/heads/${PIN_BRANCH}:${BRANCH_HEAD}" "https://x-access-token:${GH_TOKEN}@github.com/${GH_REPO}.git" ":refs/heads/${PIN_BRANCH}"'
]

const joinContinuations = Str.replace(/\s*\\\n\s*/gu, " ")

const gitPushCommands = (script: string): ReadonlyArray<string> =>
  A.map(A.fromIterable(Str.matchAll(/\bgit\s[^\n;|&]*?\bpush\b[^\n;|&]*/gu)(joinContinuations(script))), (match) =>
    Str.trim(match[0])
  )

const pinPushViolations = (script: string): ReadonlyArray<string> => [
  ...A.filter(gitPushCommands(script), (command) => !A.contains(ALLOWED_PIN_PUSHES, command)),
  ...A.filter(
    A.map(A.fromIterable(Str.matchAll(/\bgh\s+api\b[^\n]*/gu)(joinContinuations(script))), (match) => match[0]),
    (call) => /git\/refs\b/u.test(call) || (/git\/ref\b/u.test(call) && /(-X|--method)\s*\w/u.test(call))
  )
]

// decision: a-stalled-checkout-connection-is-dropped
const CHECKOUT_RETRY_WORKFLOWS = ["check.yml", "heavy.yml", "shard-overflow.yml"]

// decision: an-unanswered-connection-ends-after-20-seconds
const CONNECT_LIMIT_WORKFLOWS = ["check.yml", "shard-overflow.yml"]

it.layer(NodeServices.layer, { timeout: "30 seconds" })("CI runner security", (it) => {
  it.effect("refuses a local OSV scan when the workflow is missing or pins no release", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-osv-release-" })
      const missing = yield* Effect.flip(hostedOsvScannerVersion(root))
      expect(missing.message).toContain("Failed to read")

      yield* fs.makeDirectory(`${root}/.github/workflows`, { recursive: true })
      yield* fs.writeFileString(
        `${root}/.github/workflows/check.yml`,
        "      - uses: google/osv-scanner-action/osv-scanner-action@v2\n"
      )
      const unpinned = yield* Effect.flip(hostedOsvScannerVersion(root))
      expect(unpinned.message).toContain("pins no OSV scanner action release")
    })
  )

  it.effect("keeps every hosted coverage Node pin equal to the local pin", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      for (const [file, jobs] of [
        ["check.yml", ["test-unit-shard", "coverage-regression"]],
        ["shard-overflow.yml", ["test-unit-shard"]]
      ] as const) {
        const source = yield* fs.readFileString(`${root}/.github/workflows/${file}`)
        const workflow = parseWorkflowYaml(source)
        for (const job of jobs) {
          const steps = yield* decodeWorkflowSteps(yamlAt(workflow, ["jobs", job, "steps"]))
          const pins = A.flatMap(steps, (step) => O.toArray(O.fromUndefinedOr(step.with?.["node-version"])))
          expect(pins, `${file} job ${job}`).toEqual([coverageNodeVersion])
        }
      }
    })
  )

  it.effect("requires a real apt-pruning command before refreshing package indexes", () =>
    Effect.sync(() => {
      const update = "sudo apt-get update"
      assert.doesNotThrow(() => assertPrunesAptSourcesBefore(`${PRUNE_APT_SOURCES}\n${update}`, update))
      assert.doesNotThrow(() => assertPrunesAptSourcesBefore(`  ${PRUNE_APT_SOURCES}\n${update}`, update))
      assert.throws(() => assertPrunesAptSourcesBefore(`bash scripts/ci-prune-apt-sources.sh\n${update}`, update))
      assert.throws(() => assertPrunesAptSourcesBefore(`# ${PRUNE_APT_SOURCES}\n${update}`, update))
      assert.throws(() => assertPrunesAptSourcesBefore(`echo ${PRUNE_APT_SOURCES}\n${update}`, update))
      assert.throws(() => assertPrunesAptSourcesBefore(`${update}\n${PRUNE_APT_SOURCES}`, update))
    })
  )

  it.effect.prop(
    "preserves arbitrary workflow permissions and step inputs through their codec",
    [Arbitrary.schema(WorkflowJobs)],
    Effect.fnUntraced(function* ([jobs]) {
      const encoded = yield* S.encodeEffect(WorkflowJobs)(jobs)
      const decoded = yield* decodeWorkflowJobs(encoded)
      assertTrue(S.toEquivalence(WorkflowJobs)(jobs, decoded))
    }),
    { arbitrary: { runs: 25 } }
  )
  it.effect.prop(
    "round-trips arbitrary operational patterns through the pre-runtime JSON codec",
    [Arbitrary.schema(CiOperationalPatterns)],
    Effect.fnUntraced(function* ([patterns]) {
      const encoded = yield* S.encodeEffect(OperationalPatternsJson)(patterns)
      const decoded = yield* S.decodeEffect(OperationalPatternsJson)(encoded)
      assertTrue(S.toEquivalence(CiOperationalPatterns)(patterns, decoded))
    }),
    { arbitrary: { runs: 25 } }
  )
  it.effect(
    "keeps the pre-runtime pattern projection synchronized with its schema owner",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* findRepoRoot()
      const projection = yield* fs.readFileString(
        path.join(root, "packages/tooling/tool/cli/src/commands/Ci/CiOperational.patterns.json")
      )
      const decoded = yield* S.decodeEffect(OperationalPatternsJson)(projection)
      assert.deepEqual(decoded, ciOperationalPatterns)
      for (const file of ["README.md", "nested/note.md", "docs/runbooks/ci.md", "goals/demo/PLAN.md"]) {
        assert.isTrue(isHeavyDocsOnlyPath(file), file)
      }
      for (const file of ["packages/demo/README.md", "apps/demo/README.md", "infra/demo/README.md"]) {
        assert.isFalse(isHeavyDocsOnlyPath(file), file)
      }
    })
  )
  it.effect(
    "gives every Heavy caller the read-only permission ceiling",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const heavyYaml = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`)
      const heavy = parseWorkflowYaml(heavyYaml)
      expect(yamlAt(heavy, ["name"])).toBe("Heavy")
      expect(yamlAt(heavy, ["jobs", "verify", "if"])).toBe(HEAVY_VERIFY_IF)
      expect(yamlAt(heavy, ["permissions"])).toEqual({ contents: "read" })
      for (const { file, job } of [{ file: "check.yml", job: "heavy" }]) {
        const workflowYaml = yield* fs.readFileString(`${root}/.github/workflows/${file}`)
        const workflow = parseWorkflowYaml(workflowYaml)
        expect(yamlAt(workflow, ["jobs", job, "uses"])).toBe("beep-effect/beep-effect/.github/workflows/heavy.yml@main")
        const permissions = O.fromUndefinedOr(yamlAt(workflow, ["jobs", job, "permissions"])).pipe(
          O.getOrElse(() => yamlAt(workflow, ["permissions"]))
        )
        assert.deepEqual(permissions, { contents: "read", actions: "read" }, file)
      }
    })
  )
  it.effect(
    "scopes hosted governance reads to Security and exercises its job token on pull requests",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const readFileString1 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"))
      const jobs = yield* workflowJobs(parseWorkflowYaml(readFileString1))
      expect(jobs.verify?.permissions).toEqual({ contents: "read" })
      expect(jobs.security?.permissions).toEqual({ contents: "read", actions: "read" })
      const securitySteps = jobSteps(jobs, "security")
      const hosted = stepByName(securitySteps, "Check hosted settings policy")
      expect(hosted.env).toEqual({ GH_TOKEN: "${{ github.token }}" })
      expect(hosted.if).toBeUndefined()
      expect(hosted.run).toContain("bun run beep ci ruleset --check")
      expect(hosted.run).toContain("bun run beep ci held-group")
      assert.isAbove(
        stepIndexByName(securitySteps, "Check hosted settings policy"),
        stepIndexByName(securitySteps, "Dependency review")
      )
      expect(A.some(jobSteps(jobs, "verify"), (step) => step.name === "Check workflow policy")).toBe(false)
      expect(stepByName(jobSteps(jobs, "verify"), "Run verification lane").env).toBeUndefined()
    })
  )

  it.effect(
    "runs the manifest-aware dependency review on pull requests and merge groups with only a read token",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const readFileString2 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"))
      const workflow = parseWorkflowYaml(readFileString2)
      const decodedYamlRecord = yield* decodeYamlRecord(yamlAt(workflow, ["on"]))
      const triggers = R.keys(decodedYamlRecord)
      expect(yamlAt(workflow, ["on", "merge_group", "types"])).toEqual(["checks_requested"])
      expect(triggers).toContain("pull_request")
      expect(triggers).not.toContain("pull_request_target")
      expect(yamlAt(workflow, ["permissions"])).toEqual({ contents: "read" })
      expect(yamlAt(workflow, ["jobs", "security", "name"])).toBe("Security")
      expect(yamlAt(workflow, ["jobs", "security", "needs"])).toEqual(["change-profile"])
      expect(yamlAt(workflow, ["jobs", "security", "if"])).toBe(
        "${{ !cancelled() && needs.change-profile.outputs.docs_only != 'true' && needs.change-profile.outputs.security_relevant != 'false' }}"
      )
      const jobs = yield* workflowJobs(workflow)
      expect(jobs.security?.permissions).toEqual({ contents: "read", actions: "read" })
      const scan = stepByName(jobSteps(jobs, "secrets"), "Gitleaks")
      expect(scan.run).toContain('git merge-base --is-ancestor "$base_ref" HEAD')
      expect(scan.run).toContain('git show "${base_ref}:.gitleaks.toml"')
      expect(scan.run).toContain('log_opts="--diff-merges=first-parent $log_opts"')
      const review = stepByName(jobSteps(jobs, "security"), "Dependency review")
      expect(review.if).toBe("github.event_name == 'pull_request' || github.event_name == 'merge_group'")
      expect(review.uses).toBeUndefined()
      expect(review.with).toBeUndefined()
      expect(review.env).toEqual({
        GH_TOKEN: "${{ github.token }}",
        GH_REPO: "${{ github.repository }}",
        BASE_SHA: "${{ github.event.merge_group.base_sha || github.event.pull_request.base.sha }}",
        HEAD_SHA: "${{ github.event.merge_group.head_sha || github.event.pull_request.head.sha }}"
      })
      expect(review.run).toBe('bun run beep ci dependency-review --base "$BASE_SHA" --head "$HEAD_SHA"')
      const checkout = stepByName(jobSteps(jobs, "security"), "Checkout repository")
      expect(stepInputs(checkout)["persist-credentials"]).toBe(false)
      const text = S.decodeUnknownOption(S.String)
      assertTrue(
        A.every(jobSteps(jobs, "security"), (step) =>
          A.every(
            [...R.values(stepInputs(step)), ...R.values(stepEnvironment(step)), step.run],
            (value) => !O.exists(text(value), Str.includes("secrets."))
          )
        )
      )
    })
  )

  it.effect(
    "runs Laws after Change Profile with the pinned resource wrapper and policy evidence",
    Effect.fnUntraced(function* () {
      const { workflow, heavyWorkflow } = yield* readCredentialPolicySources()
      const laws = yamlAt(workflow, ["jobs", "laws"])
      expect(laws).toMatchObject({
        name: "Laws",
        needs: ["change-profile"],
        "runs-on": "ubuntu-24.04",
        "timeout-minutes": 7,
        environment: "${{ github.event_name == 'push' && 'turbo-cache-write' || null }}",
        env: { BEEP_CI_LANE_ID: "lint-policy", BEEP_CI_LANE_NAME: "Laws" }
      })
      const checkJobs = yield* workflowJobs(workflow)
      const heavyJobs = yield* workflowJobs(heavyWorkflow)
      const steps = jobSteps(checkJobs, "laws")
      const fleet = jobSteps(heavyJobs, "verify")
      expect(stepByName(steps, "Fetch beep CI binary").uses).toBe(FETCH_BEEP_CI_ACTION)
      expect(stepByName(steps, "Install typos").with).toEqual(stepByName(fleet, "Install typos").with)
      const run = stepRun(steps, "Run Laws")
      assert.include(run, 'beep ci runner-resources "${{ env.BEEP_CI_LANE_ID }}" -- bun run beep "$@"')
      assert.include(run, 'if [[ "$GITHUB_EVENT_NAME" == "pull_request" ]]; then')
      assert.include(run, "shape_args+=(--affected --event-base)")
      assert.include(run, "shape_args+=(--summarize)")
      assert.include(run, 'run_lane ci lane lint-policy "${shape_args[@]}"')
      expect(stepRun(steps, "Append Turbo summary")).toBe(stepRun(fleet, "Append Turbo summary"))
      expect(stepByName(steps, "Report gate records").with?.["job-name"]).toBe("Laws")
    })
  )

  it.effect(
    "hands the requested PR lane to the fetched binary's resource measurement",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const ambientPath = yield* Config.String("PATH")
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const readFileString3 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"))
      const workflow = parseWorkflowYaml(readFileString3)
      const workflowJobs4 = yield* workflowJobs(workflow)
      const steps = jobSteps(workflowJobs4, "verify")
      assert.strictEqual(stepByName(steps, "Fetch beep CI binary").uses, FETCH_BEEP_CI_ACTION)
      assert.isBelow(stepIndexByName(steps, "Fetch beep CI binary"), stepIndexByName(steps, "Run verification lane"))
      const run = pipe(stepRun(steps, "Run verification lane"), Str.replaceAll("${{ env.BEEP_CI_LANE_ID }}", "check"))
      assert.notInclude(run, "scripts/ci-runner-resources.sh")
      const fakeBeep = path.join(tempRoot, "beep")
      yield* fs.writeFileString(fakeBeep, '#!/usr/bin/env bash\nprintf "<%s>\\n" "$@"\nexit 7\n')
      yield* fs.chmod(fakeBeep, 0o755)
      const result = Bun.spawnSync(["bash", "-c", run], {
        cwd: tempRoot,
        env: {
          ...process.env,
          PATH: `${tempRoot}:${ambientPath}`,
          GITHUB_EVENT_NAME: "pull_request",
          GITHUB_BASE_REF: "main"
        },
        stderr: "pipe",
        stdout: "pipe"
      })
      assert.strictEqual(result.exitCode, 7)
      assert.include(
        result.stdout.toString(),
        "<ci>\n<runner-resources>\n<check>\n<-->\n<bun>\n<run>\n<beep>\n<ci>\n<lane>\n<check>\n<--affected>\n<--event-base>\n<--summarize>\n"
      )
    })
  )

  it.effect(
    "does not rerun a lane that fails after the measurement CLI starts it",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* findRepoRoot()
      const temp = yield* fs.makeTempDirectoryScoped()
      const receipt = path.join(temp, "lane-runs")
      const result = Bun.spawnSync(
        [
          "bun",
          path.join(root, CI_ENTRY),
          "ci",
          "runner-resources",
          "check",
          "--",
          "bash",
          "-c",
          'printf run >> "$1"; exit 7',
          "fixture",
          receipt
        ],
        { env: { ...process.env, RUNNER_TEMP: temp }, stderr: "pipe", stdout: "pipe" }
      )
      assert.strictEqual(result.exitCode, 7)
      const readFileString6 = yield* fs.readFileString(receipt)
      assert.strictEqual(readFileString6, "run")
    })
  )

  it.effect(
    "preserves lane failure while emitting resource evidence without command arguments",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const summaryPath = path.join(tempRoot, "summary.md")
      const result = Bun.spawnSync(
        [
          "bun",
          path.join(repoRoot, CI_ENTRY),
          "ci",
          "runner-resources",
          "check",
          "--",
          "bash",
          "-c",
          "exit 7",
          "private-argument"
        ],
        {
          env: { ...process.env, RUNNER_TEMP: tempRoot, GITHUB_STEP_SUMMARY: summaryPath },
          stderr: "pipe",
          stdout: "pipe"
        }
      )
      assert.strictEqual(result.exitCode, 7)
      const summary = yield* fs.readFileString(summaryPath)
      assert.include(summary, "| Lane exit status | 7 |")
      assert.include(summary, "Sampled used-memory peak GiB")
      assert.notInclude(summary, "private-argument")
      assert.notInclude(result.stdout.toString(), "private-argument")
    })
  )

  it.effect(
    "executes the lane when resource output storage is unavailable",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const blockedPath = path.join(tempRoot, "not-a-directory")
      yield* fs.writeFileString(blockedPath, "occupied")
      const result = Bun.spawnSync(
        ["bun", path.join(repoRoot, CI_ENTRY), "ci", "runner-resources", "check", "--", "bash", "-c", "exit 9"],
        { env: { ...process.env, RUNNER_TEMP: blockedPath }, stderr: "pipe", stdout: "pipe" }
      )
      assert.strictEqual(result.exitCode, 9)
      assert.include(result.stderr.toString(), "resource measurement unavailable")
    })
  )

  it.effect(
    "discards resource evidence when sample or summary files become unwritable",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      for (const filename of ["check.tsv", "check.md"]) {
        const tempRoot = yield* fs.makeTempDirectoryScoped()
        const proc = yield* syntheticProc(tempRoot)
        const result = yield* runCiInProcess(
          [
            "runner-resources",
            "check",
            "--",
            "bash",
            "-c",
            'target="$1/beep-runner-resources/$2"; rm "$target"; mkdir "$target"; exit 7',
            "fixture",
            tempRoot,
            filename
          ],
          { RUNNER_TEMP: tempRoot, BEEP_CI_PROC_ROOT: proc }
        )
        assert.strictEqual(result.exitCode, 7)
        assert.include(result.stderr, "resource measurement unavailable")
        assert.notInclude(result.stdout, "### Runner resources:")
      }
    })
  )

  it.effect(
    "executes the lane when its sample file cannot be created",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      yield* fs.makeDirectory(path.join(tempRoot, "beep-runner-resources", "check.tsv"), { recursive: true })
      const result = Bun.spawnSync(
        ["bun", path.join(repoRoot, CI_ENTRY), "ci", "runner-resources", "check", "--", "bash", "-c", "exit 9"],
        { env: { ...process.env, RUNNER_TEMP: tempRoot }, stderr: "pipe", stdout: "pipe" }
      )
      assert.strictEqual(result.exitCode, 9)
      assert.include(result.stderr.toString(), "resource measurement unavailable")
      assert.notInclude(result.stdout.toString(), "### Runner resources:")
    })
  )

  it.effect(
    "samples a synthetic proc tree and preserves signal termination codes",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const proc = yield* syntheticProc(tempRoot)
      for (const [signal, code] of [
        ["TERM", 143],
        ["INT", 130],
        ["KILL", 137]
      ] as const) {
        const result = yield* runCiInProcess(
          ["runner-resources", "fixture", "--", "bash", "-c", `kill -${signal} $$`],
          { RUNNER_TEMP: tempRoot, BEEP_CI_PROC_ROOT: proc }
        )
        assert.strictEqual(result.exitCode, code)
        assert.include(result.stdout, `| Lane exit status | ${code} |`)
        assert.include(result.stdout, "| Host memory GiB | 2.00 |")
        assert.include(result.stdout, "| Sampled used-memory peak GiB | 1.00 |")
      }
    })
  )

  it.effect(
    "exits the real binary with the signal code of a terminated lane",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const result = Bun.spawnSync(
        [
          "bun",
          path.join(repoRoot, CI_ENTRY),
          "ci",
          "runner-resources",
          "fixture",
          "--",
          "bash",
          "-c",
          "kill -TERM $$"
        ],
        { env: { ...process.env, RUNNER_TEMP: tempRoot }, stderr: "pipe", stdout: "pipe" }
      )
      assert.strictEqual(result.exitCode, 143)
    })
  )

  it.effect(
    "renders the exact runner-resources table with and without the CPU row",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const table = (stdout: string): string =>
        pipe(
          Str.split(stdout, "\n"),
          A.filter(Str.startsWith("| ")),
          A.map(Str.replace(/^\| Elapsed seconds \| \d+ \|$/u, "| Elapsed seconds | <n> |")),
          A.join("\n")
        )
      const head = ["| Measurement | Value |", "| --- | --- |"]
      const memory = [
        "| Elapsed seconds | <n> |",
        "| Memory samples (5-second interval) | 2 |",
        "| Host memory GiB | 2.00 |",
        "| Sampled used-memory peak GiB | 1.00 |",
        "| Minimum available memory GiB | 1.00 |"
      ]
      for (const [lane, script, cpuRows, swap] of [
        ["flat", "exit 3", [], "0 / 0"],
        [
          "busy",
          'printf "cpu 200 0 150 850 0 0 0 0\\n" > "$1/stat"; printf "pswpin 8\\npswpout 9\\n" > "$1/vmstat"; exit 3',
          ["| Host CPU busy percent (excluding I/O wait) | 75.0 |"],
          "3 / 2"
        ]
      ] as const) {
        const tempRoot = yield* fs.makeTempDirectoryScoped()
        const proc = yield* syntheticProc(tempRoot)
        const result = yield* runCiInProcess(["runner-resources", lane, "--", "bash", "-c", script, "fixture", proc], {
          RUNNER_TEMP: tempRoot,
          BEEP_CI_PROC_ROOT: proc
        })
        assert.strictEqual(result.exitCode, 3)
        assert.strictEqual(
          table(result.stdout),
          A.join(
            [...head, "| Lane exit status | 3 |", ...memory, ...cpuRows, `| Swap-in / swap-out pages | ${swap} |`],
            "\n"
          )
        )
      }
    })
  )

  it.effect(
    "preserves caller stdin through the resource adapter",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const result = Bun.spawnSync(
        ["bun", path.join(repoRoot, CI_ENTRY), "ci", "runner-resources", "fixture", "--", "cat"],
        {
          env: { ...process.env, RUNNER_TEMP: tempRoot },
          stdin: new TextEncoder().encode("fixture input\n"),
          stdout: "pipe",
          stderr: "pipe"
        }
      )
      assert.strictEqual(result.exitCode, 0)
      assert.include(result.stdout.toString(), "fixture input\n")
    })
  )

  it.layer(TestClock.layer())((it) => {
    it.effect(
      "refuses recovered final-sample evidence after a periodic sampling failure",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const tempRoot = yield* fs.makeTempDirectoryScoped()
        const proc = yield* syntheticProc(tempRoot)
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const samples = path.join(tempRoot, "beep-runner-resources", "fixture.tsv")
        const sampleFailed = yield* Deferred.make<void>()
        const observedFileSystem = FileSystem.FileSystem.of({
          ...fs,
          writeFileString: Effect.fnUntraced(function* (target, data, options) {
            yield* fs
              .writeFileString(target, data, options)
              .pipe(
                Effect.tapError(() => (target === samples ? Deferred.succeed(sampleFailed, undefined) : Effect.void))
              )
          })
        })
        const failOnePeriodicSample = Effect.gen(function* () {
          yield* fs.rename(samples, `${samples}.saved`)
          yield* fs.makeDirectory(samples)
          yield* TestClock.adjust("5 seconds")
          yield* Deferred.await(sampleFailed).pipe(
            Effect.timeoutOrElse({
              duration: "10 seconds",
              orElse: () =>
                Effect.sync(() =>
                  assert.fail("no periodic sample reached FileSystem.writeFileString for the lane's sample file")
                )
            }),
            TestClock.withLive
          )
          yield* fs.remove(samples, { recursive: true })
          yield* fs.rename(`${samples}.saved`, samples)
        })
        const result = yield* runCiInProcess(["runner-resources", "fixture", "--", "bash", "-c", "exit 9"], {
          RUNNER_TEMP: tempRoot,
          BEEP_CI_PROC_ROOT: proc
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, observedFileSystem),
          Effect.provideService(
            ChildProcessSpawner.ChildProcessSpawner,
            ChildProcessSpawner.make((command) =>
              failOnePeriodicSample.pipe(Effect.orDie, Effect.andThen(spawner.spawn(command)))
            )
          )
        )
        assert.strictEqual(result.exitCode, 9)
        assert.include(result.stderr, "resource measurement unavailable")
        assert.notInclude(result.stdout, "### Runner resources:")
      })
    )
  })

  it.effect(
    "classifies pinned PR changes independently of newer main code in the merge checkout",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const git = gitIn(tempRoot)
      const commit = (message: string) => {
        git(["add", "."])
        git(["commit", "-m", message])
        return git(["rev-parse", "HEAD"])
      }
      const profile = (base: string, head: string, eventName = "pull_request") =>
        profileIn(tempRoot, [], {
          GITHUB_EVENT_NAME: eventName,
          BEEP_CI_PR_BASE_SHA: base,
          BEEP_CI_PR_HEAD_SHA: head
        })
      const fullProfile = {
        goals_only: "false",
        docs_only: "false",
        codegen_relevant: "true",
        sast_relevant: "true",
        security_relevant: "true"
      }
      git(["init"])
      git(["config", "user.email", "ci-profile@example.test"])
      git(["config", "user.name", "CI Profile Test"])
      git(["config", "commit.gpgsign", "false"])
      git(["checkout", "-b", "fixture-main"])
      yield* fs.makeDirectory(path.join(tempRoot, "packages/example"), { recursive: true })
      yield* fs.writeFileString(path.join(tempRoot, "packages/example/index.ts"), "export {};\n")
      yield* fs.writeFileString(path.join(tempRoot, ".gitleaks.toml"), "trusted")
      const base = commit("baseline")
      git(["checkout", "-b", "fixture-docs"])
      yield* fs.makeDirectory(path.join(tempRoot, "docs"))
      yield* fs.writeFileString(path.join(tempRoot, "docs/notes.md"), "# documentation\n")
      const docsHead = commit("docs branch")
      git(["checkout", "fixture-main"])
      yield* fs.writeFileString(path.join(tempRoot, "packages/example/main.ts"), "export {};\n")
      commit("main advances with code")
      git(["merge", "--no-ff", "fixture-docs", "-m", "synthetic merge"])
      const mergeHead = git(["rev-parse", "HEAD"])
      assert.include(git(["diff", "--name-only", `${base}...HEAD`]), "packages/example/main.ts")
      const docsProfile = yield* profile(base, docsHead)
      assert.strictEqual(docsProfile.docs_only, "true")
      assert.strictEqual(git(["rev-parse", "HEAD"]), mergeHead)
      const groupProfile = yield* profile(base, mergeHead, "merge_group")
      assert.deepStrictEqual(groupProfile, fullProfile)
      const { workflow } = yield* readCredentialPolicySources()
      const jobs = yield* workflowJobs(workflow)
      const classify = stepRun(jobSteps(jobs, "change-profile"), "Classify pinned pull request diff")
      const scan = stepRun(jobSteps(jobs, "secrets"), "Gitleaks")
      const ambientPath = yield* Config.String("PATH")
      const runGroup = (script: string, groupBase: string, groupHead: string) =>
        Bun.spawnSync(["bash", "-c", script], {
          cwd: tempRoot,
          env: {
            PATH: ambientPath,
            TMPDIR: tempRoot,
            GITHUB_EVENT_NAME: "merge_group",
            GITHUB_SHA: mergeHead,
            BEEP_CI_MERGE_GROUP_BASE_SHA: groupBase,
            BEEP_CI_MERGE_GROUP_HEAD_SHA: groupHead
          },
          stderr: "pipe",
          stdout: "pipe"
        })
      const classifyGroup = `beep() { echo "$@"; }
${classify}`
      assert.include(runGroup(classifyGroup, base, mergeHead).stdout.toString(), "ci change-profile")
      const scanGroup = `docker() { echo "$@"; }
${scan}`
      for (const script of [classifyGroup, scanGroup]) {
        assert.notStrictEqual(runGroup(script, base, docsHead).exitCode, 0)
        assert.notStrictEqual(runGroup(script, mergeHead, mergeHead).exitCode, 0)
        assert.notStrictEqual(runGroup(script, "", mergeHead).exitCode, 0)
      }
      yield* fs.writeFileString(path.join(tempRoot, ".gitleaks.toml"), "candidate")
      const scanned = runGroup(scanGroup, base, mergeHead)
      assert.strictEqual(scanned.exitCode, 0, scanned.stderr.toString())
      assert.include(scanned.stdout.toString(), `--log-opts=--diff-merges=first-parent ${base}..HEAD`)
      assert.include(scanned.stdout.toString(), "--config=/repo/.gitleaks.base.toml")
      const config = yield* fs.readFileString(path.join(tempRoot, ".gitleaks.base.toml"))
      assert.strictEqual(config, "trusted")
      yield* fs.remove(path.join(tempRoot, ".gitleaks.base.toml"))
      git(["restore", ".gitleaks.toml"])
      const pushProfile = yield* profile(base, docsHead, "push")
      assert.deepStrictEqual(pushProfile, fullProfile)
      const unknownRefs: ReadonlyArray<readonly [string, string]> = [
        ["", docsHead],
        [base, ""],
        ["missing-base", docsHead],
        [base, "missing-head"]
      ]
      for (const [unknownBase, unknownHead] of unknownRefs) {
        const unknownProfile = yield* profile(unknownBase, unknownHead)
        assert.deepStrictEqual(unknownProfile, fullProfile)
      }
      git(["checkout", "-b", "fixture-code", base])
      yield* fs.writeFileString(path.join(tempRoot, "packages/example/pr.ts"), "export {};\n")
      const codeHead = commit("PR changes code")
      git(["checkout", "--detach", mergeHead])
      const codeProfile = yield* profile(base, codeHead)
      assert.strictEqual(codeProfile.docs_only, "false")
      git(["checkout", "-b", "fixture-deletion", base])
      git(["rm", "packages/example/index.ts"])
      const deletionHead = commit("PR deletes code")
      const deletionProfile = yield* profile(base, deletionHead)
      assert.strictEqual(deletionProfile.docs_only, "false")
      git(["checkout", "-b", "fixture-rename", base])
      yield* fs.makeDirectory(path.join(tempRoot, "docs"), { recursive: true })
      git(["mv", "packages/example/index.ts", "docs/moved.md"])
      const renameHead = commit("PR moves code into docs")
      const renameProfile = yield* profile(base, renameHead)
      assert.strictEqual(renameProfile.docs_only, "false")
      const typedRename = Bun.spawnSync(
        [
          "bun",
          path.join(repoRoot, "packages/tooling/tool/cli/src/bin.ts"),
          "--",
          "ci",
          "change-profile",
          base,
          "HEAD"
        ],
        {
          cwd: tempRoot,
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_OUTPUT: "",
            BEEP_CI_PR_BASE_SHA: "",
            BEEP_CI_PR_HEAD_SHA: ""
          },
          stdout: "pipe",
          stderr: "pipe"
        }
      )
      assert.strictEqual(typedRename.exitCode, 0, typedRename.stderr.toString())
      assert.deepStrictEqual(parseProfileOutput(typedRename.stdout.toString()), renameProfile)

      for (const name of ["check", "heavy"]) {
        const source = yield* fs.readFileString(path.join(repoRoot, `.github/workflows/${name}.yml`))
        const workflow = parseWorkflowYaml(source)
        assert.strictEqual(
          yamlAt(workflow, ["env", "BEEP_CI_PR_BASE_SHA"]),
          "${{ github.event.pull_request.base.sha }}"
        )
        assert.strictEqual(
          yamlAt(workflow, ["env", "BEEP_CI_PR_HEAD_SHA"]),
          "${{ github.event.pull_request.head.sha }}"
        )
        assert.strictEqual(
          yamlAt(workflow, ["env", "BEEP_CI_MERGE_GROUP_BASE_SHA"]),
          "${{ github.event.merge_group.base_sha }}"
        )
        assert.strictEqual(
          yamlAt(workflow, ["env", "BEEP_CI_MERGE_GROUP_HEAD_SHA"]),
          "${{ github.event.merge_group.head_sha }}"
        )
        assert.notInclude(source, 'beep ci change-profile "origin/')
        assert.notInclude(source, 'beep ci change-profile "$BEEP_COVERAGE_BASE_SHA"')
      }
    })
  )

  it("registers the bootstrap commands of the CI binary in the full CLI", () => {
    const registered = A.flatMap(ciCommand.subcommands, (group) => group.commands)
    assert.deepStrictEqual(
      A.filter(ciBootstrapCommands, (command) => !A.some(registered, (candidate) => candidate === command)),
      []
    )
  })

  it.effect.each([
    { scenario: "packet prose" },
    { scenario: "nested fixture paths" },
    { scenario: "documentation and push" },
    { scenario: "goal helpers and mixed" }
  ] as const)("classifies $scenario without suppressing mixed or push runs", ({ scenario }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const tempRoot = yield* fs.makeTempDirectoryScoped()

      const git = gitIn(tempRoot)
      const profile = (eventName: string, outputPath = "") => changeProfile(tempRoot, eventName, outputPath)

      git(["init"])
      git(["config", "user.email", "ci-profile@example.test"])
      git(["config", "user.name", "CI Profile Test"])
      git(["config", "commit.gpgsign", "false"])
      yield* fs.makeDirectory(path.join(tempRoot, "goals", "example"), { recursive: true })
      yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "GOAL.md"), "# baseline\n")
      git(["add", "."])
      git(["commit", "-m", "baseline"])
      git(["update-ref", "refs/remotes/origin/main", git(["rev-parse", "HEAD"])])
      const metadata = Effect.gen(function* () {
        yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "GOAL.md"), "# goals-only\n")
        git(["add", "."])
        git(["commit", "-m", "goals-only"])
        yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "ops"))
        yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "ops", "manifest.json"), "{}\n")
        git(["add", "."])
        git(["commit", "-m", "goal metadata"])
        for (const directory of ["history", "history/reflections", "research"]) {
          yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", directory), { recursive: true })
          yield* fs.writeFileString(path.join(tempRoot, "goals", "example", directory, ".gitkeep"), "")
        }
        git(["add", "."])
        git(["commit", "-m", "generated packet scaffolding"])
        return git(["rev-parse", "HEAD"])
      })
      return yield* Match.value(scenario).pipe(
        Match.when("packet prose", () =>
          Effect.gen(function* () {
            const baselineProfile = yield* profile("pull_request")
            assert.strictEqual(baselineProfile.goals_only, "false")
            assert.strictEqual(baselineProfile.docs_only, "false")
            yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "GOAL.md"), "# goals-only\n")
            git(["add", "."])
            git(["commit", "-m", "goals-only"])
            const outputPath = path.join(tempRoot, "profile-output.txt")
            const writtenProfile = yield* profile("pull_request", outputPath)
            assert.strictEqual(writtenProfile.goals_only, "true")
            const proseProfile = yield* profile("pull_request")
            assert.strictEqual(proseProfile.docs_only, "true")
            const writtenOutput = yield* fs.readFileString(outputPath)
            assert.strictEqual(parseProfileOutput(writtenOutput).goals_only, "true")
            yield* fs.remove(outputPath)
            yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "ops"))
            yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "ops", "manifest.json"), "{}\n")
            git(["add", "."])
            git(["commit", "-m", "goal metadata"])
            const metadataProfile = yield* profile("pull_request")
            assert.strictEqual(metadataProfile.goals_only, "true")
            for (const directory of ["history", "history/reflections", "research"]) {
              yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", directory), { recursive: true })
              yield* fs.writeFileString(path.join(tempRoot, "goals", "example", directory, ".gitkeep"), "")
            }
            git(["add", "."])
            git(["commit", "-m", "generated packet scaffolding"])
            const scaffoldingProfile = yield* profile("pull_request")
            assert.strictEqual(scaffoldingProfile.goals_only, "true")
            assert.strictEqual(scaffoldingProfile.docs_only, "true")
          })
        ),
        Match.when("nested fixture paths", () =>
          Effect.gen(function* () {
            const metadataHead = yield* metadata
            for (const directory of ["docs", "designs", "history", "research"] as const) {
              git(["reset", "--hard", metadataHead])
              yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", directory, "fixtures"), {
                recursive: true
              })
              yield* fs.writeFileString(
                path.join(tempRoot, "goals", "example", directory, "fixtures", "expected.md"),
                "# Executable test fixture\n"
              )
              git(["add", "."])
              git(["commit", "-m", `nested ${directory} markdown fixture`])
              const fixtureProfile = yield* profile("pull_request")
              assert.strictEqual(fixtureProfile.goals_only, "false")
              assert.strictEqual(fixtureProfile.docs_only, "true")
            }
          })
        ),
        Match.when("documentation and push", () =>
          Effect.gen(function* () {
            const metadataHead = yield* metadata
            git(["reset", "--hard", metadataHead])
            for (const [relative, content] of [
              ["docs/runbooks/ci.md", "# runbook\n"],
              ["explorations/ledger/claims.jsonl", "{}\n"],
              ["docs/quiet-lane.md", "---\n---\n"],
              ["README.md", "# readme\n"]
            ] as const) {
              yield* fs.makeDirectory(path.dirname(path.join(tempRoot, relative)), { recursive: true })
              yield* fs.writeFileString(path.join(tempRoot, relative), content)
            }
            git(["add", "."])
            git(["commit", "-m", "documentation only"])
            const docsProfile = yield* profile("pull_request")
            assert.strictEqual(docsProfile.goals_only, "false")
            assert.strictEqual(docsProfile.docs_only, "true")
            const docsPushProfile = yield* profile("push")
            assert.strictEqual(docsPushProfile.docs_only, "false")
            yield* fs.makeDirectory(path.join(tempRoot, "packages", "demo"), { recursive: true })
            yield* fs.writeFileString(path.join(tempRoot, "packages", "demo", "README.md"), "# package readme\n")
            git(["add", "."])
            git(["commit", "-m", "package readme"])
            const packageReadmeProfile = yield* profile("pull_request")
            assert.strictEqual(packageReadmeProfile.docs_only, "false")
          })
        ),
        Match.when("goal helpers and mixed", () =>
          Effect.gen(function* () {
            const metadataHead = yield* metadata
            git(["reset", "--hard", metadataHead])
            yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "fixtures"))
            yield* fs.writeFileString(
              path.join(tempRoot, "goals", "example", "fixtures", "expected.md"),
              "# Executable test fixture\n"
            )
            git(["add", "."])
            git(["commit", "-m", "goal markdown fixture"])
            const goalFixtureProfile = yield* profile("pull_request")
            assert.strictEqual(goalFixtureProfile.goals_only, "false")
            yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "scripts"))
            yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "scripts", "verify.sh"), "exit 0\n")
            git(["add", "."])
            git(["commit", "-m", "goal executable"])
            const executableProfile = yield* profile("pull_request")
            assert.strictEqual(executableProfile.goals_only, "false")
            assert.strictEqual(executableProfile.docs_only, "true")
            yield* fs.makeDirectory(path.join(tempRoot, "src"))
            yield* fs.writeFileString(path.join(tempRoot, "src", "index.ts"), "export {}\n")
            git(["add", "."])
            git(["commit", "-m", "mixed"])
            const mixedProfile = yield* profile("pull_request")
            assert.strictEqual(mixedProfile.goals_only, "false")
            assert.strictEqual(mixedProfile.docs_only, "false")
            const mixedPushProfile = yield* profile("push")
            assert.strictEqual(mixedPushProfile.goals_only, "false")
          })
        ),
        Match.exhaustive
      )
    })
  )

  it.effect(
    "detects forbidden lanes in unexpected jobs, declared ids, and legacy matrix entries",
    Effect.fnUntraced(function* () {
      for (const fixture of [
        { id: "coverage", yaml: "jobs:\n  coverage:\n    runs-on: ubuntu-24.04\n    steps: []\n" },
        {
          id: "effect-diagnostics",
          yaml: "jobs:\n  unexpected:\n    env:\n      BEEP_CI_LANE_ID: effect-diagnostics\n      BEEP_CI_LANE_USES_TURBO: false\n    steps: []\n"
        },
        {
          id: "coverage",
          yaml: "jobs:\n  unexpected:\n    strategy:\n      matrix:\n        include:\n          - id: coverage\n    steps: []\n"
        },
        { id: "coverage", yaml: "jobs:\n  coverage:\n    env:\n      BEEP_CI_LANE_ID: check\n    steps: []\n" }
      ]) {
        const lanes = yield* heavyLaneParameters(parseWorkflowYaml(fixture.yaml))
        const forbidden = A.findFirst(lanes, (lane) => A.contains(lane.ids, fixture.id))
        assert.throws(() => assertNone(forbidden))
      }
    })
  )

  it.effect(
    "skips docs-only and path-gated tier-1 lanes before any install",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources()
      const jobs = yield* workflowJobs(policy.workflow)
      for (const jobId of ["verify", "lint-shard", "test-unit-shard", "property-laws-shard", "fallow-advisory"]) {
        const steps = jobSteps(jobs, jobId)
        const setupIndex = O.getOrThrow(A.findFirstIndex(steps, (step) => step.uses === SETUP_MONOREPO_ACTION))
        const gates = tierOneGates(jobId)
        assert.strictEqual(setupMonorepoStep(jobs, jobId).if, gates.setup, jobId)
        assert.isBelow(stepIndexByName(steps, "Determine lane execution"), setupIndex, jobId)
        assert.strictEqual(stepByName(steps, "Skip lane").if, gates.skip, jobId)
      }
      for (const jobId of ["lint-shard", "test-unit-shard", "property-laws-shard", "fallow-advisory"]) {
        assert.match(
          stepRun(jobSteps(jobs, jobId), "Determine lane execution"),
          /if \[\[ "\$(?:docs_only|\{docs_only:-false\})" == "true" \]\]; then\n\s+should_run=false/u,
          jobId
        )
      }
      const verifySteps = jobSteps(jobs, "verify")
      const verifyGate = stepRun(verifySteps, "Determine lane execution")
      assert.strictEqual(
        yamlAt(policy.workflow, ["jobs", "verify", "if"]),
        "${{ !cancelled() && needs.change-profile.result == 'success' }}"
      )
      assert.strictEqual(
        stepByName(verifySteps, "Determine lane execution").env?.DOCS_ONLY,
        "${{ needs.change-profile.outputs.docs_only }}"
      )
      assert.include(
        verifyGate,
        'if [[ "${{ env.BEEP_CI_LANE_ID }}" == "repo-sanity" && "$DOCS_ONLY" == "true" ]]; then\n  should_run=false\n  docs_path=true'
      )
      assert.include(verifyGate, 'echo "docs_path=$docs_path" >> "$GITHUB_OUTPUT"')
      const docsSanity = stepByName(verifySteps, "Check documentation sanity")
      assert.strictEqual(docsSanity.if, "steps.lane-gate.outputs.docs_path == 'true'")
      assert.include(verifyGate, "skills_lock=true")
      assert.include(verifyGate, "jq -r '.skills // empty'")
      assert.include(verifyGate, 'echo "skills_lock=$skills_lock" >> "$GITHUB_OUTPUT"')
      assert.strictEqual(yamlAt(docsSanity, ["env", "SKILLS_LOCK"]), "${{ steps.lane-gate.outputs.skills_lock }}")
      const docsSanityRun = stepRun(verifySteps, "Check documentation sanity")
      assert.include(docsSanityRun, 'if [[ "$SKILLS_LOCK" == "false" ]]; then')
      assert.include(docsSanityRun, "bun run beep ci lane repo-sanity --docs-only --skip-skills-lock\nelse")
      assert.include(docsSanityRun, "else\n  bun run beep ci lane repo-sanity --docs-only\nfi")
      const laneRun = stepRun(verifySteps, "Run verification lane")
      assert.include(
        laneRun,
        'if [[ "$GITHUB_EVENT_NAME" == "pull_request" && "${{ steps.lane-gate.outputs.skills_lock }}" == "false" ]]; then\n      run_lane ci lane repo-sanity --event-base --skip-skills-lock'
      )
      assert.include(laneRun, "else\n      run_lane ci lane repo-sanity --event-base\n    fi")
      assert.include(verifyGate, "'.lanes[$lane] // empty'")
      assert.include(laneRow("codegen"), "^packages/(tooling|foundation|drivers)/")
      assert.include(
        stepRun(jobSteps(jobs, "coverage-regression"), "Determine comparison execution"),
        '[[ "$docs_only" == "true" ]]'
      )

      const sast = jobSteps(jobs, "sast")
      assertNone(A.findFirst(sast, (step) => step.uses === SETUP_MONOREPO_ACTION))
      assert.strictEqual(
        stepRun(sast, "Install dependencies for SAST dispatch"),
        "bun install --frozen-lockfile --ignore-scripts"
      )
      assert.include(stepRun(sast, "Run SAST"), "bun run beep ci lane sast")

      for (const jobId of ["lint", "test-unit"]) {
        const guard = String(yamlAt(policy.workflow, ["jobs", jobId, "if"]))
        assert.include(guard, "!cancelled() && !(needs.change-profile.result == 'success' && ", jobId)
        assert.include(guard, "needs.change-profile.outputs.docs_only == 'true' && ", jobId)
        assert.include(guard, `needs.${jobId}-shard.result == 'skipped'`, jobId)
      }
    })
  )

  it.effect(
    "retries apt update and install a bounded number of times through the shared action",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const repoRoot = yield* findRepoRoot()
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const actionText = yield* fs.readFileString(`${repoRoot}/.github/actions/apt-install/action.yml`)
      const action = parseWorkflowYaml(actionText)
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(action, ["runs", "steps"]))
      const script = stepRun(actionSteps, "Install apt packages with retries")
      assertPrunesAptSourcesBefore(script, 'apt-get "${apt_options[@]}" -o APT::Update::Error-Mode=any update')
      assert.include(script, "-o Acquire::Retries=3")
      assert.include(script, "-o APT::Keep-Downloaded-Packages=true")

      const setupText = yield* fs.readFileString(`${repoRoot}/.github/actions/setup-monorepo-ci/action.yml`)
      const setup = parseWorkflowYaml(setupText)
      const setupSteps = yield* decodeWorkflowSteps(yamlAt(setup, ["runs", "steps"]))
      assertUsesAptInstall(stepByName(setupSteps, "Install native PDF text extraction (apt)"), ["poppler-utils"])

      const runCase = Effect.fnUntraced(function* (
        failUpdates: number,
        failInstalls: number,
        recommends: string,
        fallbackAttempt = "2",
        budgetSeconds = "1500",
        debCache = "off"
      ) {
        const directory = yield* fs.makeTempDirectoryScoped()
        const work = yield* fs.realPath(directory)
        const stubs = `${work}/bin`
        yield* fs.makeDirectory(stubs, { recursive: true })
        yield* fs.makeDirectory(`${work}/sources.list.d`, { recursive: true })
        yield* fs.makeDirectory(`${work}/archives`, { recursive: true })
        if (debCache === "on") {
          yield* fs.makeDirectory(`${work}/debs`, { recursive: true })
          yield* fs.writeFileString(`${work}/debs/cached.deb`, "cached")
          yield* fs.writeFileString(`${work}/debs/superseded.deb`, "superseded")
          yield* fs.writeFileString(`${work}/archives/image.deb`, "image")
        }
        yield* fs.writeFileString(
          `${work}/sources.list`,
          "deb http://us-east-2.ec2.archive.ubuntu.com/ubuntu noble main\n"
        )
        yield* fs.writeFileString(
          `${work}/sources.list.d/ubuntu.sources`,
          "URIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: noble\n\nURIs: http://security.ubuntu.com/ubuntu/\n"
        )
        const stub = (name: string, body: string) =>
          Effect.andThen(fs.writeFileString(`${stubs}/${name}`, `#!/usr/bin/bash\n${body}\n`), () =>
            fs.chmod(`${stubs}/${name}`, 0o755)
          )
        yield* stub("beep", 'echo "beep $*" >> "$APT_LOG"')
        yield* stub("sudo", '[[ "$1" == "-n" ]] && shift\nexec "$@"')
        yield* stub("sleep", 'echo "sleep $*" >> "$APT_LOG"')
        yield* stub("timeout", 'echo "timeout $*" >> "$APT_LOG"\nshift 3\nexec "$@"')
        yield* stub(
          "apt-config",
          "echo \"source_list='$APT_STATE/sources.list' source_parts='$APT_STATE/sources.list.d/' archives='$APT_STATE/archives/'\""
        )
        yield* stub(
          "apt-get",
          A.join(
            [
              'echo "apt-get $*" >> "$APT_LOG"',
              'for arg in "$@"; do [[ "$arg" == autoclean ]] && { rm -f "$APT_STATE/archives/superseded.deb"; exit 0; }; done',
              'for arg in "$@"; do case "$arg" in update) phase=update ;; install) phase=install ;; esac; done',
              'count_file="$APT_STATE/$phase"',
              'count=$(( $(cat "$count_file" 2>/dev/null || echo 0) + 1 ))',
              'echo "$count" > "$count_file"',
              'limit=APT_FAIL_UPDATES; [[ "$phase" == install ]] && limit=APT_FAIL_INSTALLS',
              '(( count > ${!limit} )) || { echo "E: Failed to fetch InRelease  503  Service Unavailable" >&2; exit 100; }',
              'if [[ "$phase" == install ]]; then echo fetched > "$APT_STATE/archives/fetched.deb"; fi'
            ],
            "\n"
          )
        )
        const child = yield* spawner.spawn(
          ChildProcess.make("/usr/bin/bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
            cwd: work,
            env: {
              PATH: `${stubs}:/usr/bin:/bin`,
              APT_LOG: `${work}/log`,
              APT_STATE: work,
              APT_FAIL_UPDATES: String(failUpdates),
              APT_FAIL_INSTALLS: String(failInstalls),
              APT_INSTALL_PACKAGES: "  poppler-utils\n  libssl-dev\n",
              APT_INSTALL_NO_RECOMMENDS: recommends,
              APT_INSTALL_ATTEMPTS: "5",
              APT_INSTALL_BACKOFF_SECONDS: "15",
              APT_INSTALL_UPDATE_TIMEOUT_SECONDS: "180",
              APT_INSTALL_TIMEOUT_SECONDS: "900",
              APT_INSTALL_BUDGET_SECONDS: budgetSeconds,
              APT_INSTALL_FALLBACK_ATTEMPT: fallbackAttempt,
              APT_INSTALL_DEB_CACHE_DIR: debCache === "on" ? `${work}/debs` : ""
            },
            extendEnv: false,
            stdout: "pipe",
            stderr: "pipe"
          })
        )
        const [status, stdout] = yield* Effect.all(
          [child.exitCode, child.stdout.pipe(Stream.decodeText(), Stream.mkString)],
          { concurrency: "unbounded" }
        )
        const logText = yield* fs.readFileString(`${work}/log`)
        const log = A.filter(Str.split(logText, "\n"), Str.isNonEmpty)
        const sourcesList = yield* fs.readFileString(`${work}/sources.list`)
        const ubuntuSources = yield* fs.readFileString(`${work}/sources.list.d/ubuntu.sources`)
        const archiveNames = yield* fs.readDirectory(`${work}/archives`)
        const keptNames = debCache === "on" ? yield* fs.readDirectory(`${work}/debs`) : []
        const archives = A.sort(archiveNames, Order.String)
        const kept = A.sort(keptNames, Order.String)
        return { status: Number(status), stdout, log, sourcesList, ubuntuSources, archives, kept }
      })
      const aptCalls = (log: ReadonlyArray<string>) => A.filter(log, Str.startsWith("apt-get "))
      const updates = (log: ReadonlyArray<string>) => A.filter(aptCalls(log), Str.endsWith(" update")).length
      const installs = (log: ReadonlyArray<string>) => A.filter(aptCalls(log), Str.includes(" install ")).length
      const timeouts = (log: ReadonlyArray<string>) =>
        A.map(A.filter(log, Str.startsWith("timeout ")), (line) => A.join(A.take(Str.split(line, " "), 5), " "))
      const sleeps = (log: ReadonlyArray<string>) => A.filter(log, Str.startsWith("sleep "))

      const recovered = yield* runCase(2, 0, "true")
      assert.strictEqual(recovered.status, 0)
      assert.strictEqual(recovered.log[0], "beep ci prune-apt")
      assert.strictEqual(updates(recovered.log), 3)
      assert.strictEqual(installs(recovered.log), 1)
      assert.deepStrictEqual(sleeps(recovered.log), ["sleep 15", "sleep 30"])
      assert.include(
        A.findFirst(aptCalls(recovered.log), Str.includes(" install ")).pipe(O.getOrElse(constant(""))),
        "install -y --no-install-recommends poppler-utils libssl-dev"
      )
      assert.include(recovered.stdout, "::warning::apt-install: attempt 2 of 5 failed")
      assert.include(
        recovered.stdout,
        "::warning::apt-install: attempt 2 of 5 falls back from the regional mirror to http://archive.ubuntu.com/ubuntu/"
      )
      assert.strictEqual(recovered.sourcesList, "deb http://archive.ubuntu.com/ubuntu/ noble main\n")
      assert.strictEqual(
        recovered.ubuntuSources,
        "URIs: http://archive.ubuntu.com/ubuntu/\nSuites: noble\n\nURIs: http://security.ubuntu.com/ubuntu/\n"
      )
      assert.deepStrictEqual(timeouts(recovered.log), [
        "timeout --signal=TERM --kill-after=15s 180s apt-get",
        "timeout --signal=TERM --kill-after=15s 180s apt-get",
        "timeout --signal=TERM --kill-after=15s 180s apt-get",
        "timeout --signal=TERM --kill-after=15s 900s apt-get"
      ])

      const reinstalled = yield* runCase(0, 1, "false", "0")
      assert.strictEqual(reinstalled.status, 0)
      assert.notInclude(reinstalled.stdout, "falls back")
      assert.strictEqual(reinstalled.sourcesList, "deb http://us-east-2.ec2.archive.ubuntu.com/ubuntu noble main\n")
      assert.strictEqual(updates(reinstalled.log), 2)
      assert.strictEqual(installs(reinstalled.log), 2)
      assertTrue(
        A.every(
          A.filter(aptCalls(reinstalled.log), Str.includes(" install ")),
          (line) => !Str.includes("--no-install-recommends")(line)
        )
      )

      const exhausted = yield* runCase(99, 0, "true")
      assert.strictEqual(exhausted.status, 1)
      assert.strictEqual(updates(exhausted.log), 5)
      assert.strictEqual(installs(exhausted.log), 0)
      assert.deepStrictEqual(sleeps(exhausted.log), ["sleep 15", "sleep 30", "sleep 60", "sleep 120"])
      assert.include(exhausted.stdout, "::error::apt-install: apt-get update and install failed after 5 attempts")

      assert.notInclude(recovered.stdout, "cached .deb archives")
      assert.deepStrictEqual(recovered.archives, ["fetched.deb"])

      const cachedDebs = yield* runCase(0, 0, "true", "2", "1500", "on")
      assert.strictEqual(cachedDebs.status, 0)
      assert.include(cachedDebs.stdout, "apt-install: restored 2 cached .deb archives into ")
      assert.include(cachedDebs.stdout, "apt-install: kept 2 .deb archives in ")
      assert.notInclude(cachedDebs.stdout, "kept no .deb archives")
      assertTrue(A.some(aptCalls(cachedDebs.log), Str.endsWith(" autoclean")))
      assert.deepStrictEqual(cachedDebs.archives, ["cached.deb", "fetched.deb", "image.deb"])
      assert.deepStrictEqual(cachedDebs.kept, ["cached.deb", "fetched.deb"])

      const cachedFailure = yield* runCase(99, 0, "true", "2", "70", "on")
      assert.strictEqual(cachedFailure.status, 1)
      assert.deepStrictEqual(cachedFailure.kept, ["cached.deb", "superseded.deb"])

      const keyStep = stepByName(actionSteps, "Resolve apt deb cache key")
      const restoreStep = stepByName(actionSteps, "Restore apt deb cache")
      const saveStep = stepByName(actionSteps, "Save apt deb cache")
      assert.strictEqual(keyStep.if, "inputs.deb-cache == 'true'")
      assert.strictEqual(restoreStep.uses, "actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9")
      assert.strictEqual(saveStep.uses, "actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9")
      assert.strictEqual(saveStep.if, "inputs.deb-cache == 'true' && steps.deb-cache.outputs.cache-hit != 'true'")
      assert.include(
        stepRun(actionSteps, "Resolve apt deb cache key"),
        'echo "key=${prefix}${ImageVersion:-unversioned}"'
      )
      assert.isBelow(
        stepIndexByName(actionSteps, "Restore apt deb cache"),
        stepIndexByName(actionSteps, "Install apt packages with retries")
      )
      assert.isBelow(
        stepIndexByName(actionSteps, "Install apt packages with retries"),
        stepIndexByName(actionSteps, "Save apt deb cache")
      )

      const outOfBudget = yield* runCase(99, 0, "true", "2", "70")
      assert.strictEqual(outOfBudget.status, 1)
      assert.strictEqual(updates(outOfBudget.log), 1)
      assert.deepStrictEqual(sleeps(outOfBudget.log), [])
      assert.match(
        O.getOrElse(A.head(timeouts(outOfBudget.log)), constant("")),
        /^timeout --signal=TERM --kill-after=15s (?:69|70)s apt-get$/u
      )
      assert.include(outOfBudget.stdout, "::error::apt-install: the 70s budget leaves no room for attempt 2")
    })
  )

  it.effect(
    "keeps every hand-copied Turbo credential and secret inventory out of the workflows",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources()

      assert.isUndefined(yamlAt(policy.workflow, ["on", "pull_request_target"]))
      assert.isDefined(yamlAt(policy.workflow, ["on", "pull_request"]))
      for (const [name, text] of [
        ["check.yml", policy.workflowText],
        ["heavy.yml", policy.heavyWorkflowText]
      ] as const) {
        assertNoInlineCredentialTuple(name, text)
      }
    })
  )

  it.effect(
    "maps each explicit setup-monorepo-ci secret input onto the policy script's allowlist",
    Effect.fnUntraced(function* () {
      const { action, actionText, jobEnvScriptText } = yield* readCredentialPolicySources()

      assert.include(actionText, "run: bun run beep ci job-env")
      assert.include(actionText, "BEEP_CI_HEAD_REPOSITORY: ${{ github.event.pull_request.head.repo.full_name }}")
      assert.notInclude(actionText, "toJSON(secrets)")
      assert.isUndefined(yamlAt(action, ["inputs", "repository-secrets"]))
      const decodedWorkflowSteps = yield* decodeWorkflowSteps(yamlAt(action, ["runs", "steps"]))
      const exportEnvironment = stepEnvironment(stepByName(decodedWorkflowSteps, "Export job environment"))
      assert.isUndefined(exportEnvironment.BEEP_CI_SECRETS_JSON)
      for (const [input, name] of SECRET_INPUTS) {
        assert.strictEqual(yamlAt(action, ["inputs", input, "default"]), "", input)
        assert.strictEqual(exportEnvironment[`BEEP_CI_SECRET_${name}`], `\${{ inputs.${input} }}`, input)
        assert.include(jobEnvScriptText, `"${name}"`, name)
      }
    })
  )

  it.effect(
    "routes every Turbo job's cache credentials through the single setup-monorepo-ci policy",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources()

      for (const [jobs, jobId, appSecrets] of yield* turboJobTable(policy)) {
        assertTurboJobSetup(jobs, jobId, appSecrets)
      }
    })
  )

  it.effect(
    "saves the Turbo cache only on push, with Build dispatched from heavy.yml",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources()
      const { workflow, heavyWorkflow, heavyWorkflowText } = policy

      const checkJobs = yield* workflowJobs(workflow)
      const heavyJobs = yield* workflowJobs(heavyWorkflow)
      assert.deepStrictEqual(cacheSaveSteps(checkJobs), [])
      assert.deepStrictEqual(
        cacheSaveSteps(heavyJobs),
        A.map(["verify", "check", "doctest", "build"], (job) => `${job}/Save main Turbo build cache`)
      )
      assert.isUndefined(yamlAt(workflow, ["jobs", "build"]))
      assert.strictEqual(
        yamlAt(heavyWorkflow, ["jobs", "verify", "environment"]),
        "${{ github.event_name == 'push' && inputs.admitted && 'turbo-cache-write' || null }}"
      )
      const heavyLaneParameters16 = yield* heavyLaneParameters(heavyWorkflow)
      const buildLane = O.getOrThrowWith(
        A.findFirst(heavyLaneParameters16, (lane) => lane.id === "build"),
        () => new Error("heavy.yml declares no build lane.")
      )
      assert.strictEqual(buildLane.name, "Build")
      assert.strictEqual(buildLane.uses_turbo, "true")
      const heavyLaneParameters17 = yield* heavyLaneParameters(heavyWorkflow)
      assertNone(A.findFirst(heavyLaneParameters17, (lane) => A.contains(lane.ids, "effect-diagnostics")))
      assert.notInclude(heavyWorkflowText, "run_lane ci lane effect-diagnostics")
      assert.notInclude(heavyWorkflowText, "commands/Quality/EffectDiagnostics.ts")
      assert.include(heavyWorkflowText, "check|build)")
      assert.notInclude(heavyWorkflowText, "BEEP_CI_LANE_ID: test-integration")
    })
  )

  it.effect(
    "keeps the lane shapes the workflows hand to the CLI",
    Effect.fnUntraced(function* () {
      const { workflowText, heavyWorkflowText } = yield* readCredentialPolicySources()

      assert.include(workflowText, 'eval "$(beep ci change-profile')
      assert.include(workflowText, 'if [[ "$docs_only" == "true" ]]')
      assert.notInclude(heavyWorkflowText, "Determine lane execution")
      assert.notInclude(heavyWorkflowText, "steps.lane-gate")
      assert.include(workflowText, "- name: Skip lane")
      assert.notInclude(workflowText, "check|test-integration|coverage)")
      assert.notInclude(workflowText, "lint-policy|codegen)")
      assert.include(workflowText, "codegen)")
      const typosPins = (text: string) =>
        A.dedupe(O.getOrElse(Str.match(/typos-cli@[0-9.]+/gu)(text), () => A.empty<string>()))
      assert.deepStrictEqual(typosPins(workflowText), typosPins(heavyWorkflowText))
      assert.lengthOf(typosPins(heavyWorkflowText), 1)
      assert.notInclude(workflowText, "install_typos")
    })
  )

  it.effect(
    "orders the required heavy lanes first and skips heavy lanes at job level (ruleset parity ledger)",
    Effect.fnUntraced(function* () {
      const { workflow, heavyWorkflow, heavyWorkflowText } = yield* readCredentialPolicySources()
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const contexts = yield* fs
        .readFileString(path.join(repoRoot, "ledgers/branch-protection-contexts.json"))
        .pipe(Effect.flatMap(decodeBranchProtectionContexts))
      const heavyJobs = yield* decodeYamlRecord(yamlAt(heavyWorkflow, ["jobs"]))
      const checkJobs = yield* decodeYamlRecord(yamlAt(workflow, ["jobs"]))
      const jobText = (jobs: unknown, job: string, key: string): string => {
        const value = yamlAt(jobs, [job, key])
        return typeof value === "string" ? value : ""
      }
      const laneJobs = A.filter(R.keys(heavyJobs), (job) =>
        A.contains(HEAVY_LANE_IDS, yamlAt(heavyJobs, [job, "env", "BEEP_CI_LANE_ID"]))
      )
      assert.lengthOf(laneJobs, A.length(HEAVY_LANE_IDS))
      for (const job of laneJobs) {
        const lane = String(yamlAt(heavyJobs, [job, "env", "BEEP_CI_LANE_ID"]))
        const name = jobText(heavyJobs, job, "name")
        const guard = jobText(heavyJobs, job, "if")
        assert.notInclude(name, "${{", job)
        assert.strictEqual(name, yamlAt(heavyJobs, [job, "env", "BEEP_CI_LANE_NAME"]), job)
        assert.isUndefined(yamlAt(heavyJobs, [job, "strategy"]), job)
        assert.include(guard, `!contains(format(',{0},', inputs.lane_skips), ',${lane},')`, job)
        assert.include(
          guard,
          "(github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository)",
          job
        )
      }
      assert.deepStrictEqual(yamlAt(heavyJobs, ["verify", "needs"]), ["check", "doctest"])
      assertTrue(Str.startsWith("${{ !cancelled() && ")(jobText(heavyJobs, "verify", "if")))
      assert.isUndefined(yamlAt(heavyJobs, ["build", "needs"]))
      for (const job of ["check", "doctest"]) {
        assert.isUndefined(yamlAt(heavyJobs, [job, "needs"]), job)
      }
      assert.deepStrictEqual(yamlAt(heavyWorkflow, ["on", "workflow_call", "inputs", "lane_skips", "default"]), "")
      assert.notInclude(heavyWorkflowText, "beep ci change-profile")
      assert.notInclude(heavyWorkflowText, "should_run")
      const heavyContexts = A.filter(
        withChecksBehindGate(contexts.requiredStatusChecks, []),
        Str.startsWith("Heavy / ")
      )
      assert.isAbove(A.length(heavyContexts), 0)
      for (const context of heavyContexts) {
        const lane = Str.slice(Str.length("Heavy / "))(context)
        const heavyOwners = A.filter(R.keys(heavyJobs), (job) => jobText(heavyJobs, job, "name") === lane)
        const checkOwners = A.filter(R.keys(checkJobs), (job) => jobText(checkJobs, job, "name") === context)
        assert.lengthOf([...heavyOwners, ...checkOwners], 1, context)
      }
      assert.strictEqual(jobText(checkJobs, "heavy", "name"), "Heavy")
    })
  )

  it.effect(
    "gives same-repository pull requests and main schedule or dispatch runs read-only cache access while forks and other events stay local-only",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const secrets = {
        TURBO_TOKEN: "write-token",
        TURBO_READ_TOKEN: "read-token",
        EMAIL_RESEND_API_KEY: "resend-push-only",
        AUTH_SECRET: "auth-secret\nwith newline",
        UNRELATED_SECRET: "never exported"
      }
      const secretEnvironment = (values: Readonly<Record<string, string>>) =>
        R.mapKeys(values, (name) => `BEEP_CI_SECRET_${name}`)
      let scenario = 0
      type JobEnvInput = {
        readonly eventName: string
        readonly headRepository: string
        readonly turboRemoteCache: boolean
        readonly appSecrets: boolean
        readonly turboApi?: string
        readonly ref?: string
        readonly secrets?: Readonly<Record<string, string>>
      }
      const jobEnvironment = (input: JobEnvInput, outputPath: string): Readonly<Record<string, string>> => ({
        ...secretEnvironment(input.secrets ?? secrets),
        GITHUB_EVENT_NAME: input.eventName,
        GITHUB_REF: input.ref ?? "",
        GITHUB_REPOSITORY: "beep-effect/beep-effect",
        GITHUB_ENV: outputPath,
        BEEP_CI_HEAD_REPOSITORY: input.headRepository,
        BEEP_CI_TURBO_REMOTE_CACHE: input.turboRemoteCache ? "true" : "false",
        BEEP_CI_APP_SECRETS: input.appSecrets ? "true" : "false",
        BEEP_CI_TURBO_API: input.turboApi ?? "https://cache.example.test",
        BEEP_CI_TURBO_TEAM: "team_beep"
      })
      const assertNoSecretIn = (logged: string) => {
        assert.notInclude(logged, "write-token")
        assert.notInclude(logged, "read-token")
        assert.notInclude(logged, "resend-push-only")
      }
      const emptyOutput = Effect.fnUntraced(function* () {
        scenario += 1
        const outputPath = path.join(tempRoot, `job-env-${scenario}.txt`)
        yield* fs.writeFileString(outputPath, "")
        return outputPath
      })
      const jobEnvText = Effect.fnUntraced(function* (input: JobEnvInput) {
        const outputPath = yield* emptyOutput()
        const { exitCode, stdout, stderr } = yield* runCiInProcess(["job-env"], jobEnvironment(input, outputPath))
        assert.strictEqual(exitCode, 0, stderr)
        assertNoSecretIn(stdout)
        assertNoSecretIn(stderr)
        return yield* fs.readFileString(outputPath)
      })
      const spawnedJobEnvText = Effect.fnUntraced(function* (input: JobEnvInput) {
        const outputPath = yield* emptyOutput()
        const result = Bun.spawnSync(["bun", "run", "beep", "ci", "job-env"], {
          cwd: repoRoot,
          env: {
            ...R.map(process.env, (value, name) => (Str.startsWith("BEEP_CI_SECRET_")(name) ? "" : value)),
            ...jobEnvironment(input, outputPath)
          },
          stderr: "pipe",
          stdout: "pipe"
        })
        assert.strictEqual(result.exitCode, 0, result.stderr.toString())
        assertNoSecretIn(result.stdout.toString())
        return yield* fs.readFileString(outputPath)
      })
      const jobEnv = (input: Parameters<typeof jobEnvText>[0]) => jobEnvText(input).pipe(Effect.map(parseGithubEnv))
      const githubEnvText = (entries: ReadonlyArray<readonly [string, string]>): string =>
        A.join(
          A.map(entries, ([name, value]) => `${name}<<EFFECTED_EOF\n${value}\nEFFECTED_EOF\n`),
          ""
        )
      const blankAppSecrets = A.map(
        ["AUTH_SECRET", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "SECURITY_TRUSTED_ORIGINS", "LIVEBLOCKS_SECRET_KEY"],
        (name) => [name, ""] as const
      )
      const pinnedSecrets = {
        TURBO_TOKEN: "write-token",
        TURBO_READ_TOKEN: "read-token",
        EMAIL_RESEND_API_KEY: "resend-push-only"
      }
      const pinnedPush = yield* spawnedJobEnvText({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: true,
        ref: "refs/heads/main",
        secrets: pinnedSecrets
      })
      assert.strictEqual(
        pinnedPush,
        githubEnvText([
          ["TURBO_API", "https://cache.example.test"],
          ["TURBO_TOKEN", "write-token"],
          ["TURBO_TEAM", "team_beep"],
          ["TURBO_CACHE", "local:rw,remote:rw"],
          ["TURBO_LOG_ORDER", "stream"],
          ["BEEP_CI_TURBO_REMOTE_MODE", "read-write (trusted push)"],
          ["EMAIL_RESEND_API_KEY", "resend-push-only"],
          ...blankAppSecrets
        ])
      )
      const pinnedPullRequest = yield* jobEnvText({
        eventName: "pull_request",
        headRepository: "beep-effect/beep-effect",
        turboRemoteCache: true,
        appSecrets: true,
        ref: "refs/pull/1/merge",
        secrets: pinnedSecrets
      })
      assert.strictEqual(
        pinnedPullRequest,
        githubEnvText([
          ["TURBO_API", "https://cache.example.test"],
          ["TURBO_TOKEN", "read-token"],
          ["TURBO_TEAM", "team_beep"],
          ["TURBO_CACHE", "local:rw,remote:r"],
          ["TURBO_LOG_ORDER", "stream"],
          ["BEEP_CI_TURBO_REMOTE_MODE", "read-only (same-repository pull request)"],
          ["EMAIL_RESEND_API_KEY", ""],
          ...blankAppSecrets
        ])
      )

      for (const eventName of ["schedule", "workflow_dispatch"]) {
        const mainRun = yield* jobEnv({
          eventName,
          headRepository: "",
          turboRemoteCache: true,
          appSecrets: true,
          ref: "refs/heads/main"
        })
        assert.strictEqual(mainRun.TURBO_TOKEN, "read-token", eventName)
        assert.strictEqual(mainRun.TURBO_CACHE, "local:rw,remote:r", eventName)
        assert.strictEqual(mainRun.BEEP_CI_TURBO_REMOTE_MODE, "read-only (main schedule or dispatch)", eventName)
        assert.strictEqual(mainRun.EMAIL_RESEND_API_KEY, "", eventName)
        const branchRun = yield* jobEnv({
          eventName,
          headRepository: "",
          turboRemoteCache: true,
          appSecrets: false,
          ref: "refs/heads/feature"
        })
        assert.strictEqual(branchRun.TURBO_TOKEN, "", eventName)
        assert.strictEqual(branchRun.TURBO_API, "", eventName)
        assert.strictEqual(branchRun.TURBO_CACHE, "local:rw", eventName)
      }

      const push = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: true
      })
      assert.strictEqual(push.TURBO_TOKEN, "write-token")
      assert.strictEqual(push.TURBO_CACHE, "local:rw,remote:rw")
      assert.strictEqual(push.TURBO_API, "https://cache.example.test")
      assert.strictEqual(push.TURBO_TEAM, "team_beep")
      assert.strictEqual(push.TURBO_LOG_ORDER, "stream")
      assert.strictEqual(push.EMAIL_RESEND_API_KEY, "resend-push-only")
      assert.strictEqual(push.AUTH_SECRET, "auth-secret\nwith newline")
      assert.strictEqual(push.BETTER_AUTH_URL, "")
      assert.isUndefined(push.UNRELATED_SECRET)

      const sameRepositoryPullRequest = yield* jobEnv({
        eventName: "pull_request",
        headRepository: "beep-effect/beep-effect",
        turboRemoteCache: true,
        appSecrets: true
      })
      assert.strictEqual(sameRepositoryPullRequest.TURBO_TOKEN, "read-token")
      assert.strictEqual(sameRepositoryPullRequest.TURBO_CACHE, "local:rw,remote:r")
      assert.strictEqual(sameRepositoryPullRequest.TURBO_API, "https://cache.example.test")
      assert.strictEqual(sameRepositoryPullRequest.EMAIL_RESEND_API_KEY, "")
      assert.strictEqual(sameRepositoryPullRequest.AUTH_SECRET, "")

      const forkPullRequest = yield* jobEnv({
        eventName: "pull_request",
        headRepository: "someone-else/beep-effect",
        turboRemoteCache: true,
        appSecrets: true
      })
      assert.strictEqual(forkPullRequest.TURBO_TOKEN, "")
      assert.strictEqual(forkPullRequest.TURBO_API, "")
      assert.strictEqual(forkPullRequest.TURBO_TEAM, "")
      assert.strictEqual(forkPullRequest.TURBO_CACHE, "local:rw")
      assert.strictEqual(forkPullRequest.EMAIL_RESEND_API_KEY, "")

      const partialTuple = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: false,
        turboApi: ""
      })
      assert.strictEqual(partialTuple.TURBO_TOKEN, "")
      assert.strictEqual(partialTuple.TURBO_CACHE, "local:rw")
      assert.isUndefined(partialTuple.EMAIL_RESEND_API_KEY)

      const turboOnly = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: false
      })
      assert.strictEqual(turboOnly.TURBO_TOKEN, "write-token")
      assert.isUndefined(turboOnly.EMAIL_RESEND_API_KEY)

      const emptySecrets = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: true,
        secrets: {}
      })
      assert.strictEqual(emptySecrets.TURBO_CACHE, "local:rw")
      assert.strictEqual(emptySecrets.EMAIL_RESEND_API_KEY, "")
    })
  )

  it.effect(
    "keeps the setup action free of Actions cache steps and their inputs",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const actionText = yield* fs.readFileString(path.join(repoRoot, ".github/actions/setup-monorepo-ci/action.yml"))
      const checkText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"))
      const heavyText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"))
      const action = parseWorkflowYaml(actionText)
      const check = parseWorkflowYaml(checkText)
      const heavy = parseWorkflowYaml(heavyText)

      const retiredInputs = ["cache-turbo", "cache-write", "turbo-cache-key-suffix"]
      for (const input of retiredInputs) {
        assert.isUndefined(yamlAt(action, ["inputs", input]), input)
      }
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(action, ["runs", "steps"]))
      assertNone(A.findFirst(actionSteps, (step) => Str.startsWith("actions/cache")(step.uses ?? "")))
      assert.isBelow(
        stepIndexByName(actionSteps, "Install dependencies"),
        stepIndexByName(actionSteps, "Export job environment")
      )
      assert.isBelow(
        stepIndexByName(actionSteps, "Free runner disk"),
        stepIndexByName(actionSteps, "Install dependencies")
      )
      const readDirectory19 = yield* fs.readDirectory(path.join(repoRoot, ".github/workflows"))
      const workflowFiles = A.filter(readDirectory19, Str.endsWith(".yml"))
      for (const file of workflowFiles) {
        const text = yield* fs.readFileString(path.join(repoRoot, ".github/workflows", file))
        for (const input of retiredInputs) {
          assert.notInclude(text, `${input}:`, `${file} passes the retired ${input} input`)
        }
      }

      const checkJobs = yield* workflowJobs(check)
      const heavyJobs = yield* workflowJobs(heavy)
      assert.notInclude(checkText, "Free runner disk")
      assert.notInclude(heavyText, "Free runner disk")
      const lawOnlyLight = "${{ steps.lane-gate.outputs.docs_path == 'true' && 'false' || 'true' }}"
      assert.strictEqual(setupMonorepoInputs(checkJobs, "verify")["free-disk"], lawOnlyLight)
      assert.strictEqual(setupMonorepoInputs(checkJobs, "verify")["app-secrets"], lawOnlyLight)
      assert.strictEqual(setupMonorepoInputs(checkJobs, "lint-shard")["free-disk-min-gib"], "64")
      assert.strictEqual(setupMonorepoInputs(checkJobs, "test-unit-shard")["free-disk-min-gib"], "64")
      assert.strictEqual(setupMonorepoInputs(checkJobs, "fallow-advisory")["free-disk"], "true")
      assert.strictEqual(setupMonorepoInputs(heavyJobs, "verify")["free-disk"], "true")
    })
  )

  it.effect(
    "gives each heavy lane the remote cache its Turbo flag asks for and no in-VM skip",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const workflowText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"))
      const workflow = parseWorkflowYaml(workflowText)
      const jobs = yield* workflowJobs(workflow)
      const setup = setupMonorepoStep(jobs, "verify")
      assert.strictEqual(setup.with?.["turbo-remote-cache"], "${{ env.BEEP_CI_LANE_USES_TURBO }}")
      assert.notInclude(workflowText, "goals_only")
      assert.notInclude(workflowText, "- name: Skip lane")
    })
  )

  const turboBuildCacheAction = "./.github/actions/turbo-build-cache"
  const turboBuildCachePushToMain = "github.event_name == 'push' && github.ref == 'refs/heads/main'"
  const readRepoText = Effect.fnUntraced(function* (relative: string) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const repoRoot = yield* findRepoRoot()
    return yield* fs.readFileString(path.join(repoRoot, relative))
  })

  it.effect(
    "keeps the Turbo build-cache action restore-only on pull requests and out of Turbo hashing",
    Effect.fnUntraced(function* () {
      const actionText = yield* readRepoText(".github/actions/turbo-build-cache/action.yml")
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(parseWorkflowYaml(actionText), ["runs", "steps"]))

      const usesOf = (step: (typeof actionSteps)[number]) => step.uses ?? ""
      assert.deepStrictEqual(
        A.filter(actionSteps, (step) =>
          A.some(["actions/cache@", "actions/cache/save@"], (prefix) => Str.startsWith(prefix)(usesOf(step)))
        ),
        []
      )
      const restore = stepByName(actionSteps, "Restore main Turbo build cache")
      assert.strictEqual(restore.uses, "actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9")
      assert.strictEqual(restore.if, "inputs.operation == 'restore' && github.event_name == 'pull_request'")
      assert.deepStrictEqual(restore.with, {
        path: ".turbo/cache",
        key: "${{ steps.key.outputs.key }}",
        "restore-keys": "${{ steps.key.outputs.prefix }}"
      })
      const pruneName = "Prune Turbo cache to environment-free build artifacts"
      assert.strictEqual(
        stepByName(actionSteps, pruneName).if,
        `inputs.operation == 'prune' && ${turboBuildCachePushToMain}`
      )
      assert.include(
        stepRun(actionSteps, "Resolve Turbo build cache key"),
        'prefix="turbo-${RUNNER_OS}-build-outputs-main-"'
      )
      const pruneRun = stepRun(actionSteps, pruneName)
      assert.include(pruneRun, 'select(.task == "build" and .envMode == "strict")')
      for (const field of ["specified.env", "specified.passThroughEnv", "configured", "inferred", "passthrough"]) {
        assert.include(pruneRun, `.environmentVariables.${field} // []`)
      }

      assert.notInclude(actionText, "GITHUB_ENV")
      assert.notInclude(actionText, "turbo.json")
      assert.notMatch(actionText, /\bTURBO_[A-Z_]+/u)
    })
  )

  it.effect(
    "prunes the Turbo build snapshot to the three exact file names of each kept hash",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const tempRoot = yield* fs.makeTempDirectoryScoped()
      const actionText = yield* readRepoText(".github/actions/turbo-build-cache/action.yml")
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(parseWorkflowYaml(actionText), ["runs", "steps"]))
      const run = stepRun(actionSteps, "Prune Turbo cache to environment-free build artifacts")
      const noEnv = '"configured":[],"inferred":[],"passthrough":[]'
      const summaryJson = A.join(
        [
          '{"tasks":[',
          `{"task":"build","envMode":"strict","hash":"aaaa1111","environmentVariables":{"specified":{"env":[],"passThroughEnv":[]},${noEnv}}},`,
          `{"task":"build","envMode":"strict","hash":"bbbb2222","environmentVariables":{"specified":{"env":["APP_SECRET"],"passThroughEnv":[]},${noEnv}}}`,
          "]}"
        ],
        ""
      )
      yield* fs.makeDirectory(path.join(tempRoot, ".turbo", "runs"), { recursive: true })
      yield* fs.makeDirectory(path.join(tempRoot, ".turbo", "cache"), { recursive: true })
      yield* fs.writeFileString(path.join(tempRoot, ".turbo", "runs", "summary.json"), summaryJson)
      const cacheFiles = [
        "aaaa1111.tar.zst",
        "aaaa1111-meta.json",
        "aaaa1111-manifest.json",
        "aaaa1111-manifest.json.tmp",
        "aaaa1111.tar.zst.tmp",
        "aaaa1111.unknown",
        "bbbb2222.tar.zst",
        "cccc3333-meta.json"
      ]
      yield* Effect.forEach(
        cacheFiles,
        (name) => fs.writeFileString(path.join(tempRoot, ".turbo", "cache", name), name),
        {
          concurrency: 1,
          discard: true
        }
      )
      const outputFile = path.join(tempRoot, "github-output")
      const result = Bun.spawnSync(["bash", "-c", run], {
        cwd: tempRoot,
        env: { ...process.env, GITHUB_OUTPUT: outputFile, MAX_SNAPSHOT_MIB: "64" },
        stderr: "pipe",
        stdout: "pipe"
      })
      assert.strictEqual(result.exitCode, 0, result.stderr.toString())
      const kept = yield* fs.readDirectory(path.join(tempRoot, ".turbo", "cache"))
      assert.deepStrictEqual(A.sort(kept, Order.String), [
        "aaaa1111-manifest.json",
        "aaaa1111-meta.json",
        "aaaa1111.tar.zst"
      ])
      const output = yield* fs.readFileString(outputFile)
      assert.include(output, "ready=true")
      assert.include(result.stdout.toString(), "3 files kept, 5 removed")
    })
  )

  it.effect(
    "restores the Turbo build snapshot in Heavy Check and Build and saves it only from a main push of Check",
    Effect.fnUntraced(function* () {
      const heavyText = yield* readRepoText(".github/workflows/heavy.yml")
      const heavyJobs = yield* workflowJobs(parseWorkflowYaml(heavyText))
      const heavySteps = jobSteps(heavyJobs, "check")
      const heavyRestore = stepByName(heavySteps, "Restore main Turbo build cache")
      assert.strictEqual(heavyRestore.uses, turboBuildCacheAction)
      assert.deepStrictEqual(heavyRestore.with, { operation: "restore" })
      assert.strictEqual(
        heavyRestore.if,
        "(env.BEEP_CI_LANE_ID == 'check' || env.BEEP_CI_LANE_ID == 'build') && github.event_name == 'pull_request' && hashFiles('.github/actions/turbo-build-cache/action.yml') != ''"
      )
      const heavyPrune = stepByName(heavySteps, "Prune main Turbo build cache")
      assert.strictEqual(heavyPrune.uses, turboBuildCacheAction)
      assert.deepStrictEqual(heavyPrune.with, { operation: "prune" })
      assert.strictEqual(heavyPrune.if, `env.BEEP_CI_LANE_ID == 'check' && ${turboBuildCachePushToMain}`)
      const heavySave = stepByName(heavySteps, "Save main Turbo build cache")
      assert.strictEqual(heavySave.uses, "actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9")
      assert.strictEqual(
        heavySave.if,
        `env.BEEP_CI_LANE_ID == 'check' && ${turboBuildCachePushToMain} && steps.turbo-build-cache.outputs.ready == 'true'`
      )
      assert.deepStrictEqual(heavySave.with, {
        path: ".turbo/cache",
        key: "${{ steps.turbo-build-cache.outputs.key }}"
      })
      const order = A.map(
        [
          "Setup monorepo CI",
          "Restore main Turbo build cache",
          "Run verification lane",
          "Prune main Turbo build cache",
          "Save main Turbo build cache"
        ],
        (name) => stepIndexByName(heavySteps, name)
      )
      assert.deepStrictEqual(order, A.sort(order, Order.Number))
    })
  )

  it.effect(
    "restores the Turbo build snapshot in check.yml only on pull requests and never saves it there",
    Effect.fnUntraced(function* () {
      const checkText = yield* readRepoText(".github/workflows/check.yml")
      const checkJobs = yield* workflowJobs(parseWorkflowYaml(checkText))
      const stepsOf = (job: (typeof checkJobs)[string]) => job.steps ?? []
      const consumerSteps = A.flatMap(R.toEntries(checkJobs), ([jobId, job]) =>
        A.map(
          A.filter(stepsOf(job), (step) => step.uses === turboBuildCacheAction),
          (step) => ({
            jobId,
            operation: step.with?.operation,
            onPullRequest: Str.includes("github.event_name == 'pull_request'")(step.if ?? "")
          })
        )
      )
      assert.deepStrictEqual(consumerSteps, [
        { jobId: "test-integration-shard", operation: "restore", onPullRequest: true }
      ])
      assert.include(
        stepByName(jobSteps(checkJobs, "test-integration-shard"), "Restore main Turbo build cache").if,
        "matrix.partition == 'int-rest'"
      )
    })
  )

  it.effect(
    "runs full Doctest through the CLI without a workflow mode gate",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const workflowText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"))
      assert.notInclude(workflowText, "doctest_mode")
      assert.notInclude(workflowText, "vitest.docs")
      assert.include(workflowText, "run_lane ci lane doctest\n")
      assert.notInclude(workflowText, "run_lane ci lane doctest --mode")
    })
  )

  it.effect(
    "retires the root Doctest script and keeps the plugin dependency",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const packageJson = yield* fs.readFileString(path.join(repoRoot, "package.json"))

      assert.notInclude(packageJson, '"doctest":')
      assert.include(packageJson, '"@effect/doctest": "catalog:"')
      const exists21 = yield* fs.exists(path.join(repoRoot, "vitest.docs.ts"))
      assert.isFalse(exists21)
    })
  )

  it.effect(
    "checks out again on a new connection when Git gives up on a stalled one",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* findRepoRoot()
      for (const file of CHECKOUT_RETRY_WORKFLOWS) {
        const source = yield* fs.readFileString(path.join(root, ".github/workflows", file))
        const workflow = parseWorkflowYaml(source)
        const jobs = yield* workflowJobs(workflow)
        const checkouts = A.flatMap(R.toEntries(jobs), ([job, { steps = [] }]) => {
          const positions = A.filter(A.range(0, A.length(steps)), (at) =>
            Str.startsWith("actions/checkout@")(steps[at]?.uses ?? "")
          )
          return A.isReadonlyArrayNonEmpty(positions) ? [{ job, positions }] : []
        })
        expect(checkouts, file).not.toStrictEqual([])
        for (const { job, positions } of checkouts) {
          const at = positions[0]
          const first = yamlAt(workflow, ["jobs", job, "steps", at])
          expect(positions, `${file} ${job}`).toStrictEqual([at, at + 1])
          expect(
            yamlAt(workflow, ["jobs", job, "steps", at - 1, "run"]) === "sudo -n sysctl -w net.ipv4.tcp_syn_retries=3",
            `${file} ${job}`
          ).toBe(A.contains(CONNECT_LIMIT_WORKFLOWS, file))
          expect(first, `${file} ${job}`).toMatchObject({
            id: "checkout",
            "continue-on-error": true,
            env: { GIT_HTTP_LOW_SPEED_LIMIT: "1000000", GIT_HTTP_LOW_SPEED_TIME: "20" }
          })
          expect(yamlAt(workflow, ["jobs", job, "steps", at + 1]), `${file} ${job}`).toStrictEqual({
            name: "Checkout repository again",
            if: expect.stringContaining("steps.checkout.outcome == 'failure'"),
            uses: yamlAt(first, ["uses"]),
            with: { "fetch-depth": 0, filter: "blob:none", "persist-credentials": false }
          })
        }
      }
    })
  )

  it.effect(
    "maps every hosted job to a descriptor or explicit orchestration exemption",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = NodeURL.fileURLToPath(new URL("../../../../..", import.meta.url))
      const exemptions = [
        "check.yml:Change Profile",
        "job-context-contract.yml:Active Static Context",
        "job-context-contract.yml:Skipped Static Context",
        "job-context-contract-pr.yml:Context Contract Probe",
        "job-context-contract-pr.yml:All Skipped Context Contract Probe",
        "beep-ci-binary.yml:Publish Beep CI Binary",
        "check.yml:Heavy",
        "check.yml:Gate",
        "check.yml:Test Plan",
        "check.yml:Lint (${{ matrix.partition }})",
        "check.yml:Test Unit (${{ matrix.partition }})",
        "check.yml:Test Integration (${{ matrix.partition }})",
        "check.yml:Property Laws (${{ matrix.partition }})",
        "shard-overflow.yml:Overflow",
        "shard-overflow-usage.yml:Count shared runner demand",
        "deploy-beep-effect-web.yml:Deploy beep-effect-web (prod)",
        "deploy-cost-controls.yml:Deploy cost controls (prod)",
        "deploy-oip-web-infra.yml:Deploy oip-web infrastructure (staging, prod)",
        "deploy-turbo-cache.yml:Deploy turbo cache (prod)",
        "deploy-infra-github.yml:Deploy infra-github (prod)",
        "deploy-ci-runners.yml:Deploy CI runners (prod)",
        "ci-job-budget.yml:CI Job Budget",
        "fleet-lane-probe.yml:Lane Probe (${{ inputs.lane }})",
        "fleet-missed-event-check.yml:Fleet Missed-Event Check",
        "fleet-missed-event-check.yml:Fleet Missed-Event First Read",
        "fleet-missed-event-check.yml:Fleet Missed-Event Gap",
        "fleet-missed-event-check.yml:Fleet Missed-Event Guard",
        "heavy.yml:Heavy / Lane Results",
        "heavy.yml:Heavy / Lint Policy",
        "hub-pipe-security.yml:Collect Windows pipe scripts",
        "hub-pipe-security.yml:Windows pipe owner authentication",
        "property-laws-nightly.yml:Property Laws Sweep (${{ matrix.slice }})",
        "property-laws-nightly.yml:Property Laws Sweep",
        "property-laws-nightly.yml:Nightly Model Verification",
        "property-laws-nightly.yml:Record Nightly Model Violation",
        "review-lock-repair.yml:Reproduce Review lock violation",
        "review-lock-repair.yml:Replay Review lock candidate",
        "review-lock-repair.yml:Verify Review lock reports",
        "rerun-runner-loss.yml:Rerun Runner Loss",
        "queue-owner-hold.yml:Withdraw held pull request",
        "vercel-deploy.yml:Plan Vercel deploys",
        "vercel-deploy.yml:Deploy ${{ matrix.project }} (${{ matrix.target }})"
      ]
      const readDirectory22 = yield* fs.readDirectory(`${root}/.github/workflows`)
      const files = A.filter(readDirectory22, Str.endsWith(".yml"))
      let observedContexts: ReadonlyArray<string> = []
      for (const file of files) {
        const workflow = Str.replace(/\.yml$/, "")(file)
        const text = yield* fs.readFileString(`${root}/.github/workflows/${file}`)
        const workflowPolicyDiagnostics23 = yield* workflowPolicyDiagnostics(file, text)
        expect(workflowPolicyDiagnostics23).toEqual([])
        const contexts = yield* workflowJobContexts(file, text)
        observedContexts = A.appendAll(
          observedContexts,
          A.map(contexts, (context) => `${file}:${context}`)
        )
        const declared = A.map(
          A.filter(CI_LANE_DESCRIPTORS, (row) => row.workflow === workflow),
          (row) => row.contextName
        )
        expect(
          A.filter(
            contexts,
            (context) => !A.contains(declared, context) && !A.contains(exemptions, `${file}:${context}`)
          )
        ).toEqual([])
        expect(A.filter(declared, (context) => !A.contains(contexts, context))).toEqual([])
      }
      expect(A.filter(exemptions, (exemption) => !A.contains(observedContexts, exemption))).toEqual([])
    })
  )

  it.effect("limits withdrawal to same-repository pull requests and verifies removal without checkout", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const text = yield* fs.readFileString(`${root}/.github/workflows/queue-owner-hold.yml`)
      const workflow = parseWorkflowYaml(text)
      expect(yamlAt(workflow, ["on"])).toEqual({
        pull_request: { branches: ["main", "queue-lab"], types: ["labeled", "enqueued"] }
      })
      expect(yamlAt(workflow, ["permissions"])).toEqual({})
      expect(yamlAt(workflow, ["jobs", "withdraw", "permissions"])).toEqual({
        contents: "write",
        "pull-requests": "write"
      })
      expect(yamlAt(workflow, ["jobs", "withdraw", "if"])).toBe(
        "github.event.pull_request.head.repo.full_name == github.repository && (github.event.action == 'enqueued' || github.event.label.name == 'owner-merge-hold')"
      )
      const jobs = yield* workflowJobs(workflow)
      const steps = jobSteps(jobs, "withdraw")
      expect(text).not.toContain("actions/checkout")
      expect(steps).toHaveLength(1)
      expect(steps[0]?.uses).toMatch(/^actions\/github-script@[a-f0-9]{40}$/)
      const script = yield* S.decodeUnknownEffect(S.String)(
        yamlAt(workflow, ["jobs", "withdraw", "steps", 0, "with", "script"])
      )
      expect(script).not.toContain("${{")
      const result = Bun.spawnSync(
        [
          "node",
          "--input-type=module",
          "-e",
          `
        import assert from "node:assert/strict"
        const context = { repo: { owner: "org", repo: "repo" }, payload: { pull_request: { number: 42, base: { ref: "main" } } } }
        const withdraw = async (github, core) => { ${script} }
        const exercise = async (held, queued, baseRefName, stuck = false, eventBase = baseRefName, secondPage) => {
          context.payload.pull_request.base.ref = eventBase
          const paged = secondPage !== undefined
          let readSecondPage = false
          let mutations = 0
          const github = {
            async graphql(document, variables) {
              if (document.includes("dequeuePullRequest")) {
                assert.deepEqual(variables, { id: "PR_42" })
                mutations++
                queued = stuck
                return {}
              }
              assert.ok(document.includes("labels(first: 100, after: $after)"))
              assert.ok(document.includes("mergeQueueEntry { id }"))
              const after = variables.after
              assert.ok(after === null || (paged && after === "more"))
              assert.deepEqual(variables, { owner: "org", repo: "repo", number: 42, after })
              const hasNextPage = paged && after === null
              if (after === "more") {
                readSecondPage = true
                baseRefName = secondPage.baseRefName ?? baseRefName
                queued = secondPage.queued ?? queued
              }
              const labels = {
                nodes: held && !hasNextPage ? [{ name: "Owner-Merge-Hold" }] : [{ name: "other" }],
                pageInfo: { hasNextPage, endCursor: hasNextPage ? "more" : null }
              }
              return { repository: { pullRequest: { id: "PR_42", baseRefName, labels, mergeQueueEntry: queued ? { id: "MQE_1" } : null } } }
            }
          }
          const receipts = []
          await withdraw(github, { info: line => receipts.push(line) })
          assert.equal(readSecondPage, paged)
          assert.deepEqual(receipts, mutations === 1 ? ["Verified withdrawal of #42 from " + baseRefName + " (entry MQE_1)"] : [])
          return mutations
        }
        assert.equal(await exercise(true, true, "main"), 1)
        assert.equal(await exercise(true, true, "main", false, "main", {}), 1)
        assert.equal(await exercise(false, true, "main", false, "main", {}), 0)
        assert.equal(await exercise(true, true, "main", false, "main", { baseRefName: "queue-lab" }), 0)
        assert.equal(await exercise(true, true, "main", false, "main", { queued: false }), 0)
        assert.equal(await exercise(false, true, "main"), 0)
        assert.equal(await exercise(true, false, "main"), 0)
        assert.equal(await exercise(true, true, "release"), 0)
        assert.equal(await exercise(true, true, "queue-lab"), 1)
        assert.equal(await exercise(false, true, "queue-lab"), 0)
        assert.equal(await exercise(true, false, "queue-lab"), 0)
        assert.equal(await exercise(true, true, "queue-lab-copy"), 0)
        assert.equal(await exercise(true, true, "main", false, "queue-lab"), 0)
        assert.equal(await exercise(true, true, "queue-lab", false, "main"), 0)
        await assert.rejects(exercise(true, true, "queue-lab", true), /remains queued/)
        await assert.rejects(exercise(true, true, "main", true), /remains queued/)
      `
        ],
        { stderr: "pipe", stdout: "pipe" }
      )
      expect(result.exitCode, result.stderr.toString()).toBe(0)
    })
  )

  it.effect("isolates nightly finding publication from the read-only model checkout", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const text = yield* fs.readFileString(`${root}/.github/workflows/property-laws-nightly.yml`)
      const workflow = parseWorkflowYaml(text)
      const jobs = yield* workflowJobs(workflow)
      const publisher = "record-model-violation"
      expect(yamlAt(workflow, ["jobs", "nightly-models", "permissions"])).toEqual({ contents: "read" })
      expect(yamlAt(workflow, ["jobs", publisher, "permissions"])).toEqual({ issues: "write" })
      expect(yamlAt(workflow, ["jobs", publisher, "needs"])).toBe("nightly-models")
      expect(yamlAt(workflow, ["jobs", publisher, "if"])).toBe(
        "always() && github.ref == 'refs/heads/main' && needs.nightly-models.result == 'failure' && needs.nightly-models.outputs.violation != ''"
      )
      const steps = jobSteps(jobs, publisher)
      expect(steps).toHaveLength(1)
      expect(steps[0]?.uses).toMatch(/^actions\/github-script@[a-f0-9]{40}$/)
      expect(yamlAt(workflow, ["jobs", publisher, "steps", 0, "with", "script"])).not.toContain("${{")
    })
  )

  it.effect("opens the pin-bump pull request from release state on the default branch only", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`)
      const workflow = parseWorkflowYaml(workflowText)
      expect(yamlAt(workflow, ["permissions"])).toEqual({ contents: "read" })
      expect(yamlAt(workflow, ["jobs", "publish", "permissions"])).toEqual({
        contents: "write",
        "pull-requests": "read"
      })
      expect(yamlAt(workflow, ["concurrency"])).toEqual({
        group: "beep-ci-binary-${{ github.ref }}",
        "cancel-in-progress": false
      })
      expect(yamlAt(workflow, ["on", "push", "branches"])).toEqual(["main"])
      const jobs = yield* workflowJobs(workflow)
      const steps = jobSteps(jobs, "publish")
      expect(steps[0]?.name).toBe("Require the default branch")
      const stepId = (name: string) =>
        yamlAt(workflow, ["jobs", "publish", "steps", stepIndexByName(steps, name), "id"])
      const publish = stepIndexByName(steps, "Publish the release asset")
      expect(stepByName(steps, "Publish the release asset").if).toBe(
        "steps.closure.outputs.changed == 'true' && steps.bytes.outputs.same != 'true'"
      )
      const pinSteps = [
        "Rewrite the pin to the newest release",
        "Check the pin-bump App credential",
        "Create pin-bump App token",
        "Supersede or report on the pin-bump pull request",
        "Push main merged into the pin-bump branch",
        "Open or update the pin-bump pull request"
      ]
      expect(A.map(A.drop(steps, publish + 1), (step) => step.name)).toEqual(pinSteps)
      expect(stepId("Rewrite the pin to the newest release")).toBe("pin")
      const pinStep = stepByName(steps, "Rewrite the pin to the newest release")
      expect(pinStep.if).toBe(
        "!inputs.verify_reproducible && github.ref == format('refs/heads/{0}', github.event.repository.default_branch)"
      )
      const pinStepText = yield* encodeJobsFixture(pinStep)
      for (const fragment of ["steps.publish", "steps.closure", "steps.bytes"]) {
        expect(pinStepText).not.toContain(fragment)
      }
      for (const name of ["Check the pin-bump App credential", "Create pin-bump App token"]) {
        expect(stepByName(steps, name).if).toBe(
          "steps.pin.outputs.bump == 'true' || steps.pin.outputs.push == 'true' || steps.pin.outputs.supersede == 'true' || steps.pin.outputs.report == 'true' || steps.pin.outputs.relabel == 'true'"
        )
      }
      expect(stepByName(steps, "Supersede or report on the pin-bump pull request").if).toBe(
        "steps.pin.outputs.supersede == 'true' || steps.pin.outputs.report == 'true' || steps.pin.outputs.relabel == 'true'"
      )
      expect(stepByName(steps, "Push main merged into the pin-bump branch").if).toBe("steps.pin.outputs.push == 'true'")
      expect(stepId("Supersede or report on the pin-bump pull request")).toBe("settle")
      expect(stepByName(steps, "Open or update the pin-bump pull request").if).toBe(
        "steps.pin.outputs.bump == 'true' && steps.settle.outputs.merged != 'true'"
      )
      const rewrite = stepRun(steps, "Rewrite the pin to the newest release")
      expect(rewrite).toContain(`--jq '[.[] | select(.tagName | startswith("beep-ci-"))]' > "$releases"`)
      expect(rewrite).toContain(`jq -r 'sort_by(.createdAt) | last | .tagName // ""' "$releases"`)
      expect(stepRun(steps, "Compare the closure digest with the latest release")).toContain(
        `--jq '[.[] | select(.tagName | startswith("beep-ci-"))] | sort_by(.createdAt) | last | .tagName // ""'`
      )
      expect(rewrite).toContain('bun run beep ci binary-pin --tag "$tag" --sha256 "$sha256" --write')
      expect(rewrite).toContain("git diff --quiet -- .github/actions/fetch-beep-ci/action.yml")
      expect(rewrite).toContain('echo "changed=$changed"')
      expect(rewrite).toContain('gh api "repos/${GH_REPO}/contents/.github/actions/fetch-beep-ci/action.yml?ref=$1"')
      for (const fragment of [
        'grep -Eq "^[[:space:]]*BEEP_CI_RELEASE_TAG:[[:space:]]*${tag}[[:space:]]*$" <<<"$1"',
        'grep -Eq "^[[:space:]]*BEEP_CI_SHA256:[[:space:]]*${sha256}[[:space:]]*$" <<<"$1"',
        'read_pin "$DEFAULT_BRANCH" "the live ${DEFAULT_BRANCH} pin read" require',
        'if pins_release "$pin_text"; then changed=false; fi',
        'pulls="$(gh pr list --head "$PIN_BRANCH" --base "$DEFAULT_BRANCH" --state all --limit 1000',
        "--json number,state,title,labels,isCrossRepository,baseRefName)",
        '|| lookup_failed "the pin-bump pull request lookup"',
        "own='.[] | select(.isCrossRepository == false and .baseRefName == $base and .title == $title)'",
        'elif [[ "$3" == "allow-missing" ]] && grep -q "HTTP 404" "$read_error"; then',
        'read_pin "$PIN_BRANCH" "the pin-bump branch read" allow-missing',
        'bun run beep ci binary-pin-sync --cwd "$worktree" --base "$GITHUB_SHA"',
        '--tag "$tag" --sha256 "$sha256" --releases "$releases" --output "$sync_output"',
        'echo "push=$push"',
        'echo "supersede=$supersede"',
        'echo "report=$report"',
        `declined='select(.state == "CLOSED" and (any(.labels[]; .name == "superseded") | not))'`,
        'echo "parked=$parked"'
      ]) {
        expect(rewrite).toContain(fragment)
      }
      expect(rewrite).toContain('echo "bump=$bump"')
      expect(rewrite).not.toMatch(/\bsed\b/u)
      expect(stepEnvironment(pinStep)).toEqual({
        GH_TOKEN: "${{ github.token }}",
        GH_REPO: "${{ github.repository }}",
        PIN_BRANCH: "ci/beep-ci-pin-bump",
        DEFAULT_BRANCH: "${{ github.event.repository.default_branch }}"
      })
      expect(stepEnvironment(stepByName(steps, "Check the pin-bump App credential"))).toEqual({
        APP_CLIENT_ID: "${{ vars.KNOWLEDGE_MINT_APP_CLIENT_ID }}"
      })
      expect(stepByName(steps, "Create pin-bump App token").uses).toBe(
        "actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e"
      )
      expect(stepInputs(stepByName(steps, "Create pin-bump App token"))).toEqual({
        "client-id": "${{ vars.KNOWLEDGE_MINT_APP_CLIENT_ID }}",
        "private-key": "${{ secrets.KNOWLEDGE_MINT_APP_PRIVATE_KEY }}",
        "permission-contents": "write",
        "permission-pull-requests": "write",
        "permission-issues": "write"
      })
      const open = stepByName(steps, "Open or update the pin-bump pull request")
      expect(open.uses).toBe("peter-evans/create-pull-request@197560e40247a4a511e4a792e6dbcfbcabd37b03")
      const inputs = stepInputs(open)
      expect(inputs.branch).toBe("ci/beep-ci-pin-bump")
      expect(inputs.token).toBe("${{ steps.app-token.outputs.token }}")
      expect(inputs["add-paths"]).toBe(".github/actions/fetch-beep-ci/action.yml")
      expect(inputs.title).toBe("ci: bump the beep CI binary pin to ${{ steps.pin.outputs.tag }}")
      expect(inputs["commit-message"]).toBe(inputs.title)
      expect(inputs).not.toHaveProperty("auto-merge")
      for (const fragment of [
        "${{ steps.pin.outputs.tag }}",
        "${{ steps.pin.outputs.digest }}",
        "${{ steps.pin.outputs.sha256 }}",
        "${{ steps.pin.outputs.target }}",
        "${{ github.sha }}",
        "never auto-merged"
      ]) {
        expect(inputs.body).toEqual(expect.stringContaining(fragment))
      }
      const tokenReaders = yield* stepsReferencing(jobs, "steps.app-token.outputs.token")
      const secretReaders = yield* stepsReferencing(jobs, "secrets.")
      expect(tokenReaders).toEqual([
        "publish/Supersede or report on the pin-bump pull request",
        "publish/Push main merged into the pin-bump branch",
        "publish/Open or update the pin-bump pull request"
      ])
      const push = stepRun(steps, "Push main merged into the pin-bump branch")
      expect(push).toContain(
        '"https://x-access-token:${PUSH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/${PIN_BRANCH}"'
      )
      expect(push).toMatch(/HEAD:refs\/heads\/\$\{PIN_BRANCH\}"[\s\S]*pushed main merged into/u)
      expect(rewrite).not.toContain("pushed without force")
      const settle = stepRun(steps, "Supersede or report on the pin-bump pull request")
      for (const fragment of [
        'if [[ ! "$BRANCH_HEAD" =~ ^[0-9a-f]{40}$ ]]; then',
        'if [[ "$live" != "$BRANCH_HEAD" ]]; then',
        "-f 'labels[]=superseded'",
        'gh api -X DELETE "repos/${GH_REPO}/issues/${PULL}/labels/superseded"',
        'marker="<!-- beep-ci-pin-sync blocked ${BRANCH_HEAD} -->"',
        "-f 'labels[]=ready-for-heavy'"
      ]) {
        expect(settle).toContain(fragment)
      }
      expect(settle).toMatch(/labels\[\]=superseded[\s\S]*--force-with-lease=/u)
      const scripts = A.flatMap(R.values(jobs), (job) =>
        A.getSomes(A.map(job.steps ?? [], (step) => O.fromUndefinedOr(step.run)))
      )
      expect(A.flatMap(scripts, pinPushViolations)).toStrictEqual([])
      expect(A.sort(A.flatMap(scripts, gitPushCommands), Str.Order)).toStrictEqual(
        A.sort(ALLOWED_PIN_PUSHES, Str.Order)
      )
      expect(gitPushCommands(push)).toStrictEqual([ALLOWED_PIN_PUSHES[0]])
      expect(gitPushCommands(settle)).toStrictEqual([ALLOWED_PIN_PUSHES[1]])
      for (const [text, violates] of [
        [
          `git -C "$WORKTREE" -c core.hooksPath=/dev/null push \\\n  "https://x-access-token:\${PUSH_TOKEN}@github.com/\${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/\${PIN_BRANCH}"`,
          false
        ],
        [
          `if ! git -c core.hooksPath=/dev/null push --force-with-lease="refs/heads/\${PIN_BRANCH}:\${BRANCH_HEAD}" \\\n  "https://x-access-token:\${GH_TOKEN}@github.com/\${GH_REPO}.git" ":refs/heads/\${PIN_BRANCH}"; then`,
          false
        ],
        ['git push "$url" "$spec"', true],
        ["git push origin '+HEAD:refs/heads/x'", true],
        ["git push -qf origin HEAD", true],
        ["git push --force origin HEAD", true],
        ["git push --mirror origin", true],
        ['git push --force-with-lease "$url" HEAD:refs/heads/x', true],
        ['git push "$url" ":refs/heads/${PIN_BRANCH}"', true],
        [`${ALLOWED_PIN_PUSHES[1]}\ngit push "$url" ":refs/heads/\${PIN_BRANCH}"`, true],
        ['gh api -X PATCH "repos/o/r/git/refs/heads/x" -F force=true -f sha="$sha"', true],
        ['gh api --method DELETE "repos/o/r/git/ref/heads/x"', true],
        ['gh api "repos/${GH_REPO}/git/ref/heads/${PIN_BRANCH}" --jq .object.sha', false]
      ] as const) {
        expect(A.isReadonlyArrayNonEmpty(pinPushViolations(text))).toBe(violates)
      }
      expect(secretReaders).toEqual(["publish/Create pin-bump App token"])
    })
  )

  const oldTag = "beep-ci-a56516d6d309"
  const oldSha = A.join(A.replicate("1", 64), "")
  const newTag = "beep-ci-0123456789ab"
  const newSha = A.join(A.replicate("2", 64), "")
  const pinText = (tag: string, sha: string) =>
    A.join(
      ["runs:", "  steps:", "    - env:", `        BEEP_CI_RELEASE_TAG: ${tag}`, `        BEEP_CI_SHA256: ${sha}`, ""],
      "\n"
    )
  const pull = (state: string, tag: string, labels: ReadonlyArray<string>, fork = false) =>
    `{"number":7,"state":"${state}","isCrossRepository":${fork},"baseRefName":"main","title":"ci: bump the beep CI binary pin to ${tag}","labels":[${A.join(
      A.map(labels, (name) => `{"name":"${name}"}`),
      ","
    )}]}`
  const pulls = (...entries: ReadonlyArray<string>) => `[${A.join(entries, ",")}]`
  const mainOld = pinText(oldTag, oldSha)
  const branchNew = O.some(pinText(newTag, newSha))
  const bumps = {
    changed: "true",
    bump: "true",
    parked: "false",
    push: "false",
    supersede: "false",
    report: "false",
    relabel: "false"
  }
  const idle = {
    changed: "true",
    bump: "false",
    parked: "false",
    push: "false",
    supersede: "false",
    report: "false",
    relabel: "false"
  }
  const pushes = {
    changed: "true",
    bump: "false",
    parked: "false",
    push: "true",
    supersede: "false",
    report: "false",
    relabel: "false"
  }
  const newerBranch = O.some(pinText("beep-ci-fedcba987654", newSha))
  const newerPull = pulls(pull("OPEN", "beep-ci-fedcba987654", ["ready-for-heavy"]))
  const pinStepRunner = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* findRepoRoot()
    const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`)
    const jobs = yield* workflowJobs(parseWorkflowYaml(workflowText))
    const script = stepRun(jobSteps(jobs, "publish"), "Rewrite the pin to the newest release")
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const runBash = Effect.fnUntraced(function* (cwd: string, text: string, env: Readonly<Record<string, string>>) {
      const child = yield* spawner.spawn(
        ChildProcess.make("/usr/bin/bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", text], {
          cwd,
          env,
          extendEnv: true,
          stdout: "pipe",
          stderr: "pipe"
        })
      )
      const [status, stderr] = yield* Effect.all(
        [child.exitCode, child.stderr.pipe(Stream.decodeText(), Stream.mkString)],
        { concurrency: "unbounded" }
      )
      return { status: Number(status), stderr }
    })
    return Effect.fnUntraced(function* (
      mainPin: string,
      branchPin: O.Option<string>,
      pulls: string,
      options: {
        readonly newest?: { readonly tag: string; readonly sha: string }
        readonly failing?: "none" | "pulls" | "branch" | "main" | "tie"
        readonly liveMain?: string
        readonly sync?: "stale" | "current" | "merged" | "supersede" | "blocked"
        readonly syncTag?: string
        readonly syncReason?: string
        readonly releases?: string
        readonly branchExists?: boolean
        readonly pinOnly?: "true" | "false"
      } = {}
    ) {
      const settings = {
        newest: { tag: newTag, sha: newSha },
        failing: "none",
        liveMain: mainPin,
        sync: "stale",
        syncTag: newTag,
        syncReason: "",
        releases: "",
        branchExists: O.isSome(branchPin),
        pinOnly: "true",
        ...options
      }
      const { newest, failing } = settings
      const directory = yield* fs.makeTempDirectoryScoped()
      const work = yield* fs.realPath(directory)
      const repo = `${work}/repo`
      const stubs = `${work}/bin`
      yield* fs.makeDirectory(`${repo}/.github/actions/fetch-beep-ci`, { recursive: true })
      yield* fs.makeDirectory(stubs, { recursive: true })
      yield* fs.writeFileString(`${repo}/.github/actions/fetch-beep-ci/action.yml`, mainPin)
      if (O.isSome(branchPin)) yield* fs.writeFileString(`${work}/branch-action.yml`, branchPin.value)
      yield* fs.writeFileString(`${work}/main-action.yml`, settings.liveMain)
      yield* fs.writeFileString(
        `${stubs}/gh`,
        A.join(
          [
            "#!/usr/bin/env bash",
            'case "$1 $2" in',
            `  "release list") if [ -n "$RELEASES_JSON" ]; then printf '%s\\n' "$RELEASES_JSON"; else printf '[{"tagName":"%s","createdAt":"2026-11-18T00:00:00Z"}]\\n' "$NEWEST_TAG"; fi ;;`,
            '  "release download")',
            '    shift 3; pattern=""; dir=""',
            '    while [ $# -gt 0 ]; do case "$1" in --pattern) pattern="$2"; shift 2 ;; --dir) dir="$2"; shift 2 ;; *) shift ;; esac; done',
            '    [ "$pattern" = beep-linux-x64.sha256 ] || exit 1',
            '    mkdir -p "$dir"; printf "%s  beep-linux-x64\\n" "$NEWEST_SHA" > "$dir/$pattern" ;;',
            '  "release view") echo "$NEWEST_TARGET" ;;',
            '  "api repos/"*"/git/ref/heads/"*) if [ "$BRANCH_EXISTS" = 1 ]; then echo 0123456789abcdef0123456789abcdef0badbeef; else echo "gh: Not Found (HTTP 404)" >&2; exit 1; fi ;;',
            '  "api repos/"*)',
            '    case "$2" in *"ref=$DEFAULT_BRANCH") side=main; file="$MAIN_PIN_FILE" ;; *) side=branch; file="$BRANCH_PIN_FILE" ;; esac',
            '    if [ "$FAILING" = "$side" ]; then echo "gh: Server Error (HTTP 502)" >&2; exit 1; fi',
            '    if [ -f "$file" ]; then base64 -w0 "$file"; echo; else echo "gh: Not Found (HTTP 404)" >&2; exit 1; fi ;;',
            '  "pr list") if [ "$FAILING" = pulls ]; then echo "gh: Server Error (HTTP 502)" >&2; exit 1; fi; echo "$PULLS" ;;',
            "  *) exit 2 ;;",
            "esac",
            ""
          ],
          "\n"
        )
      )
      yield* fs.writeFileString(
        `${stubs}/bun`,
        A.join(
          [
            "#!/usr/bin/env bash",
            'if [ "$4" = binary-pin-sync ]; then',
            '  echo "$*" > "$RUNNER_TEMP/sync-args"',
            '  while [ $# -gt 0 ]; do case "$1" in --output) o="$2"; shift 2 ;; *) shift ;; esac; done',
            '  echo "outcome=$SYNC_OUTCOME" >> "$o"',
            '  if [ -n "$SYNC_TAG" ]; then echo "tag=$SYNC_TAG" >> "$o"; fi',
            '  if [ -n "$SYNC_REASON" ]; then echo "reason=$SYNC_REASON" >> "$o"; fi',
            '  echo "pin_only=$SYNC_PIN_ONLY" >> "$o"',
            "  exit 0",
            "fi",
            'while [ $# -gt 0 ]; do case "$1" in --tag) t="$2"; shift 2 ;; --sha256) s="$2"; shift 2 ;; *) shift ;; esac; done',
            'sed -i -E "s/^( *BEEP_CI_RELEASE_TAG: ).*/\\1$t/; s/^( *BEEP_CI_SHA256: ).*/\\1$s/" .github/actions/fetch-beep-ci/action.yml',
            ""
          ],
          "\n"
        )
      )
      yield* fs.chmod(`${stubs}/gh`, 0o755)
      yield* fs.writeFileString(
        `${stubs}/git`,
        A.join(
          [
            "#!/usr/bin/env bash",
            'original=("$@"); words=(); while [ $# -gt 0 ]; do if [ "$1" = -c ]; then shift 2; else words+=("$1"); shift; fi; done; set -- "${words[@]}"',
            'case "$1" in fetch | worktree) echo "$*" >> "$RUNNER_TEMP/git-calls"; exit 0 ;; esac',
            'case "$1 $2" in "rev-parse refs/remotes/"*) echo 0123456789abcdef0123456789abcdef0badbeef; exit 0 ;; esac',
            'if [ "$1" = -C ] && [ "$3" = config ]; then exit 0; fi',
            'PATH="${PATH#*:}" exec git "${original[@]}"',
            ""
          ],
          "\n"
        )
      )
      yield* fs.chmod(`${stubs}/git`, 0o755)
      yield* fs.chmod(`${stubs}/bun`, 0o755)
      const setup = yield* runBash(
        repo,
        "git -c init.defaultBranch=main init -q . && git add -A && git -c user.name=fixture -c user.email=fixture@example.invalid -c core.hooksPath=/dev/null commit -qm main",
        {}
      )
      expect(setup).toEqual({ status: 0, stderr: "" })
      const outputPath = `${work}/github-output`
      yield* fs.writeFileString(outputPath, "")
      const searchPath = yield* Config.String("PATH")
      const summaryPath = `${work}/summary.md`
      yield* fs.writeFileString(summaryPath, "")
      const run = yield* runBash(repo, script, {
        PATH: `${stubs}:${searchPath}`,
        GH_REPO: "fixture/repo",
        PIN_BRANCH: "ci/beep-ci-pin-bump",
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
        RUNNER_TEMP: work,
        NEWEST_TAG: newest.tag,
        NEWEST_SHA: newest.sha,
        NEWEST_TARGET: "0123456789abcdef0123456789abcdef01234567",
        BRANCH_PIN_FILE: `${work}/branch-action.yml`,
        PULLS: pulls,
        FAILING: failing,
        DEFAULT_BRANCH: "main",
        MAIN_PIN_FILE: `${work}/main-action.yml`,
        SYNC_OUTCOME: settings.sync,
        SYNC_TAG: settings.syncTag,
        SYNC_REASON: settings.syncReason,
        RELEASES_JSON: settings.releases,
        BRANCH_EXISTS: `${Number(settings.branchExists)}`,
        SYNC_PIN_ONLY: settings.pinOnly,
        GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567"
      })
      if (failing === "none") expect(run).toEqual({ status: 0, stderr: "" })
      const summary = yield* fs.readFileString(summaryPath)
      const outputText = yield* fs.readFileString(outputPath)
      const outputs = R.fromEntries(
        A.map(Str.split(Str.trim(outputText), "\n"), (line) => {
          const [key = "", ...rest] = Str.split(line, "=")
          return [key, A.join(rest, "=")] as const
        })
      )
      return {
        decision: {
          changed: outputs.changed,
          bump: outputs.bump,
          parked: outputs.parked,
          push: outputs.push,
          supersede: outputs.supersede,
          report: outputs.report,
          relabel: outputs.relabel
        },
        outputs,
        syncArgs: yield* fs.readFileString(`${work}/sync-args`).pipe(Effect.orElseSucceed(() => "")),
        workDir: work,
        status: run.status,
        stderr: run.stderr,
        summary
      }
    })
  })

  it.effect("runs the pin step from release state: re-run, done, behind and newer branches", () =>
    Effect.gen(function* () {
      const runCase = yield* pinStepRunner
      const rerun = yield* runCase(mainOld, O.none(), pulls())
      expect(rerun.decision).toEqual(bumps)
      expect(rerun.syncArgs).toBe("")
      const done = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "current"
      })
      expect(done.decision).toEqual(idle)
      const behind = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "merged"
      })
      expect(behind.decision).toEqual(pushes)
      expect(behind.syncArgs).toContain(
        `ci binary-pin-sync --cwd ${behind.workDir}/pin-bump-branch --base 0123456789abcdef0123456789abcdef01234567 --tag ${newTag} --sha256 ${newSha} --releases ${behind.workDir}/beep-ci-releases.json`
      )
      expect(behind.summary).toContain("the push step below pushes it")
      expect(behind.summary).not.toContain("pushed without force")
      expect(
        (yield* runCase(mainOld, newerBranch, newerPull, { sync: "merged", syncTag: "beep-ci-fedcba987654" })).decision
      ).toEqual(pushes)
      expect(
        (yield* runCase(mainOld, newerBranch, newerPull, { sync: "current", syncTag: "beep-ci-fedcba987654" })).decision
      ).toEqual(idle)
      expect(
        (yield* runCase(mainOld, newerBranch, pulls(), { sync: "current", syncTag: "beep-ci-fedcba987654" })).decision
      ).toEqual(idle)
    })
  )

  it.effect("runs the pin step from release state: superseded, stale and unparseable branches", () =>
    Effect.gen(function* () {
      const runCase = yield* pinStepRunner
      const superseding = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "supersede",
        syncTag: newTag
      })
      expect(superseding.decision).toEqual({ ...bumps, supersede: "true" })
      expect(superseding.outputs.pull).toBe("7")
      expect(superseding.outputs.branch_head).toBe("0123456789abcdef0123456789abcdef0badbeef")
      expect(superseding.outputs.tag).toBe(newTag)
      expect(superseding.summary).toContain("closed as `superseded`")
      const supersedingNewer = yield* runCase(mainOld, newerBranch, newerPull, {
        sync: "supersede",
        syncTag: "beep-ci-fedcba987654"
      })
      expect(supersedingNewer.decision).toEqual({ ...bumps, supersede: "true" })
      expect(supersedingNewer.outputs.tag).toBe("beep-ci-fedcba987654")
      const staleOlder = pulls(pull("OPEN", oldTag, ["ready-for-heavy"]))
      const staleSuperseded = yield* runCase(mainOld, O.some(mainOld), staleOlder, {
        sync: "supersede",
        syncTag: newTag
      })
      expect(staleSuperseded.decision).toEqual({ ...bumps, supersede: "true" })
      expect(staleSuperseded.outputs.tag).toBe(newTag)
      expect(staleSuperseded.outputs.sha256).toBe(newSha)
      expect(staleSuperseded.outputs.pull).toBe("7")
      const staleBlocked = yield* runCase(mainOld, O.some(mainOld), staleOlder, {
        sync: "blocked",
        syncReason: `a newer release ${newTag} is waiting, but updating the branch to it carries workflow changes`
      })
      expect(staleBlocked.status).toBe(0)
      expect(staleBlocked.decision).toEqual({ ...idle, report: "true" })
      expect(staleBlocked.summary).toContain(`a newer release ${newTag} is waiting`)
      const staleOnly = yield* runCase(mainOld, O.some(mainOld), staleOlder, { sync: "stale" })
      expect(staleOnly.decision).toEqual(bumps)
      const unparseable = O.some(pinText("beep-ci-PENDING", oldSha))
      const unparseableSuperseded = yield* runCase(mainOld, unparseable, pulls(pull("OPEN", "beep-ci-PENDING", [])), {
        sync: "supersede",
        syncTag: newTag
      })
      expect(unparseableSuperseded.decision).toEqual({ ...bumps, supersede: "true" })
      expect(unparseableSuperseded.outputs.pull).toBe("7")
      expect(unparseableSuperseded.syncArgs).toContain("ci binary-pin-sync")
      const noPinFile = yield* runCase(mainOld, O.none(), pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        branchExists: true,
        sync: "supersede",
        syncTag: newTag
      })
      expect(noPinFile.decision).toEqual({ ...bumps, supersede: "true" })
      expect(noPinFile.syncArgs).toContain("ci binary-pin-sync")
      expect(noPinFile.outputs.pull).toBe("7")
    })
  )

  it.effect("runs the pin step from release state: blocked, tied, unlabelled and moved branches", () =>
    Effect.gen(function* () {
      const runCase = yield* pinStepRunner
      const blocked = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "blocked",
        syncTag: newTag,
        syncReason: "merging origin/main conflicts outside the pin file: docs/notes.md"
      })
      expect(blocked.status).toBe(0)
      expect(blocked.decision).toEqual({ ...idle, report: "true" })
      expect(blocked.outputs.reason).toBe("merging origin/main conflicts outside the pin file: docs/notes.md")
      expect(blocked.summary).toContain("cannot be brought up to date")
      const supersededClosed = yield* runCase(mainOld, O.none(), pulls(pull("CLOSED", newTag, ["superseded"])))
      expect(supersededClosed.decision).toEqual(bumps)
      const tie = yield* runCase(mainOld, O.none(), pulls(), {
        failing: "tie",
        releases: `[{"tagName":"${newTag}","createdAt":"2026-11-18T00:00:00Z"},{"tagName":"beep-ci-fedcba987654","createdAt":"2026-11-18T00:00:00Z"}]`
      })
      expect(tie.status).not.toBe(0)
      expect(tie.decision.bump).toBeUndefined()
      const noPull = yield* runCase(mainOld, branchNew, pulls(), { sync: "current" })
      expect(noPull.decision).toEqual(bumps)
      const unlabelled = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ci"])), { sync: "merged" })
      expect(unlabelled.decision).toEqual({ ...idle, push: "true", relabel: "true" })
      expect(unlabelled.outputs.pull).toBe("7")
      const movedOn = yield* runCase(mainOld, branchNew, pulls(), { sync: "merged", syncTag: "beep-ci-fedcba987654" })
      expect(movedOn.decision).toEqual(pushes)
      const notPinOnly = yield* runCase(mainOld, branchNew, pulls(), {
        sync: "merged",
        syncTag: newTag,
        pinOnly: "false"
      })
      expect(notPinOnly.status).toBe(0)
      expect(notPinOnly.decision).toEqual({ ...idle, push: "true", report: "true" })
      expect(notPinOnly.summary).toContain("holds changes besides the pin")
      const currentNoPull = yield* runCase(mainOld, branchNew, pulls(), { sync: "current", pinOnly: "false" })
      expect(currentNoPull.decision).toEqual({ ...idle, report: "true" })
      expect(currentNoPull.summary).toContain("is current with `main`; nothing was pushed")
      expect(currentNoPull.summary).toContain("open the pull request by hand")
      expect(currentNoPull.summary).not.toContain("cannot be brought up to date")
      expect(currentNoPull.summary).not.toContain("Bring it up to date by hand")
    })
  )

  it.effect("runs the pin step from release state: parked, refreshed and merged releases", () =>
    Effect.gen(function* () {
      const runCase = yield* pinStepRunner
      const closed = yield* runCase(mainOld, branchNew, pulls(pull("CLOSED", newTag, ["ready-for-heavy"])))
      expect(closed.decision).toEqual({
        changed: "true",
        bump: "false",
        parked: "true",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false"
      })
      const newerTag = "beep-ci-fedcba987654"
      const newerSha = A.join(A.replicate("3", 64), "")
      const newer = yield* runCase(mainOld, branchNew, pulls(pull("CLOSED", newTag, ["ready-for-heavy"])), {
        newest: { tag: newerTag, sha: newerSha }
      })
      expect(newer.decision).toEqual(bumps)
      const staleSha = yield* runCase(
        mainOld,
        O.some(pinText(newTag, oldSha)),
        pulls(pull("OPEN", newTag, ["ready-for-heavy"]))
      )
      expect(staleSha.decision).toEqual(bumps)
      const older = yield* runCase(mainOld, O.some(mainOld), pulls(pull("OPEN", oldTag, ["ready-for-heavy"])))
      expect(older.decision).toEqual(bumps)
      const merged = yield* runCase(pinText(newTag, newSha), branchNew, pulls(pull("MERGED", newTag, [])))
      expect(merged.decision).toEqual({
        changed: "false",
        bump: "false",
        parked: "false",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false"
      })
    })
  )

  it.effect("runs the pin step from release state: failed reads and fork pull requests", () =>
    Effect.gen(function* () {
      const runCase = yield* pinStepRunner
      const pullsDown = yield* runCase(mainOld, branchNew, pulls(pull("CLOSED", newTag, ["ready-for-heavy"])), {
        failing: "pulls"
      })
      expect(pullsDown.status).not.toBe(0)
      expect(pullsDown.decision.bump).toBeUndefined()
      expect(pullsDown.stderr).toContain("HTTP 502")
      expect(pullsDown.summary).toContain("the pin-bump pull request lookup failed")
      const branchDown = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        failing: "branch"
      })
      expect(branchDown.status).not.toBe(0)
      expect(branchDown.decision.bump).toBeUndefined()
      expect(branchDown.stderr).toContain("HTTP 502")
      expect(branchDown.summary).toContain("the pin-bump branch read failed")
      const nothingThere = yield* runCase(mainOld, O.none(), pulls())
      expect(nothingThere.decision).toEqual(bumps)
      const staleCheckout = yield* runCase(mainOld, branchNew, pulls(pull("MERGED", newTag, [])), {
        liveMain: pinText(newTag, newSha)
      })
      expect(staleCheckout.decision).toEqual({
        changed: "false",
        bump: "false",
        parked: "false",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false"
      })
      const mainDown = yield* runCase(mainOld, branchNew, pulls(), { failing: "main" })
      expect(mainDown.status).not.toBe(0)
      expect(mainDown.decision.bump).toBeUndefined()
      expect(mainDown.summary).toContain("the live main pin read failed")
      const forkClosed = yield* runCase(mainOld, O.none(), pulls(pull("CLOSED", newTag, ["ready-for-heavy"], true)))
      expect(forkClosed.decision).toEqual(bumps)
      const forkOpen = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"], true)), {
        sync: "current"
      })
      expect(forkOpen.decision).toEqual(bumps)
    })
  )

  it.effect("runs the supersede-or-report step: ordered supersede, head guard, report once", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`)
      const jobs = yield* workflowJobs(parseWorkflowYaml(workflowText))
      const script = stepRun(jobSteps(jobs, "publish"), "Supersede or report on the pin-bump pull request")
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const head = "0123456789abcdef0123456789abcdef0badbeef"
      const runSettle = Effect.fnUntraced(function* (env: Readonly<Record<string, string>>) {
        const scratch = yield* fs.makeTempDirectoryScoped()
        const work = yield* fs.realPath(scratch)
        yield* fs.makeDirectory(`${work}/bin`)
        yield* fs.writeFileString(
          `${work}/bin/gh`,
          A.join(
            [
              "#!/usr/bin/env bash",
              'case "$*" in',
              '  *"git/ref/heads/"*) if [ -n "$REF_ERROR" ]; then echo "gh: $REF_ERROR" >&2; exit 1; fi; echo "$LIVE_HEAD" ;;',
              '  *"/pulls/7 --jq .merged") echo "$MERGED" ;;',
              '  *"--paginate"*) echo "$SEEN" ;;',
              '  *) echo "$*" >> "$CALLS" ;;',
              "esac",
              ""
            ],
            "\n"
          )
        )
        yield* fs.chmod(`${work}/bin/gh`, 0o755)
        yield* fs.writeFileString(
          `${work}/bin/git`,
          A.join(
            ["#!/usr/bin/env bash", 'echo "git $*" >> "$CALLS"', 'if [ "$GIT_FAIL" = 1 ]; then exit 1; fi', ""],
            "\n"
          )
        )
        yield* fs.chmod(`${work}/bin/git`, 0o755)
        yield* fs.writeFileString(`${work}/calls`, "")
        yield* fs.writeFileString(`${work}/summary.md`, "")
        yield* fs.writeFileString(`${work}/output`, "")
        const searchPath = yield* Config.String("PATH")
        const child = yield* spawner.spawn(
          ChildProcess.make("/usr/bin/bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
            cwd: work,
            env: {
              PATH: `${work}/bin:${searchPath}`,
              CALLS: `${work}/calls`,
              GITHUB_STEP_SUMMARY: `${work}/summary.md`,
              GITHUB_OUTPUT: `${work}/output`,
              TMPDIR: work,
              GH_REPO: "fixture/repo",
              PIN_BRANCH: "ci/beep-ci-pin-bump",
              PULL: "7",
              BRANCH_HEAD: head,
              PIN_TAG: "beep-ci-0123456789ab",
              REASON: "merging origin/main conflicts outside the pin file: docs/notes.md",
              RUN_URL: "https://example.invalid/run",
              LIVE_HEAD: head,
              REF_ERROR: "",
              MERGED: "false",
              SEEN: "0",
              SUPERSEDE: "false",
              RELABEL: "false",
              PUSHED: "false",
              MISSING_PR: "false",
              GIT_FAIL: "0",
              GH_TOKEN: "app-token",
              ...env
            },
            extendEnv: true,
            stdout: "pipe",
            stderr: "pipe"
          })
        )
        const status = yield* child.exitCode
        const calls = yield* fs.readFileString(`${work}/calls`)
        return {
          status: Number(status),
          calls: A.filter(
            Str.split(calls, "\n"),
            (line) => Str.startsWith("api ")(line) || Str.startsWith("git ")(line)
          ),
          text: calls,
          output: yield* fs.readFileString(`${work}/output`)
        }
      })
      const superseded = yield* runSettle({ SUPERSEDE: "true" })
      expect(superseded.status).toBe(0)
      expect(A.map(superseded.calls, (call) => A.join(A.take(Str.split(call, " "), 4), " "))).toStrictEqual([
        "api -X POST repos/fixture/repo/issues/7/labels",
        "git -c core.hooksPath=/dev/null push",
        "api -X POST repos/fixture/repo/issues/7/comments"
      ])
      expect(superseded.calls[1]).toBe(
        `git -c core.hooksPath=/dev/null push --force-with-lease=refs/heads/ci/beep-ci-pin-bump:${head} https://x-access-token:app-token@github.com/fixture/repo.git :refs/heads/ci/beep-ci-pin-bump`
      )
      const failedDelete = yield* runSettle({ SUPERSEDE: "true", GIT_FAIL: "1" })
      expect(failedDelete.status).not.toBe(0)
      expect(A.map(failedDelete.calls, (call) => A.join(A.take(Str.split(call, " "), 4), " "))).toStrictEqual([
        "api -X POST repos/fixture/repo/issues/7/labels",
        "git -c core.hooksPath=/dev/null push",
        "api -X DELETE repos/fixture/repo/issues/7/labels/superseded"
      ])
      const shortHead = yield* runSettle({ SUPERSEDE: "true", BRANCH_HEAD: "0badbeef" })
      expect(shortHead.status).not.toBe(0)
      expect(shortHead.calls).toStrictEqual([])
      const relabelled = yield* runSettle({ RELABEL: "true" })
      expect(relabelled.status).toBe(0)
      expect(relabelled.calls).toHaveLength(1)
      expect(relabelled.calls[0]).toContain("labels[]=ready-for-heavy")
      const moved = yield* runSettle({ SUPERSEDE: "true", LIVE_HEAD: A.join(A.replicate("f", 40), "") })
      expect(moved.status).not.toBe(0)
      expect(moved.calls).toStrictEqual([])
      const notFound = "Not Found (HTTP 404)"
      const mergedMidRun = yield* runSettle({ SUPERSEDE: "true", REF_ERROR: notFound, MERGED: "true" })
      expect(mergedMidRun, "a pull request merged mid-run ends the step green and skips the bump").toStrictEqual({
        status: 0,
        calls: [],
        text: "",
        output: "merged=true\n"
      })
      for (const [reason, env] of [
        ["the pull request is not merged", { REF_ERROR: notFound }],
        ["no pull request is known", { REF_ERROR: notFound, MERGED: "true", PULL: "" }],
        ["the read failed for another reason", { REF_ERROR: "Server Error (HTTP 502)", MERGED: "true" }]
      ] as const) {
        const refused = yield* runSettle({ SUPERSEDE: "true", ...env })
        expect(refused.status, reason).not.toBe(0)
        expect([refused.calls, refused.output], reason).toStrictEqual([[], ""])
      }
      const first = yield* runSettle({})
      expect(first.status).toBe(0)
      expect(first.calls).toHaveLength(1)
      expect(first.calls[0]).toContain("api -X POST repos/fixture/repo/issues/7/comments")
      expect(first.calls[0]).toContain(`<!-- beep-ci-pin-sync blocked ${head} -->`)
      const again = yield* runSettle({ SEEN: "1" })
      expect(again.status).toBe(0)
      expect(again.calls).toStrictEqual([])
      expect(first.text).toContain("Nothing was pushed")
      const pushedToo = yield* runSettle({ PUSHED: "true" })
      expect(pushedToo.status).toBe(0)
      expect(pushedToo.text).not.toContain("Nothing was pushed")
      expect(pushedToo.text).toContain("This run merged main in and pushes that merge without force")
      const currentToo = yield* runSettle({ MISSING_PR: "true" })
      expect(currentToo.status).toBe(0)
      expect(currentToo.text).toContain("The branch is current with main and nothing was pushed")
      expect(currentToo.text).not.toContain("Bring the branch up to date by hand")
    })
  )

  it.effect("selects the newest release by createdAt and keeps the superseded closure on a re-record", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`)
      const jobs = yield* workflowJobs(parseWorkflowYaml(workflowText))
      const steps = jobSteps(jobs, "publish")
      const compare = stepRun(steps, "Compare the closure digest with the latest release")
      const rerecord = stepRun(steps, "Re-record the closure digest on the byte-identical release")
      for (const script of [compare, stepRun(steps, "Rewrite the pin to the newest release")]) {
        expect(script).not.toMatch(/isLatest|releases\/latest/u)
      }
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const searchPath = yield* Config.String("PATH")
      const oldDigest = A.join(A.replicate("a", 64), "")
      const newDigest = A.join(A.replicate("b", 64), "")
      const archive = `beep-linux-x64.closure.${oldDigest}.json`
      const runStep = Effect.fnUntraced(function* (script: string, env: Readonly<Record<string, string>>) {
        const scratch = yield* fs.makeTempDirectoryScoped()
        const work = yield* fs.realPath(scratch)
        yield* fs.makeDirectory(`${work}/bin`)
        yield* fs.makeDirectory(`${work}/dist`)
        yield* fs.makeDirectory(`${work}/uploaded`)
        yield* fs.makeDirectory(`${work}/tmp`)
        yield* fs.writeFileString(`${work}/dist/beep-linux-x64.closure.json`, `{"digest":"${newDigest}"}\n`)
        yield* fs.writeFileString(
          `${work}/bin/gh`,
          A.join(
            [
              "#!/usr/bin/env bash",
              "set -euo pipefail",
              'args=("$@"); jq_expr=""; dir=""; pattern=""',
              "for ((i = 0; i < ${#args[@]}; i++)); do",
              '  case "${args[$i]}" in',
              '    --jq) jq_expr="${args[$((i + 1))]}" ;;',
              '    --dir) dir="${args[$((i + 1))]}" ;;',
              '    --pattern) pattern="${args[$((i + 1))]}" ;;',
              "  esac",
              "done",
              'case "$1 $2" in',
              '  "release list") printf "%s" "$RELEASES" | jq -r "$jq_expr" ;;',
              '  "release view")',
              '    if [[ "$*" == *"--json assets"* ]]; then printf "%s" "$ASSETS"; else echo "Earlier notes."; fi ;;',
              '  "release download")',
              '    echo "download $3" >> "$CALLS"',
              '    if [[ "$DOWNLOAD_FAIL" == 1 ]]; then exit 1; fi',
              '    mkdir -p "$dir" && printf "%s" "$EARLIER_CLOSURE" > "$dir/$pattern" ;;',
              '  "release upload")',
              '    echo "upload $(basename "$4")${5:+ $5}" >> "$CALLS"',
              '    cp "$4" "$UPLOADED/$(basename "$4")" ;;',
              '  "release edit") printf "%s" "$5" > "$NOTES" ;;',
              '  *) echo "unexpected gh $*" >&2; exit 2 ;;',
              "esac",
              ""
            ],
            "\n"
          )
        )
        yield* fs.chmod(`${work}/bin/gh`, 0o755)
        yield* fs.writeFileString(`${work}/bin/bun`, "#!/usr/bin/env bash\nexit 0\n")
        yield* fs.chmod(`${work}/bin/bun`, 0o755)
        yield* fs.writeFileString(`${work}/calls`, "")
        yield* fs.writeFileString(`${work}/notes`, "")
        yield* fs.writeFileString(`${work}/output`, "")
        const child = yield* spawner.spawn(
          ChildProcess.make("/usr/bin/bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
            cwd: work,
            env: {
              PATH: `${work}/bin:${searchPath}`,
              CALLS: `${work}/calls`,
              NOTES: `${work}/notes`,
              UPLOADED: `${work}/uploaded`,
              RUNNER_TEMP: `${work}/tmp`,
              GITHUB_OUTPUT: `${work}/output`,
              GITHUB_STEP_SUMMARY: `${work}/summary.md`,
              GH_REPO: "fixture/repo",
              GH_TOKEN: "token",
              LATEST_TAG: "beep-ci-7e2128d77b29",
              TARGET_SHA: "0123456789abcdef0123456789abcdef01234567",
              CLOSURE_DIGEST: newDigest,
              VERIFY_REPRODUCIBLE: "false",
              RELEASES: "[]",
              ASSETS: "beep-linux-x64\nbeep-linux-x64.sha256\nbeep-linux-x64.closure.json\n",
              EARLIER_CLOSURE: `{"digest":"${oldDigest}"}\n`,
              DOWNLOAD_FAIL: "0",
              ...env
            },
            extendEnv: true,
            stdout: "pipe",
            stderr: "pipe"
          })
        )
        const exitCode = yield* child.exitCode
        const callsText = yield* fs.readFileString(`${work}/calls`)
        const status = Number(exitCode)
        const calls = A.filter(Str.split(callsText, "\n"), Str.isNonEmpty)
        const notes = yield* fs.readFileString(`${work}/notes`)
        const output = yield* fs.readFileString(`${work}/output`)
        const kept = yield* fs.exists(`${work}/uploaded/${archive}`)
        const keptText = kept ? yield* fs.readFileString(`${work}/uploaded/${archive}`) : ""
        return { status, calls, notes, output, keptText }
      })
      const releases = yield* encodeJobsFixture([
        { tagName: "beep-ci-f9982f3b5e65", createdAt: "2026-11-18T10:00:00Z", isLatest: true },
        { tagName: "beep-ci-7e2128d77b29", createdAt: "2026-11-19T20:00:00Z", isLatest: false },
        { tagName: "v9.9.9", createdAt: "2026-11-19T23:00:00Z", isLatest: false }
      ])
      const compared = yield* runStep(compare, { RELEASES: releases })
      expect(compared.status).toBe(0)
      expect(compared.calls).toStrictEqual(["download beep-ci-7e2128d77b29"])
      expect(compared.output).toContain("latest=beep-ci-7e2128d77b29\n")
      expect(compared.output).toContain("changed=true\n")
      const recorded = yield* runStep(rerecord, {})
      expect(recorded.status).toBe(0)
      expect(recorded.calls).toStrictEqual([
        "download beep-ci-7e2128d77b29",
        `upload ${archive}`,
        "upload beep-linux-x64.closure.json --clobber"
      ])
      expect(recorded.keptText).toBe(`{"digest":"${oldDigest}"}\n`)
      expect(recorded.notes).toBe(
        `Earlier notes.\nClosure digest re-recorded: ${newDigest} at 0123456789abcdef0123456789abcdef01234567 (byte-identical rebuild; superseded ${oldDigest}, kept as ${archive}).`
      )
      const rerun = yield* runStep(rerecord, {
        ASSETS: `beep-linux-x64\nbeep-linux-x64.closure.json\n${archive}\n`
      })
      expect(rerun.status).toBe(0)
      expect(rerun.calls).toStrictEqual([
        "download beep-ci-7e2128d77b29",
        "upload beep-linux-x64.closure.json --clobber"
      ])
      const legacy = yield* runStep(rerecord, { ASSETS: "beep-linux-x64\nbeep-linux-x64.sha256\n" })
      expect(legacy.status).toBe(0)
      expect(legacy.calls).toStrictEqual(["upload beep-linux-x64.closure.json --clobber"])
      expect(legacy.notes).toContain("(byte-identical rebuild; no earlier closure asset to keep).")
      for (const env of [{ DOWNLOAD_FAIL: "1" }, { EARLIER_CLOSURE: '{"digest":null}' }]) {
        const refused = yield* runStep(rerecord, env)
        expect(refused.status).not.toBe(0)
        expect(refused.calls).toStrictEqual(["download beep-ci-7e2128d77b29"])
        expect(refused.notes).toBe("")
      }
    })
  )

  it.effect("keeps reusable Heavy callers compatible with the Heavy permission ceiling", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`)
      const heavy = parseWorkflowYaml(heavyText)
      const callers = [["check.yml", "heavy"]] as const
      for (const [file, job] of callers) {
        const text = yield* fs.readFileString(`${root}/.github/workflows/${file}`)
        const caller = parseWorkflowYaml(text)
        const diagnostics = yield* workflowPolicyDiagnostics(file, text)
        expect(diagnostics, file).toEqual([])
        expect(yamlAt(caller, ["jobs", job, "uses"]), file).toBe(
          "beep-effect/beep-effect/.github/workflows/heavy.yml@main"
        )
        const allowed = yamlAt(caller, ["jobs", job, "permissions"]) ?? yamlAt(caller, ["permissions"])
        expect(allowed, file).toEqual({ contents: "read", actions: "read" })
      }
      expect(yamlAt(heavy, ["jobs", "verify", "permissions"])).toEqual({ contents: "read" })
    })
  )

  it.effect("keeps native Windows pipe verification read-only and bound to the collected scripts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* findRepoRoot()
      const readFileString30 = yield* fs.readFileString(`${root}/.github/workflows/hub-pipe-security.yml`)
      const workflow = parseWorkflowYaml(readFileString30)
      const jobs = yield* workflowJobs(workflow)
      expect(yamlAt(workflow, ["permissions", "contents"])).toBe("read")
      expect(yamlAt(workflow, ["jobs", "pipe-scripts", "steps", 0, "with", "persist-credentials"])).toBe(false)
      expect(yamlAt(workflow, ["jobs", "pipe-scripts", "steps", 0, "with", "sparse-checkout"])).toBe(
        "/apps/practice-service/deploy/windows/"
      )
      expect(yamlAt(workflow, ["jobs", "windows-pipe", "needs"])).toBe("pipe-scripts")
      expect(yamlAt(workflow, ["jobs", "windows-pipe", "runs-on"])).toBe("windows-latest")
      expect(yamlAt(workflow, ["jobs", "pipe-scripts", "steps", 1, "with", "name"])).toBe(
        yamlAt(workflow, ["jobs", "windows-pipe", "steps", 0, "with", "name"])
      )
      const verification = stepByName(
        jobSteps(jobs, "windows-pipe"),
        "Check same-user transfer and foreign-owned replacements"
      )
      expect(verification.run).toBe("./apps/practice-service/deploy/windows/test-send-token.ps1")
      expect(yamlAt(workflow, ["jobs", "windows-pipe", "steps", 1, "shell"])).toBe("powershell")
    })
  )
  it.effect("calls Heavy without the removed Docgen lane", () =>
    Effect.gen(function* () {
      const policy = yield* readCredentialPolicySources()
      const inputs = yield* decodeYamlRecord(yamlAt(policy.heavyWorkflow, ["on", "workflow_call", "inputs"]))
      expect(R.keys(inputs)).toEqual(["admitted", "lane_skips"])
      expect(yamlAt(policy.workflow, ["jobs", "heavy", "with"])).toEqual({
        admitted: "${{ needs.change-profile.outputs.docs_only != 'true' }}",
        lane_skips: "lint-policy"
      })
      const jobs = yield* workflowJobs(policy.heavyWorkflow)
      for (const jobId of ["verify", "check", "doctest", "build"]) {
        const steps = jobSteps(jobs, jobId)
        expect(A.some(steps, (step) => step.name === "Determine lane execution")).toBe(false)
        expect(A.some(steps, (step) => Str.includes("steps.lane-gate")(step.if ?? ""))).toBe(false)
      }
    })
  )
  it.effect("summarizes every Turbo run of a heavy lane, because a lane may start several", () =>
    Effect.gen(function* () {
      const policy = yield* readCredentialPolicySources()
      expect(policy.heavyWorkflowText).toContain("run: bun run beep ci append-turbo-summary --all\n")
    })
  )
  it.effect("keeps coverage comparison separate from Heavy and validates same-run producer artifacts", () =>
    Effect.gen(function* () {
      const policy = yield* readCredentialPolicySources()
      const jobs = yield* workflowJobs(policy.workflow)
      const comparison = jobSteps(jobs, "coverage-regression")
      expect(yamlAt(policy.workflow, ["jobs", "heavy", "needs"])).toEqual(["change-profile"])
      expect(
        yamlAt(policy.workflow, ["jobs", "coverage-regression", "needs"]),
        "the comparison waits for Test Plan and both Test Unit halves, not for the whole verify matrix"
      ).toEqual(["change-profile", "test-plan", "test-unit", "test-unit-shard", "test-unit-overflow"])
      expect(yamlAt(policy.workflow, ["jobs", "coverage-regression", "if"])).toBe(
        "${{ !cancelled() && needs.change-profile.outputs.docs_only != 'true' }}"
      )
      const coverageName = yamlAt(policy.workflow, ["jobs", "coverage-regression", "name"])
      expect(coverageName).toBe("Heavy / Coverage Regression")
      expect(stepByName(comparison, "Report gate records").with).toMatchObject({ "job-name": coverageName })
      const heavyLaneParameters31 = yield* heavyLaneParameters(policy.heavyWorkflow)
      expect(A.some(heavyLaneParameters31, (lane) => A.contains(lane.ids, "coverage"))).toBe(false)
      expect(policy.heavyWorkflowText).not.toContain("Verify coverage runtime features")
      const download = stepByName(comparison, "Download coverage evidence")
      expect(download.uses).toBe("actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333")
      expect(download.with).toMatchObject({
        pattern: "unit-coverage-${{ github.run_id }}-*",
        path: ".beep/ci-coverage-inputs",
        "merge-multiple": false
      })
      const compare = stepByName(comparison, "Compare coverage evidence")
      expect(compare.run).toContain("ci lane coverage --compare-only --coverage-input .beep/ci-coverage-inputs")
      expect(compare.run).not.toContain("ci lane test")
      assertNone(A.findFirst(comparison, (step) => step.uses === SETUP_MONOREPO_ACTION))
      expect(stepRun(comparison, "Install dependencies for coverage comparison")).toBe(
        "bun install --frozen-lockfile --ignore-scripts"
      )
      expect(stepByName(comparison, "Setup Node.js for coverage comparison").with?.["node-version"]).toBe("22.23.4")
      expect(
        A.every(comparison, (step) =>
          A.every(
            [...R.values(stepInputs(step)), ...R.values(stepEnvironment(step))],
            (value) => !Str.includes("secrets.")(String(value))
          )
        )
      ).toBe(true)
      expect(jobs["coverage-regression"]?.permissions).toEqual({ contents: "read" })
      const upload = stepByName(jobSteps(jobs, "test-unit-shard"), "Upload Unit coverage evidence")
      expect(upload.if).toContain("always()")
      expect(upload.with?.["include-hidden-files"]).toBe(true)
      expect(upload.with?.["if-no-files-found"]).toBe("error")
      expect(upload.with?.name).toContain("${{ github.run_id }}-${{ github.run_attempt }}")
      const gate = stepByName(comparison, "Determine comparison execution")
      expect(gate.env).toMatchObject({
        PLAN_RESULT: "${{ needs.test-plan.result }}",
        UNIT_RESULT: "${{ needs.test-unit.result }}",
        UNIT_SHARDS_RESULT: "${{ needs.test-unit-shard.result }}",
        UNIT_OVERFLOW_RESULT: "${{ needs.test-unit-overflow.result }}",
        HOSTED_PARTITIONS: "${{ needs.test-plan.outputs.test_unit_hosted }}",
        OVERFLOW_PARTITIONS: "${{ needs.test-plan.outputs.test_unit_overflow }}"
      })
      const gateLines = Str.split(gate.run ?? "", "\n")
      const unitLines = A.filter(gateLines, (line) => Str.includes("unit_half")(line))
      expect(A.length(unitLines)).toBe(2)
      const unitCheck = A.join(["set -euo pipefail", ...A.map(unitLines, Str.trim)], "\n")
      const one = '["unit-a"]'
      for (const [unit, plan, hosted, shards, overflow, routed, proceeds] of [
        ["success", "success", one, "success", "[]", "skipped", true],
        ["skipped", "success", one, "success", "[]", "skipped", true],
        ["skipped", "success", one, "success", '["repo-cli-1"]', "success", true],
        ["skipped", "success", "[]", "skipped", one, "success", true],
        ["skipped", "success", one, "failure", "[]", "skipped", false],
        ["skipped", "success", one, "skipped", "[]", "skipped", false],
        ["skipped", "success", one, "cancelled", "[]", "skipped", false],
        ["skipped", "success", one, "success", '["repo-cli-1"]', "failure", false],
        ["skipped", "success", one, "success", '["repo-cli-1"]', "cancelled", false],
        ["skipped", "success", one, "success", '["repo-cli-1"]', "skipped", false],
        ["skipped", "success", one, "success", "[]", "success", false],
        ["skipped", "success", "[]", "success", one, "success", false],
        ["skipped", "success", "[]", "skipped", "[]", "skipped", false],
        ["skipped", "failure", one, "success", "[]", "skipped", false],
        ["skipped", "", "", "success", "", "skipped", false],
        ["failure", "success", one, "success", "[]", "skipped", false],
        ["cancelled", "success", one, "success", "[]", "skipped", false],
        ["", "", "", "", "", "", false]
      ] as const) {
        const check = Bun.spawnSync(["bash", "-c", unitCheck], {
          env: {
            UNIT_RESULT: unit,
            PLAN_RESULT: plan,
            HOSTED_PARTITIONS: hosted,
            UNIT_SHARDS_RESULT: shards,
            OVERFLOW_PARTITIONS: overflow,
            UNIT_OVERFLOW_RESULT: routed
          }
        })
        expect(check.exitCode === 0, `${unit}/${plan}/${hosted}:${shards}/${overflow}:${routed}`).toBe(proceeds)
      }
      expect(gate.run).not.toContain("verify.result")
    })
  )

  it.effect("reports Heavy coverage and integration contexts without a resolved reusable workflow probe", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* findRepoRoot()
      const text = yield* fs.readFileString(path.join(root, ".github/workflows/check.yml"))
      const workflow = parseWorkflowYaml(text)
      const jobs = yield* workflowJobs(workflow)
      expect(text).not.toContain("steps.coverage-rollout")
      expect(text).not.toContain(".referenced_workflows[]?")
      expect(text).not.toContain("legacy_integration")
      expect(text).not.toContain("legacy_coverage")
      expect(yamlAt(workflow, ["jobs", "test-integration", "name"])).toBe("Heavy / Test Integration")
      const laneGate = stepByName(jobSteps(jobs, "coverage-regression"), "Determine comparison execution")
      expect(laneGate.env).not.toHaveProperty("LEGACY_COVERAGE")
      expect(laneGate.run ?? "").not.toContain("LEGACY_COVERAGE")
    })
  )
})
const OperationalPatternsJson = S.fromJsonString(CiOperationalPatterns)
