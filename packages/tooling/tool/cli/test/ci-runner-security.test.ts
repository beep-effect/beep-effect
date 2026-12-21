import * as NodeURL from "node:url";
import {
  CI_LANE_DESCRIPTORS,
  CiOperationalPatterns,
  ciOperationalPatterns,
  HEAVY_DOCGEN_RELEVANT_SOURCE,
  HEAVY_LANE_IDS,
  isHeavyDocsOnlyPath,
  workflowJobContexts,
  workflowPolicyDiagnostics,
} from "@beep/repo-cli/commands/Ci";
import { coverageNodeVersion } from "@beep/repo-cli/test/Quality";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import { assert, expect } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import {
  currentCheckoutInventory,
  skipWhenCheckoutDirectoryPruned,
  skipWhenCheckoutPathsPruned,
} from "./support/CheckoutSkip.ts";
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";
import type { CiRelevanceLane } from "@beep/repo-cli/commands/Ci";

const SETUP_MONOREPO_ACTION = "./.github/actions/setup-monorepo-ci";
const LANE_GATED = "steps.lane-gate.outputs.should_run == 'true'";
const LANE_SKIPPED = "steps.lane-gate.outputs.should_run != 'true'";
type TierOneGates = { readonly setup: string; readonly skip: string };
// Repo Sanity also sets up, and reports no skip, on its documentation path.
const TIER_ONE_GATES: Readonly<Record<string, TierOneGates>> = {
  verify: {
    setup: `${LANE_GATED} || steps.lane-gate.outputs.docs_path == 'true'`,
    skip: `${LANE_SKIPPED} && steps.lane-gate.outputs.docs_path != 'true'`,
  },
};
const tierOneGates = (jobId: string): TierOneGates =>
  O.getOrElse(R.get(TIER_ONE_GATES, jobId), () => ({ setup: LANE_GATED, skip: LANE_SKIPPED }));
const laneRow = (lane: CiRelevanceLane): string =>
  O.getOrElse(O.fromUndefinedOr(ciOperationalPatterns.lanes?.[lane]), () => "");

// Explicit secret inputs of setup-monorepo-ci: the Turbo tokens plus the
// application secret block packages/tooling/tool/cli/src/commands/Ci/CiOperational.service.ts allowlists. The script,
// the action's inputs, and every calling job carry the same names; the
// credential-policy assertions pin the three copies together.
const TURBO_SECRET_INPUTS: ReadonlyArray<readonly [string, string]> = [
  ["turbo-token", "TURBO_TOKEN"],
  ["turbo-read-token", "TURBO_READ_TOKEN"],
];
// The policy slots above are what the action and the script name; the calling
// jobs fill the two Turbo slots from the Worker cache's own secrets
// (@beep/infra-turbo-cache, turbo-cache stage 2), which stand beside the
// retired names until P6 removes them.
const TURBO_CALLER_SECRETS: Readonly<Record<string, string>> = {
  TURBO_TOKEN: "TURBO_CACHE_WRITE_TOKEN",
  TURBO_READ_TOKEN: "TURBO_CACHE_READ_TOKEN",
};
const callerSecret = (slot: string): string => O.getOrElse(R.get(TURBO_CALLER_SECRETS, slot), () => slot);
const APP_SECRET_INPUTS: ReadonlyArray<readonly [string, string]> = [
  ["database-url", "DATABASE_URL"],
  ["database-url-unpooled", "DATABASE_URL_UNPOOLED"],
  ["email-resend-api-key", "EMAIL_RESEND_API_KEY"],
  ["auth-secret", "AUTH_SECRET"],
  ["better-auth-secret", "BETTER_AUTH_SECRET"],
  ["better-auth-url", "BETTER_AUTH_URL"],
  ["security-trusted-origins", "SECURITY_TRUSTED_ORIGINS"],
  ["liveblocks-secret-key", "LIVEBLOCKS_SECRET_KEY"],
];
const SECRET_INPUTS: ReadonlyArray<readonly [string, string]> = [...TURBO_SECRET_INPUTS, ...APP_SECRET_INPUTS];
// The read-only Turbo token is the only secret a same-repository pull request
// may receive; the write token and every application secret are gated to
// push events in the workflow expression itself, so PR-controlled code never
// sees them even before the policy script runs.
const secretReference = (name: string): string =>
  name === "TURBO_CACHE_READ_TOKEN"
    ? `\${{ secrets.${name} }}`
    : `\${{ github.event_name == 'push' && secrets.${name} || '' }}`;
const secretInputLine = ([input, name]: readonly [string, string]): string =>
  `${input}: ${secretReference(callerSecret(name))}`;
const LANE_WRITE_TOKEN =
  "${{ github.event_name == 'push' && env.BEEP_CI_LANE_USES_TURBO == 'true' && secrets.TURBO_CACHE_WRITE_TOKEN || '' }}";
const SECRET_INPUT_LINES = [...A.map(SECRET_INPUTS, secretInputLine), `turbo-token: ${LANE_WRITE_TOKEN}`];
const SECRET_REFERENCES = A.map(SECRET_INPUTS, ([, name]) => `secrets.${callerSecret(name)}`);
// Lint Policy's job-level guard: after the required lanes (ruling D11), off for the producer and
// pilot dispatchers, and skipped before boot by `lane_skips` or a pull request route skip (HOST-06).
const HEAVY_VERIFY_IF =
  "${{ !cancelled() && inputs.admitted && !inputs.producer_inspection && !inputs.producer_preparation && !inputs.producer_execution && !inputs.local_pilot_observation && !contains(format(',{0},', inputs.lane_skips), ',lint-policy,') && (github.event_name != 'pull_request' || !contains(format(',{0},', inputs.route_skips), ',lint-policy,')) }}";

const WorkflowStep = S.Struct({
  name: S.optionalKey(S.String),
  if: S.optionalKey(S.String),
  run: S.optionalKey(S.String),
  uses: S.optionalKey(S.String),
  with: S.optionalKey(S.Record(S.String, S.Unknown)),
  env: S.optionalKey(S.Record(S.String, S.Unknown)),
});
type WorkflowStep = typeof WorkflowStep.Type;
const WorkflowJobs = S.Record(
  S.String,
  S.Struct({
    permissions: S.optionalKey(S.Record(S.String, S.String)),
    steps: WorkflowStep.pipe(S.Array, S.optionalKey),
  })
);
type WorkflowJobs = typeof WorkflowJobs.Type;
const decodeWorkflowSteps = S.decodeUnknownEffect(S.Array(WorkflowStep));
const decodeWorkflowJobs = S.decodeUnknownEffect(WorkflowJobs);
const decodeInspectionPolicy = S.decodeUnknownEffect(
  S.Struct({ permissions: S.Record(S.String, S.String), on: S.Record(S.String, S.Unknown) })
);
const encodeJobsFixture = S.encodeEffect(S.fromJsonString(S.Unknown));
const decodeYamlRecord = S.decodeUnknownEffect(S.Record(S.String, S.Unknown));
const decodeBranchProtectionContexts = S.decodeUnknownEffect(
  S.fromJsonString(S.Struct({ requiredStatusChecks: S.Array(S.String) }))
);

const workflowJobs = Effect.fnUntraced(function* (document: unknown) {
  return yield* decodeWorkflowJobs(yamlAt(document, ["jobs"]));
});

// Enumerate every job, including unexpected jobs without Turbo metadata.
const isYamlSequence = S.is(S.Array(S.Unknown));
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
                  assertTrue(isYamlSequence(value));
                  return value;
                }),
                O.getOrElse(A.empty)
              );
              return {
                job,
                id: env.BEEP_CI_LANE_ID,
                ids: [job, env.BEEP_CI_LANE_ID, ...A.map(entries, (entry) => yamlAt(entry, ["id"]))],
                name: env.BEEP_CI_LANE_NAME,
                uses_turbo: env.BEEP_CI_LANE_USES_TURBO,
                docgen_concurrency: env.BEEP_DOCGEN_CONCURRENCY,
              };
            })
          ),
        { concurrency: 1 }
      )
    )
  );

const jobSteps = (jobs: WorkflowJobs, jobId: string): ReadonlyArray<WorkflowStep> =>
  O.getOrThrowWith(
    O.flatMap(R.get(jobs, jobId), (job) => O.fromUndefinedOr(job.steps)),
    () => new Error(`Job ${jobId} declares no steps.`)
  );

const stepIndexByName = (steps: ReadonlyArray<WorkflowStep>, name: string): number =>
  O.getOrThrowWith(
    A.findFirstIndex(steps, (step) => step.name === name),
    () => new Error(`Step "${name}" is not declared.`)
  );

const stepByName = (steps: ReadonlyArray<WorkflowStep>, name: string): WorkflowStep =>
  O.getOrThrowWith(
    A.findFirst(steps, (step) => step.name === name),
    () => new Error(`Step "${name}" is not declared.`)
  );

const stepRun = (steps: ReadonlyArray<WorkflowStep>, name: string): string =>
  O.getOrThrowWith(
    O.fromUndefinedOr(stepByName(steps, name).run),
    () => new Error(`Step "${name}" declares no run script.`)
  );

// Third-party apt sources on the hosted ubuntu-24.04 image (Google Chrome,
// Microsoft) fail `apt-get update` for minutes at a time ("Hash Sum mismatch",
// "403 Forbidden"); every lane that touches apt keeps only the Ubuntu archive
// first, through the fetched CI binary's `beep ci prune-apt`.
const PRUNE_APT_SOURCES = "beep ci prune-apt";
const assertPrunesAptSourcesBefore = (run: string, command: string): void => {
  assert.match(run, /^[\t ]*beep[\t ]+ci[\t ]+prune-apt[\t ]*$/mu);
  assert.include(run, command);
  assert.isBelow(
    O.getOrElse(Str.indexOf(PRUNE_APT_SOURCES)(run), constant(-1)),
    O.getOrElse(Str.indexOf(command)(run), constant(-1))
  );
};

// Hosted apt installs go through the one retrying composite action
// (.github/actions/apt-install), which prunes the third-party sources itself.
const APT_INSTALL_ACTION = "./.github/actions/apt-install";
const assertUsesAptInstall = (step: WorkflowStep, packages: ReadonlyArray<string>): void => {
  assert.strictEqual(step.uses, APT_INSTALL_ACTION, step.name);
  assert.isUndefined(step.run, step.name);
  assert.deepStrictEqual(Str.split(Str.trim(String(step.with?.packages ?? "")), /\s+/u), [...packages], step.name);
};

const PRODUCER_BUILD_TOOL_PIN_KEYS = [
  "ZIG_VERSION",
  "ZIG_URL",
  "ZIG_SHA256",
  "CARGO_ZIGBUILD_VERSION",
  "CARGO_ZIGBUILD_URL",
  "CARGO_ZIGBUILD_SHA256",
];

// The pins file is the single source of the installed producer build tools and is digested into build.json.
const expectPinnedProducerBuildTools = (installRun: string, buildTools: string): void => {
  expect(installRun).not.toMatch(/python3|pip install|venv/u);
  expect(installRun).toContain("pins=packages/tooling/infra/turbo-cache/r2-pilot/policy-build-tools.txt");
  for (const key of PRODUCER_BUILD_TOOL_PIN_KEYS) expect(installRun).toContain(`"$(pin ${key})"`);
  expect(installRun).not.toMatch(/https:\/\/|[0-9a-f]{64}/u);
  expect(installRun).toContain('fetch zig.tar.xz "$zig_url"');
  expect(installRun).toContain('"$zig_sha256" "$tools/downloads/zig.tar.xz"');
  expect(installRun).toContain('"$zigbuild_sha256" "$tools/downloads/cargo-zigbuild.whl"');
  expect(installRun).toContain("sha256sum --check --strict");
  expect(installRun).toContain('test "$("$tools/bin/zig" version)" = "$zig_version"');
  expect(installRun).toContain('test "$("$tools/bin/cargo-zigbuild" --version)" = "cargo-zigbuild $zigbuild_version"');
  expect(buildTools).toContain("\nZIG_VERSION=0.14.1\n");
  expect(buildTools).toContain("\nZIG_URL=https://ziglang.org/download/0.14.1/zig-x86_64-linux-0.14.1.tar.xz\n");
  expect(buildTools).toContain("\nZIG_SHA256=24aeeec8af16c381934a6cd7d95c807a8cb2cf7df9fa40d359aa884195c4716c\n");
  expect(buildTools).toContain("\nCARGO_ZIGBUILD_VERSION=0.20.1\n");
  expect(buildTools).toContain(
    "\nCARGO_ZIGBUILD_SHA256=cb9508149ee63d60e5110ff24b527ab25ed418a6329252aa4f86868197c55bf6\n"
  );
  expect(buildTools).not.toMatch(/ziglang==|--hash=/u);
};

// Only the cleanup step carries env; no step may set up the monorepo, touch caches, read secrets or run producers.
const expectCredentialFreeProducerSteps = (steps: ReadonlyArray<WorkflowStep>, cleanupName: string): void => {
  for (const step of steps) {
    if (step.name !== cleanupName) expect(step.env).toBeUndefined();
    expect(step.uses).not.toBe(SETUP_MONOREPO_ACTION);
    const uses = step.uses ?? "";
    const run = step.run ?? "";
    expect(uses).not.toContain("actions/cache");
    for (const forbidden of ["secrets.", "producer-install", "producer-run", "op read"]) {
      expect(run).not.toContain(forbidden);
    }
  }
};

const setupMonorepoStep = (jobs: WorkflowJobs, jobId: string): WorkflowStep =>
  O.getOrThrowWith(
    A.findFirst(jobSteps(jobs, jobId), (step) => step.uses === SETUP_MONOREPO_ACTION),
    () => new Error(`Job ${jobId} does not call ${SETUP_MONOREPO_ACTION}.`)
  );

const stepInputs = (step: WorkflowStep): Readonly<Record<string, unknown>> => step.with ?? {};

const stepEnvironment = (step: WorkflowStep): Readonly<Record<string, unknown>> => step.env ?? {};

const setupMonorepoInputs = (jobs: WorkflowJobs, jobId: string): Readonly<Record<string, unknown>> =>
  stepInputs(setupMonorepoStep(jobs, jobId));

// Every step whose encoded form mentions `needle`, as `job/step` labels.
const stepsReferencing = Effect.fnUntraced(function* (jobs: WorkflowJobs, needle: string) {
  const labelled = A.flatMap(R.toEntries(jobs), ([jobId, job]) =>
    A.map(job.steps ?? [], (step) => [`${jobId}/${step.name ?? ""}`, step] as const)
  );
  const encoded = yield* Effect.forEach(
    labelled,
    ([label, step]) => Effect.map(encodeJobsFixture(step), (text) => [label, text] as const),
    { concurrency: 1 }
  );
  return A.map(
    A.filter(encoded, ([, text]) => Str.includes(needle)(text)),
    ([label]) => label
  );
});

const APP_TOKEN_STEP = "Create push App token";

// The App token is minted after a fail-closed credential check, in the step right before the
// push, with `contents: write` only, and only the push step reads it.
const assertAppTokenPush = (steps: ReadonlyArray<WorkflowStep>, pushStep: string): void => {
  const mint = stepIndexByName(steps, APP_TOKEN_STEP);
  expect(stepIndexByName(steps, "Check the push App credential")).toBe(mint - 1);
  expect(stepIndexByName(steps, pushStep)).toBe(mint + 1);
  expect(stepByName(steps, APP_TOKEN_STEP).uses).toBe(
    "actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc"
  );
  expect(stepInputs(stepByName(steps, APP_TOKEN_STEP))).toEqual({
    "client-id": "${{ vars.KNOWLEDGE_MINT_APP_CLIENT_ID }}",
    "private-key": "${{ secrets.KNOWLEDGE_MINT_APP_PRIVATE_KEY }}",
    "permission-contents": "write",
  });
  expect(stepEnvironment(stepByName(steps, "Check the push App credential"))).toEqual({
    APP_CLIENT_ID: "${{ vars.KNOWLEDGE_MINT_APP_CLIENT_ID }}",
  });
  expect(stepRun(steps, pushStep)).toContain("https://x-access-token:${PUSH_TOKEN}@github.com/");
  expect(
    A.map(
      A.filter(steps, (step) => A.contains(R.values(stepEnvironment(step)), "${{ steps.app-token.outputs.token }}")),
      (step) => step.name
    )
  ).toEqual([pushStep]);
  expect(stepEnvironment(stepByName(steps, pushStep)).PUSH_TOKEN).toBe("${{ steps.app-token.outputs.token }}");
};

// Every step that saves an Actions cache, as `job/step` labels.
const cacheSaveSteps = (jobs: WorkflowJobs): ReadonlyArray<string> =>
  A.flatMap(R.toEntries(jobs), ([jobId, job]) =>
    pipe(
      job.steps ?? [],
      A.filter((step) =>
        A.some(["actions/cache@", "actions/cache/save@"], (prefix) => Str.startsWith(prefix)(step.uses ?? ""))
      ),
      A.map((step) => `${jobId}/${step.name ?? ""}`)
    )
  );

// $GITHUB_ENV heredoc form written by packages/tooling/tool/cli/src/commands/Ci/CiOperational.service.ts:
//   NAME<<delimiter\n<value lines>\ndelimiter
// The back-reference closes each block on its own delimiter line, so a value
// keeps every line shape (including empty) short of the delimiter itself.
const githubEnvBlock = /^([A-Za-z_][A-Za-z0-9_]*)<<(.+)\n([\s\S]*?)\n\2$/gmu;
const parseGithubEnv = (text: string): Readonly<Record<string, string>> =>
  pipe(
    Str.matchAll(githubEnvBlock)(text),
    A.fromIterable,
    A.map((block) => [block[1] ?? "", block[3] ?? ""] as const),
    R.fromEntries
  );

const parseProfileOutput = (text: string): Readonly<Record<string, string>> =>
  pipe(
    Str.split(text, "\n"),
    A.map(Str.trim),
    A.filter(Str.isNonEmpty),
    A.map((line) => {
      const separator = Str.indexOf("=")(line);
      return O.match(separator, {
        onNone: () => [line, ""] as const,
        onSome: (index) => [Str.slice(0, index)(line), Str.slice(index + 1)(line)] as const,
      });
    }),
    R.fromEntries
  );

const gitIn =
  (cwd: string) =>
  (args: ReadonlyArray<string>): string => {
    const result = Bun.spawnSync(["git", ...args], { cwd, stderr: "pipe", stdout: "pipe" });
    assert.strictEqual(result.exitCode, 0, result.stderr.toString());
    return Str.trim(result.stdout.toString());
  };

// The slim entry the compiled CI binary is built from; `bun <entry>` stands in
// for the `beep` the fetch-beep-ci action puts on PATH.
const CI_ENTRY = "packages/tooling/tool/cli/src/bin-ci.ts";
const FETCH_BEEP_CI_ACTION = "./.github/actions/fetch-beep-ci";
// The typed commands that replaced the cache-pilot shell adapters.
const CACHE_PILOT_HOST_SOURCE = "packages/tooling/tool/cli/src/commands/Ci/CiCachePilotHost.ts";
const CACHE_PILOT_INPUTS_SOURCE = "packages/tooling/tool/cli/src/commands/Ci/CiCachePilotInputs.ts";

const changeProfile = (
  cliEntry: string,
  cwd: string,
  eventName: string,
  outputPath = ""
): Readonly<Record<string, string>> => {
  const result = Bun.spawnSync(["bun", cliEntry, "ci", "change-profile", "origin/main", "HEAD"], {
    cwd,
    env: {
      ...process.env,
      GITHUB_EVENT_NAME: eventName,
      GITHUB_OUTPUT: outputPath,
      BEEP_CI_PR_BASE_SHA: "",
      BEEP_CI_PR_HEAD_SHA: "",
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  assert.strictEqual(result.exitCode, 0, result.stderr.toString());
  return parseProfileOutput(result.stdout.toString());
};

// The workflow and action sources the credential-policy cases judge together,
// read and parsed once per case so each one sees the same documents.
const readCredentialPolicySources = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* findRepoRoot();
  const readText = (relative: string) => fs.readFileString(path.join(repoRoot, relative));
  const workflowText = yield* readText(".github/workflows/check.yml");
  const heavyWorkflowText = yield* readText(".github/workflows/heavy.yml");
  const storybookText = yield* readText(".github/workflows/storybook.yml");
  const actionText = yield* readText(".github/actions/setup-monorepo-ci/action.yml");
  const jobEnvScriptText = yield* readText("packages/tooling/tool/cli/src/commands/Ci/CiOperational.service.ts");

  return {
    workflowText,
    heavyWorkflowText,
    storybookText,
    actionText,
    jobEnvScriptText,
    workflow: parseWorkflowYaml(workflowText),
    heavyWorkflow: parseWorkflowYaml(heavyWorkflowText),
    storybook: parseWorkflowYaml(storybookText),
    action: parseWorkflowYaml(actionText),
  };
});

// A workflow that hands secrets only through the composite action's explicit
// inputs: no inline Turbo tuple, no secret inventory, and every remaining
// secret reference on an allowlisted input line.
const assertNoInlineCredentialTuple = (name: string, text: string): void => {
  const lines = Str.split(text, "\n");
  assert.lengthOf(A.filter(lines, Str.includes("TURBO_TOKEN:")), 0, name);
  assert.lengthOf(A.filter(lines, Str.includes("TURBO_CACHE:")), 0, name);
  assert.lengthOf(A.filter(lines, Str.includes("TURBO_API:")), 0, name);
  assert.notInclude(text, "toJSON(secrets)", name);
  assert.notInclude(text, "repository-secrets", name);
  assert.notInclude(text, "secrets.TURBO_TEAM", name);
  const secretLines = A.filter(lines, (line) =>
    A.some(SECRET_REFERENCES, (reference) => Str.includes(reference)(line))
  );
  for (const line of secretLines) {
    assert.include(SECRET_INPUT_LINES, Str.trim(line), `${name}: ${Str.trim(line)}`);
  }
};

// Every Turbo-backed job and whether it may receive the application secret block.
const turboJobTable = Effect.fnUntraced(function* (documents: {
  readonly workflow: unknown;
  readonly heavyWorkflow: unknown;
  readonly storybook: unknown;
}) {
  const check = yield* workflowJobs(documents.workflow);

  return [
    [check, "labs", true],
    [check, "lint-shard", true],
    [check, "test-unit-shard", true],
    [check, "property-laws-shard", true],
    [check, "fallow-advisory", false],
    [check, "jsdoc-ratchet", false],
    [yield* workflowJobs(documents.heavyWorkflow), "verify", true],
    [yield* workflowJobs(documents.storybook), "storybook", false],
  ] satisfies ReadonlyArray<readonly [WorkflowJobs, string, boolean]>;
});

// One Turbo job's setup-monorepo-ci call: the remote-cache tuple comes from
// repository variables, the Turbo tokens from their explicit inputs, and the
// application secrets only where the job is allowed them.
const assertTurboJobSetup = (jobs: WorkflowJobs, jobId: string, appSecrets: boolean): void => {
  const inputs = setupMonorepoInputs(jobs, jobId);
  assert.strictEqual(
    inputs["turbo-remote-cache"],
    jobId === "verify" ? "${{ env.BEEP_CI_LANE_USES_TURBO }}" : "true",
    jobId
  );
  assert.strictEqual(inputs["turbo-api"], "${{ vars.TURBO_CACHE_API }}", jobId);
  assert.strictEqual(inputs["turbo-team"], "${{ vars.TURBO_CACHE_TEAM }}", jobId);
  assert.isUndefined(inputs["repository-secrets"], jobId);
  assert.strictEqual(
    inputs["turbo-token"],
    jobId === "verify" ? LANE_WRITE_TOKEN : secretReference("TURBO_CACHE_WRITE_TOKEN"),
    `${jobId} turbo-token`
  );
  assert.strictEqual(
    inputs["turbo-read-token"],
    secretReference("TURBO_CACHE_READ_TOKEN"),
    `${jobId} turbo-read-token`
  );
  for (const [input, name] of APP_SECRET_INPUTS) {
    assert.strictEqual(inputs[input], appSecrets ? secretReference(name) : undefined, `${jobId} ${input}`);
  }
  assert.strictEqual(inputs["app-secrets"], appSecrets ? "true" : undefined, jobId);
};

// The beep-ci-binary workflow's push allow-list: every `git push` in any of its run scripts must be exactly
// one of these two commands (shell line continuations joined), so no forced form can hide in a variable,
// a quoted `+` refspec, a bundled short flag or a second, unleased delete. The first is the plain merge
// push; the second is the supersede step's conditional delete, a lease on the full ref at the checked
// head (validated as a 40-character sha before it runs) with a delete refspec.
const ALLOWED_PIN_PUSHES = [
  'git -C "$WORKTREE" -c core.hooksPath=/dev/null push "https://x-access-token:${PUSH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/${PIN_BRANCH}"',
  'git -c core.hooksPath=/dev/null push --force-with-lease="refs/heads/${PIN_BRANCH}:${BRANCH_HEAD}" "https://x-access-token:${GH_TOKEN}@github.com/${GH_REPO}.git" ":refs/heads/${PIN_BRANCH}"',
];

const joinContinuations = Str.replace(/\s*\\\n\s*/gu, " ");

const gitPushCommands = (script: string): ReadonlyArray<string> =>
  A.map(A.fromIterable(Str.matchAll(/\bgit\s[^\n;|&]*?\bpush\b[^\n;|&]*/gu)(joinContinuations(script))), (match) =>
    Str.trim(match[0])
  );

// Every push that is not on the allow-list, and every `gh api` call that writes a git ref (a ref rewrite
// through the API can force just as a push can; the workflow only reads `git/ref/heads/...`).
const pinPushViolations = (script: string): ReadonlyArray<string> => [
  ...A.filter(gitPushCommands(script), (command) => !A.contains(ALLOWED_PIN_PUSHES, command)),
  ...A.filter(
    A.map(A.fromIterable(Str.matchAll(/\bgh\s+api\b[^\n]*/gu)(joinContinuations(script))), (match) => match[0]),
    (call) => /git\/refs\b/u.test(call) || (/git\/ref\b/u.test(call) && /(-X|--method)\s*\w/u.test(call))
  ),
];

it.layer(NodeServices.layer, { timeout: "30 seconds" })("CI runner security", (it) => {
  it.effect("keeps every hosted coverage Node pin equal to the local pin", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      for (const [file, jobs] of [
        ["check.yml", ["labs", "test-unit-shard", "coverage-regression"]],
        ["shard-overflow.yml", ["test-unit-shard"]],
      ] as const) {
        const source = yield* fs.readFileString(`${root}/.github/workflows/${file}`);
        const workflow = parseWorkflowYaml(source);
        for (const job of jobs) {
          const steps = yield* decodeWorkflowSteps(yamlAt(workflow, ["jobs", job, "steps"]));
          const pins = A.flatMap(steps, (step) => O.toArray(O.fromUndefinedOr(step.with?.["node-version"])));
          expect(pins, `${file} job ${job}`).toEqual([coverageNodeVersion]);
        }
      }
    })
  );

  it.effect("requires a real apt-pruning command before refreshing package indexes", () =>
    Effect.sync(() => {
      const update = "sudo apt-get update";
      assert.doesNotThrow(() => assertPrunesAptSourcesBefore(`${PRUNE_APT_SOURCES}\n${update}`, update));
      assert.doesNotThrow(() => assertPrunesAptSourcesBefore(`  ${PRUNE_APT_SOURCES}\n${update}`, update));
      assert.throws(() => assertPrunesAptSourcesBefore(`bash scripts/ci-prune-apt-sources.sh\n${update}`, update));
      assert.throws(() => assertPrunesAptSourcesBefore(`# ${PRUNE_APT_SOURCES}\n${update}`, update));
      assert.throws(() => assertPrunesAptSourcesBefore(`echo ${PRUNE_APT_SOURCES}\n${update}`, update));
      assert.throws(() => assertPrunesAptSourcesBefore(`${update}\n${PRUNE_APT_SOURCES}`, update));
    })
  );

  it.effect.prop(
    "preserves arbitrary workflow permissions and step inputs through their codec",
    [Arbitrary.schema(WorkflowJobs)],
    Effect.fnUntraced(function* ([jobs]) {
      const encoded = yield* S.encodeEffect(WorkflowJobs)(jobs);
      const decoded = yield* decodeWorkflowJobs(encoded);
      assertTrue(S.toEquivalence(WorkflowJobs)(jobs, decoded));
    }),
    { arbitrary: { runs: 25 } }
  );
  it.effect.prop(
    "round-trips arbitrary operational patterns through the pre-runtime JSON codec",
    [Arbitrary.schema(CiOperationalPatterns)],
    Effect.fnUntraced(function* ([patterns]) {
      const encoded = yield* S.encodeEffect(OperationalPatternsJson)(patterns);
      const decoded = yield* S.decodeEffect(OperationalPatternsJson)(encoded);
      assertTrue(S.toEquivalence(CiOperationalPatterns)(patterns, decoded));
    }),
    { arbitrary: { runs: 25 } }
  );
  it.effect(
    "keeps the pre-runtime pattern projection synchronized with its schema owner",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* findRepoRoot();
      const projection = yield* fs.readFileString(
        path.join(root, "packages/tooling/tool/cli/src/commands/Ci/CiOperational.patterns.json")
      );
      const decoded = yield* S.decodeEffect(OperationalPatternsJson)(projection);
      assert.deepEqual(decoded, ciOperationalPatterns);
      for (const file of ["README.md", "nested/note.md", "docs/runbooks/ci.md", "goals/demo/PLAN.md"]) {
        assert.isTrue(isHeavyDocsOnlyPath(file), file);
      }
      for (const file of ["packages/demo/README.md", "apps/demo/README.md", "infra/demo/README.md"]) {
        assert.isFalse(isHeavyDocsOnlyPath(file), file);
      }
    })
  );
  it.effect(
    "gives every Heavy caller the read-only permission ceiling required by its nested producer",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const heavyYaml = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyYaml);
      // Callers and required contexts name the workflow "Heavy"; a stray paste into the plain
      // scalar folds into the name without breaking the YAML (seen on PR #3296).
      expect(yamlAt(heavy, ["name"])).toBe("Heavy");
      const requested = yamlAt(heavy, ["jobs", "producer-execute", "permissions"]);
      expect(requested).toEqual({ contents: "read", actions: "read" });
      expect(yamlAt(heavy, ["permissions"])).toEqual({ contents: "read" });
      for (const { file, job } of [
        { file: "check.yml", job: "heavy" },
        { file: "heavy-admit.yml", job: "heavy" },
        { file: "cache-producer-inspect.yml", job: "inspect" },
        { file: "cache-producer-prepare.yml", job: "prepare" },
        { file: "cache-local-observe.yml", job: "observe" },
        { file: "cache-producer.yml", job: "produce" },
      ]) {
        const workflowYaml = yield* fs.readFileString(`${root}/.github/workflows/${file}`);
        const workflow = parseWorkflowYaml(workflowYaml);
        expect(yamlAt(workflow, ["jobs", job, "uses"])).toBe(
          "beep-effect/beep-effect/.github/workflows/heavy.yml@main"
        );
        const permissions = O.fromUndefinedOr(yamlAt(workflow, ["jobs", job, "permissions"])).pipe(
          O.getOrElse(() => yamlAt(workflow, ["permissions"]))
        );
        assert.deepEqual(permissions, requested, file);
      }
    })
  );
  it.effect(
    "scopes hosted governance reads to Security and exercises its job token on pull requests",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString1 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"));
      const jobs = yield* workflowJobs(parseWorkflowYaml(readFileString1));
      expect(jobs.verify?.permissions).toEqual({ contents: "read" });
      expect(jobs.security?.permissions).toEqual({ contents: "read", actions: "read" });
      const securitySteps = jobSteps(jobs, "security");
      const hosted = stepByName(securitySteps, "Check hosted settings policy");
      expect(hosted.env).toEqual({ GH_TOKEN: "${{ github.token }}" });
      expect(hosted.if).toBeUndefined();
      expect(hosted.run).toContain("bun run beep ci ruleset --check");
      expect(hosted.run).toContain("bun run beep ci settings --check");
      expect(hosted.run).toContain("bun run beep ci held-group");
      assert.isAbove(
        stepIndexByName(securitySteps, "Check hosted settings policy"),
        stepIndexByName(securitySteps, "Dependency review")
      );
      // Workflow policy runs in the Repo Sanity lane body (no separate step,
      // so its red cannot skip the body); that step carries no secret env.
      expect(A.some(jobSteps(jobs, "verify"), (step) => step.name === "Check workflow policy")).toBe(false);
      expect(stepByName(jobSteps(jobs, "verify"), "Run verification lane").env).toBeUndefined();
    })
  );

  // #1882: the dependency review runs PR code on every pull request, forks
  // included, so it may only ever hold the read-only job token. `pull_request`
  // (never `pull_request_target`) is what keeps fork tokens read-only and
  // secrets out of fork runs.
  it.effect(
    "runs the manifest-aware dependency review on every pull request with only a read token",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString2 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"));
      const workflow = parseWorkflowYaml(readFileString2);
      const decodedYamlRecord = yield* decodeYamlRecord(yamlAt(workflow, ["on"]));
      const triggers = R.keys(decodedYamlRecord);
      expect(triggers).toContain("pull_request");
      expect(triggers).not.toContain("pull_request_target");
      expect(yamlAt(workflow, ["permissions"])).toEqual({ contents: "read" });
      expect(yamlAt(workflow, ["jobs", "security", "name"])).toBe("Security");
      // Security runs when the diff touches what it reads; every main push gets the full profile.
      expect(yamlAt(workflow, ["jobs", "security", "needs"])).toEqual(["change-profile"]);
      expect(yamlAt(workflow, ["jobs", "security", "if"])).toBe(
        "${{ !cancelled() && needs.change-profile.outputs.docs_only != 'true' && needs.change-profile.outputs.security_relevant != 'false' }}"
      );
      const jobs = yield* workflowJobs(workflow);
      expect(jobs.security?.permissions).toEqual({ contents: "read", actions: "read" });
      const review = stepByName(jobSteps(jobs, "security"), "Dependency review");
      expect(review.if).toBe("github.event_name == 'pull_request'");
      expect(review.uses).toBeUndefined();
      expect(review.with).toBeUndefined();
      expect(review.env).toEqual({
        GH_TOKEN: "${{ github.token }}",
        GH_REPO: "${{ github.repository }}",
        BASE_SHA: "${{ github.event.pull_request.base.sha }}",
        HEAD_SHA: "${{ github.event.pull_request.head.sha }}",
      });
      expect(review.run).toBe('bun run beep ci dependency-review --base "$BASE_SHA" --head "$HEAD_SHA"');
      const checkout = stepByName(jobSteps(jobs, "security"), "Checkout repository");
      expect(stepInputs(checkout)["persist-credentials"]).toBe(false);
      const text = S.decodeUnknownOption(S.String);
      assertTrue(
        A.every(jobSteps(jobs, "security"), (step) =>
          A.every(
            [...R.values(stepInputs(step)), ...R.values(stepEnvironment(step)), step.run],
            (value) => !O.exists(text(value), Str.includes("secrets."))
          )
        )
      );
    })
  );

  it.effect(
    "hands the requested PR lane to the fetched binary's resource measurement",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const ambientPath = yield* Config.String("PATH");
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const readFileString3 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"));
      const workflow = parseWorkflowYaml(readFileString3);
      const workflowJobs4 = yield* workflowJobs(workflow);
      const steps = jobSteps(workflowJobs4, "verify");
      assert.strictEqual(stepByName(steps, "Fetch beep CI binary").uses, FETCH_BEEP_CI_ACTION);
      assert.isBelow(stepIndexByName(steps, "Fetch beep CI binary"), stepIndexByName(steps, "Run verification lane"));
      const run = pipe(stepRun(steps, "Run verification lane"), Str.replaceAll("${{ env.BEEP_CI_LANE_ID }}", "check"));
      assert.notInclude(run, "scripts/ci-runner-resources.sh");
      // A recording `beep` stands in for the fetched binary.
      const fakeBeep = path.join(tempRoot, "beep");
      yield* fs.writeFileString(fakeBeep, '#!/usr/bin/env bash\nprintf "<%s>\\n" "$@"\nexit 7\n');
      yield* fs.chmod(fakeBeep, 0o755);
      const result = Bun.spawnSync(["bash", "-c", run], {
        cwd: tempRoot,
        env: {
          ...process.env,
          PATH: `${tempRoot}:${ambientPath}`,
          GITHUB_EVENT_NAME: "pull_request",
          GITHUB_BASE_REF: "main",
        },
        stderr: "pipe",
        stdout: "pipe",
      });
      assert.strictEqual(result.exitCode, 7);
      assert.include(
        result.stdout.toString(),
        "<ci>\n<runner-resources>\n<check>\n<-->\n<bun>\n<run>\n<beep>\n<ci>\n<lane>\n<check>\n<--affected>\n<--base>\n<origin/main>\n<--summarize>\n"
      );
    })
  );

  it.effect(
    "does not rerun a lane that fails after the measurement CLI starts it",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* findRepoRoot();
      const temp = yield* fs.makeTempDirectoryScoped();
      const receipt = path.join(temp, "lane-runs");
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
          receipt,
        ],
        { env: { ...process.env, RUNNER_TEMP: temp }, stderr: "pipe", stdout: "pipe" }
      );
      assert.strictEqual(result.exitCode, 7);
      const readFileString6 = yield* fs.readFileString(receipt);
      assert.strictEqual(readFileString6, "run");
    })
  );

  it.effect(
    "preserves lane failure while emitting resource evidence without command arguments",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const summaryPath = path.join(tempRoot, "summary.md");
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
          "private-argument",
        ],
        {
          env: { ...process.env, RUNNER_TEMP: tempRoot, GITHUB_STEP_SUMMARY: summaryPath },
          stderr: "pipe",
          stdout: "pipe",
        }
      );
      assert.strictEqual(result.exitCode, 7);
      const summary = yield* fs.readFileString(summaryPath);
      assert.include(summary, "| Lane exit status | 7 |");
      assert.include(summary, "Sampled used-memory peak GiB");
      assert.notInclude(summary, "private-argument");
      assert.notInclude(result.stdout.toString(), "private-argument");
    })
  );

  it.effect(
    "executes the lane when resource output storage is unavailable",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const blockedPath = path.join(tempRoot, "not-a-directory");
      yield* fs.writeFileString(blockedPath, "occupied");
      const result = Bun.spawnSync(
        ["bun", path.join(repoRoot, CI_ENTRY), "ci", "runner-resources", "check", "--", "bash", "-c", "exit 9"],
        { env: { ...process.env, RUNNER_TEMP: blockedPath }, stderr: "pipe", stdout: "pipe" }
      );
      assert.strictEqual(result.exitCode, 9);
      assert.include(result.stderr.toString(), "resource measurement unavailable");
    })
  );

  it.effect(
    "discards resource evidence when sample or summary files become unwritable",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      for (const filename of ["check.tsv", "check.md"]) {
        const tempRoot = yield* fs.makeTempDirectoryScoped();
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
            'target="$RUNNER_TEMP/beep-runner-resources/$1"; rm "$target"; mkdir "$target"; exit 7',
            "fixture",
            filename,
          ],
          { env: { ...process.env, RUNNER_TEMP: tempRoot }, stderr: "pipe", stdout: "pipe" }
        );
        assert.strictEqual(result.exitCode, 7);
        assert.include(result.stderr.toString(), "resource measurement unavailable");
        assert.notInclude(result.stdout.toString(), "### Runner resources:");
      }
    })
  );

  it.effect(
    "executes the lane when its sample file cannot be created",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      yield* fs.makeDirectory(path.join(tempRoot, "beep-runner-resources", "check.tsv"), { recursive: true });
      const result = Bun.spawnSync(
        ["bun", path.join(repoRoot, CI_ENTRY), "ci", "runner-resources", "check", "--", "bash", "-c", "exit 9"],
        { env: { ...process.env, RUNNER_TEMP: tempRoot }, stderr: "pipe", stdout: "pipe" }
      );
      assert.strictEqual(result.exitCode, 9);
      assert.include(result.stderr.toString(), "resource measurement unavailable");
      assert.notInclude(result.stdout.toString(), "### Runner resources:");
    })
  );

  it.effect(
    "samples a synthetic proc tree and preserves signal termination codes",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const proc = path.join(tempRoot, "proc");
      yield* fs.makeDirectory(proc);
      yield* fs.writeFileString(path.join(proc, "meminfo"), "MemTotal: 2097152 kB\nMemAvailable: 1048576 kB\n");
      yield* fs.writeFileString(path.join(proc, "stat"), "cpu 100 0 100 800 0 0 0 0\n");
      yield* fs.writeFileString(path.join(proc, "vmstat"), "pswpin 5\npswpout 7\n");
      for (const [signal, code] of [
        ["TERM", 143],
        ["INT", 130],
        ["KILL", 137],
      ] as const) {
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
            `kill -${signal} $$`,
          ],
          { env: { ...process.env, RUNNER_TEMP: tempRoot, BEEP_CI_PROC_ROOT: proc }, stdout: "pipe", stderr: "pipe" }
        );
        assert.strictEqual(result.exitCode, code);
        assert.include(result.stdout.toString(), `| Lane exit status | ${code} |`);
        assert.include(result.stdout.toString(), "| Host memory GiB | 2.00 |");
        assert.include(result.stdout.toString(), "| Sampled used-memory peak GiB | 1.00 |");
      }
    })
  );

  it.effect(
    "renders the exact runner-resources table with and without the CPU row",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const table = (stdout: string): string =>
        pipe(
          Str.split(stdout, "\n"),
          A.filter(Str.startsWith("| ")),
          A.map(Str.replace(/^\| Elapsed seconds \| \d+ \|$/u, "| Elapsed seconds | <n> |")),
          A.join("\n")
        );
      const head = ["| Measurement | Value |", "| --- | --- |"];
      const memory = [
        "| Elapsed seconds | <n> |",
        "| Memory samples (5-second interval) | 2 |",
        "| Host memory GiB | 2.00 |",
        "| Sampled used-memory peak GiB | 1.00 |",
        "| Minimum available memory GiB | 1.00 |",
      ];
      for (const [lane, script, cpuRows, swap] of [
        ["flat", "exit 3", [], "0 / 0"],
        [
          "busy",
          'printf "cpu 200 0 150 850 0 0 0 0\\n" > "$1/stat"; printf "pswpin 8\\npswpout 9\\n" > "$1/vmstat"; exit 3',
          ["| Host CPU busy percent (excluding I/O wait) | 75.0 |"],
          "3 / 2",
        ],
      ] as const) {
        const tempRoot = yield* fs.makeTempDirectoryScoped();
        const proc = path.join(tempRoot, "proc");
        yield* fs.makeDirectory(proc);
        yield* fs.writeFileString(path.join(proc, "meminfo"), "MemTotal: 2097152 kB\nMemAvailable: 1048576 kB\n");
        yield* fs.writeFileString(path.join(proc, "stat"), "cpu 100 0 100 800 0 0 0 0\n");
        yield* fs.writeFileString(path.join(proc, "vmstat"), "pswpin 5\npswpout 7\n");
        const result = Bun.spawnSync(
          [
            "bun",
            path.join(repoRoot, CI_ENTRY),
            "ci",
            "runner-resources",
            lane,
            "--",
            "bash",
            "-c",
            script,
            "fixture",
            proc,
          ],
          { env: { ...process.env, RUNNER_TEMP: tempRoot, BEEP_CI_PROC_ROOT: proc }, stdout: "pipe", stderr: "pipe" }
        );
        assert.strictEqual(result.exitCode, 3);
        assert.strictEqual(
          table(result.stdout.toString()),
          A.join(
            [...head, "| Lane exit status | 3 |", ...memory, ...cpuRows, `| Swap-in / swap-out pages | ${swap} |`],
            "\n"
          )
        );
      }
    })
  );

  it.effect(
    "preserves caller stdin through the resource adapter",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const result = Bun.spawnSync(
        ["bun", path.join(repoRoot, CI_ENTRY), "ci", "runner-resources", "fixture", "--", "cat"],
        {
          env: { ...process.env, RUNNER_TEMP: tempRoot },
          stdin: new TextEncoder().encode("fixture input\n"),
          stdout: "pipe",
          stderr: "pipe",
        }
      );
      assert.strictEqual(result.exitCode, 0);
      assert.include(result.stdout.toString(), "fixture input\n");
    })
  );

  it.effect(
    "refuses recovered final-sample evidence after a periodic sampling failure",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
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
          'target="$RUNNER_TEMP/beep-runner-resources/fixture.tsv"; mv "$target" "$target.saved"; mkdir "$target"; sleep 6; rmdir "$target"; mv "$target.saved" "$target"; exit 9',
        ],
        { env: { ...process.env, RUNNER_TEMP: tempRoot }, stdout: "pipe", stderr: "pipe" }
      );
      assert.strictEqual(result.exitCode, 9);
      assert.include(result.stderr.toString(), "resource measurement unavailable");
      assert.notInclude(result.stdout.toString(), "### Runner resources:");
    })
  );

  it.effect(
    "classifies pinned PR changes independently of newer main code in the merge checkout",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const cliEntry = path.join(repoRoot, CI_ENTRY);
      const git = gitIn(tempRoot);
      const commit = (message: string) => {
        git(["add", "."]);
        git(["commit", "-m", message]);
        return git(["rev-parse", "HEAD"]);
      };
      const profile = (base: string, head: string, eventName = "pull_request") => {
        const result = Bun.spawnSync(["bun", cliEntry, "ci", "change-profile"], {
          cwd: tempRoot,
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: eventName,
            GITHUB_OUTPUT: "",
            BEEP_CI_PR_BASE_SHA: base,
            BEEP_CI_PR_HEAD_SHA: head,
          },
          stderr: "pipe",
          stdout: "pipe",
        });
        assert.strictEqual(result.exitCode, 0, result.stderr.toString());
        return parseProfileOutput(result.stdout.toString());
      };
      const fullProfile = {
        goals_only: "false",
        docs_only: "false",
        desktop_rust_relevant: "true",
        codegen_relevant: "true",
        ecosystem_relevant: "true",
        nix_relevant: "true",
        desktop_ipc_relevant: "true",
        sast_relevant: "true",
        security_relevant: "true",
      };
      git(["init"]);
      git(["config", "user.email", "ci-profile@example.test"]);
      git(["config", "user.name", "CI Profile Test"]);
      git(["config", "commit.gpgsign", "false"]);
      git(["checkout", "-b", "fixture-main"]);
      yield* fs.makeDirectory(path.join(tempRoot, "packages/example"), { recursive: true });
      yield* fs.writeFileString(path.join(tempRoot, "packages/example/index.ts"), "export {};\n");
      const base = commit("baseline");
      git(["checkout", "-b", "fixture-docs"]);
      yield* fs.makeDirectory(path.join(tempRoot, "docs"));
      yield* fs.writeFileString(path.join(tempRoot, "docs/notes.md"), "# documentation\n");
      const docsHead = commit("docs branch");
      git(["checkout", "fixture-main"]);
      yield* fs.writeFileString(path.join(tempRoot, "packages/example/main.ts"), "export {};\n");
      commit("main advances with code");
      git(["merge", "--no-ff", "fixture-docs", "-m", "synthetic merge"]);
      const mergeHead = git(["rev-parse", "HEAD"]);
      assert.include(git(["diff", "--name-only", `${base}...HEAD`]), "packages/example/main.ts");
      assert.strictEqual(profile(base, docsHead).docs_only, "true");
      assert.strictEqual(profile(base, docsHead).desktop_rust_relevant, "false");
      assert.strictEqual(git(["rev-parse", "HEAD"]), mergeHead);
      assert.deepStrictEqual(profile(base, docsHead, "push"), fullProfile);
      const unknownRefs: ReadonlyArray<readonly [string, string]> = [
        ["", docsHead],
        [base, ""],
        ["missing-base", docsHead],
        [base, "missing-head"],
      ];
      for (const [unknownBase, unknownHead] of unknownRefs) {
        assert.deepStrictEqual(profile(unknownBase, unknownHead), fullProfile);
      }
      // Deletions and code renamed into docs keep verification active.
      git(["checkout", "-b", "fixture-code", base]);
      yield* fs.writeFileString(path.join(tempRoot, "packages/example/pr.ts"), "export {};\n");
      const codeHead = commit("PR changes code");
      git(["checkout", "--detach", mergeHead]);
      assert.strictEqual(profile(base, codeHead).docs_only, "false");
      git(["checkout", "-b", "fixture-deletion", base]);
      git(["rm", "packages/example/index.ts"]);
      const deletionHead = commit("PR deletes code");
      assert.strictEqual(profile(base, deletionHead).docs_only, "false");
      git(["checkout", "-b", "fixture-rename", base]);
      yield* fs.makeDirectory(path.join(tempRoot, "docs"), { recursive: true });
      git(["mv", "packages/example/index.ts", "docs/moved.md"]);
      const renameHead = commit("PR moves code into docs");
      assert.strictEqual(profile(base, renameHead).docs_only, "false");
      const typedRename = Bun.spawnSync(
        [
          "bun",
          path.join(repoRoot, "packages/tooling/tool/cli/src/bin.ts"),
          "--",
          "ci",
          "change-profile",
          base,
          "HEAD",
        ],
        {
          cwd: tempRoot,
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_OUTPUT: "",
            BEEP_CI_PR_BASE_SHA: "",
            BEEP_CI_PR_HEAD_SHA: "",
          },
          stdout: "pipe",
          stderr: "pipe",
        }
      );
      assert.strictEqual(typedRename.exitCode, 0, typedRename.stderr.toString());
      assert.deepStrictEqual(parseProfileOutput(typedRename.stdout.toString()), profile(base, renameHead));

      // Reusable Heavy retains the calling event's GitHub context.
      for (const name of ["check", "heavy", "storybook"]) {
        const source = yield* fs.readFileString(path.join(repoRoot, `.github/workflows/${name}.yml`));
        const workflow = parseWorkflowYaml(source);
        assert.strictEqual(
          yamlAt(workflow, ["env", "BEEP_CI_PR_BASE_SHA"]),
          "${{ github.event.pull_request.base.sha }}"
        );
        assert.strictEqual(
          yamlAt(workflow, ["env", "BEEP_CI_PR_HEAD_SHA"]),
          "${{ github.event.pull_request.head.sha }}"
        );
        assert.notInclude(source, 'beep ci change-profile "origin/');
        assert.notInclude(source, 'beep ci change-profile "$BEEP_COVERAGE_BASE_SHA"');
      }
    })
  );

  it.effect.each([
    { scenario: "packet prose" },
    { scenario: "nested fixture paths" },
    { scenario: "documentation and push" },
    { scenario: "goal helpers and mixed" },
  ] as const)("classifies $scenario without suppressing mixed or push runs", ({ scenario }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const cliEntry = path.join(repoRoot, CI_ENTRY);

      const git = gitIn(tempRoot);
      const profile = (eventName: string, outputPath = ""): Readonly<Record<string, string>> => {
        const bootstrap = changeProfile(cliEntry, tempRoot, eventName, outputPath);
        const typed = Bun.spawnSync(
          [
            "bun",
            path.join(repoRoot, "packages/tooling/tool/cli/src/bin.ts"),
            "--",
            "ci",
            "change-profile",
            "origin/main",
            "HEAD",
          ],
          {
            cwd: tempRoot,
            env: {
              ...process.env,
              GITHUB_EVENT_NAME: eventName,
              GITHUB_OUTPUT: "",
              BEEP_CI_PR_BASE_SHA: "",
              BEEP_CI_PR_HEAD_SHA: "",
            },
            stdout: "pipe",
            stderr: "pipe",
          }
        );
        assert.strictEqual(typed.exitCode, 0, typed.stderr.toString());
        assert.deepEqual(parseProfileOutput(typed.stdout.toString()), bootstrap);
        return bootstrap;
      };

      git(["init"]);
      git(["config", "user.email", "ci-profile@example.test"]);
      git(["config", "user.name", "CI Profile Test"]);
      git(["config", "commit.gpgsign", "false"]);
      yield* fs.makeDirectory(path.join(tempRoot, "goals", "example"), { recursive: true });
      yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "GOAL.md"), "# baseline\n");
      git(["add", "."]);
      git(["commit", "-m", "baseline"]);
      git(["update-ref", "refs/remotes/origin/main", git(["rev-parse", "HEAD"])]);
      const metadata = Effect.gen(function* () {
        yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "GOAL.md"), "# goals-only\n");
        git(["add", "."]);
        git(["commit", "-m", "goals-only"]);
        yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "ops"));
        yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "ops", "manifest.json"), "{}\n");
        git(["add", "."]);
        git(["commit", "-m", "goal metadata"]);
        for (const directory of ["history", "history/reflections", "research"]) {
          yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", directory), { recursive: true });
          yield* fs.writeFileString(path.join(tempRoot, "goals", "example", directory, ".gitkeep"), "");
        }
        git(["add", "."]);
        git(["commit", "-m", "generated packet scaffolding"]);
        return git(["rev-parse", "HEAD"]);
      });
      return yield* Match.value(scenario).pipe(
        Match.when("packet prose", () =>
          Effect.gen(function* () {
            const baselineProfile = profile("pull_request");
            assert.strictEqual(baselineProfile.goals_only, "false");
            assert.strictEqual(baselineProfile.docs_only, "false");
            assert.strictEqual(baselineProfile.desktop_rust_relevant, "false");
            yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "GOAL.md"), "# goals-only\n");
            git(["add", "."]);
            git(["commit", "-m", "goals-only"]);
            const outputPath = path.join(tempRoot, "profile-output.txt");
            assert.strictEqual(profile("pull_request", outputPath).goals_only, "true");
            assert.strictEqual(profile("pull_request").docs_only, "true");
            const readFileString7 = yield* fs.readFileString(outputPath);
            assert.strictEqual(parseProfileOutput(readFileString7).goals_only, "true");
            yield* fs.remove(outputPath);
            yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "ops"));
            yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "ops", "manifest.json"), "{}\n");
            git(["add", "."]);
            git(["commit", "-m", "goal metadata"]);
            assert.strictEqual(profile("pull_request").goals_only, "true");
            for (const directory of ["history", "history/reflections", "research"]) {
              yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", directory), { recursive: true });
              yield* fs.writeFileString(path.join(tempRoot, "goals", "example", directory, ".gitkeep"), "");
            }
            git(["add", "."]);
            git(["commit", "-m", "generated packet scaffolding"]);
            const scaffoldingProfile = profile("pull_request");
            assert.strictEqual(scaffoldingProfile.goals_only, "true");
            assert.strictEqual(scaffoldingProfile.docs_only, "true");
          })
        ),
        Match.when("nested fixture paths", () =>
          Effect.gen(function* () {
            const metadataHead = yield* metadata;
            for (const directory of ["docs", "designs", "history", "research"] as const) {
              git(["reset", "--hard", metadataHead]);
              yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", directory, "fixtures"), {
                recursive: true,
              });
              yield* fs.writeFileString(
                path.join(tempRoot, "goals", "example", directory, "fixtures", "expected.md"),
                "# Executable test fixture\n"
              );
              git(["add", "."]);
              git(["commit", "-m", `nested ${directory} markdown fixture`]);
              const fixtureProfile = profile("pull_request");
              assert.strictEqual(fixtureProfile.goals_only, "false");
              // Heavy admission's path rule counts markdown outside the code roots
              // as documentation, wherever it sits.
              assert.strictEqual(fixtureProfile.docs_only, "true");
            }
          })
        ),
        Match.when("documentation and push", () =>
          Effect.gen(function* () {
            const metadataHead = yield* metadata;
            git(["reset", "--hard", metadataHead]);
            for (const [relative, content] of [
              ["docs/runbooks/ci.md", "# runbook\n"],
              ["research/ledger/claims.jsonl", "{}\n"],
              [".changeset/quiet-lane.md", "---\n---\n"],
              ["README.md", "# readme\n"],
            ] as const) {
              yield* fs.makeDirectory(path.dirname(path.join(tempRoot, relative)), { recursive: true });
              yield* fs.writeFileString(path.join(tempRoot, relative), content);
            }
            git(["add", "."]);
            git(["commit", "-m", "documentation only"]);
            const docsProfile = profile("pull_request");
            assert.strictEqual(docsProfile.goals_only, "false");
            assert.strictEqual(docsProfile.docs_only, "true");
            assert.strictEqual(profile("push").docs_only, "false");
            yield* fs.makeDirectory(path.join(tempRoot, "packages", "demo"), { recursive: true });
            yield* fs.writeFileString(path.join(tempRoot, "packages", "demo", "README.md"), "# package readme\n");
            git(["add", "."]);
            git(["commit", "-m", "package readme"]);
            assert.strictEqual(profile("pull_request").docs_only, "false");
          })
        ),
        Match.when("goal helpers and mixed", () =>
          Effect.gen(function* () {
            const metadataHead = yield* metadata;
            git(["reset", "--hard", metadataHead]);
            yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "fixtures"));
            yield* fs.writeFileString(
              path.join(tempRoot, "goals", "example", "fixtures", "expected.md"),
              "# Executable test fixture\n"
            );
            git(["add", "."]);
            git(["commit", "-m", "goal markdown fixture"]);
            assert.strictEqual(profile("pull_request").goals_only, "false");
            yield* fs.makeDirectory(path.join(tempRoot, "goals", "example", "scripts"));
            yield* fs.writeFileString(path.join(tempRoot, "goals", "example", "scripts", "verify.sh"), "exit 0\n");
            git(["add", "."]);
            git(["commit", "-m", "goal executable"]);
            const executableProfile = profile("pull_request");
            assert.strictEqual(executableProfile.goals_only, "false");
            assert.strictEqual(executableProfile.docs_only, "true");
            yield* fs.makeDirectory(path.join(tempRoot, "src"));
            yield* fs.writeFileString(path.join(tempRoot, "src", "index.ts"), "export {}\n");
            git(["add", "."]);
            git(["commit", "-m", "mixed"]);
            const mixedProfile = profile("pull_request");
            assert.strictEqual(mixedProfile.goals_only, "false");
            assert.strictEqual(mixedProfile.docs_only, "false");
            assert.strictEqual(profile("push").goals_only, "false");
          })
        ),
        Match.exhaustive
      );
    })
  );

  // Quality-lane audit D15: the src-tauri crate is compiled (cargo check +
  // clippy -D warnings) inside desktop-ipc only when the crate, the workflow,
  // or the gate itself changed on a pull request; pushes always compile.
  it.effect(
    "gates the desktop-ipc cargo steps on src-tauri changes",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const cliEntry = path.join(repoRoot, CI_ENTRY);
      const workflowText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"));
      const workflow = parseWorkflowYaml(workflowText);
      const git = gitIn(tempRoot);
      const profile = (eventName: string) => changeProfile(cliEntry, tempRoot, eventName);
      const writeAndCommit = Effect.fnUntraced(function* (relativePath: string, content: string, message: string) {
        yield* fs.makeDirectory(path.dirname(path.join(tempRoot, relativePath)), { recursive: true });
        yield* fs.writeFileString(path.join(tempRoot, relativePath), content);
        git(["add", "."]);
        git(["commit", "-m", message]);
      });

      git(["init"]);
      git(["config", "user.email", "ci-profile@example.test"]);
      git(["config", "user.name", "CI Profile Test"]);
      git(["config", "commit.gpgsign", "false"]);
      // The gate reads its path expression from the checkout's pattern data; keep the
      // copy out of the fixture commits so every diff stays the one under test.
      const patternPath = "packages/tooling/tool/cli/src/commands/Ci/CiOperational.patterns.json";
      yield* fs.makeDirectory(path.dirname(path.join(tempRoot, patternPath)), { recursive: true });
      yield* fs.copyFile(path.join(repoRoot, patternPath), path.join(tempRoot, patternPath));
      yield* fs.writeFileString(path.join(tempRoot, ".git/info/exclude"), `${patternPath}\n`, { flag: "a" });
      yield* writeAndCommit("README.md", "# baseline\n", "baseline");
      const cratePath = "apps/professional-desktop/src-tauri/src/lib.rs";
      yield* writeAndCommit(cratePath, "pub fn baseline() {}\n", "baseline crate");
      git(["update-ref", "refs/remotes/origin/main", git(["rev-parse", "HEAD"])]);
      const baseline = git(["rev-parse", "HEAD"]);

      yield* writeAndCommit("docs/notes.md", "# docs only\n", "docs only");
      const docsHead = git(["rev-parse", "HEAD"]);
      assert.strictEqual(profile("pull_request").desktop_rust_relevant, "false");
      assert.strictEqual(profile("push").desktop_rust_relevant, "true");

      git(["reset", "--hard", baseline]);
      yield* writeAndCommit("apps/professional-desktop/src-tauri/src/lib.rs", "pub fn main() {}\n", "crate change");
      assert.strictEqual(profile("pull_request").desktop_rust_relevant, "true");

      git(["reset", "--hard", baseline]);
      yield* writeAndCommit(".github/workflows/check.yml", "name: Check\n", "workflow change");
      assert.strictEqual(profile("pull_request").desktop_rust_relevant, "true");

      git(["reset", "--hard", baseline]);
      yield* writeAndCommit("apps/professional-desktop/src/index.ts", "export {}\n", "desktop frontend change");
      assert.strictEqual(profile("pull_request").desktop_rust_relevant, "false");

      const workflowJobs8 = yield* workflowJobs(workflow);
      const steps = jobSteps(workflowJobs8, "professional-desktop-ipc-stdio");
      const gateScript = Str.replaceAll(
        "beep ci change-profile",
        'bun "$BEEP_CI_PROFILE_ENTRY" ci change-profile'
      )(stepRun(steps, "Determine lane execution"));
      const gate = Effect.fnUntraced(function* (head: string, event = "pull_request") {
        const outputPath = path.join(tempRoot, ".git/desktop-gate-output");
        yield* fs.writeFileString(outputPath, "");
        const result = Bun.spawnSync(["bash", "-c", gateScript], {
          cwd: tempRoot,
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: event,
            GITHUB_BASE_REF: "main",
            GITHUB_OUTPUT: outputPath,
            BEEP_CI_PR_BASE_SHA: baseline,
            BEEP_CI_PR_HEAD_SHA: head,
            BEEP_CI_PROFILE_ENTRY: cliEntry,
          },
          stderr: "pipe",
          stdout: "pipe",
        });
        assert.strictEqual(result.exitCode, 0, result.stderr.toString());
        const output = yield* fs.readFileString(outputPath);
        return parseProfileOutput(output);
      });
      git(["reset", "--hard", baseline]);
      yield* fs.makeDirectory(path.join(tempRoot, "docs"), { recursive: true });
      git(["mv", cratePath, "docs/moved.md"]);
      git(["commit", "-m", "move crate source into docs"]);
      const renameHead = git(["rev-parse", "HEAD"]);
      git(["checkout", "--detach", baseline]);
      yield* writeAndCommit("packages/foundation/example/src/index.ts", "export {};\n", "main advances");
      const advancedMain = git(["rev-parse", "HEAD"]);
      git(["update-ref", "refs/remotes/origin/main", advancedMain]);
      git(["merge", "--no-ff", docsHead, "-m", "synthetic docs merge"]);
      const docsGate = yield* gate(docsHead);
      assert.strictEqual(docsGate.should_run, "false");
      assert.strictEqual(docsGate.rust_should_run, "false");
      git(["checkout", "--detach", advancedMain]);
      git(["merge", "--no-ff", renameHead, "-m", "synthetic renamed crate merge"]);
      const renameGate = yield* gate(renameHead);
      assert.strictEqual(renameGate.should_run, "true");
      assert.strictEqual(renameGate.rust_should_run, "true");
      const pushGate = yield* gate(renameHead, "push");
      assert.strictEqual(pushGate.should_run, "true");
      assert.strictEqual(pushGate.rust_should_run, "true");
      const laneGate = "steps.lane-gate.outputs.should_run == 'true'";
      const rustGate = `${laneGate} && steps.lane-gate.outputs.rust_should_run == 'true'`;
      for (const name of ["Install Tauri Linux system dependencies", "Check Rust crate", "Lint Rust crate"]) {
        assert.strictEqual(stepByName(steps, name).if, rustGate, name);
      }
      // build-sidecar.ts and sidecar-ipc-stdio.test.ts read the host target
      // triple from `rustc -vV`, so the toolchain is provisioned whenever the
      // lane runs, ahead of the IPC proof; only the Tauri packages and the
      // cargo steps wait on the crate gate.
      assert.strictEqual(stepByName(steps, "Setup Rust toolchain").if, laneGate);
      assert.isBelow(
        stepIndexByName(steps, "Setup Rust toolchain"),
        stepIndexByName(steps, "Run desktop IPC stdio proof")
      );
      assert.strictEqual(stepByName(steps, "Setup Rust toolchain").with?.components, "clippy");
      assert.strictEqual(
        stepByName(steps, "Setup Rust toolchain").with?.["cache-workspaces"],
        "apps/professional-desktop/src-tauri"
      );
      // The ~500 MB cargo cache restores and saves only when cargo runs (audit M13).
      assert.strictEqual(
        stepByName(steps, "Setup Rust toolchain").with?.cache,
        "${{ steps.lane-gate.outputs.rust_should_run }}"
      );
      assert.include(workflowText, 'eval "$(beep ci change-profile');
      assert.include(workflowText, 'rust_should_run="$desktop_rust_relevant"');
      assert.include(workflowText, "run: cargo check --locked");
      assert.include(workflowText, "run: cargo clippy --locked -- -D warnings");
      assert.include(workflowText, "working-directory: apps/professional-desktop/src-tauri");
      assertUsesAptInstall(stepByName(steps, "Install Tauri Linux system dependencies"), [
        "libwebkit2gtk-4.1-dev",
        "libgtk-3-dev",
        "librsvg2-dev",
        "libayatana-appindicator3-dev",
        "libssl-dev",
        "build-essential",
        "pkg-config",
      ]);
      assert.strictEqual(stepByName(steps, "Install Tauri Linux system dependencies").with?.["deb-cache"], "true");
      // The fetched binary is on PATH before the lane gate and the apt pruning.
      assert.strictEqual(stepByName(steps, "Fetch beep CI binary").uses, FETCH_BEEP_CI_ACTION);
      assert.isBelow(
        stepIndexByName(steps, "Fetch beep CI binary"),
        stepIndexByName(steps, "Determine lane execution")
      );
      // tauri-build needs the sidecar binary, so the cargo steps follow the
      // IPC proof that builds it.
      assert.isBelow(stepIndexByName(steps, "Run desktop IPC stdio proof"), stepIndexByName(steps, "Check Rust crate"));
      assert.isBelow(stepIndexByName(steps, "Check Rust crate"), stepIndexByName(steps, "Lint Rust crate"));
    })
  );

  // TTC ruling 58: the labs lane gained a Turbo input digest without losing its
  // pull-request path gate; pushes still run the full labs set, and the hosted
  // argv carries the --summarize that the digest folds.
  it.effect(
    "keeps the labs lane path gate and its summarized hosted argv",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString9 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"));
      const workflow = parseWorkflowYaml(readFileString9);
      const workflowJobs10 = yield* workflowJobs(workflow);
      const steps = jobSteps(workflowJobs10, "labs");
      const gate = stepRun(steps, "Determine lane execution");

      assert.strictEqual(yamlAt(workflow, ["jobs", "labs", "name"]), "Labs");
      assert.include(gate, 'if [[ "$GITHUB_EVENT_NAME" == "pull_request" ]]; then');
      assert.include(
        gate,
        "grep -Eq '(^apps/labs/|^\\.github/workflows/check\\.yml$|^(bun\\.lock|package\\.json|turbo\\.json)$)'"
      );
      assert.include(gate, "labs_checks=false");
      assert.include(stepRun(steps, "Run Labs lane"), "run_lane ci lane labs --coverage-output .beep/ci-coverage/labs");
      // Coverage Regression needs the dedicated Labs job, while Verify owns Repo Sanity.
      assert.strictEqual(yamlAt(workflow, ["jobs", "verify", "env", "BEEP_CI_LANE_ID"]), "repo-sanity");
    })
  );

  it.effect(
    "detects forbidden lanes in unexpected jobs, declared ids, and legacy matrix entries",
    Effect.fnUntraced(function* () {
      for (const fixture of [
        { id: "coverage", yaml: "jobs:\n  coverage:\n    runs-on: ubuntu-24.04\n    steps: []\n" },
        {
          id: "effect-diagnostics",
          yaml: "jobs:\n  unexpected:\n    env:\n      BEEP_CI_LANE_ID: effect-diagnostics\n      BEEP_CI_LANE_USES_TURBO: false\n    steps: []\n",
        },
        {
          id: "labs",
          yaml: "jobs:\n  unexpected:\n    strategy:\n      matrix:\n        include:\n          - id: labs\n    steps: []\n",
        },
        { id: "coverage", yaml: "jobs:\n  coverage:\n    env:\n      BEEP_CI_LANE_ID: check\n    steps: []\n" },
      ]) {
        const lanes = yield* heavyLaneParameters(parseWorkflowYaml(fixture.yaml));
        const forbidden = A.findFirst(lanes, (lane) => A.contains(lane.ids, fixture.id));
        assert.throws(() => assertNone(forbidden));
      }
    })
  );

  // Audit M15: tier-1 lanes decide before installing. Docs-only diffs (Heavy
  // admission's path rule) skip every lane that reads no documentation, Nix
  // and Ecosystem Contracts are path-gated on their real inputs, and SAST
  // dispatches without the monorepo setup. Audit M14: aggregators never start
  // inside a cancelled run. Pushes keep every lane.
  it.effect(
    "skips docs-only and path-gated tier-1 lanes before any install",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources();
      const jobs = yield* workflowJobs(policy.workflow);
      const gated = LANE_GATED;
      for (const jobId of [
        "verify",
        "labs",
        "lint-shard",
        "test-unit-shard",
        "property-laws-shard",
        "fallow-advisory",
        "jsdoc-ratchet",
        "nix",
      ]) {
        const steps = jobSteps(jobs, jobId);
        const setupIndex = O.getOrThrow(A.findFirstIndex(steps, (step) => step.uses === SETUP_MONOREPO_ACTION));
        const gates = tierOneGates(jobId);
        assert.strictEqual(setupMonorepoStep(jobs, jobId).if, gates.setup, jobId);
        assert.isBelow(stepIndexByName(steps, "Determine lane execution"), setupIndex, jobId);
        assert.strictEqual(stepByName(steps, "Skip lane").if, gates.skip, jobId);
      }
      for (const jobId of [
        "labs",
        "lint-shard",
        "test-unit-shard",
        "property-laws-shard",
        "fallow-advisory",
        "jsdoc-ratchet",
      ]) {
        // Fallow's depth-100 checkout defaults an unclassifiable diff to a full run.
        assert.match(
          stepRun(jobSteps(jobs, jobId), "Determine lane execution"),
          /if \[\[ "\$(?:docs_only|\{docs_only:-false\})" == "true" \]\]; then\n\s+should_run=false/u,
          jobId
        );
      }
      const verifySteps = jobSteps(jobs, "verify");
      const verifyGate = stepRun(verifySteps, "Determine lane execution");
      // Repo Sanity is the required gate for documentation diffs too: the job
      // condition names only the cancel and Change Profile terms, never
      // docs_only, and a docs_only diff takes the documentation path (the home
      // path law and the changeset checks) instead of the lane body.
      assert.strictEqual(
        yamlAt(policy.workflow, ["jobs", "verify", "if"]),
        "${{ !cancelled() && needs.change-profile.result == 'success' }}"
      );
      assert.strictEqual(
        stepByName(verifySteps, "Determine lane execution").env?.DOCS_ONLY,
        "${{ needs.change-profile.outputs.docs_only }}"
      );
      assert.include(
        verifyGate,
        'if [[ "${{ env.BEEP_CI_LANE_ID }}" == "repo-sanity" && "$DOCS_ONLY" == "true" ]]; then\n  should_run=false\n  docs_path=true'
      );
      assert.include(verifyGate, 'echo "docs_path=$docs_path" >> "$GITHUB_OUTPUT"');
      const docsSanity = stepByName(verifySteps, "Check documentation sanity");
      assert.strictEqual(docsSanity.if, "steps.lane-gate.outputs.docs_path == 'true'");
      // The skills lock step of the lane body is skipped, on either path, only when the pull
      // request changes none of the `skills` pattern row's paths; an absent row keeps it.
      assert.include(verifyGate, "skills_lock=true");
      assert.include(verifyGate, "jq -r '.skills // empty'");
      assert.include(verifyGate, 'echo "skills_lock=$skills_lock" >> "$GITHUB_OUTPUT"');
      assert.strictEqual(yamlAt(docsSanity, ["env", "SKILLS_LOCK"]), "${{ steps.lane-gate.outputs.skills_lock }}");
      const docsSanityRun = stepRun(verifySteps, "Check documentation sanity");
      assert.include(docsSanityRun, 'if [[ "$SKILLS_LOCK" == "false" ]]; then');
      assert.include(docsSanityRun, "bun run beep ci lane repo-sanity --docs-only --skip-skills-lock\nelse");
      assert.include(docsSanityRun, "else\n  bun run beep ci lane repo-sanity --docs-only\nfi");
      const laneRun = stepRun(verifySteps, "Run verification lane");
      assert.include(
        laneRun,
        'if [[ "$GITHUB_EVENT_NAME" == "pull_request" && "${{ steps.lane-gate.outputs.skills_lock }}" == "false" ]]; then\n      run_lane ci lane repo-sanity --event-base --changeset-status --skip-skills-lock'
      );
      // A push never passes the skip.
      assert.include(laneRun, "else\n      run_lane ci lane repo-sanity --event-base\n    fi");
      // Codegen and Ecosystem read their path gates from the change-profile pattern data.
      assert.include(verifyGate, "'.lanes[$lane] // empty'");
      assert.include(laneRow("ecosystem"), "^packages/ecosystem/");
      assert.include(
        stepRun(jobSteps(jobs, "coverage-regression"), "Determine comparison execution"),
        '[[ "$docs_only" == "true" ]]'
      );

      const nix = jobSteps(jobs, "nix");
      assert.include(stepRun(nix, "Determine lane execution"), "'.lanes.nix // empty'");
      assert.include(laneRow("nix"), "^flake\\.(nix|lock)$");
      for (const name of ["Install Nix", "Setup Cachix (read-only)", "Run Nix checks"]) {
        assert.strictEqual(stepByName(nix, name).if, gated, name);
      }

      const sast = jobSteps(jobs, "sast");
      assertNone(A.findFirst(sast, (step) => step.uses === SETUP_MONOREPO_ACTION));
      assert.strictEqual(
        stepRun(sast, "Install dependencies for SAST dispatch"),
        "bun install --frozen-lockfile --ignore-scripts"
      );
      assert.include(stepRun(sast, "Run SAST"), "bun run beep ci lane sast");

      // Docs-only (and green-shard) aggregates skip before any install; the exact conditions and their
      // every needs combination are pinned in ci-docs-job-admission.test.ts.
      for (const jobId of ["lint", "test-unit"]) {
        const guard = String(yamlAt(policy.workflow, ["jobs", jobId, "if"]));
        assert.include(guard, "!cancelled() && !(needs.change-profile.result == 'success' && ", jobId);
        assert.include(guard, "needs.change-profile.outputs.docs_only == 'true' && ", jobId);
        assert.include(guard, `needs.${jobId}-shard.result == 'skipped'`, jobId);
      }
    })
  );

  // Release lanes run only on `professional-desktop-v*` tags, so this parse is
  // the standing proof that the ubuntu-22.04 matrix leg prunes the third-party
  // apt sources before its first apt-get update, once checkout has put the
  // script in place.
  it.effect(
    "prunes third-party apt sources before the release desktop Linux apt update",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString12 = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/release-desktop.yml"));
      const workflow = parseWorkflowYaml(readFileString12);
      const workflowJobs13 = yield* workflowJobs(workflow);
      const steps = jobSteps(workflowJobs13, "release-desktop");
      const install = "Install Tauri Linux system dependencies";
      assert.strictEqual(stepByName(steps, install).if, "runner.os == 'Linux'");
      assertUsesAptInstall(stepByName(steps, install), [
        "libwebkit2gtk-4.1-dev",
        "libgtk-3-dev",
        "librsvg2-dev",
        "patchelf",
        "libayatana-appindicator3-dev",
        "build-essential",
        "curl",
        "wget",
        "file",
        "libssl-dev",
      ]);
      assert.strictEqual(stepByName(steps, install).with?.["deb-cache"], "true");
      assert.strictEqual(stepByName(steps, install).with?.["no-install-recommends"], "false");
      const checkoutIndex = O.getOrThrowWith(
        A.findFirstIndex(steps, (step) => Str.startsWith("actions/checkout@")(step.uses ?? "")),
        () => new Error("Job release-desktop declares no checkout step.")
      );
      assert.isBelow(checkoutIndex, stepIndexByName(steps, install));
    })
  );

  // Hosted Ubuntu mirrors return 503 / "Connection failed" on InRelease and
  // "File has unexpected size ... Mirror sync in progress?" for minutes at a
  // time (Check run 44521813535). The shared action retries update and install
  // as one unit a fixed number of times and fails loudly after the last one.
  it.effect(
    "retries apt update and install a bounded number of times through the shared action",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repoRoot = yield* findRepoRoot();
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const actionText = yield* fs.readFileString(`${repoRoot}/.github/actions/apt-install/action.yml`);
      const action = parseWorkflowYaml(actionText);
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(action, ["runs", "steps"]));
      const script = stepRun(actionSteps, "Install apt packages with retries");
      assertPrunesAptSourcesBefore(script, 'apt-get "${apt_options[@]}" -o APT::Update::Error-Mode=any update');
      assert.include(script, "-o Acquire::Retries=3");
      assert.include(script, "-o APT::Keep-Downloaded-Packages=true");

      // setup-monorepo-ci installs poppler-utils through the same action.
      const setupText = yield* fs.readFileString(`${repoRoot}/.github/actions/setup-monorepo-ci/action.yml`);
      const setup = parseWorkflowYaml(setupText);
      const setupSteps = yield* decodeWorkflowSteps(yamlAt(setup, ["runs", "steps"]));
      assertUsesAptInstall(stepByName(setupSteps, "Install native PDF text extraction (apt)"), ["poppler-utils"]);

      const runCase = Effect.fnUntraced(function* (
        failUpdates: number,
        failInstalls: number,
        recommends: string,
        fallbackAttempt = "2",
        budgetSeconds = "1500",
        debCache = "off"
      ) {
        const directory = yield* fs.makeTempDirectoryScoped();
        const work = yield* fs.realPath(directory);
        const stubs = `${work}/bin`;
        yield* fs.makeDirectory(stubs, { recursive: true });
        yield* fs.makeDirectory(`${work}/sources.list.d`, { recursive: true });
        yield* fs.makeDirectory(`${work}/archives`, { recursive: true });
        if (debCache === "on") {
          yield* fs.makeDirectory(`${work}/debs`, { recursive: true });
          yield* fs.writeFileString(`${work}/debs/cached.deb`, "cached");
          yield* fs.writeFileString(`${work}/debs/superseded.deb`, "superseded");
          yield* fs.writeFileString(`${work}/archives/image.deb`, "image");
        }
        yield* fs.writeFileString(
          `${work}/sources.list`,
          "deb http://us-east-2.ec2.archive.ubuntu.com/ubuntu noble main\n"
        );
        yield* fs.writeFileString(
          `${work}/sources.list.d/ubuntu.sources`,
          "URIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: noble\n\nURIs: http://security.ubuntu.com/ubuntu/\n"
        );
        const stub = (name: string, body: string) =>
          Effect.andThen(fs.writeFileString(`${stubs}/${name}`, `#!/usr/bin/bash\n${body}\n`), () =>
            fs.chmod(`${stubs}/${name}`, 0o755)
          );
        yield* stub("beep", 'echo "beep $*" >> "$APT_LOG"');
        yield* stub("sudo", '[[ "$1" == "-n" ]] && shift\nexec "$@"');
        yield* stub("sleep", 'echo "sleep $*" >> "$APT_LOG"');
        yield* stub("timeout", 'echo "timeout $*" >> "$APT_LOG"\nshift 3\nexec "$@"');
        yield* stub(
          "apt-config",
          "echo \"source_list='$APT_STATE/sources.list' source_parts='$APT_STATE/sources.list.d/' archives='$APT_STATE/archives/'\""
        );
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
              'if [[ "$phase" == install ]]; then echo fetched > "$APT_STATE/archives/fetched.deb"; fi',
            ],
            "\n"
          )
        );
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
              APT_INSTALL_TIMEOUT_SECONDS: "900",
              APT_INSTALL_BUDGET_SECONDS: budgetSeconds,
              APT_INSTALL_FALLBACK_ATTEMPT: fallbackAttempt,
              APT_INSTALL_DEB_CACHE_DIR: debCache === "on" ? `${work}/debs` : "",
            },
            extendEnv: false,
            stdout: "pipe",
            stderr: "pipe",
          })
        );
        const [status, stdout] = yield* Effect.all(
          [child.exitCode, child.stdout.pipe(Stream.decodeText(), Stream.mkString)],
          { concurrency: "unbounded" }
        );
        const logText = yield* fs.readFileString(`${work}/log`);
        const log = A.filter(Str.split(logText, "\n"), Str.isNonEmpty);
        const sourcesList = yield* fs.readFileString(`${work}/sources.list`);
        const ubuntuSources = yield* fs.readFileString(`${work}/sources.list.d/ubuntu.sources`);
        const archiveNames = yield* fs.readDirectory(`${work}/archives`);
        const keptNames = debCache === "on" ? yield* fs.readDirectory(`${work}/debs`) : [];
        const archives = A.sort(archiveNames, Order.String);
        const kept = A.sort(keptNames, Order.String);
        return { status: Number(status), stdout, log, sourcesList, ubuntuSources, archives, kept };
      });
      const aptCalls = (log: ReadonlyArray<string>) => A.filter(log, Str.startsWith("apt-get "));
      const updates = (log: ReadonlyArray<string>) => A.filter(aptCalls(log), Str.endsWith(" update")).length;
      const installs = (log: ReadonlyArray<string>) => A.filter(aptCalls(log), Str.includes(" install ")).length;
      const timeouts = (log: ReadonlyArray<string>) =>
        A.map(A.filter(log, Str.startsWith("timeout ")), (line) => A.join(A.take(Str.split(line, " "), 5), " "));
      const sleeps = (log: ReadonlyArray<string>) => A.filter(log, Str.startsWith("sleep "));

      // Two mirror failures on update, then success: three updates, one install, doubling pauses.
      const recovered = yield* runCase(2, 0, "true");
      assert.strictEqual(recovered.status, 0);
      assert.strictEqual(recovered.log[0], "beep ci prune-apt");
      assert.strictEqual(updates(recovered.log), 3);
      assert.strictEqual(installs(recovered.log), 1);
      assert.deepStrictEqual(sleeps(recovered.log), ["sleep 15", "sleep 30"]);
      assert.include(
        A.findFirst(aptCalls(recovered.log), Str.includes(" install ")).pipe(O.getOrElse(constant(""))),
        "install -y --no-install-recommends poppler-utils libssl-dev"
      );
      assert.include(recovered.stdout, "::warning::apt-install: attempt 2 of 5 failed");
      assert.include(
        recovered.stdout,
        "::warning::apt-install: attempt 2 of 5 falls back from the regional mirror to http://archive.ubuntu.com/ubuntu/"
      );
      assert.strictEqual(recovered.sourcesList, "deb http://archive.ubuntu.com/ubuntu/ noble main\n");
      assert.strictEqual(
        recovered.ubuntuSources,
        "URIs: http://archive.ubuntu.com/ubuntu/\nSuites: noble\n\nURIs: http://security.ubuntu.com/ubuntu/\n"
      );
      assert.deepStrictEqual(timeouts(recovered.log), [
        "timeout --signal=TERM --kill-after=15s 180s apt-get",
        "timeout --signal=TERM --kill-after=15s 180s apt-get",
        "timeout --signal=TERM --kill-after=15s 180s apt-get",
        "timeout --signal=TERM --kill-after=15s 900s apt-get",
      ]);

      // A failed install starts the next attempt from update, and the recommends flag is optional.
      const reinstalled = yield* runCase(0, 1, "false", "0");
      assert.strictEqual(reinstalled.status, 0);
      assert.notInclude(reinstalled.stdout, "falls back");
      assert.strictEqual(reinstalled.sourcesList, "deb http://us-east-2.ec2.archive.ubuntu.com/ubuntu noble main\n");
      assert.strictEqual(updates(reinstalled.log), 2);
      assert.strictEqual(installs(reinstalled.log), 2);
      assertTrue(
        A.every(
          A.filter(aptCalls(reinstalled.log), Str.includes(" install ")),
          (line) => !Str.includes("--no-install-recommends")(line)
        )
      );

      // A mirror that never recovers fails the step after exactly three attempts, with an error annotation.
      const exhausted = yield* runCase(99, 0, "true");
      assert.strictEqual(exhausted.status, 1);
      assert.strictEqual(updates(exhausted.log), 5);
      assert.strictEqual(installs(exhausted.log), 0);
      assert.deepStrictEqual(sleeps(exhausted.log), ["sleep 15", "sleep 30", "sleep 60", "sleep 120"]);
      assert.include(exhausted.stdout, "::error::apt-install: apt-get update and install failed after 5 attempts");

      assert.notInclude(recovered.stdout, "cached .deb archives");
      assert.deepStrictEqual(recovered.archives, ["fetched.deb"]);

      const cachedDebs = yield* runCase(0, 0, "true", "2", "1500", "on");
      assert.strictEqual(cachedDebs.status, 0);
      assert.include(cachedDebs.stdout, "apt-install: restored 2 cached .deb archives into ");
      assert.include(cachedDebs.stdout, "apt-install: kept 2 .deb archives in ");
      assert.notInclude(cachedDebs.stdout, "kept no .deb archives");
      assertTrue(A.some(aptCalls(cachedDebs.log), Str.endsWith(" autoclean")));
      assert.deepStrictEqual(cachedDebs.archives, ["cached.deb", "fetched.deb", "image.deb"]);
      assert.deepStrictEqual(cachedDebs.kept, ["cached.deb", "fetched.deb"]);

      const cachedFailure = yield* runCase(99, 0, "true", "2", "70", "on");
      assert.strictEqual(cachedFailure.status, 1);
      assert.deepStrictEqual(cachedFailure.kept, ["cached.deb", "superseded.deb"]);

      const keyStep = stepByName(actionSteps, "Resolve apt deb cache key");
      const restoreStep = stepByName(actionSteps, "Restore apt deb cache");
      const saveStep = stepByName(actionSteps, "Save apt deb cache");
      assert.strictEqual(keyStep.if, "inputs.deb-cache == 'true'");
      assert.strictEqual(restoreStep.uses, "actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9");
      assert.strictEqual(saveStep.uses, "actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9");
      assert.strictEqual(saveStep.if, "inputs.deb-cache == 'true' && steps.deb-cache.outputs.cache-hit != 'true'");
      assert.include(
        stepRun(actionSteps, "Resolve apt deb cache key"),
        'echo "key=${prefix}${ImageVersion:-unversioned}"'
      );
      assert.isBelow(
        stepIndexByName(actionSteps, "Restore apt deb cache"),
        stepIndexByName(actionSteps, "Install apt packages with retries")
      );
      assert.isBelow(
        stepIndexByName(actionSteps, "Install apt packages with retries"),
        stepIndexByName(actionSteps, "Save apt deb cache")
      );

      const outOfBudget = yield* runCase(99, 0, "true", "2", "70");
      assert.strictEqual(outOfBudget.status, 1);
      assert.strictEqual(updates(outOfBudget.log), 1);
      assert.deepStrictEqual(sleeps(outOfBudget.log), []);
      assert.match(
        O.getOrElse(A.head(timeouts(outOfBudget.log)), constant("")),
        /^timeout --signal=TERM --kill-after=15s (?:69|70)s apt-get$/u
      );
      assert.include(outOfBudget.stdout, "::error::apt-install: the 70s budget leaves no room for attempt 2");
    })
  );

  // Quality-lane audit D13 (revised in PR #1054 review): the workflow gates
  // Storybook only on docs_only and lets the lane decide through Turbo's
  // dependency-aware affected probe, restores the Playwright browser cache on
  // every event, and saves it only on trusted pushes. A path profile cannot
  // see transitive workspace dependencies, so none is emitted for Storybook.
  // The browser cache is keyed on the resolved Playwright version (audit M13):
  // a bun.lock key stored a new Chromium on every lockfile change.
  it.effect(
    "gates Storybook browser setup on dependency selection and keeps the browser cache push-saved",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const cliEntry = path.join(repoRoot, CI_ENTRY);
      const workflowText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/storybook.yml"));
      const workflow = parseWorkflowYaml(workflowText);
      const git = gitIn(tempRoot);
      const profile = (eventName: string) => changeProfile(cliEntry, tempRoot, eventName);

      git(["init"]);
      git(["config", "user.email", "ci-profile@example.test"]);
      git(["config", "user.name", "CI Profile Test"]);
      git(["config", "commit.gpgsign", "false"]);
      yield* fs.writeFileString(path.join(tempRoot, "README.md"), "# baseline\n");
      git(["add", "."]);
      git(["commit", "-m", "baseline"]);
      git(["update-ref", "refs/remotes/origin/main", git(["rev-parse", "HEAD"])]);
      yield* fs.makeDirectory(path.join(tempRoot, "packages/foundation/schema/src"), { recursive: true });
      yield* fs.writeFileString(path.join(tempRoot, "packages/foundation/schema/src/index.ts"), "export {};\n");
      git(["add", "."]);
      git(["commit", "-m", "schema change"]);

      for (const eventName of ["pull_request", "push"]) {
        const emitted = profile(eventName);
        assert.notProperty(emitted, "storybook_relevant", eventName);
        assert.strictEqual(emitted.goals_only, "false", eventName);
      }
      assert.notInclude(workflowText, "storybook_relevant");
      const workflowJobs14 = yield* workflowJobs(workflow);
      const steps = jobSteps(workflowJobs14, "storybook");
      const setupGate = "steps.lane-gate.outputs.should_run == 'true'";
      assert.strictEqual(stepByName(steps, "Setup monorepo CI").if, setupGate);
      assert.strictEqual(stepByName(steps, "Select Storybook before browser provisioning").if, setupGate);
      const gate = "steps.storybook-selection.outputs.should_run == 'true'";
      for (const name of [
        "Resolve Playwright version",
        "Restore Playwright Chromium cache",
        "Install Playwright Chromium",
        "Run Storybook lane",
      ]) {
        assert.strictEqual(stepByName(steps, name).if, gate, name);
      }
      assertPrunesAptSourcesBefore(
        stepRun(steps, "Install Playwright Chromium"),
        "bunx playwright install --with-deps chromium"
      );
      const upload = stepByName(steps, "Upload Storybook static artifact");
      assert.strictEqual(upload.if, `${gate} && hashFiles('apps/storybook/storybook-static/index.html') != ''`);
      assert.strictEqual(upload.with?.["if-no-files-found"], "error");
      assert.include(workflowText, 'if [[ "$docs_only" == "true" ]]; then');
      assert.include(workflowText, 'shape_args+=(--affected --base "origin/${GITHUB_BASE_REF:-main}")');
      const restore = stepByName(steps, "Restore Playwright Chromium cache");
      const save = stepByName(steps, "Save Playwright Chromium cache");
      assert.include(stepRun(steps, "Resolve Playwright version"), "bunx playwright --version");
      assert.isBelow(stepIndexByName(steps, "Setup monorepo CI"), stepIndexByName(steps, "Resolve Playwright version"));
      assert.strictEqual(restore.with?.path, "~/.cache/ms-playwright");
      assert.strictEqual(
        restore.with?.key,
        "playwright-chromium-${{ runner.os }}-${{ steps.playwright-version.outputs.version }}"
      );
      assert.isUndefined(restore.with?.["restore-keys"]);
      assert.include(save.if, "github.event_name == 'push'");
      assert.strictEqual(save.with?.key, restore.with?.key);
      assert.isBelow(
        stepIndexByName(steps, "Install Playwright Chromium"),
        stepIndexByName(steps, "Save Playwright Chromium cache")
      );
      assert.isBelow(
        stepIndexByName(steps, "Save Playwright Chromium cache"),
        stepIndexByName(steps, "Run Storybook lane")
      );
      assert.strictEqual(yamlAt(workflow, ["jobs", "storybook", "name"]), "Storybook");
      assert.strictEqual(
        yamlAt(workflow, ["jobs", "storybook", "environment"]),
        "${{ github.event_name == 'push' && 'turbo-cache-write' || null }}"
      );
    })
  );

  it.effect(
    "keeps the legacy non-ephemeral burst launcher retired",
    Effect.fnUntraced(function* (ctx) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const checkoutInventory = yield* currentCheckoutInventory;
      yield* skipWhenCheckoutDirectoryPruned(ctx, checkoutInventory, repoRoot, "goals/speed-loop/ops/runner-burst", [
        "goals/speed-loop/ops/runner-burst/README.md",
        "goals/speed-loop/ops/runner-burst/teardown-burst-runners.sh",
      ]);
      const burstRoot = path.join(repoRoot, "goals/speed-loop/ops/runner-burst");
      const readDirectory15 = yield* fs.readDirectory(burstRoot);
      const entries = A.sort(readDirectory15, Order.String);
      const readme = yield* fs.readFileString(path.join(burstRoot, "README.md"));

      assert.deepStrictEqual(entries, ["README.md", "teardown-burst-runners.sh"]);
      assert.include(readme, "The manual launch path was retired");
      assert.include(readme, "there is no break-glass launch exception");
    })
  );

  it.effect(
    "keeps every hand-copied Turbo credential and secret inventory out of the workflows",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources();

      assert.isUndefined(yamlAt(policy.workflow, ["on", "pull_request_target"]));
      assert.isDefined(yamlAt(policy.workflow, ["on", "pull_request"]));
      // No workflow hand-copies the credential tuple any more: the selection
      // lives once in packages/tooling/tool/cli/src/commands/Ci/CiOperational.service.ts behind the composite action. The
      // only secret references left are the explicit input pass-throughs the
      // policy allowlists; `toJSON(secrets)` never reaches a step input, so a
      // job's log header cannot inventory the repository's secret names.
      for (const [name, text] of [
        ["check.yml", policy.workflowText],
        ["heavy.yml", policy.heavyWorkflowText],
        ["storybook.yml", policy.storybookText],
      ] as const) {
        assertNoInlineCredentialTuple(name, text);
      }
    })
  );

  it.effect(
    "maps each explicit setup-monorepo-ci secret input onto the policy script's allowlist",
    Effect.fnUntraced(function* () {
      const { action, actionText, jobEnvScriptText } = yield* readCredentialPolicySources();

      assert.include(actionText, "run: bun run beep ci job-env");
      assert.include(actionText, "BEEP_CI_HEAD_REPOSITORY: ${{ github.event.pull_request.head.repo.full_name }}");
      // The action maps each explicit input to BEEP_CI_SECRET_<NAME>; the
      // script's allowlist names the same secrets.
      assert.notInclude(actionText, "toJSON(secrets)");
      assert.isUndefined(yamlAt(action, ["inputs", "repository-secrets"]));
      const decodedWorkflowSteps = yield* decodeWorkflowSteps(yamlAt(action, ["runs", "steps"]));
      const exportEnvironment = stepEnvironment(stepByName(decodedWorkflowSteps, "Export job environment"));
      assert.isUndefined(exportEnvironment.BEEP_CI_SECRETS_JSON);
      for (const [input, name] of SECRET_INPUTS) {
        assert.strictEqual(yamlAt(action, ["inputs", input, "default"]), "", input);
        assert.strictEqual(exportEnvironment[`BEEP_CI_SECRET_${name}`], `\${{ inputs.${input} }}`, input);
        assert.include(jobEnvScriptText, `"${name}"`, name);
      }
    })
  );

  it.effect(
    "routes every Turbo job's cache credentials through the single setup-monorepo-ci policy",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources();

      for (const [jobs, jobId, appSecrets] of yield* turboJobTable(policy)) {
        assertTurboJobSetup(jobs, jobId, appSecrets);
      }
    })
  );

  it.effect(
    "saves the Turbo cache only on push, with Build dispatched from heavy.yml",
    Effect.fnUntraced(function* () {
      const policy = yield* readCredentialPolicySources();
      const { workflow, heavyWorkflow, heavyWorkflowText } = policy;

      // Pull requests never publish a cache entry. The SHA-keyed post-lane
      // Turbo fallback was write-only (audit M13: 589 entries, 7.4 GB, zero
      // restores), so the main Docgen cache, the main Turbo build snapshot and
      // the push-only Playwright browsers are the only saves left, all
      // push-gated.
      const checkJobs = yield* workflowJobs(workflow);
      const heavyJobs = yield* workflowJobs(heavyWorkflow);
      const storybookJobs = yield* workflowJobs(policy.storybook);
      assert.deepStrictEqual(cacheSaveSteps(checkJobs), []);
      assert.deepStrictEqual(
        cacheSaveSteps(heavyJobs),
        A.flatMap(["verify", "check", "docgen", "doctest", "build"], (job) => [
          `${job}/Save main Docgen Turbo cache`,
          `${job}/Save main Turbo build cache`,
        ])
      );
      assert.deepStrictEqual(cacheSaveSteps(storybookJobs), ["storybook/Save Playwright Chromium cache"]);
      assert.include(
        stepByName(jobSteps(heavyJobs, "verify"), "Save main Docgen Turbo cache").if,
        "github.event_name == 'push'"
      );
      // Quality-lane audit D12: Build runs on pull requests (affected-scoped,
      // remote-cache read) and keeps the write environment for pushes only.
      // It dispatches from heavy.yml: the beep-ec2-heavy runner group admits
      // heavy.yml@main on pull requests, never a job declared in check.yml.
      assert.isUndefined(yamlAt(workflow, ["jobs", "build"]));
      assert.strictEqual(
        yamlAt(heavyWorkflow, ["jobs", "verify", "environment"]),
        "${{ github.event_name == 'push' && inputs.admitted && 'turbo-cache-write' || null }}"
      );
      const heavyLaneParameters16 = yield* heavyLaneParameters(heavyWorkflow);
      const buildLane = O.getOrThrowWith(
        A.findFirst(heavyLaneParameters16, (lane) => lane.id === "build"),
        () => new Error("heavy.yml declares no build lane.")
      );
      assert.strictEqual(buildLane.name, "Build");
      assert.strictEqual(buildLane.uses_turbo, "true");
      // Effect rules run inside the patched tsrs typecheck, so the standalone
      // diagnostics matrix lane is retired.
      const heavyLaneParameters17 = yield* heavyLaneParameters(heavyWorkflow);
      assertNone(A.findFirst(heavyLaneParameters17, (lane) => A.contains(lane.ids, "effect-diagnostics")));
      assertNone(A.findFirst(heavyLaneParameters17, (lane) => A.contains(lane.ids, "labs")));
      assert.notInclude(heavyWorkflowText, "run_lane ci lane effect-diagnostics");
      assert.notInclude(heavyWorkflowText, "commands/Quality/EffectDiagnostics.ts");
      // Test Integration runs as hosted check.yml partitions since 2026-11-09, never on this pool.
      assert.include(heavyWorkflowText, "check|build)");
      assert.notInclude(heavyWorkflowText, "BEEP_CI_LANE_ID: test-integration");
    })
  );

  it.effect(
    "keeps the lane shapes the workflows hand to the CLI",
    Effect.fnUntraced(function* () {
      const { workflowText, heavyWorkflowText } = yield* readCredentialPolicySources();

      assert.include(workflowText, 'eval "$(beep ci change-profile');
      assert.include(workflowText, 'if [[ "$docs_only" == "true" ]]');
      // Heavy lanes decide at job level only (goals/heavy-pool-diet slice 6): no in-VM lane gate.
      assert.notInclude(heavyWorkflowText, "Determine lane execution");
      assert.notInclude(heavyWorkflowText, "steps.lane-gate");
      assert.include(workflowText, "- name: Skip lane");
      // The heavy lane ids live in heavy.yml; check.yml's verify matrix keeps
      // only arms for the ids it declares.
      assert.notInclude(workflowText, "check|test-integration|coverage)");
      assert.notInclude(workflowText, "lint-policy|codegen|ecosystem)");
      assert.include(workflowText, "codegen|ecosystem)");
      // typos runs inside Lint Policy (heavy.yml), lefthook, and check.yml's Docs
      // Policy job for docs_only pull requests, pinned to the same release.
      const typosPins = (text: string) =>
        A.dedupe(O.getOrElse(Str.match(/typos-cli@[0-9.]+/gu)(text), () => A.empty<string>()));
      assert.deepStrictEqual(typosPins(workflowText), typosPins(heavyWorkflowText));
      assert.lengthOf(typosPins(heavyWorkflowText), 1);
      assert.notInclude(workflowText, "install_typos");
    })
  );

  it.effect(
    "orders the required heavy lanes first and skips heavy lanes at job level (ruleset parity ledger)",
    Effect.fnUntraced(function* () {
      const { workflow, heavyWorkflow, heavyWorkflowText } = yield* readCredentialPolicySources();
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const contexts = yield* fs
        .readFileString(path.join(repoRoot, "standards/branch-protection-contexts.json"))
        .pipe(Effect.flatMap(decodeBranchProtectionContexts));
      const heavyJobs = yield* decodeYamlRecord(yamlAt(heavyWorkflow, ["jobs"]));
      const checkJobs = yield* decodeYamlRecord(yamlAt(workflow, ["jobs"]));
      const jobText = (jobs: unknown, job: string, key: string): string => {
        const value = yamlAt(jobs, [job, key]);
        return typeof value === "string" ? value : "";
      };
      // Every heavy lane job: a literal name (GitHub keeps a skipped job's context only for a literal
      // name), no matrix, and a job-level guard that skips its own id from `lane_skips` and, on a pull
      // request, from `route_skips` before a Spot VM boots (HOST-06).
      const laneJobs = A.filter(R.keys(heavyJobs), (job) =>
        A.contains(HEAVY_LANE_IDS, yamlAt(heavyJobs, [job, "env", "BEEP_CI_LANE_ID"]))
      );
      assert.lengthOf(laneJobs, A.length(HEAVY_LANE_IDS));
      for (const job of laneJobs) {
        const lane = String(yamlAt(heavyJobs, [job, "env", "BEEP_CI_LANE_ID"]));
        const name = jobText(heavyJobs, job, "name");
        const guard = jobText(heavyJobs, job, "if");
        assert.notInclude(name, "${{", job);
        assert.strictEqual(name, yamlAt(heavyJobs, [job, "env", "BEEP_CI_LANE_NAME"]), job);
        assert.isUndefined(yamlAt(heavyJobs, [job, "strategy"]), job);
        assert.include(guard, `!contains(format(',{0},', inputs.lane_skips), ',${lane},')`, job);
        assert.include(
          guard,
          `(github.event_name != 'pull_request' || !contains(format(',{0},', inputs.route_skips), ',${lane},'))`,
          job
        );
      }
      // Ruling D11: Lint Policy needs exactly the required lanes and still reports when one fails or skips.
      assert.deepStrictEqual(yamlAt(heavyJobs, ["verify", "needs"]), ["check", "docgen", "doctest"]);
      assertTrue(Str.startsWith("${{ !cancelled() && ")(jobText(heavyJobs, "verify", "if")));
      assert.isUndefined(yamlAt(heavyJobs, ["build", "needs"]));
      for (const job of ["check", "docgen", "doctest"]) {
        assert.isUndefined(yamlAt(heavyJobs, [job, "needs"]), job);
      }
      // The input is additive (empty default) so callers that predate it keep today's behaviour.
      assert.deepStrictEqual(yamlAt(heavyWorkflow, ["on", "workflow_call", "inputs", "lane_skips", "default"]), "");
      // Slice 6 retired the in-VM gate: no lane greps the diff or runs a change profile in the VM, so
      // Heavy Admission (on HEAVY_DOCGEN_RELEVANT_SOURCE) is the only decider.
      assert.notInclude(heavyWorkflowText, HEAVY_DOCGEN_RELEVANT_SOURCE);
      assert.notInclude(heavyWorkflowText, "beep ci change-profile");
      assert.notInclude(heavyWorkflowText, "should_run");
      // Ruleset parity ledger: every required `Heavy / *` context maps to one literal-named job,
      // either a heavy.yml lane job called through check.yml's `Heavy` caller or a check.yml job
      // that reports the full context itself.
      const heavyContexts = A.filter(contexts.requiredStatusChecks, Str.startsWith("Heavy / "));
      assert.isAbove(A.length(heavyContexts), 0);
      for (const context of heavyContexts) {
        const lane = Str.slice(Str.length("Heavy / "))(context);
        const heavyOwners = A.filter(laneJobs, (job) => jobText(heavyJobs, job, "name") === lane);
        const checkOwners = A.filter(R.keys(checkJobs), (job) => jobText(checkJobs, job, "name") === context);
        assert.lengthOf([...heavyOwners, ...checkOwners], 1, context);
      }
      assert.strictEqual(jobText(checkJobs, "heavy", "name"), "Heavy");
    })
  );

  it.effect(
    "gives same-repository pull requests and main schedule or dispatch runs read-only cache access while forks and other events stay local-only",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const secrets = {
        TURBO_TOKEN: "write-token",
        TURBO_READ_TOKEN: "read-token",
        DATABASE_URL: "postgres://push-only",
        AUTH_SECRET: "auth-secret\nwith newline",
        UNRELATED_SECRET: "never exported",
      };
      // The composite action hands the script one BEEP_CI_SECRET_<NAME>
      // variable per explicit input; the allowlist still decides what is
      // exported, so UNRELATED_SECRET stays out even when it is present.
      const secretEnvironment = (values: Readonly<Record<string, string>>) =>
        R.mapKeys(values, (name) => `BEEP_CI_SECRET_${name}`);
      let scenario = 0;
      const jobEnvText = Effect.fnUntraced(function* (input: {
        readonly eventName: string;
        readonly headRepository: string;
        readonly turboRemoteCache: boolean;
        readonly appSecrets: boolean;
        readonly turboApi?: string;
        readonly ref?: string;
        readonly secrets?: Readonly<Record<string, string>>;
      }) {
        scenario += 1;
        const outputPath = path.join(tempRoot, `job-env-${scenario}.txt`);
        yield* fs.writeFileString(outputPath, "");
        const result = Bun.spawnSync(["bun", "run", "beep", "ci", "job-env"], {
          cwd: repoRoot,
          env: {
            ...R.map(process.env, (value, name) => (Str.startsWith("BEEP_CI_SECRET_")(name) ? "" : value)),
            ...secretEnvironment(input.secrets ?? secrets),
            GITHUB_EVENT_NAME: input.eventName,
            GITHUB_REF: input.ref ?? "",
            GITHUB_REPOSITORY: "beep-effect/beep-effect",
            GITHUB_ENV: outputPath,
            BEEP_CI_HEAD_REPOSITORY: input.headRepository,
            BEEP_CI_TURBO_REMOTE_CACHE: input.turboRemoteCache ? "true" : "false",
            BEEP_CI_APP_SECRETS: input.appSecrets ? "true" : "false",
            BEEP_CI_TURBO_API: input.turboApi ?? "https://cache.example.test",
            BEEP_CI_TURBO_TEAM: "team_beep",
          },
          stderr: "pipe",
          stdout: "pipe",
        });
        assert.strictEqual(result.exitCode, 0, result.stderr.toString());
        const stdout = result.stdout.toString();
        assert.notInclude(stdout, "write-token");
        assert.notInclude(stdout, "read-token");
        assert.notInclude(stdout, "postgres://");
        return yield* fs.readFileString(outputPath);
      });
      const jobEnv = (input: Parameters<typeof jobEnvText>[0]) => jobEnvText(input).pipe(Effect.map(parseGithubEnv));
      // The exact GITHUB_ENV bytes the script wrote for a push and a same-repository pull
      // request before main schedule and dispatch runs gained read access: that grant must
      // not change either event's output by a byte.
      const githubEnvText = (entries: ReadonlyArray<readonly [string, string]>): string =>
        A.join(
          A.map(entries, ([name, value]) => `${name}<<EFFECTED_EOF\n${value}\nEFFECTED_EOF\n`),
          ""
        );
      const blankAppSecrets = A.map(
        [
          "DATABASE_URL_UNPOOLED",
          "EMAIL_RESEND_API_KEY",
          "AUTH_SECRET",
          "BETTER_AUTH_SECRET",
          "BETTER_AUTH_URL",
          "SECURITY_TRUSTED_ORIGINS",
          "LIVEBLOCKS_SECRET_KEY",
        ],
        (name) => [name, ""] as const
      );
      const pinnedSecrets = {
        TURBO_TOKEN: "write-token",
        TURBO_READ_TOKEN: "read-token",
        DATABASE_URL: "postgres://push-only",
      };
      const pinnedPush = yield* jobEnvText({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: true,
        ref: "refs/heads/main",
        secrets: pinnedSecrets,
      });
      assert.strictEqual(
        pinnedPush,
        githubEnvText([
          ["TURBO_API", "https://cache.example.test"],
          ["TURBO_TOKEN", "write-token"],
          ["TURBO_TEAM", "team_beep"],
          ["TURBO_CACHE", "local:rw,remote:rw"],
          ["TURBO_LOG_ORDER", "stream"],
          ["BEEP_CI_TURBO_REMOTE_MODE", "read-write (trusted push)"],
          ["DATABASE_URL", "postgres://push-only"],
          ...blankAppSecrets,
        ])
      );
      const pinnedPullRequest = yield* jobEnvText({
        eventName: "pull_request",
        headRepository: "beep-effect/beep-effect",
        turboRemoteCache: true,
        appSecrets: true,
        ref: "refs/pull/1/merge",
        secrets: pinnedSecrets,
      });
      assert.strictEqual(
        pinnedPullRequest,
        githubEnvText([
          ["TURBO_API", "https://cache.example.test"],
          ["TURBO_TOKEN", "read-token"],
          ["TURBO_TEAM", "team_beep"],
          ["TURBO_CACHE", "local:rw,remote:r"],
          ["TURBO_LOG_ORDER", "stream"],
          ["BEEP_CI_TURBO_REMOTE_MODE", "read-only (same-repository pull request)"],
          ["DATABASE_URL", ""],
          ...blankAppSecrets,
        ])
      );

      // A scheduled or dispatched run on refs/heads/main reads with the read token,
      // never writes and never receives application secrets; the same events on any
      // other ref stay local-only.
      for (const eventName of ["schedule", "workflow_dispatch"]) {
        const mainRun = yield* jobEnv({
          eventName,
          headRepository: "",
          turboRemoteCache: true,
          appSecrets: true,
          ref: "refs/heads/main",
        });
        assert.strictEqual(mainRun.TURBO_TOKEN, "read-token", eventName);
        assert.strictEqual(mainRun.TURBO_CACHE, "local:rw,remote:r", eventName);
        assert.strictEqual(mainRun.BEEP_CI_TURBO_REMOTE_MODE, "read-only (main schedule or dispatch)", eventName);
        assert.strictEqual(mainRun.DATABASE_URL, "", eventName);
        const branchRun = yield* jobEnv({
          eventName,
          headRepository: "",
          turboRemoteCache: true,
          appSecrets: false,
          ref: "refs/heads/feature",
        });
        assert.strictEqual(branchRun.TURBO_TOKEN, "", eventName);
        assert.strictEqual(branchRun.TURBO_API, "", eventName);
        assert.strictEqual(branchRun.TURBO_CACHE, "local:rw", eventName);
      }

      const push = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: true,
      });
      assert.strictEqual(push.TURBO_TOKEN, "write-token");
      assert.strictEqual(push.TURBO_CACHE, "local:rw,remote:rw");
      assert.strictEqual(push.TURBO_API, "https://cache.example.test");
      assert.strictEqual(push.TURBO_TEAM, "team_beep");
      assert.strictEqual(push.TURBO_LOG_ORDER, "stream");
      assert.strictEqual(push.DATABASE_URL, "postgres://push-only");
      assert.strictEqual(push.AUTH_SECRET, "auth-secret\nwith newline");
      assert.strictEqual(push.BETTER_AUTH_URL, "");
      assert.isUndefined(push.UNRELATED_SECRET);

      const sameRepositoryPullRequest = yield* jobEnv({
        eventName: "pull_request",
        headRepository: "beep-effect/beep-effect",
        turboRemoteCache: true,
        appSecrets: true,
      });
      assert.strictEqual(sameRepositoryPullRequest.TURBO_TOKEN, "read-token");
      assert.strictEqual(sameRepositoryPullRequest.TURBO_CACHE, "local:rw,remote:r");
      assert.strictEqual(sameRepositoryPullRequest.TURBO_API, "https://cache.example.test");
      assert.strictEqual(sameRepositoryPullRequest.DATABASE_URL, "");
      assert.strictEqual(sameRepositoryPullRequest.AUTH_SECRET, "");

      const forkPullRequest = yield* jobEnv({
        eventName: "pull_request",
        headRepository: "someone-else/beep-effect",
        turboRemoteCache: true,
        appSecrets: true,
      });
      assert.strictEqual(forkPullRequest.TURBO_TOKEN, "");
      assert.strictEqual(forkPullRequest.TURBO_API, "");
      assert.strictEqual(forkPullRequest.TURBO_TEAM, "");
      assert.strictEqual(forkPullRequest.TURBO_CACHE, "local:rw");
      assert.strictEqual(forkPullRequest.DATABASE_URL, "");

      const partialTuple = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: false,
        turboApi: "",
      });
      assert.strictEqual(partialTuple.TURBO_TOKEN, "");
      assert.strictEqual(partialTuple.TURBO_CACHE, "local:rw");
      assert.isUndefined(partialTuple.DATABASE_URL);

      const turboOnly = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: false,
      });
      assert.strictEqual(turboOnly.TURBO_TOKEN, "write-token");
      assert.isUndefined(turboOnly.DATABASE_URL);

      const emptySecrets = yield* jobEnv({
        eventName: "push",
        headRepository: "",
        turboRemoteCache: true,
        appSecrets: true,
        secrets: {},
      });
      assert.strictEqual(emptySecrets.TURBO_CACHE, "local:rw");
      assert.strictEqual(emptySecrets.DATABASE_URL, "");
    })
  );

  // Audit M13: nothing ever restored the SHA-keyed local fallback (589
  // entries, 7.4 GB, zero restores on 2026-11-02), so the composite action
  // neither restores nor saves an Actions cache and takes no cache inputs.
  it.effect(
    "keeps the setup action free of Actions cache steps and their inputs",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const actionText = yield* fs.readFileString(path.join(repoRoot, ".github/actions/setup-monorepo-ci/action.yml"));
      const checkText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/check.yml"));
      const heavyText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"));
      const action = parseWorkflowYaml(actionText);
      const check = parseWorkflowYaml(checkText);
      const heavy = parseWorkflowYaml(heavyText);

      const retiredInputs = ["cache-turbo", "cache-write", "turbo-cache-key-suffix"];
      for (const input of retiredInputs) {
        assert.isUndefined(yamlAt(action, ["inputs", input]), input);
      }
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(action, ["runs", "steps"]));
      assertNone(A.findFirst(actionSteps, (step) => Str.startsWith("actions/cache")(step.uses ?? "")));
      assert.isBelow(
        stepIndexByName(actionSteps, "Install dependencies"),
        stepIndexByName(actionSteps, "Export job environment")
      );
      assert.isBelow(
        stepIndexByName(actionSteps, "Free runner disk"),
        stepIndexByName(actionSteps, "Install dependencies")
      );
      const readDirectory19 = yield* fs.readDirectory(path.join(repoRoot, ".github/workflows"));
      const workflowFiles = A.filter(readDirectory19, Str.endsWith(".yml"));
      for (const file of workflowFiles) {
        const text = yield* fs.readFileString(path.join(repoRoot, ".github/workflows", file));
        for (const input of retiredInputs) {
          assert.notInclude(text, `${input}:`, `${file} passes the retired ${input} input`);
        }
      }

      // Disk cleanup is the composite action's job now; the shards keep the
      // 64 GiB short-circuit and the matrix lanes always clean.
      const checkJobs = yield* workflowJobs(check);
      const heavyJobs = yield* workflowJobs(heavy);
      assert.notInclude(checkText, "Free runner disk");
      assert.notInclude(heavyText, "Free runner disk");
      // Repo Sanity's documentation path skips the cleanup and the application
      // secrets; every full lane run keeps both.
      const lawOnlyLight = "${{ steps.lane-gate.outputs.docs_path == 'true' && 'false' || 'true' }}";
      assert.strictEqual(setupMonorepoInputs(checkJobs, "verify")["free-disk"], lawOnlyLight);
      assert.strictEqual(setupMonorepoInputs(checkJobs, "verify")["app-secrets"], lawOnlyLight);
      assert.strictEqual(setupMonorepoInputs(checkJobs, "labs")["free-disk"], "true");
      assert.strictEqual(setupMonorepoInputs(checkJobs, "lint-shard")["free-disk-min-gib"], "64");
      assert.strictEqual(setupMonorepoInputs(checkJobs, "test-unit-shard")["free-disk-min-gib"], "64");
      assert.strictEqual(setupMonorepoInputs(checkJobs, "fallow-advisory")["free-disk"], "true");
      assert.strictEqual(setupMonorepoInputs(heavyJobs, "verify")["free-disk"], "true");
    })
  );

  it.effect(
    "keeps pull request Docgen cache access restore-only",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const workflowText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"));
      const workflow = parseWorkflowYaml(workflowText);
      const jobs = yield* workflowJobs(workflow);
      const setup = setupMonorepoStep(jobs, "verify");
      assert.strictEqual(setup.with?.["turbo-remote-cache"], "${{ env.BEEP_CI_LANE_USES_TURBO }}");
      assert.strictEqual(yamlAt(workflow, ["jobs", "verify", "env", "BEEP_DOCGEN_CONCURRENCY"]), "3");
      // Goals-only and Docgen skips are job-level since goals/heavy-pool-diet slice 6; no in-VM gate.
      assert.notInclude(workflowText, "goals_only");
      assert.notInclude(workflowText, "- name: Skip lane");
      const heavyLaneParameters20 = yield* heavyLaneParameters(workflow);
      assert.strictEqual(
        O.getOrThrow(A.findFirst(heavyLaneParameters20, (lane) => lane.id === "docgen")).docgen_concurrency,
        "6"
      );
      const steps = jobSteps(jobs, "verify");
      const restore = stepByName(steps, "Restore main Docgen Turbo cache");
      const save = stepByName(steps, "Save main Docgen Turbo cache");

      assert.include(restore.if, "github.event_name == 'pull_request'");
      assert.strictEqual(restore.uses, "actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9");
      assert.strictEqual(restore.with?.path, ".turbo/cache");
      assert.strictEqual(
        restore.with?.key,
        "turbo-${{ runner.os }}-docgen-main-${{ hashFiles('bun.lock') }}-${{ github.sha }}"
      );
      assert.strictEqual(
        Str.trim(String(restore.with?.["restore-keys"])),
        "turbo-${{ runner.os }}-docgen-main-${{ hashFiles('bun.lock') }}-"
      );

      assert.include(save.if, "github.event_name == 'push'");
      assert.strictEqual(save.uses, "actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9");
      assert.strictEqual(save.with?.path, ".turbo/cache");
      assert.strictEqual(
        save.with?.key,
        "turbo-${{ runner.os }}-docgen-main-${{ hashFiles('bun.lock') }}-${{ github.sha }}"
      );
    })
  );

  // The main Turbo build snapshot: pull requests restore it, only a push to
  // main saves it, and nothing about it reaches Turbo's task hashing.
  const turboBuildCacheAction = "./.github/actions/turbo-build-cache";
  const turboBuildCachePushToMain = "github.event_name == 'push' && github.ref == 'refs/heads/main'";
  const readRepoText = Effect.fnUntraced(function* (relative: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const repoRoot = yield* findRepoRoot();
    return yield* fs.readFileString(path.join(repoRoot, relative));
  });

  it.effect(
    "keeps the Turbo build-cache action restore-only on pull requests and out of Turbo hashing",
    Effect.fnUntraced(function* () {
      const actionText = yield* readRepoText(".github/actions/turbo-build-cache/action.yml");
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(parseWorkflowYaml(actionText), ["runs", "steps"]));

      // Check 1: the shared action never saves. Its restore acts only on pull
      // requests and its prune only on a push to main.
      const usesOf = (step: (typeof actionSteps)[number]) => step.uses ?? "";
      assert.deepStrictEqual(
        A.filter(actionSteps, (step) =>
          A.some(["actions/cache@", "actions/cache/save@"], (prefix) => Str.startsWith(prefix)(usesOf(step)))
        ),
        []
      );
      const restore = stepByName(actionSteps, "Restore main Turbo build cache");
      assert.strictEqual(restore.uses, "actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9");
      assert.strictEqual(restore.if, "inputs.operation == 'restore' && github.event_name == 'pull_request'");
      assert.deepStrictEqual(restore.with, {
        path: ".turbo/cache",
        key: "${{ steps.key.outputs.key }}",
        "restore-keys": "${{ steps.key.outputs.prefix }}",
      });
      const pruneName = "Prune Turbo cache to environment-free build artifacts";
      assert.strictEqual(
        stepByName(actionSteps, pruneName).if,
        `inputs.operation == 'prune' && ${turboBuildCachePushToMain}`
      );
      assert.include(
        stepRun(actionSteps, "Resolve Turbo build cache key"),
        'prefix="turbo-${RUNNER_OS}-build-outputs-main-"'
      );
      // The snapshot never carries a task that reads environment values.
      const pruneRun = stepRun(actionSteps, pruneName);
      assert.include(pruneRun, 'select(.task == "build" and .envMode == "strict")');
      for (const field of ["specified.env", "specified.passThroughEnv", "configured", "inferred", "passthrough"]) {
        assert.include(pruneRun, `.environmentVariables.${field} // []`);
      }

      // Check 2: no Turbo input, output, environment or hashing knob. The
      // action exports nothing to the job environment and names no Turbo
      // configuration; it only moves files under .turbo/cache.
      assert.notInclude(actionText, "GITHUB_ENV");
      assert.notInclude(actionText, "turbo.json");
      assert.notMatch(actionText, /\bTURBO_[A-Z_]+/u);
    })
  );

  it.effect(
    "prunes the Turbo build snapshot to the three exact file names of each kept hash",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempRoot = yield* fs.makeTempDirectoryScoped();
      const actionText = yield* readRepoText(".github/actions/turbo-build-cache/action.yml");
      const actionSteps = yield* decodeWorkflowSteps(yamlAt(parseWorkflowYaml(actionText), ["runs", "steps"]));
      const run = stepRun(actionSteps, "Prune Turbo cache to environment-free build artifacts");
      // A Turbo run summary with one environment-free build (kept) and one that hashes a variable (dropped).
      const noEnv = '"configured":[],"inferred":[],"passthrough":[]';
      const summaryJson = A.join(
        [
          '{"tasks":[',
          `{"task":"build","envMode":"strict","hash":"aaaa1111","environmentVariables":{"specified":{"env":[],"passThroughEnv":[]},${noEnv}}},`,
          `{"task":"build","envMode":"strict","hash":"bbbb2222","environmentVariables":{"specified":{"env":["APP_SECRET"],"passThroughEnv":[]},${noEnv}}}`,
          "]}",
        ],
        ""
      );
      yield* fs.makeDirectory(path.join(tempRoot, ".turbo", "runs"), { recursive: true });
      yield* fs.makeDirectory(path.join(tempRoot, ".turbo", "cache"), { recursive: true });
      yield* fs.writeFileString(path.join(tempRoot, ".turbo", "runs", "summary.json"), summaryJson);
      const cacheFiles = [
        "aaaa1111.tar.zst",
        "aaaa1111-meta.json",
        "aaaa1111-manifest.json",
        "aaaa1111-manifest.json.tmp",
        "aaaa1111.tar.zst.tmp",
        "aaaa1111.unknown",
        "bbbb2222.tar.zst",
        "cccc3333-meta.json",
      ];
      yield* Effect.forEach(
        cacheFiles,
        (name) => fs.writeFileString(path.join(tempRoot, ".turbo", "cache", name), name),
        {
          concurrency: 1,
          discard: true,
        }
      );
      const outputFile = path.join(tempRoot, "github-output");
      const result = Bun.spawnSync(["bash", "-c", run], {
        cwd: tempRoot,
        env: { ...process.env, GITHUB_OUTPUT: outputFile, MAX_SNAPSHOT_MIB: "64" },
        stderr: "pipe",
        stdout: "pipe",
      });
      assert.strictEqual(result.exitCode, 0, result.stderr.toString());
      const kept = yield* fs.readDirectory(path.join(tempRoot, ".turbo", "cache"));
      assert.deepStrictEqual(A.sort(kept, Order.String), [
        "aaaa1111-manifest.json",
        "aaaa1111-meta.json",
        "aaaa1111.tar.zst",
      ]);
      const output = yield* fs.readFileString(outputFile);
      assert.include(output, "ready=true");
      assert.include(result.stdout.toString(), "3 files kept, 5 removed");
    })
  );

  it.effect(
    "restores the Turbo build snapshot in Heavy Check and Build and saves it only from a main push of Check",
    Effect.fnUntraced(function* () {
      const heavyText = yield* readRepoText(".github/workflows/heavy.yml");
      const heavyJobs = yield* workflowJobs(parseWorkflowYaml(heavyText));
      const heavySteps = jobSteps(heavyJobs, "check");
      const heavyRestore = stepByName(heavySteps, "Restore main Turbo build cache");
      assert.strictEqual(heavyRestore.uses, turboBuildCacheAction);
      assert.deepStrictEqual(heavyRestore.with, { operation: "restore" });
      assert.strictEqual(
        heavyRestore.if,
        "(env.BEEP_CI_LANE_ID == 'check' || env.BEEP_CI_LANE_ID == 'build') && github.event_name == 'pull_request' && hashFiles('.github/actions/turbo-build-cache/action.yml') != ''"
      );
      const heavyPrune = stepByName(heavySteps, "Prune main Turbo build cache");
      assert.strictEqual(heavyPrune.uses, turboBuildCacheAction);
      assert.deepStrictEqual(heavyPrune.with, { operation: "prune" });
      assert.strictEqual(heavyPrune.if, `env.BEEP_CI_LANE_ID == 'check' && ${turboBuildCachePushToMain}`);
      const heavySave = stepByName(heavySteps, "Save main Turbo build cache");
      assert.strictEqual(heavySave.uses, "actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9");
      assert.strictEqual(
        heavySave.if,
        `env.BEEP_CI_LANE_ID == 'check' && ${turboBuildCachePushToMain} && steps.turbo-build-cache.outputs.ready == 'true'`
      );
      assert.deepStrictEqual(heavySave.with, {
        path: ".turbo/cache",
        key: "${{ steps.turbo-build-cache.outputs.key }}",
      });
      const order = A.map(
        [
          "Setup monorepo CI",
          "Restore main Turbo build cache",
          "Run verification lane",
          "Prune main Turbo build cache",
          "Save main Turbo build cache",
        ],
        (name) => stepIndexByName(heavySteps, name)
      );
      assert.deepStrictEqual(order, A.sort(order, Order.Number));
    })
  );

  it.effect(
    "restores the Turbo build snapshot in check.yml only on pull requests and never saves it there",
    Effect.fnUntraced(function* () {
      const checkText = yield* readRepoText(".github/workflows/check.yml");
      const checkJobs = yield* workflowJobs(parseWorkflowYaml(checkText));
      const stepsOf = (job: (typeof checkJobs)[string]) => job.steps ?? [];
      const consumerSteps = A.flatMap(R.toEntries(checkJobs), ([jobId, job]) =>
        A.map(
          A.filter(stepsOf(job), (step) => step.uses === turboBuildCacheAction),
          (step) => ({
            jobId,
            operation: step.with?.operation,
            onPullRequest: Str.includes("github.event_name == 'pull_request'")(step.if ?? ""),
          })
        )
      );
      assert.deepStrictEqual(consumerSteps, [
        { jobId: "labs", operation: "restore", onPullRequest: true },
        { jobId: "test-integration-shard", operation: "restore", onPullRequest: true },
      ]);
      assert.include(
        stepByName(jobSteps(checkJobs, "test-integration-shard"), "Restore main Turbo build cache").if,
        "matrix.leg.id == 'int-rest'"
      );
    })
  );

  it.effect(
    "runs full Doctest through the CLI without a workflow mode gate",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const workflowText = yield* fs.readFileString(path.join(repoRoot, ".github/workflows/heavy.yml"));
      assert.notInclude(workflowText, "doctest_mode");
      assert.notInclude(workflowText, "vitest.docs");
      assert.include(workflowText, "run_lane ci lane doctest\n");
      assert.notInclude(workflowText, "run_lane ci lane doctest --mode");
    })
  );

  it.effect(
    "retires the root Doctest script and keeps the plugin dependency",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const packageJson = yield* fs.readFileString(path.join(repoRoot, "package.json"));

      assert.notInclude(packageJson, '"doctest":');
      assert.include(packageJson, '"@effect/doctest": "catalog:"');
      const exists21 = yield* fs.exists(path.join(repoRoot, "vitest.docs.ts"));
      assert.isFalse(exists21);
    })
  );

  // Reusable Heavy is trusted at main; caller, scheduled, and skill-train orchestration jobs are exemptions.
  // Skills Replay comments on PRs; Relock and Batch Issue are the skill-train writers.
  it.effect(
    "maps every hosted job to a descriptor or explicit orchestration exemption",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = NodeURL.fileURLToPath(new URL("../../../../..", import.meta.url));
      const exemptions = [
        "check.yml:Change Profile",
        "job-context-contract.yml:Active Static Context",
        "job-context-contract.yml:Skipped Static Context",
        "job-context-contract-pr.yml:Context Contract Probe",
        "job-context-contract-pr.yml:All Skipped Context Contract Probe",
        // Publishes the compiled pre-toolchain binary from main; a release step, not a quality lane.
        "beep-ci-binary.yml:Publish Beep CI Binary",
        "check.yml:Heavy Admission",
        "check.yml:Heavy",
        // Decides which shard jobs a run allocates; the aggregates and Coverage Regression judge them.
        "check.yml:Test Plan",
        "check.yml:Lint (${{ matrix.partition }})",
        "check.yml:Test Unit (${{ matrix.partition }})",
        "check.yml:Test Unit (${{ matrix.leg.id }})",
        "check.yml:Test Integration (${{ matrix.leg.id }})",
        "check.yml:Property Laws (${{ matrix.partition }})",
        // A Test Unit partition Test Plan routed to the overflow pool; the Test Unit aggregate judges it
        // (ci-shard-overflow.test.ts pins it to the hosted shard's steps).
        "shard-overflow.yml:Overflow",
        "shard-overflow-usage.yml:Count shared runner demand",
        "check.yml:Coverage Artifact Migration",
        "cache-warm.yml:Warm Turbo cache",
        // Scheduled read-only scorecard of hosted runs (goals/certainty-scorecard MEAS-01); it judges no head.
        "certainty-nightly.yml:Certainty Nightly Report",
        // Manual source inspection is operational evidence, not a required quality lane.
        "cache-local-observe.yml:Observe local cache pilot",
        "heavy.yml:Heavy / Observe local cache pilot",
        "cache-producer-inspect.yml:Inspect producer sources and tools",
        "heavy.yml:Heavy / Inspect producer sources and tools",
        // A candidate adapter build grants no producer or quality verdict authority.
        "cache-producer-prepare.yml:Build candidate producer adapter",
        "heavy.yml:Heavy / Build candidate producer adapter",
        // Protected execution authenticates observations; required quality proof stays separate.
        "cache-producer.yml:Execute approved signed producer",
        "heavy.yml:Heavy / Execute approved signed producer",
        // Draft-only writer of the catalog shards a worker-profile lane skipped, and the
        // job that pushes them; Repo Sanity still proves the shards, so neither grants a verdict.
        "catalog-regeneration.yml:Catalog Regeneration",
        "catalog-regeneration.yml:Catalog Regeneration Push",
        "data-sync.yml:Sync Official Data",
        // Post-merge publisher of the commit-message overlay ref; it proves the
        // ref with `beep history notes --check` and grants no quality verdict.
        "history-notes-publish.yml:Publish refs/notes/history",
        // Prod deploys of the Alchemy stacks; environment-gated, not local lanes.
        "deploy-beep-effect-web.yml:Deploy beep-effect-web (prod)",
        "deploy-cost-controls.yml:Deploy cost controls (prod)",
        "deploy-storybook.yml:Deploy Storybook (prod)",
        // Staging and prod deploy of the oip-web Alchemy stack; environment-gated, not a local lane.
        "deploy-oip-web-infra.yml:Deploy oip-web infrastructure (staging, prod)",
        "deploy-turbo-cache.yml:Deploy turbo cache (prod)",
        // Prod deploy of the InfraGithub Alchemy stack; environment-gated and armed by a variable.
        "deploy-infra-github.yml:Deploy infra-github (prod)",
        // Prod deploy of the CiRunners Alchemy stack; environment-gated and disarmed by a variable.
        "deploy-ci-runners.yml:Deploy CI runners (prod)",
        "fleet-lane-probe.yml:Lane Probe (${{ inputs.lane }})",
        "fleet-missed-event-check.yml:Fleet Missed-Event Check",
        "fleet-missed-event-check.yml:Fleet Missed-Event Guard",
        "heavy-admit.yml:Heavy Admission",
        "heavy-admit.yml:Heavy",
        // Native Windows verification consumes only the sparse script artifact;
        // these platform-specific jobs cannot run through the local CLI lane dispatcher.
        "hub-pipe-security.yml:Collect Windows pipe scripts",
        "hub-pipe-security.yml:Windows pipe owner authentication",
        "knowledge-baseline-mint.yml:Mint Knowledge Baseline",
        "property-laws-nightly.yml:Property Laws Sweep",
        "release-desktop.yml:Validate desktop release inputs",
        "release-desktop.yml:macOS arm64",
        "release-desktop.yml:macOS x64",
        "release-desktop.yml:Linux x64",
        "release-desktop.yml:Windows x64",
        "release-desktop.yml:Desktop release draft ready",
        "rerun-runner-loss.yml:Rerun Runner Loss",
        "skills-update-train.yml:Skills Replay",
        "skills-update-train.yml:Skills Relock",
        "skills-update-train.yml:Skills Train Batch Issue",
        // Vercel app deploys: a release step gated on Turbo's affected set, not a quality lane.
        "vercel-deploy.yml:Plan Vercel deploys",
        "vercel-deploy.yml:Deploy ${{ matrix.project }} (${{ matrix.target }})",
      ];
      const readDirectory22 = yield* fs.readDirectory(`${root}/.github/workflows`);
      const files = A.filter(readDirectory22, Str.endsWith(".yml"));
      let observedContexts: ReadonlyArray<string> = [];
      for (const file of files) {
        const workflow = Str.replace(/\.yml$/, "")(file);
        const text = yield* fs.readFileString(`${root}/.github/workflows/${file}`);
        const workflowPolicyDiagnostics23 = yield* workflowPolicyDiagnostics(file, text);
        expect(workflowPolicyDiagnostics23).toEqual([]);
        const contexts = yield* workflowJobContexts(file, text);
        observedContexts = A.appendAll(
          observedContexts,
          A.map(contexts, (context) => `${file}:${context}`)
        );
        const declared = A.map(
          A.filter(CI_LANE_DESCRIPTORS, (row) => row.workflow === workflow),
          (row) => row.contextName
        );
        expect(
          A.filter(
            contexts,
            (context) => !A.contains(declared, context) && !A.contains(exemptions, `${file}:${context}`)
          )
        ).toEqual([]);
        expect(A.filter(declared, (context) => !A.contains(contexts, context))).toEqual([]);
      }
      // A stale exemption would silently admit a future job of that name without a lane descriptor.
      expect(A.filter(exemptions, (exemption) => !A.contains(observedContexts, exemption))).toEqual([]);
    })
  );

  // goals/compute-profile-gate-routing P3: a push made with `github.token` leaves every follow-up
  // run `action_required` (the 2026-11-13 dankserver run), so the shard regeneration and the skills
  // relock push with the knowledge-mint App's installation token. It is minted in the step right
  // before the push with `contents: write` only, after a fail-closed credential check, and the
  // regeneration push runs in its own job that executes nothing from the pull request.
  it.effect("pushes regenerated shards and skill relocks with an App token minted right before the push", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const regenerationText = yield* fs.readFileString(`${root}/.github/workflows/catalog-regeneration.yml`);
      const relockText = yield* fs.readFileString(`${root}/.github/workflows/skills-update-train.yml`);
      expect(regenerationText).not.toContain("BEEP_SKILLS_TRAIN_TOKEN");
      expect(relockText).not.toContain("BEEP_SKILLS_TRAIN_TOKEN");
      const regeneration = parseWorkflowYaml(regenerationText);
      expect(yamlAt(regeneration, ["permissions"])).toEqual({ contents: "read" });
      expect(yamlAt(regeneration, ["on", "pull_request", "types"])).toEqual(["labeled", "synchronize", "reopened"]);
      for (const fragment of [
        "github.event.pull_request.draft == true",
        "contains(github.event.pull_request.labels.*.name, 'compute-profile-worker')",
        "github.event.pull_request.head.repo.full_name == github.repository",
      ]) {
        expect(yamlAt(regeneration, ["jobs", "regenerate-catalogs", "if"])).toEqual(expect.stringContaining(fragment));
      }
      expect(yamlAt(regeneration, ["jobs", "regenerate-catalogs", "permissions"])).toEqual({ contents: "read" });
      expect(yamlAt(regeneration, ["jobs", "push-catalogs", "needs"])).toBe("regenerate-catalogs");
      expect(yamlAt(regeneration, ["jobs", "push-catalogs", "if"])).toBe(
        "${{ needs.regenerate-catalogs.outputs.drifted == 'true' }}"
      );
      expect(yamlAt(regeneration, ["jobs", "push-catalogs", "permissions"])).toEqual({
        contents: "read",
        "pull-requests": "read",
      });
      const jobs = yield* workflowJobs(regeneration);
      const regenerate = jobSteps(jobs, "regenerate-catalogs");
      const push = jobSteps(jobs, "push-catalogs");
      expect(stepInputs(stepByName(regenerate, "Checkout pull request head"))["persist-credentials"]).toBe(false);
      expect(stepInputs(stepByName(push, "Checkout pull request head"))["persist-credentials"]).toBe(false);
      // The push job installs nothing and runs no repository code; git runs with hooks off.
      expect(
        A.filter(push, (step) => step.uses === SETUP_MONOREPO_ACTION || Str.includes("bun ")(step.run ?? ""))
      ).toEqual([]);
      expect(stepRun(push, "Apply the shard diff")).toContain("core.hooksPath=/dev/null");
      expect(stepRun(push, "Apply the shard diff")).toContain("standards/(schema|instrumentation)-catalog/");
      expect(stepRun(push, "Confirm the pull request is still a labelled draft")).toContain(
        '.name == "compute-profile-worker"'
      );
      assertAppTokenPush(push, "Push the regenerated shards");
      const relockJobs = yield* workflowJobs(parseWorkflowYaml(relockText));
      assertAppTokenPush(jobSteps(relockJobs, "relock"), "Push the relock to the Renovate branch");
      // The relock job runs repository commands over Renovate-bumped trees: its own token is read only.
      expect(yamlAt(parseWorkflowYaml(relockText), ["jobs", "relock", "permissions"])).toEqual({ contents: "read" });
      // The App private key reaches the mint action and nothing else; the regeneration job
      // that runs pull-request code references no secret at all.
      const regenerationSecrets = yield* stepsReferencing(jobs, "secrets.");
      const relockSecrets = yield* stepsReferencing(relockJobs, "secrets.");
      expect(regenerationSecrets).toEqual(["push-catalogs/Create push App token"]);
      expect(relockSecrets).toEqual(["relock/Create push App token"]);
    })
  );

  // goals/heavy-pool-diet PERIH-11 slice 2: when main pins an older release than the newest
  // `beep-ci-*` one, the job opens or updates one reviewed pin-bump pull request on a fixed branch,
  // with the knowledge-mint App token minted right before the pull-request step and read by it
  // alone. The decision reads release state, not this run's publish step: a re-run after a failed
  // pull-request step takes the closure-unchanged skip path (the first attempt's release already
  // records the digest) and must still reach it (#3299 review). A verify_reproducible dispatch and
  // any other ref open nothing; the main-only guard and the ref-keyed concurrency group stay.
  it.effect("opens the pin-bump pull request from release state on the default branch only", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`);
      const workflow = parseWorkflowYaml(workflowText);
      expect(yamlAt(workflow, ["permissions"])).toEqual({ contents: "read" });
      expect(yamlAt(workflow, ["jobs", "publish", "permissions"])).toEqual({
        contents: "write",
        "pull-requests": "read",
      });
      expect(yamlAt(workflow, ["concurrency"])).toEqual({
        group: "beep-ci-binary-${{ github.ref }}",
        "cancel-in-progress": false,
      });
      expect(yamlAt(workflow, ["on", "push", "branches"])).toEqual(["main"]);
      const jobs = yield* workflowJobs(workflow);
      const steps = jobSteps(jobs, "publish");
      expect(steps[0]?.name).toBe("Require the default branch");
      const stepId = (name: string) =>
        yamlAt(workflow, ["jobs", "publish", "steps", stepIndexByName(steps, name), "id"]);
      const publish = stepIndexByName(steps, "Publish the release asset");
      expect(stepByName(steps, "Publish the release asset").if).toBe(
        "steps.closure.outputs.changed == 'true' && steps.bytes.outputs.same != 'true'"
      );
      // The pin bump follows the publish step directly, in this order, and nothing follows it.
      const pinSteps = [
        "Rewrite the pin to the newest release",
        "Check the pin-bump App credential",
        "Create pin-bump App token",
        "Supersede or report on the pin-bump pull request",
        "Push main merged into the pin-bump branch",
        "Open or update the pin-bump pull request",
      ];
      expect(A.map(A.drop(steps, publish + 1), (step) => step.name)).toEqual(pinSteps);
      expect(stepId("Rewrite the pin to the newest release")).toBe("pin");
      const pinStep = stepByName(steps, "Rewrite the pin to the newest release");
      // Re-run case: no condition on this attempt's closure, compile or publish outcome, so a re-run on
      // the skip path still compares the newest release with the pin.
      expect(pinStep.if).toBe(
        "!inputs.verify_reproducible && github.ref == format('refs/heads/{0}', github.event.repository.default_branch)"
      );
      const pinStepText = yield* encodeJobsFixture(pinStep);
      for (const fragment of ["steps.publish", "steps.closure", "steps.bytes"]) {
        expect(pinStepText).not.toContain(fragment);
      }
      // The App credential and token serve every writer: the pull-request step (bump), the push of a main
      // merge (push), and the supersede or report step (supersede, report).
      for (const name of ["Check the pin-bump App credential", "Create pin-bump App token"]) {
        expect(stepByName(steps, name).if).toBe(
          "steps.pin.outputs.bump == 'true' || steps.pin.outputs.push == 'true' || steps.pin.outputs.supersede == 'true' || steps.pin.outputs.report == 'true' || steps.pin.outputs.relabel == 'true'"
        );
      }
      expect(stepByName(steps, "Supersede or report on the pin-bump pull request").if).toBe(
        "steps.pin.outputs.supersede == 'true' || steps.pin.outputs.report == 'true' || steps.pin.outputs.relabel == 'true'"
      );
      expect(stepByName(steps, "Push main merged into the pin-bump branch").if).toBe(
        "steps.pin.outputs.push == 'true'"
      );
      expect(stepByName(steps, "Open or update the pin-bump pull request").if).toBe("steps.pin.outputs.bump == 'true'");
      // The newest release is chosen exactly as the closure comparison chooses it, the rewrite is the
      // tested command (not a text edit in shell), and the decision is whether it changed the pin.
      const rewrite = stepRun(steps, "Rewrite the pin to the newest release");
      expect(rewrite).toContain(`--jq '[.[] | select(.tagName | startswith("beep-ci-"))]' > "$releases"`);
      expect(rewrite).toContain(`jq -r 'sort_by(.createdAt) | last | .tagName // ""' "$releases"`);
      expect(stepRun(steps, "Compare the closure digest with the latest release")).toContain(
        `--jq '[.[] | select(.tagName | startswith("beep-ci-"))] | sort_by(.createdAt) | last | .tagName // ""'`
      );
      expect(rewrite).toContain('bun run beep ci binary-pin --tag "$tag" --sha256 "$sha256" --write');
      expect(rewrite).toContain("git diff --quiet -- .github/actions/fetch-beep-ci/action.yml");
      expect(rewrite).toContain('echo "changed=$changed"');
      // An open pin-bump branch that already pins the newest release is left alone, so a main push
      // alone never force-updates it and restarts its heavy Check (#3299 review).
      expect(rewrite).toContain('gh api "repos/${GH_REPO}/contents/.github/actions/fetch-beep-ci/action.yml?ref=$1"');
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
        'echo "parked=$parked"',
      ]) {
        expect(rewrite).toContain(fragment);
      }
      expect(rewrite).toContain('echo "bump=$bump"');
      // ...and only when the bump is done in its whole end state: an open pin-bump PR carrying the label.
      expect(rewrite).not.toMatch(/\bsed\b/u);
      expect(stepEnvironment(pinStep)).toEqual({
        GH_TOKEN: "${{ github.token }}",
        GH_REPO: "${{ github.repository }}",
        PIN_BRANCH: "ci/beep-ci-pin-bump",
        DEFAULT_BRANCH: "${{ github.event.repository.default_branch }}",
      });
      expect(stepEnvironment(stepByName(steps, "Check the pin-bump App credential"))).toEqual({
        APP_CLIENT_ID: "${{ vars.KNOWLEDGE_MINT_APP_CLIENT_ID }}",
      });
      expect(stepByName(steps, "Create pin-bump App token").uses).toBe(
        "actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc"
      );
      expect(stepInputs(stepByName(steps, "Create pin-bump App token"))).toEqual({
        "client-id": "${{ vars.KNOWLEDGE_MINT_APP_CLIENT_ID }}",
        "private-key": "${{ secrets.KNOWLEDGE_MINT_APP_PRIVATE_KEY }}",
        "permission-contents": "write",
        "permission-pull-requests": "write",
        "permission-issues": "write",
      });
      const open = stepByName(steps, "Open or update the pin-bump pull request");
      expect(open.uses).toBe("peter-evans/create-pull-request@3ffccacd46053766916f087ce41d627c0b8cf2d1");
      const inputs = stepInputs(open);
      expect(inputs.branch).toBe("ci/beep-ci-pin-bump");
      expect(inputs.token).toBe("${{ steps.app-token.outputs.token }}");
      expect(inputs["add-paths"]).toBe(".github/actions/fetch-beep-ci/action.yml");
      expect(inputs.title).toBe("ci: bump the beep CI binary pin to ${{ steps.pin.outputs.tag }}");
      expect(inputs["commit-message"]).toBe(inputs.title);
      expect(inputs).not.toHaveProperty("auto-merge");
      for (const fragment of [
        "${{ steps.pin.outputs.tag }}",
        "${{ steps.pin.outputs.digest }}",
        "${{ steps.pin.outputs.sha256 }}",
        "${{ steps.pin.outputs.target }}",
        "${{ github.sha }}",
        "never auto-merged",
      ]) {
        expect(inputs.body).toEqual(expect.stringContaining(fragment));
      }
      // The App token reaches the pull-request step alone; the private key reaches the mint alone.
      const tokenReaders = yield* stepsReferencing(jobs, "steps.app-token.outputs.token");
      const secretReaders = yield* stepsReferencing(jobs, "secrets.");
      expect(tokenReaders).toEqual([
        "publish/Supersede or report on the pin-bump pull request",
        "publish/Push main merged into the pin-bump branch",
        "publish/Open or update the pin-bump pull request",
      ]);
      // The merge push is a plain fast-forward push on an explicit URL: never forced, so the pull request
      // keeps its number and review history, and the token never enters git config.
      const push = stepRun(steps, "Push main merged into the pin-bump branch");
      expect(push).toContain(
        '"https://x-access-token:${PUSH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/${PIN_BRANCH}"'
      );
      // The success line is written by the push step itself, after the push.
      expect(push).toMatch(/HEAD:refs\/heads\/\$\{PIN_BRANCH\}"[\s\S]*pushed main merged into/u);
      expect(rewrite).not.toContain("pushed without force");
      // Supersede labels the pull request `superseded` first and takes the label off again if the delete
      // fails; a report is posted once per branch head.
      const settle = stepRun(steps, "Supersede or report on the pin-bump pull request");
      for (const fragment of [
        'if [[ ! "$BRANCH_HEAD" =~ ^[0-9a-f]{40}$ ]]; then',
        'if [[ "$live" != "$BRANCH_HEAD" ]]; then',
        "-f 'labels[]=superseded'",
        'gh api -X DELETE "repos/${GH_REPO}/issues/${PULL}/labels/superseded"',
        'marker="<!-- beep-ci-pin-sync blocked ${BRANCH_HEAD} -->"',
        "-f 'labels[]=ready-for-heavy'",
      ]) {
        expect(settle).toContain(fragment);
      }
      expect(settle).toMatch(/labels\[\]=superseded[\s\S]*--force-with-lease=/u);
      // The allow-list holds across EVERY run script of the workflow, and each permitted push appears once:
      // the merge push in the push step, the leased delete in the supersede step.
      const scripts = A.flatMap(R.values(jobs), (job) =>
        A.getSomes(A.map(job.steps ?? [], (step) => O.fromUndefinedOr(step.run)))
      );
      expect(A.flatMap(scripts, pinPushViolations)).toStrictEqual([]);
      expect(A.sort(A.flatMap(scripts, gitPushCommands), Str.Order)).toStrictEqual(
        A.sort(ALLOWED_PIN_PUSHES, Str.Order)
      );
      expect(gitPushCommands(push)).toStrictEqual([ALLOWED_PIN_PUSHES[0]]);
      expect(gitPushCommands(settle)).toStrictEqual([ALLOWED_PIN_PUSHES[1]]);
      // ...and the allow-list refuses every other form, each way the forced push could be hidden.
      for (const [text, violates] of [
        [
          `git -C "$WORKTREE" -c core.hooksPath=/dev/null push \\\n  "https://x-access-token:\${PUSH_TOKEN}@github.com/\${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/\${PIN_BRANCH}"`,
          false,
        ],
        [
          `if ! git -c core.hooksPath=/dev/null push --force-with-lease="refs/heads/\${PIN_BRANCH}:\${BRANCH_HEAD}" \\\n  "https://x-access-token:\${GH_TOKEN}@github.com/\${GH_REPO}.git" ":refs/heads/\${PIN_BRANCH}"; then`,
          false,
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
        ['gh api "repos/${GH_REPO}/git/ref/heads/${PIN_BRANCH}" --jq .object.sha', false],
      ] as const) {
        expect(A.isReadonlyArrayNonEmpty(pinPushViolations(text))).toBe(violates);
      }
      expect(secretReaders).toEqual(["publish/Create pin-bump App token"]);
    })
  );

  // The pin step's own script, run against stub `gh` and `bun` in a real git checkout: it decides from
  // release state, so a re-run (pin-bump branch never created) still bumps. A bump in its whole end
  // state (branch pins the newest tag and sha256, an open PR for it carries ready-for-heavy) is a true
  // no-op, so a main push alone never restarts that PR's heavy Check; a current branch whose PR was
  // never opened or labelled runs the PR step again; a PR for the release closed unmerged parks it
  // until a newer release (#3299 review).
  it.effect("runs the pin step from release state: done, parked, repaired and re-run cases", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`);
      const jobs = yield* workflowJobs(parseWorkflowYaml(workflowText));
      const script = stepRun(jobSteps(jobs, "publish"), "Rewrite the pin to the newest release");
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const oldTag = "beep-ci-a56516d6d309";
      const oldSha = A.join(A.replicate("1", 64), "");
      const newTag = "beep-ci-0123456789ab";
      const newSha = A.join(A.replicate("2", 64), "");
      const pinText = (tag: string, sha: string) =>
        A.join(
          [
            "runs:",
            "  steps:",
            "    - env:",
            `        BEEP_CI_RELEASE_TAG: ${tag}`,
            `        BEEP_CI_SHA256: ${sha}`,
            "",
          ],
          "\n"
        );
      const runBash = Effect.fnUntraced(function* (cwd: string, text: string, env: Readonly<Record<string, string>>) {
        const child = yield* spawner.spawn(
          ChildProcess.make("/usr/bin/bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", text], {
            cwd,
            env,
            extendEnv: true,
            stdout: "pipe",
            stderr: "pipe",
          })
        );
        const [status, stderr] = yield* Effect.all(
          [child.exitCode, child.stderr.pipe(Stream.decodeText(), Stream.mkString)],
          { concurrency: "unbounded" }
        );
        return { status: Number(status), stderr };
      });
      const runCase = Effect.fnUntraced(function* (
        mainPin: string,
        branchPin: O.Option<string>,
        pulls: string,
        options: {
          readonly newest?: { readonly tag: string; readonly sha: string };
          readonly failing?: "none" | "pulls" | "branch" | "main" | "tie";
          readonly liveMain?: string;
          readonly sync?: "stale" | "current" | "merged" | "supersede" | "blocked";
          readonly syncTag?: string;
          readonly syncReason?: string;
          readonly releases?: string;
          readonly branchExists?: boolean;
          readonly pinOnly?: "true" | "false";
        } = {}
      ) {
        // One defaults object instead of a fallback per option keeps this helper's branch count flat.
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
          ...options,
        };
        const { newest, failing } = settings;
        const directory = yield* fs.makeTempDirectoryScoped();
        const work = yield* fs.realPath(directory);
        const repo = `${work}/repo`;
        const stubs = `${work}/bin`;
        yield* fs.makeDirectory(`${repo}/.github/actions/fetch-beep-ci`, { recursive: true });
        yield* fs.makeDirectory(stubs, { recursive: true });
        yield* fs.writeFileString(`${repo}/.github/actions/fetch-beep-ci/action.yml`, mainPin);
        if (O.isSome(branchPin)) yield* fs.writeFileString(`${work}/branch-action.yml`, branchPin.value);
        // Live main pins what the checkout pins unless a case says main has moved since.
        yield* fs.writeFileString(`${work}/main-action.yml`, settings.liveMain);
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
              "",
            ],
            "\n"
          )
        );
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
              "",
            ],
            "\n"
          )
        );
        yield* fs.chmod(`${stubs}/gh`, 0o755);
        // The sync path fetches and adds a worktree of the pin-bump branch; the fixture has no remote, so
        // those are recorded no-ops and `beep ci binary-pin-sync` (stubbed above) decides the outcome. The
        // workflow passes `-c core.hooksPath=<dir>` on the bot checkout's calls: the stub matches on the
        // argv without `-c` pairs and hands real git the original argv.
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
              "",
            ],
            "\n"
          )
        );
        yield* fs.chmod(`${stubs}/git`, 0o755);
        yield* fs.chmod(`${stubs}/bun`, 0o755);
        const setup = yield* runBash(
          repo,
          "git -c init.defaultBranch=main init -q . && git add -A && git -c user.name=fixture -c user.email=fixture@example.invalid -c core.hooksPath=/dev/null commit -qm main",
          {}
        );
        expect(setup).toEqual({ status: 0, stderr: "" });
        const outputPath = `${work}/github-output`;
        yield* fs.writeFileString(outputPath, "");
        const searchPath = yield* Config.String("PATH");
        const summaryPath = `${work}/summary.md`;
        yield* fs.writeFileString(summaryPath, "");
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
          GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567",
        });
        if (failing === "none") expect(run).toEqual({ status: 0, stderr: "" });
        const summary = yield* fs.readFileString(summaryPath);
        const outputText = yield* fs.readFileString(outputPath);
        const outputs = R.fromEntries(
          A.map(Str.split(Str.trim(outputText), "\n"), (line) => {
            const [key = "", ...rest] = Str.split(line, "=");
            return [key, A.join(rest, "=")] as const;
          })
        );
        return {
          decision: {
            changed: outputs.changed,
            bump: outputs.bump,
            parked: outputs.parked,
            push: outputs.push,
            supersede: outputs.supersede,
            report: outputs.report,
            relabel: outputs.relabel,
          },
          outputs,
          syncArgs: yield* fs.readFileString(`${work}/sync-args`).pipe(Effect.orElseSucceed(() => "")),
          workDir: work,
          status: run.status,
          stderr: run.stderr,
          summary,
        };
      });
      const pull = (state: string, tag: string, labels: ReadonlyArray<string>, fork = false) =>
        `{"number":7,"state":"${state}","isCrossRepository":${fork},"baseRefName":"main","title":"ci: bump the beep CI binary pin to ${tag}","labels":[${A.join(
          A.map(labels, (name) => `{"name":"${name}"}`),
          ","
        )}]}`;
      const pulls = (...entries: ReadonlyArray<string>) => `[${A.join(entries, ",")}]`;
      const mainOld = pinText(oldTag, oldSha);
      const branchNew = O.some(pinText(newTag, newSha));
      const bumps = {
        changed: "true",
        bump: "true",
        parked: "false",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false",
      };
      const idle = {
        changed: "true",
        bump: "false",
        parked: "false",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false",
      };
      const pushes = {
        changed: "true",
        bump: "false",
        parked: "false",
        push: "true",
        supersede: "false",
        report: "false",
        relabel: "false",
      };
      // Re-run after a failed pull-request step: the branch was never created, so the step bumps.
      const rerun = yield* runCase(mainOld, O.none(), pulls());
      expect(rerun.decision).toEqual(bumps);
      expect(rerun.syncArgs).toBe("");
      // Done: the branch pins the newest tag and sha256 and an open PR for it carries ready-for-heavy.
      // binary-pin-sync finds it contains main: no push, no pull-request edit.
      const done = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "current",
      });
      expect(done.decision).toEqual(idle);
      // Done, but main moved on and the branch is behind it or in conflict with it: binary-pin-sync merges
      // main in with the release's own sha256, and the push step pushes it without force; no pull-request
      // edit (observed on #3405, where the branch otherwise stayed DIRTY with no signal).
      const behind = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "merged",
      });
      expect(behind.decision).toEqual(pushes);
      expect(behind.syncArgs).toContain(
        `ci binary-pin-sync --cwd ${behind.workDir}/pin-bump-branch --base 0123456789abcdef0123456789abcdef01234567 --tag ${newTag} --sha256 ${newSha} --releases ${behind.workDir}/beep-ci-releases.json`
      );
      // The pin step only announces the push; the push step reports it after it succeeds.
      expect(behind.summary).toContain("the push step below pushes it");
      expect(behind.summary).not.toContain("pushed without force");
      // The branch pins a release created after the one resolved: only ever merged with main, never bumped
      // back, whether or not its pull request is open and labelled.
      const newerBranch = O.some(pinText("beep-ci-fedcba987654", newSha));
      const newerPull = pulls(pull("OPEN", "beep-ci-fedcba987654", ["ready-for-heavy"]));
      expect(
        (yield* runCase(mainOld, newerBranch, newerPull, { sync: "merged", syncTag: "beep-ci-fedcba987654" })).decision
      ).toEqual(pushes);
      expect(
        (yield* runCase(mainOld, newerBranch, newerPull, { sync: "current", syncTag: "beep-ci-fedcba987654" })).decision
      ).toEqual(idle);
      expect(
        (yield* runCase(mainOld, newerBranch, pulls(), { sync: "current", syncTag: "beep-ci-fedcba987654" })).decision
      ).toEqual(idle);
      // Merging main would carry workflow files the pin-bump App cannot push onto the existing branch,
      // and the branch holds only the pin: supersede it. The pull-request step then runs (bump) and the
      // supersede step gets the pull request number and the checked branch head.
      const superseding = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "supersede",
        syncTag: newTag,
      });
      expect(superseding.decision).toEqual({ ...bumps, supersede: "true" });
      expect(superseding.outputs.pull).toBe("7");
      expect(superseding.outputs.branch_head).toBe("0123456789abcdef0123456789abcdef0badbeef");
      expect(superseding.outputs.tag).toBe(newTag);
      expect(superseding.summary).toContain("closed as `superseded`");
      // A branch holding a newer release supersedes with that release, its facts read from the release.
      const supersedingNewer = yield* runCase(mainOld, newerBranch, newerPull, {
        sync: "supersede",
        syncTag: "beep-ci-fedcba987654",
      });
      expect(supersedingNewer.decision).toEqual({ ...bumps, supersede: "true" });
      expect(supersedingNewer.outputs.tag).toBe("beep-ci-fedcba987654");
      // A stale branch (an older release) whose create-pull-request update would carry workflow files:
      // a pin-only branch is superseded and the fresh pull request carries the NEWEST release...
      const staleOlder = pulls(pull("OPEN", oldTag, ["ready-for-heavy"]));
      const staleSuperseded = yield* runCase(mainOld, O.some(mainOld), staleOlder, {
        sync: "supersede",
        syncTag: newTag,
      });
      expect(staleSuperseded.decision).toEqual({ ...bumps, supersede: "true" });
      expect(staleSuperseded.outputs.tag).toBe(newTag);
      expect(staleSuperseded.outputs.sha256).toBe(newSha);
      expect(staleSuperseded.outputs.pull).toBe("7");
      // ...and a branch holding more is blocked: reported once, the job green, nothing bumped, and the
      // report says a newer release is waiting.
      const staleBlocked = yield* runCase(mainOld, O.some(mainOld), staleOlder, {
        sync: "blocked",
        syncReason: `a newer release ${newTag} is waiting, but updating the branch to it carries workflow changes`,
      });
      expect(staleBlocked.status).toBe(0);
      expect(staleBlocked.decision).toEqual({ ...idle, report: "true" });
      expect(staleBlocked.summary).toContain(`a newer release ${newTag} is waiting`);
      // A stale branch whose update carries no workflow file keeps today's path: the pull-request step.
      const staleOnly = yield* runCase(mainOld, O.some(mainOld), staleOlder, { sync: "stale" });
      expect(staleOnly.decision).toEqual(bumps);
      // A bot branch whose pin line does not parse still exists, so the sync decides it like a stale one
      // (create-pull-request would update it too); the open pull request is found by branch, not title.
      const unparseable = O.some(pinText("beep-ci-PENDING", oldSha));
      const unparseableSuperseded = yield* runCase(mainOld, unparseable, pulls(pull("OPEN", "beep-ci-PENDING", [])), {
        sync: "supersede",
        syncTag: newTag,
      });
      expect(unparseableSuperseded.decision).toEqual({ ...bumps, supersede: "true" });
      expect(unparseableSuperseded.outputs.pull).toBe("7");
      expect(unparseableSuperseded.syncArgs).toContain("ci binary-pin-sync");
      // An EXISTING bot branch whose pin file was deleted (the contents read 404s, like a missing branch)
      // is found by its ref and goes through the sync as an unparseable pin, never a blind reset.
      const noPinFile = yield* runCase(mainOld, O.none(), pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        branchExists: true,
        sync: "supersede",
        syncTag: newTag,
      });
      expect(noPinFile.decision).toEqual({ ...bumps, supersede: "true" });
      expect(noPinFile.syncArgs).toContain("ci binary-pin-sync");
      expect(noPinFile.outputs.pull).toBe("7");
      // A branch the sync cannot heal is reported (warning, summary, one comment) and the job stays green.
      const blocked = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        sync: "blocked",
        syncTag: newTag,
        syncReason: "merging origin/main conflicts outside the pin file: docs/notes.md",
      });
      expect(blocked.status).toBe(0);
      expect(blocked.decision).toEqual({ ...idle, report: "true" });
      expect(blocked.outputs.reason).toBe("merging origin/main conflicts outside the pin file: docs/notes.md");
      expect(blocked.summary).toContain("cannot be brought up to date");
      // A pull request this workflow closed as `superseded` does not park the release...
      const supersededClosed = yield* runCase(mainOld, O.none(), pulls(pull("CLOSED", newTag, ["superseded"])));
      expect(supersededClosed.decision).toEqual(bumps);
      // ...and two releases created at the same instant have no order: the step fails closed.
      const tie = yield* runCase(mainOld, O.none(), pulls(), {
        failing: "tie",
        releases: `[{"tagName":"${newTag}","createdAt":"2026-11-18T00:00:00Z"},{"tagName":"beep-ci-fedcba987654","createdAt":"2026-11-18T00:00:00Z"}]`,
      });
      expect(tie.status).not.toBe(0);
      expect(tie.decision.bump).toBeUndefined();
      // The branch is current but no PR exists for the release (creation failed after the push).
      const noPull = yield* runCase(mainOld, branchNew, pulls(), { sync: "current" });
      expect(noPull.decision).toEqual(bumps);
      // The branch merged main and its pull request is open but unlabelled: push the merge and restore the
      // label without create-pull-request, which would rebuild the branch and drop anything else on it.
      const unlabelled = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ci"])), { sync: "merged" });
      expect(unlabelled.decision).toEqual({ ...idle, push: "true", relabel: "true" });
      expect(unlabelled.outputs.pull).toBe("7");
      // The contents read saw T, but the branch moved to a newer U before the fetch: the decision follows the
      // pin the sync read at the checked head (U), so no T pull request is opened over it.
      const movedOn = yield* runCase(mainOld, branchNew, pulls(), { sync: "merged", syncTag: "beep-ci-fedcba987654" });
      expect(movedOn.decision).toEqual(pushes);
      // No pull request for T and the branch holds more than the pin: report instead of a rebuild that would
      // discard it, and still push the merge.
      const notPinOnly = yield* runCase(mainOld, branchNew, pulls(), {
        sync: "merged",
        syncTag: newTag,
        pinOnly: "false",
      });
      expect(notPinOnly.status).toBe(0);
      expect(notPinOnly.decision).toEqual({ ...idle, push: "true", report: "true" });
      expect(notPinOnly.summary).toContain("holds changes besides the pin");
      // The same with the branch already current: it is up to date, so the summary says so and names only
      // the hand step the reason gives (opening the pull request), never "Bring it up to date by hand".
      const currentNoPull = yield* runCase(mainOld, branchNew, pulls(), { sync: "current", pinOnly: "false" });
      expect(currentNoPull.decision).toEqual({ ...idle, report: "true" });
      expect(currentNoPull.summary).toContain("is current with `main`; nothing was pushed");
      expect(currentNoPull.summary).toContain("open the pull request by hand");
      expect(currentNoPull.summary).not.toContain("cannot be brought up to date");
      expect(currentNoPull.summary).not.toContain("Bring it up to date by hand");
      // A PR for the release a person closed unmerged (no `superseded` label): parked on purpose, no push
      // and no reopen.
      const closed = yield* runCase(mainOld, branchNew, pulls(pull("CLOSED", newTag, ["ready-for-heavy"])));
      expect(closed.decision).toEqual({
        changed: "true",
        bump: "false",
        parked: "true",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false",
      });
      // Closed for that release, then a newer release T2: a new bump opens normally.
      const newerTag = "beep-ci-fedcba987654";
      const newerSha = A.join(A.replicate("3", 64), "");
      const newer = yield* runCase(mainOld, branchNew, pulls(pull("CLOSED", newTag, ["ready-for-heavy"])), {
        newest: { tag: newerTag, sha: newerSha },
      });
      expect(newer.decision).toEqual(bumps);
      // The branch pins the newest tag with a different sha256: refresh it.
      const staleSha = yield* runCase(
        mainOld,
        O.some(pinText(newTag, oldSha)),
        pulls(pull("OPEN", newTag, ["ready-for-heavy"]))
      );
      expect(staleSha.decision).toEqual(bumps);
      // The branch pins an older release: a newer release updates it.
      const older = yield* runCase(mainOld, O.some(mainOld), pulls(pull("OPEN", oldTag, ["ready-for-heavy"])));
      expect(older.decision).toEqual(bumps);
      // Main already pins the newest release (a bump merged): nothing to do.
      const merged = yield* runCase(pinText(newTag, newSha), branchNew, pulls(pull("MERGED", newTag, [])));
      expect(merged.decision).toEqual({
        changed: "false",
        bump: "false",
        parked: "false",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false",
      });
      // A failed pull-request lookup is unknown state, never "no PR": the step fails and reports it,
      // and writes no decision, so nothing is pushed and no PR is opened (#3299 review).
      const pullsDown = yield* runCase(mainOld, branchNew, pulls(pull("CLOSED", newTag, ["ready-for-heavy"])), {
        failing: "pulls",
      });
      expect(pullsDown.status).not.toBe(0);
      expect(pullsDown.decision.bump).toBeUndefined();
      expect(pullsDown.stderr).toContain("HTTP 502");
      expect(pullsDown.summary).toContain("the pin-bump pull request lookup failed");
      // A failed branch read other than a 404 is unknown state too; only a 404 means "no branch".
      const branchDown = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"])), {
        failing: "branch",
      });
      expect(branchDown.status).not.toBe(0);
      expect(branchDown.decision.bump).toBeUndefined();
      expect(branchDown.stderr).toContain("HTTP 502");
      expect(branchDown.summary).toContain("the pin-bump branch read failed");
      // A successful lookup that returns no PR, with the branch missing (a 404), runs the PR step.
      const nothingThere = yield* runCase(mainOld, O.none(), pulls());
      expect(nothingThere.decision).toEqual(bumps);
      // A re-run of an older job after the bump merged: the checkout still has the old pin, but live main
      // already pins the release, so there is nothing to bump (#3299 review).
      const staleCheckout = yield* runCase(mainOld, branchNew, pulls(pull("MERGED", newTag, [])), {
        liveMain: pinText(newTag, newSha),
      });
      expect(staleCheckout.decision).toEqual({
        changed: "false",
        bump: "false",
        parked: "false",
        push: "false",
        supersede: "false",
        report: "false",
        relabel: "false",
      });
      // A failed live-main read is unknown state: the step fails and reports it, and nothing is bumped.
      const mainDown = yield* runCase(mainOld, branchNew, pulls(), { failing: "main" });
      expect(mainDown.status).not.toBe(0);
      expect(mainDown.decision.bump).toBeUndefined();
      expect(mainDown.summary).toContain("the live main pin read failed");
      // A fork PR with the same branch name and title, closed, does not park the real bump; an open,
      // labelled fork PR does not count as done (#3299 review).
      const forkClosed = yield* runCase(mainOld, O.none(), pulls(pull("CLOSED", newTag, ["ready-for-heavy"], true)));
      expect(forkClosed.decision).toEqual(bumps);
      const forkOpen = yield* runCase(mainOld, branchNew, pulls(pull("OPEN", newTag, ["ready-for-heavy"], true)), {
        sync: "current",
      });
      expect(forkOpen.decision).toEqual(bumps);
    })
  );

  // The supersede-or-report step's own script, run against a stub `gh` that records every write: a
  // supersede labels, comments and only then deletes the branch, and only while the branch still points
  // at the head the sync checked; a report comments once per branch head and never fails the job.
  it.effect("runs the supersede-or-report step: ordered supersede, head guard, report once", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`);
      const jobs = yield* workflowJobs(parseWorkflowYaml(workflowText));
      const script = stepRun(jobSteps(jobs, "publish"), "Supersede or report on the pin-bump pull request");
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const head = "0123456789abcdef0123456789abcdef0badbeef";
      const runSettle = Effect.fnUntraced(function* (env: Readonly<Record<string, string>>) {
        const scratch = yield* fs.makeTempDirectoryScoped();
        const work = yield* fs.realPath(scratch);
        yield* fs.makeDirectory(`${work}/bin`);
        yield* fs.writeFileString(
          `${work}/bin/gh`,
          A.join(
            [
              "#!/usr/bin/env bash",
              'case "$*" in',
              '  *"git/ref/heads/"*) echo "$LIVE_HEAD" ;;',
              '  *"--paginate"*) echo "$SEEN" ;;',
              '  *) echo "$*" >> "$CALLS" ;;',
              "esac",
              "",
            ],
            "\n"
          )
        );
        yield* fs.chmod(`${work}/bin/gh`, 0o755);
        // `git push` is the lease-protected delete; it records its argv and fails when GIT_FAIL is set.
        yield* fs.writeFileString(
          `${work}/bin/git`,
          A.join(
            ["#!/usr/bin/env bash", 'echo "git $*" >> "$CALLS"', 'if [ "$GIT_FAIL" = 1 ]; then exit 1; fi', ""],
            "\n"
          )
        );
        yield* fs.chmod(`${work}/bin/git`, 0o755);
        yield* fs.writeFileString(`${work}/calls`, "");
        yield* fs.writeFileString(`${work}/summary.md`, "");
        const searchPath = yield* Config.String("PATH");
        const child = yield* spawner.spawn(
          ChildProcess.make("/usr/bin/bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
            cwd: work,
            env: {
              PATH: `${work}/bin:${searchPath}`,
              CALLS: `${work}/calls`,
              GITHUB_STEP_SUMMARY: `${work}/summary.md`,
              GH_REPO: "fixture/repo",
              PIN_BRANCH: "ci/beep-ci-pin-bump",
              PULL: "7",
              BRANCH_HEAD: head,
              PIN_TAG: "beep-ci-0123456789ab",
              REASON: "merging origin/main conflicts outside the pin file: docs/notes.md",
              RUN_URL: "https://example.invalid/run",
              LIVE_HEAD: head,
              SEEN: "0",
              SUPERSEDE: "false",
              RELABEL: "false",
              PUSHED: "false",
              MISSING_PR: "false",
              GIT_FAIL: "0",
              GH_TOKEN: "app-token",
              ...env,
            },
            extendEnv: true,
            stdout: "pipe",
            stderr: "pipe",
          })
        );
        const status = yield* child.exitCode;
        const calls = yield* fs.readFileString(`${work}/calls`);
        // One entry per gh write; a multi-line comment body continues on the following lines.
        return {
          status: Number(status),
          calls: A.filter(
            Str.split(calls, "\n"),
            (line) => Str.startsWith("api ")(line) || Str.startsWith("git ")(line)
          ),
          text: calls,
        };
      });
      // Supersede: label, then the lease-protected delete at the checked 40-character head, then the comment.
      const superseded = yield* runSettle({ SUPERSEDE: "true" });
      expect(superseded.status).toBe(0);
      expect(A.map(superseded.calls, (call) => A.join(A.take(Str.split(call, " "), 4), " "))).toStrictEqual([
        "api -X POST repos/fixture/repo/issues/7/labels",
        "git -c core.hooksPath=/dev/null push",
        "api -X POST repos/fixture/repo/issues/7/comments",
      ]);
      expect(superseded.calls[1]).toBe(
        `git -c core.hooksPath=/dev/null push --force-with-lease=refs/heads/ci/beep-ci-pin-bump:${head} https://x-access-token:app-token@github.com/fixture/repo.git :refs/heads/ci/beep-ci-pin-bump`
      );
      // The delete fails (the branch moved after the check): the label comes off again and the step fails,
      // so a still-open pull request never keeps a `superseded` label.
      const failedDelete = yield* runSettle({ SUPERSEDE: "true", GIT_FAIL: "1" });
      expect(failedDelete.status).not.toBe(0);
      expect(A.map(failedDelete.calls, (call) => A.join(A.take(Str.split(call, " "), 4), " "))).toStrictEqual([
        "api -X POST repos/fixture/repo/issues/7/labels",
        "git -c core.hooksPath=/dev/null push",
        "api -X DELETE repos/fixture/repo/issues/7/labels/superseded",
      ]);
      // A head that is not a full sha is refused before any write.
      const shortHead = yield* runSettle({ SUPERSEDE: "true", BRANCH_HEAD: "0badbeef" });
      expect(shortHead.status).not.toBe(0);
      expect(shortHead.calls).toStrictEqual([]);
      // Relabel: one label write, no branch write.
      const relabelled = yield* runSettle({ RELABEL: "true" });
      expect(relabelled.status).toBe(0);
      expect(relabelled.calls).toHaveLength(1);
      expect(relabelled.calls[0]).toContain("labels[]=ready-for-heavy");
      // The branch moved after the sync checked it: nothing is superseded and the step fails.
      const moved = yield* runSettle({ SUPERSEDE: "true", LIVE_HEAD: A.join(A.replicate("f", 40), "") });
      expect(moved.status).not.toBe(0);
      expect(moved.calls).toStrictEqual([]);
      // Report: one comment for an unseen head, none once that head was reported; green both times.
      const first = yield* runSettle({});
      expect(first.status).toBe(0);
      expect(first.calls).toHaveLength(1);
      expect(first.calls[0]).toContain("api -X POST repos/fixture/repo/issues/7/comments");
      expect(first.calls[0]).toContain(`<!-- beep-ci-pin-sync blocked ${head} -->`);
      const again = yield* runSettle({ SEEN: "1" });
      expect(again.status).toBe(0);
      expect(again.calls).toStrictEqual([]);
      // The comment says what the run does: "Nothing was pushed" only when nothing is pushed.
      expect(first.text).toContain("Nothing was pushed");
      const pushedToo = yield* runSettle({ PUSHED: "true" });
      expect(pushedToo.status).toBe(0);
      expect(pushedToo.text).not.toContain("Nothing was pushed");
      expect(pushedToo.text).toContain("This run merged main in and pushes that merge without force");
      const currentToo = yield* runSettle({ MISSING_PR: "true" });
      expect(currentToo.status).toBe(0);
      expect(currentToo.text).toContain("The branch is current with main and nothing was pushed");
      expect(currentToo.text).not.toContain("Bring the branch up to date by hand");
    })
  );

  // The closure compare and re-record steps' own scripts, run against stub `gh` and `bun` with real bash
  // and jq. The compare step takes the newest `beep-ci-*` release by createdAt, never GitHub's Latest
  // flag (which sat on an older release, beep-ci-f9982f3b5e65). A byte-identical re-record keeps the
  // superseded manifest as `beep-linux-x64.closure.<digest>.json` before it replaces
  // `beep-linux-x64.closure.json`, names that digest in the notes, never clobbers an archive, and fails
  // closed when the earlier manifest cannot be read (run 44631311634 overwrote it on beep-ci-7e2128d77b29).
  it.effect("selects the newest release by createdAt and keeps the superseded closure on a re-record", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const workflowText = yield* fs.readFileString(`${root}/.github/workflows/beep-ci-binary.yml`);
      const jobs = yield* workflowJobs(parseWorkflowYaml(workflowText));
      const steps = jobSteps(jobs, "publish");
      const compare = stepRun(steps, "Compare the closure digest with the latest release");
      const rerecord = stepRun(steps, "Re-record the closure digest on the byte-identical release");
      for (const script of [compare, stepRun(steps, "Rewrite the pin to the newest release")]) {
        expect(script).not.toMatch(/isLatest|releases\/latest/u);
      }
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const searchPath = yield* Config.String("PATH");
      const oldDigest = A.join(A.replicate("a", 64), "");
      const newDigest = A.join(A.replicate("b", 64), "");
      const archive = `beep-linux-x64.closure.${oldDigest}.json`;
      const runStep = Effect.fnUntraced(function* (script: string, env: Readonly<Record<string, string>>) {
        const scratch = yield* fs.makeTempDirectoryScoped();
        const work = yield* fs.realPath(scratch);
        yield* fs.makeDirectory(`${work}/bin`);
        yield* fs.makeDirectory(`${work}/dist`);
        yield* fs.makeDirectory(`${work}/uploaded`);
        yield* fs.makeDirectory(`${work}/tmp`);
        yield* fs.writeFileString(`${work}/dist/beep-linux-x64.closure.json`, `{"digest":"${newDigest}"}\n`);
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
              "",
            ],
            "\n"
          )
        );
        yield* fs.chmod(`${work}/bin/gh`, 0o755);
        // The compare step's closure command; the fixture's current closure is already in dist/.
        yield* fs.writeFileString(`${work}/bin/bun`, "#!/usr/bin/env bash\nexit 0\n");
        yield* fs.chmod(`${work}/bin/bun`, 0o755);
        yield* fs.writeFileString(`${work}/calls`, "");
        yield* fs.writeFileString(`${work}/notes`, "");
        yield* fs.writeFileString(`${work}/output`, "");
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
              ...env,
            },
            extendEnv: true,
            stdout: "pipe",
            stderr: "pipe",
          })
        );
        const exitCode = yield* child.exitCode;
        const callsText = yield* fs.readFileString(`${work}/calls`);
        const status = Number(exitCode);
        const calls = A.filter(Str.split(callsText, "\n"), Str.isNonEmpty);
        const notes = yield* fs.readFileString(`${work}/notes`);
        const output = yield* fs.readFileString(`${work}/output`);
        const kept = yield* fs.exists(`${work}/uploaded/${archive}`);
        const keptText = kept ? yield* fs.readFileString(`${work}/uploaded/${archive}`) : "";
        return { status, calls, notes, output, keptText };
      });
      // Compare: GitHub's Latest flag and list order both point at the older release; createdAt decides.
      const releases = yield* encodeJobsFixture([
        { tagName: "beep-ci-f9982f3b5e65", createdAt: "2026-11-18T10:00:00Z", isLatest: true },
        { tagName: "beep-ci-7e2128d77b29", createdAt: "2026-11-19T20:00:00Z", isLatest: false },
        { tagName: "v9.9.9", createdAt: "2026-11-19T23:00:00Z", isLatest: false },
      ]);
      const compared = yield* runStep(compare, { RELEASES: releases });
      expect(compared.status).toBe(0);
      expect(compared.calls).toStrictEqual(["download beep-ci-7e2128d77b29"]);
      expect(compared.output).toContain("latest=beep-ci-7e2128d77b29\n");
      expect(compared.output).toContain("changed=true\n");
      // Re-record: archive the earlier manifest first, without --clobber, then replace the latest one.
      const recorded = yield* runStep(rerecord, {});
      expect(recorded.status).toBe(0);
      expect(recorded.calls).toStrictEqual([
        "download beep-ci-7e2128d77b29",
        `upload ${archive}`,
        "upload beep-linux-x64.closure.json --clobber",
      ]);
      expect(recorded.keptText).toBe(`{"digest":"${oldDigest}"}\n`);
      expect(recorded.notes).toBe(
        `Earlier notes.\nClosure digest re-recorded: ${newDigest} at 0123456789abcdef0123456789abcdef01234567 (byte-identical rebuild; superseded ${oldDigest}, kept as ${archive}).`
      );
      // A re-run finds the archive already kept and never uploads it again.
      const rerun = yield* runStep(rerecord, {
        ASSETS: `beep-linux-x64\nbeep-linux-x64.closure.json\n${archive}\n`,
      });
      expect(rerun.status).toBe(0);
      expect(rerun.calls).toStrictEqual([
        "download beep-ci-7e2128d77b29",
        "upload beep-linux-x64.closure.json --clobber",
      ]);
      // A release from before closure assets has nothing to keep; the notes say so.
      const legacy = yield* runStep(rerecord, { ASSETS: "beep-linux-x64\nbeep-linux-x64.sha256\n" });
      expect(legacy.status).toBe(0);
      expect(legacy.calls).toStrictEqual(["upload beep-linux-x64.closure.json --clobber"]);
      expect(legacy.notes).toContain("(byte-identical rebuild; no earlier closure asset to keep).");
      // A listed manifest that cannot be downloaded or records no digest changes nothing.
      for (const env of [{ DOWNLOAD_FAIL: "1" }, { EARLIER_CLOSURE: '{"digest":null}' }]) {
        const refused = yield* runStep(rerecord, env);
        expect(refused.status).not.toBe(0);
        expect(refused.calls).toStrictEqual(["download beep-ci-7e2128d77b29"]);
        expect(refused.notes).toBe("");
      }
    })
  );

  // goals/certainty-scorecard MEAS-01 slice 2: a scheduled scorer that reads Actions runs with the
  // workflow token, runs default-branch code only, publishes no branch names, and turns red when the
  // night's report is not certified, so a refused night can never be counted toward the seven.
  it.effect("keeps the certainty nightly read-only, default-branch only and red on an uncertified night", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const ambientPath = yield* Config.String("PATH");
      const root = yield* findRepoRoot();
      const text = yield* fs.readFileString(path.join(root, ".github/workflows/certainty-nightly.yml"));
      const workflow = parseWorkflowYaml(text);
      const triggers = yield* decodeYamlRecord(yamlAt(workflow, ["on"]));
      expect(A.sort(R.keys(triggers), Order.String)).toEqual(["schedule", "workflow_dispatch"]);
      expect(yamlAt(workflow, ["on", "schedule", 0, "cron"])).toBe("41 4 * * *");
      expect(yamlAt(workflow, ["permissions"])).toEqual({});
      expect(yamlAt(workflow, ["concurrency"])).toEqual({ group: "certainty-nightly", "cancel-in-progress": false });
      const job = (segments: ReadonlyArray<string | number>) => yamlAt(workflow, ["jobs", "report", ...segments]);
      expect(job(["if"])).toBe("github.ref == format('refs/heads/{0}', github.event.repository.default_branch)");
      expect(job(["runs-on"])).toBe("ubuntu-24.04");
      expect(job(["timeout-minutes"])).toBe(30);
      expect(job(["permissions"])).toEqual({ actions: "read", contents: "read" });
      const jobs = yield* workflowJobs(workflow);
      const steps = jobSteps(jobs, "report");
      expect(stepByName(steps, "Checkout repository").with).toEqual({
        "fetch-depth": 0,
        filter: "blob:none",
        "persist-credentials": false,
      });
      expect(stepByName(steps, "Setup Bun").uses).toBe("./.github/actions/setup-bun");
      expect(stepRun(steps, "Install dependencies")).toBe("bun install --frozen-lockfile --ignore-scripts");
      expect(
        A.filter(
          steps,
          (step) =>
            step.uses !== undefined && !/^(\.\/\.github\/actions\/|[\w-]+\/[\w-]+@[0-9a-f]{40}$)/.test(step.uses)
        )
      ).toEqual([]);
      const code = pipe(
        Str.split(text, "\n"),
        A.filter((line) => !Str.startsWith("#")(Str.trim(line))),
        A.join("\n")
      );
      expect(code).not.toContain("secrets.");
      expect(code).not.toContain("beep-fleet-heavy");
      expect(code).not.toContain("beep-ec2-heavy");
      // An uncertified report must fail the run, and the captured corpus names branches.
      expect(code).not.toContain("--preview");
      expect(code).not.toContain("--write-corpus");
      expect(stepByName(steps, "Upload the report").with).toEqual({
        name: "certainty-report-${{ steps.plan.outputs.day }}-attempt-${{ github.run_attempt }}",
        path: "${{ runner.temp }}/certainty/report.json\n${{ runner.temp }}/certainty/summary.md\n",
        "if-no-files-found": "warn",
        "retention-days": 90,
      });
      expect(stepByName(steps, "Publish the job summary").if).toBe("always()");

      const temp = yield* fs.makeTempDirectoryScoped();
      const bin = path.join(temp, "bin");
      yield* fs.makeDirectory(bin);
      // `gh` logs every call and answers by endpoint: the scripted core bucket for `rate_limit`, the
      // run's created_at for `actions/runs/<id>` (or a failure), and a later per-attempt created_at that
      // the plan must never read. `bun` records its argv and answers as the certainty command would.
      yield* fs.writeFileString(
        path.join(bin, "gh"),
        A.join(
          [
            "#!/usr/bin/env bash",
            'printf "%s\\n" "$*" >> "$FAKE_GH_CALLS"',
            'case "$*" in',
            '  *rate_limit*) printf "%s\\n" "$FAKE_RATE_LIMIT" ;;',
            '  */attempts/*) printf "%s\\n" "$FAKE_ATTEMPT_CREATED_AT" ;;',
            '  *actions/runs/*) [[ "${FAKE_RUN_API:-}" == fail ]] && { echo "HTTP 502" >&2; exit 1; }',
            '    printf "%s\\n" "$FAKE_CREATED_AT" ;;',
            "  *) exit 1 ;;",
            "esac",
            "",
          ],
          "\n"
        )
      );
      yield* fs.writeFileString(
        path.join(bin, "bun"),
        A.join(
          [
            "#!/usr/bin/env bash",
            `printf '<%s>' "$@" > "$FAKE_ARGS"`,
            'case "$FAKE_MODE" in',
            `  certified) echo '{"certified":true,"refusals":[]}' ;;`,
            `  refused) echo '{"certified":false,"refusals":["api-partial"]}'; exit 1 ;;`,
            `  lenient) echo '{"certified":false,"refusals":["empty-population"]}' ;;`,
            "  *) echo 'capture failed' >&2; exit 1 ;;",
            "esac",
            "",
          ],
          "\n"
        )
      );
      yield* fs.chmod(path.join(bin, "gh"), 0o755);
      yield* fs.chmod(path.join(bin, "bun"), 0o755);
      const plan = stepRun(steps, "Choose the day and the request bound");
      const requestCap = String(stepEnvironment(stepByName(steps, "Choose the day and the request bound")).REQUEST_CAP);
      const score = stepRun(steps, "Score the day");
      let run = 0;
      const runStep = Effect.fnUntraced(function* (script: string, env: Readonly<Record<string, string>>) {
        const output = path.join(temp, `output-${run}`);
        const exported = path.join(temp, `env-${run}`);
        const ghCalls = path.join(temp, `gh-calls-${run}`);
        run += 1;
        yield* fs.writeFileString(output, "");
        yield* fs.writeFileString(exported, "");
        yield* fs.writeFileString(ghCalls, "");
        const result = Bun.spawnSync(["bash", "-c", script], {
          cwd: temp,
          env: {
            PATH: `${bin}:${ambientPath}`,
            GITHUB_ENV: exported,
            GITHUB_OUTPUT: output,
            RUNNER_TEMP: temp,
            REQUEST_CAP: requestCap,
            GITHUB_REPOSITORY: "beep-effect/beep-effect",
            GITHUB_RUN_ID: "43500000001",
            FAKE_ARGS: path.join(temp, "bun-args"),
            FAKE_GH_CALLS: ghCalls,
            ...env,
          },
          stderr: "pipe",
          stdout: "pipe",
        });
        return {
          calls: yield* fs.readFileString(ghCalls),
          exit: result.exitCode,
          output: yield* fs.readFileString(output),
          stdout: result.stdout.toString(),
        };
      });

      // The day is a whole UTC day, and the bound is the bucket's remaining reads less the 15% reserve.
      const planned = yield* runStep(plan, { DAY_INPUT: "2026-10-31", FAKE_RATE_LIMIT: "1000 900" });
      expect(planned.exit).toBe(0);
      expect(planned.output).toBe(
        "day=2026-10-31\nsince=2026-10-31T00:00:00Z\nuntil=2026-11-01T00:00:00Z\nbound=750\nlimit=1000\nremaining=900\n"
      );
      // An explicit day is taken as given: the run's own record is never read.
      expect(planned.calls).toBe('api rate_limit --jq .resources.core | "\\(.limit) \\(.remaining)"\n');

      // Without a day the plan scores the UTC day before the run's created_at, read from the run, not
      // from an attempt. A GitHub re-run keeps the run's created_at (run 43374964920: attempt 2 reads
      // created_at 05:53:32Z at the run and 06:24:33Z at /attempts/2), so a schedule re-run days later
      // still scores the night it repeats, never "yesterday" as of the re-run.
      const runRecord = "api repos/beep-effect/beep-effect/actions/runs/43500000001 --jq .created_at\n";
      const scheduled = yield* runStep(plan, {
        DAY_INPUT: "",
        FAKE_CREATED_AT: "2026-11-10T04:41:12Z",
        FAKE_ATTEMPT_CREATED_AT: "2026-11-10T04:41:12Z",
        FAKE_RATE_LIMIT: "1000 900",
      });
      expect(scheduled.exit).toBe(0);
      expect(scheduled.output).toContain("day=2026-11-09\nsince=2026-11-09T00:00:00Z\nuntil=2026-11-10T00:00:00Z\n");
      expect(Str.startsWith(runRecord)(scheduled.calls)).toBe(true);
      const rerun = yield* runStep(plan, {
        DAY_INPUT: "",
        FAKE_CREATED_AT: "2026-11-10T04:41:12Z",
        FAKE_ATTEMPT_CREATED_AT: "2026-11-12T08:15:00Z",
        FAKE_RATE_LIMIT: "1000 900",
      });
      expect(rerun.output).toBe(scheduled.output);
      expect(rerun.calls).not.toContain("/attempts/");
      // A dispatch without a day follows the same rule from its own creation time.
      const dispatched = yield* runStep(plan, {
        DAY_INPUT: "",
        FAKE_CREATED_AT: "2026-11-01T00:00:05Z",
        FAKE_ATTEMPT_CREATED_AT: "2026-11-01T00:00:05Z",
        FAKE_RATE_LIMIT: "1000 900",
      });
      expect(dispatched.output).toContain("day=2026-10-31\n");
      // An unreadable or malformed run record refuses the night before the budget is read.
      for (const failure of [{ FAKE_RUN_API: "fail" }, { FAKE_CREATED_AT: "null" }]) {
        const closed = yield* runStep(plan, { DAY_INPUT: "", FAKE_RATE_LIMIT: "1000 900", ...failure });
        expect([closed.exit, closed.output]).toEqual([1, ""]);
        expect(closed.stdout).toContain("::error::could not read this run's created_at; the day is not scored.");
        expect(closed.calls).not.toContain("rate_limit");
      }
      const capped = yield* runStep(plan, { DAY_INPUT: "2026-11-12", FAKE_RATE_LIMIT: "5000 4980" });
      expect(capped.output).toContain(`bound=${requestCap}\n`);
      const inReserve = yield* runStep(plan, { DAY_INPUT: "2026-11-12", FAKE_RATE_LIMIT: "1000 150" });
      expect([inReserve.exit, inReserve.output]).toEqual([1, ""]);
      expect(inReserve.stdout).toContain("inside the 15% reserve (150 of 1000 left, reserve 150)");
      const unread = yield* runStep(plan, { DAY_INPUT: "2026-11-12", FAKE_RATE_LIMIT: "" });
      expect([unread.exit, unread.output]).toEqual([1, ""]);
      for (const day of ["2026-02-30", "2999-01-01", "2026-11-12; touch pwned", "$(touch pwned)"]) {
        const refused = yield* runStep(plan, { DAY_INPUT: day, FAKE_RATE_LIMIT: "1000 900" });
        expect([refused.exit, refused.output], day).toEqual([1, ""]);
      }
      const pwned = yield* fs.exists(path.join(temp, "pwned"));
      expect(pwned).toBe(false);

      // The score step passes the plan to the CLI and fails on anything but a certified report.
      const window = { DAY: "2026-11-12", SINCE: "2026-11-12T00:00:00Z", UNTIL: "2026-11-13T00:00:00Z", BOUND: "750" };
      const certified = yield* runStep(score, { ...window, FAKE_MODE: "certified" });
      expect(certified.exit).toBe(0);
      const bunArgs = yield* fs.readFileString(path.join(temp, "bun-args"));
      expect(bunArgs).toBe(
        `<run><beep><ci><certainty><--since><2026-11-12T00:00:00Z><--until><2026-11-13T00:00:00Z><--main-ref><HEAD><--max-requests><750><--json><--summary-out><${temp}/certainty/summary.md>`
      );
      const report = yield* fs.readFileString(path.join(temp, "certainty", "report.json"));
      expect(report).toBe('{"certified":true,"refusals":[]}\n');
      const refused = yield* runStep(score, { ...window, FAKE_MODE: "refused" });
      expect(refused.exit).toBe(1);
      expect(refused.stdout).toContain(
        "::error title=Certainty not certified::The 2026-11-12 report was refused (api-partial); this night does not count toward the seven."
      );
      const lenient = yield* runStep(score, { ...window, FAKE_MODE: "lenient" });
      expect(lenient.exit).toBe(1);
      expect(lenient.stdout).toContain("was refused (empty-population)");
      const crashed = yield* runStep(score, { ...window, FAKE_MODE: "crash" });
      expect(crashed.exit).toBe(1);
      expect(crashed.stdout).toContain("::error title=Certainty capture failed::No report for 2026-11-12");
    })
  );
  it.effect("keeps reusable Heavy callers compatible with the protected producer permission ceiling", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      const requested = yamlAt(heavy, ["jobs", "producer-execute", "permissions"]);
      expect(requested).toEqual({ contents: "read", actions: "read" });
      const callers = [
        ["check.yml", "heavy"],
        ["heavy-admit.yml", "heavy"],
        ["cache-producer-inspect.yml", "inspect"],
        ["cache-producer-prepare.yml", "prepare"],
        ["cache-local-observe.yml", "observe"],
        ["cache-producer.yml", "produce"],
      ] as const;
      for (const [file, job] of callers) {
        const text = yield* fs.readFileString(`${root}/.github/workflows/${file}`);
        const caller = parseWorkflowYaml(text);
        const diagnostics = yield* workflowPolicyDiagnostics(file, text);
        expect(diagnostics, file).toEqual([]);
        expect(yamlAt(caller, ["jobs", job, "uses"]), file).toBe(
          "beep-effect/beep-effect/.github/workflows/heavy.yml@main"
        );
        const allowed = yamlAt(caller, ["jobs", job, "permissions"]) ?? yamlAt(caller, ["permissions"]);
        expect(allowed, file).toEqual(requested);
      }
      // The caller ceiling permits validation; ordinary quality jobs still
      // strip Actions access and cannot select the protected producer mode.
      expect(yamlAt(heavy, ["jobs", "verify", "permissions"])).toEqual({ contents: "read" });
      const checkText = yield* fs.readFileString(`${root}/.github/workflows/check.yml`);
      const check = parseWorkflowYaml(checkText);
      expect(yamlAt(check, ["jobs", "heavy", "with", "producer_execution"])).toBeUndefined();
      expect(yamlAt(heavy, ["jobs", "producer-execute", "if"])).toContain(
        "github.workflow_ref == 'beep-effect/beep-effect/.github/workflows/cache-producer.yml@refs/heads/main'"
      );
    })
  );

  it.effect("keeps source inspection credential-free with bounded dependency diagnostics", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const text = yield* fs.readFileString(`${root}/.github/workflows/cache-producer-inspect.yml`);
      const workflow = parseWorkflowYaml(text);
      const policy = yield* decodeInspectionPolicy(workflow);
      expect(policy.permissions).toEqual({ contents: "read" });
      expect(policy.on).toEqual({ workflow_dispatch: null });
      expect(yamlAt(workflow, ["jobs", "inspect", "if"])).toBe("github.ref == 'refs/heads/main'");
      // A matching label is insufficient: the live runner group admits the
      // Heavy workflow at main, and only jobs defined there can use the fleet.
      expect(yamlAt(workflow, ["jobs", "inspect", "uses"])).toBe(
        "beep-effect/beep-effect/.github/workflows/heavy.yml@main"
      );
      expect(yamlAt(workflow, ["jobs", "inspect", "with"])).toEqual({
        admitted: false,
        producer_inspection: true,
      });
      expect(yamlAt(workflow, ["jobs", "inspect", "runs-on"])).toBeUndefined();
      expect(yamlAt(workflow, ["jobs", "inspect", "steps"])).toBeUndefined();
      expect(yamlAt(workflow, ["jobs", "inspect", "secrets"])).toBeUndefined();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      expect(yamlAt(heavy, ["permissions"])).toEqual({ contents: "read" });
      expect(yamlAt(workflow, ["jobs", "inspect", "permissions"])).toEqual(
        yamlAt(heavy, ["jobs", "producer-execute", "permissions"])
      );
      expect(yamlAt(heavy, ["jobs", "producer-inspect", "permissions"])).toBeUndefined();
      expect(yamlAt(heavy, ["on", "workflow_call", "inputs", "producer_inspection"])).toEqual({
        description:
          "Run only the credential-free protected source inspection for the exact main manual dispatcher. Ordinary quality callers leave this off.",
        required: false,
        type: "boolean",
        default: false,
      });
      expect(yamlAt(heavy, ["jobs", "verify", "if"])).toBe(HEAVY_VERIFY_IF);
      expect(yamlAt(heavy, ["jobs", "producer-inspect", "if"])).toBe(
        A.join(
          [
            "inputs.producer_inspection && !inputs.producer_preparation && !inputs.producer_execution &&",
            "!inputs.local_pilot_observation &&",
            "github.repository == 'beep-effect/beep-effect' &&",
            "github.event_name == 'workflow_dispatch' &&",
            "github.ref == 'refs/heads/main' &&",
            "github.workflow_ref == 'beep-effect/beep-effect/.github/workflows/cache-producer-inspect.yml@refs/heads/main'",
          ],
          " "
        )
      );
      expect(yamlAt(heavy, ["jobs", "producer-inspect", "runs-on"])).toBe("beep-fleet-heavy");
      expect(yamlAt(heavy, ["jobs", "producer-inspect", "environment"])).toBe("turbo-cache-write");
      expect(yamlAt(heavy, ["jobs", "producer-inspect", "timeout-minutes"])).toBe(10);
      expect(yamlAt(heavy, ["jobs", "producer-inspect", "env"])).toEqual({
        PYTHONDONTWRITEBYTECODE: "1",
      });
      expect(yamlAt(heavy, ["env", "PYTHONDONTWRITEBYTECODE"])).toBeUndefined();
      expect(yamlAt(heavy, ["jobs", "verify", "env", "PYTHONDONTWRITEBYTECODE"])).toBeUndefined();
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "env", "PYTHONDONTWRITEBYTECODE"])).toBeUndefined();
      expect(yamlAt(heavy, ["jobs", "producer-execute", "env", "PYTHONDONTWRITEBYTECODE"])).toBeUndefined();
      const workflowJobs24 = yield* workflowJobs(heavy);
      const steps = jobSteps(workflowJobs24, "producer-inspect");
      const setup = stepByName(steps, "Setup pinned toolchain without cache capabilities");
      expect(setup.uses).toBe(SETUP_MONOREPO_ACTION);
      expect(setup.with).toEqual({
        "turbo-remote-cache": "false",
        "r2-enabled": "false",
        "app-secrets": "false",
      });
      const sandboxName = "Ensure native sandbox inspection dependency";
      const sandbox = stepByName(steps, sandboxName);
      expect(sandbox.run).toBe("bun --no-env-file run beep ci cache-sandbox");
      const sandboxSource = yield* fs.readFileString(`${root}/${CACHE_PILOT_HOST_SOURCE}`);
      expect(sandboxSource).toContain('withPrivilege("dnf", ["install", "-y", "bubblewrap"])');
      expect(sandboxSource).toContain(
        'withPrivilege("apt-get", ["install", "-y", "--no-install-recommends", "bubblewrap"])'
      );
      expect(sandboxSource).toContain('bwrap: "/usr/bin/bwrap"');
      expect(sandboxSource).toContain('runStep(paths.bwrap, ["--version"])');
      expect(stepIndexByName(steps, sandboxName)).toBeLessThan(
        stepIndexByName(steps, "Write bounded source inspection")
      );
      const inspect = stepByName(steps, "Write bounded source inspection");
      expect(inspect.env).toEqual({ BEEP_TURBO_HOST_CACHE_DISABLED: "true" });
      expect(inspect.run).toContain("bun --no-env-file run beep cache producer-inspect");
      expect(inspect.run).toContain("set -euo pipefail");
      const diagnosticName = "Diagnose installed dependency drift without capabilities";
      const diagnostic = stepByName(steps, diagnosticName);
      expect(diagnostic.env).toEqual({ SOURCE_REPORT: "${{ steps.inspection.outputs.report }}" });
      expect(diagnostic.run).toContain('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"');
      expect(diagnostic.run).toContain("bun --no-env-file run beep cache producer-diagnose");
      expect(diagnostic.run).not.toContain("python");
      expect(diagnostic.run).toContain('--source-report "$SOURCE_REPORT" --output "$diagnostic"');
      expect(diagnostic.run).toContain('--revision "$GITHUB_SHA"');
      expect(stepIndexByName(steps, "Write bounded source inspection")).toBeLessThan(
        stepIndexByName(steps, diagnosticName)
      );
      expect(stepIndexByName(steps, diagnosticName)).toBeLessThan(
        stepIndexByName(steps, "Bound inspection artifact publication")
      );
      const publication = stepByName(steps, "Bound inspection artifact publication");
      expect(publication.if).toBe(
        "always() && steps.inspection.outcome == 'success' && steps.inspection.outputs.report != ''"
      );
      expect(publication.env).toEqual({
        SOURCE_REPORT: "${{ steps.inspection.outputs.report }}",
        DIAGNOSTIC_REPORT: "${{ steps.dependency-diagnostics.outputs.report }}",
      });
      expect(publication.run).toContain("bun --no-env-file run beep cache producer-diagnose");
      expect(publication.run).not.toContain("python");
      expect(publication.run).toContain('--publication-only --source-report "$SOURCE_REPORT"');
      expect(publication.run).toContain('--output "$DIAGNOSTIC_REPORT"');
      expect(publication.run).toContain('>> "$GITHUB_OUTPUT"');
      expect(stepIndexByName(steps, "Bound inspection artifact publication")).toBeLessThan(
        stepIndexByName(steps, "Retain inspection for at most one day")
      );
      const retain = stepByName(steps, "Retain inspection for at most one day");
      expect(retain.if).toBe(
        "always() && steps.inspection.outcome == 'success' && steps.inspection-publication.outputs.source == 'true'"
      );
      expect(retain.with).toEqual({
        name: "cache-producer-inspection-${{ github.run_id }}-${{ github.run_attempt }}",
        path: "${{ steps.inspection.outputs.report }}",
        "if-no-files-found": "error",
        "retention-days": 1,
        "compression-level": 0,
      });
      const dependencyRetain = stepByName(steps, "Retain dependency diagnostic for at most one day");
      expect(dependencyRetain.if).toBe("always() && steps.inspection-publication.outputs.diagnostic == 'true'");
      expect(dependencyRetain.with).toEqual({
        name: "cache-producer-dependencies-${{ github.run_id }}-${{ github.run_attempt }}",
        path: "${{ steps.dependency-diagnostics.outputs.report }}",
        "if-no-files-found": "warn",
        "retention-days": 1,
        "compression-level": 0,
      });
      const workflowPolicyDiagnostics25 = yield* workflowPolicyDiagnostics("cache-producer-inspect.yml", text);
      expect(workflowPolicyDiagnostics25).toEqual([]);
      const workflowPolicyDiagnostics26 = yield* workflowPolicyDiagnostics("heavy.yml", heavyText);
      expect(workflowPolicyDiagnostics26).toEqual([]);
    })
  );

  it.effect("pins portable producer build tools to the checkout policy", (ctx) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const checkoutInventory = yield* currentCheckoutInventory;
      skipWhenCheckoutPathsPruned(ctx, checkoutInventory, [
        "packages/tooling/infra/turbo-cache/r2-pilot/policy-build-tools.txt",
      ]);
      const text = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const jobs = yield* workflowJobs(parseWorkflowYaml(text));
      const steps = jobSteps(jobs, "producer-prepare");
      const buildTools = yield* fs.readFileString(
        `${root}/packages/tooling/infra/turbo-cache/r2-pilot/policy-build-tools.txt`
      );
      expectPinnedProducerBuildTools(stepRun(steps, "Install pinned portable build tools"), buildTools);
    })
  );

  it.effect("keeps candidate adapter builds main-only, credential-free and separate from proof", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const text = yield* fs.readFileString(`${root}/.github/workflows/cache-producer-prepare.yml`);
      const workflow = parseWorkflowYaml(text);
      const policy = yield* decodeInspectionPolicy(workflow);
      expect(policy.permissions).toEqual({ contents: "read" });
      expect(policy.on).toEqual({ workflow_dispatch: null });
      expect(yamlAt(workflow, ["concurrency"])).toEqual({
        group: "cache-producer-preparation-main",
        "cancel-in-progress": false,
      });
      expect(yamlAt(workflow, ["jobs", "prepare", "if"])).toBe("github.ref == 'refs/heads/main'");
      expect(yamlAt(workflow, ["jobs", "prepare", "uses"])).toBe(
        "beep-effect/beep-effect/.github/workflows/heavy.yml@main"
      );
      expect(yamlAt(workflow, ["jobs", "prepare", "with"])).toEqual({
        admitted: false,
        producer_preparation: true,
      });
      expect(yamlAt(workflow, ["jobs", "prepare", "secrets"])).toBeUndefined();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      expect(yamlAt(workflow, ["jobs", "prepare", "permissions"])).toEqual(
        yamlAt(heavy, ["jobs", "producer-execute", "permissions"])
      );
      expect(yamlAt(heavy, ["permissions"])).toEqual({ contents: "read" });
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "permissions"])).toBeUndefined();
      expect(yamlAt(heavy, ["on", "workflow_call", "inputs", "producer_preparation"])).toEqual({
        description:
          "Build only the credential-free candidate adapter for the exact main manual dispatcher. This grants no producer or cache-write authority.",
        required: false,
        type: "boolean",
        default: false,
      });
      expect(yamlAt(heavy, ["jobs", "verify", "if"])).toBe(HEAVY_VERIFY_IF);
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "if"])).toBe(
        A.join(
          [
            "inputs.producer_preparation && !inputs.producer_inspection && !inputs.producer_execution &&",
            "!inputs.local_pilot_observation &&",
            "github.repository == 'beep-effect/beep-effect' &&",
            "github.event_name == 'workflow_dispatch' &&",
            "github.ref == 'refs/heads/main' &&",
            "github.workflow_ref == 'beep-effect/beep-effect/.github/workflows/cache-producer-prepare.yml@refs/heads/main'",
          ],
          " "
        )
      );
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "runs-on"])).toBe("beep-fleet-heavy");
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "timeout-minutes"])).toBe(20);
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "environment"])).toBeUndefined();
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "secrets"])).toBeUndefined();
      expect(yamlAt(heavy, ["jobs", "producer-prepare", "env"])).toEqual({
        BEEP_TURBO_HOST_CACHE_DISABLED: "true",
        RUSTUP_TOOLCHAIN: "1.96.0",
        CARGO_BUILD_JOBS: "2",
      });
      const workflowJobs27 = yield* workflowJobs(heavy);
      const steps = jobSteps(workflowJobs27, "producer-prepare");
      expect(stepByName(steps, "Checkout exact main source").with).toEqual({
        ref: "${{ github.sha }}",
        "fetch-depth": 0,
        filter: "blob:none",
        "persist-credentials": false,
      });
      expect(stepByName(steps, "Setup pinned Rust without shared caches").with).toEqual({
        toolchain: "1.96.0",
        target: "x86_64-unknown-linux-musl",
        cache: "false",
        override: "false",
        matcher: "false",
      });
      const hostTools = "Ensure native build and ELF inspection prerequisites";
      const hostSetup = stepRun(steps, hostTools);
      expect(hostSetup).toContain("command -v cc");
      expect(hostSetup).toContain("command -v ld");
      expect(hostSetup).toContain("command -v readelf");
      expect(hostSetup).toContain("! command -v make");
      expect(hostSetup).toContain("! perl -MFindBin -MIPC::Cmd -MFile::Compare -MFile::Copy -e 'use 5.010;'");
      expect(hostSetup).toContain("dnf install -y gcc binutils make perl-core");
      expect(hostSetup).toContain("apt-get install -y --no-install-recommends gcc binutils make perl");
      expect(hostSetup).toContain("make --version");
      expect(hostSetup).toContain("perl --version");
      assertPrunesAptSourcesBefore(hostSetup, '"${privilege[@]}" apt-get update');
      expect(stepIndexByName(steps, hostTools)).toBeLessThan(stepIndexByName(steps, "Build pinned portable candidate"));

      const build = stepByName(steps, "Build pinned portable candidate");
      expect(build.run).toContain("packages/tooling/infra/turbo-cache/r2-pilot/policy.sh cargo-build-musl");
      expect(build.run).toContain("packages/tooling/infra/turbo-cache/r2-pilot/policy.sh prepare");
      expect(build.run).toContain("readelf -lW");
      expect(build.run).not.toContain("python");
      expect(build.run).toContain("size + manifest > 16*1024*1024");
      expect(build.run).toContain("manifest > 64*1024");
      expect(build.run).toContain("independent approval and runtime qualification are required");
      expect(build.run).toContain("toolExecutables: $toolExecutables");
      expect(build.run).toContain('rustc_path="$(rustup which rustc)"');
      expect(build.run).toContain('"hostCc:cc:cc --version"');
      expect(build.run).toContain('"hostLinker:ld:ld --version"');
      expect(build.run).toContain('"readelf:readelf:readelf --version"');
      expect(stepByName(steps, "Retain candidate for at most one day").with).toEqual({
        name: "cache-producer-adapter-${{ github.run_id }}-${{ github.run_attempt }}",
        path: "${{ steps.scratch.outputs.artifact }}",
        "if-no-files-found": "error",
        "retention-days": 1,
        "compression-level": 0,
      });
      const cleanupName = "Remove only this job's build scratch";
      const cleanup = stepByName(steps, cleanupName);
      expect(cleanup.if).toBe("always() && steps.scratch.outputs.root != ''");
      expect(cleanup.env).toEqual({ BUILD_SCRATCH_ROOT: "${{ steps.scratch.outputs.root }}" });
      expect(cleanup.run).toContain("*/beep/cache-producer-build.??????)");
      expectCredentialFreeProducerSteps(steps, cleanupName);
      const workflowPolicyDiagnostics28 = yield* workflowPolicyDiagnostics("cache-producer-prepare.yml", text);
      expect(workflowPolicyDiagnostics28).toEqual([]);
      const workflowPolicyDiagnostics29 = yield* workflowPolicyDiagnostics("heavy.yml", heavyText);
      expect(workflowPolicyDiagnostics29).toEqual([]);
    })
  );

  it.effect("restricts the protected producer caller to the closed main-only trial", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const text = yield* fs.readFileString(`${root}/.github/workflows/cache-producer.yml`);
      const caller = parseWorkflowYaml(text);
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      expect(text).toMatch(/^[\u0000-\u007f]*$/u);
      expect(heavyText).toMatch(/^[\u0000-\u007f]*$/u);
      expect(text.length + heavyText.length).toBeLessThanOrEqual(64 * 1024);
      expect(yamlAt(caller, ["permissions"])).toEqual({ contents: "read", actions: "read" });
      expect(yamlAt(caller, ["on", "workflow_dispatch", "inputs", "channel", "options"])).toEqual(["stable", "canary"]);
      expect(yamlAt(caller, ["concurrency"])).toEqual({
        group: "cache-protected-producer-main",
        "cancel-in-progress": false,
      });
      expect(yamlAt(caller, ["jobs", "produce", "if"])).toBe("github.ref == 'refs/heads/main'");
      expect(yamlAt(caller, ["jobs", "produce", "uses"])).toBe(
        "beep-effect/beep-effect/.github/workflows/heavy.yml@main"
      );
      expect(yamlAt(caller, ["jobs", "produce", "with"])).toEqual({
        admitted: false,
        producer_execution: true,
        producer_channel: "${{ inputs.channel }}",
      });
      const expectedSecrets = {
        BEEP_CACHE_PRODUCER_STABLE_APPROVAL_JSON:
          "${{ inputs.channel == 'stable' && secrets.BEEP_CACHE_PRODUCER_STABLE_APPROVAL_JSON || '' }}",
        BEEP_CACHE_PRODUCER_CANARY_APPROVAL_JSON:
          "${{ inputs.channel == 'canary' && secrets.BEEP_CACHE_PRODUCER_CANARY_APPROVAL_JSON || '' }}",
        BEEP_CACHE_PRODUCER_STABLE_RUNTIME_JSON:
          "${{ inputs.channel == 'stable' && secrets.BEEP_CACHE_PRODUCER_STABLE_RUNTIME_JSON || '' }}",
        BEEP_CACHE_PRODUCER_CANARY_RUNTIME_JSON:
          "${{ inputs.channel == 'canary' && secrets.BEEP_CACHE_PRODUCER_CANARY_RUNTIME_JSON || '' }}",
        BEEP_CACHE_PRODUCER_STABLE_ISSUER_MATERIAL_BASE64:
          "${{ inputs.channel == 'stable' && secrets.BEEP_CACHE_PRODUCER_STABLE_ISSUER_MATERIAL_BASE64 || '' }}",
        BEEP_CACHE_PRODUCER_CANARY_ISSUER_MATERIAL_BASE64:
          "${{ inputs.channel == 'canary' && secrets.BEEP_CACHE_PRODUCER_CANARY_ISSUER_MATERIAL_BASE64 || '' }}",
        BEEP_CACHE_TRIAL_R2_ACCESS_KEY_ID: "${{ secrets.BEEP_CACHE_TRIAL_R2_ACCESS_KEY_ID }}",
        BEEP_CACHE_TRIAL_R2_SECRET_ACCESS_KEY: "${{ secrets.BEEP_CACHE_TRIAL_R2_SECRET_ACCESS_KEY }}",
        BEEP_CACHE_TRIAL_ARTIFACT_KEY: "${{ secrets.BEEP_CACHE_TRIAL_ARTIFACT_KEY }}",
        BEEP_CACHE_TRIAL_READER_BEARER: "${{ secrets.BEEP_CACHE_TRIAL_READER_BEARER }}",
        BEEP_CACHE_TRIAL_WRITER_BEARER: "${{ secrets.BEEP_CACHE_TRIAL_WRITER_BEARER }}",
      };
      const forwarded = yield* decodeYamlRecord(yamlAt(caller, ["jobs", "produce", "secrets"]));
      expect(forwarded).toEqual(expectedSecrets);
      for (const name of R.keys(expectedSecrets)) {
        expect(yamlAt(heavy, ["on", "workflow_call", "secrets", name, "required"])).toBe(false);
      }
      expect(yamlAt(heavy, ["on", "workflow_call", "inputs", "producer_execution", "default"])).toBe(false);
      expect(yamlAt(heavy, ["jobs", "verify", "if"])).toBe(HEAVY_VERIFY_IF);
      expect(yamlAt(heavy, ["jobs", "producer-execute", "if"])).toBe(
        A.join(
          [
            "inputs.producer_execution && !inputs.producer_inspection && !inputs.producer_preparation &&",
            "!inputs.local_pilot_observation &&",
            "(inputs.producer_channel == 'stable' || inputs.producer_channel == 'canary') &&",
            "github.repository == 'beep-effect/beep-effect' &&",
            "github.event_name == 'workflow_dispatch' &&",
            "github.ref == 'refs/heads/main' &&",
            "github.workflow_ref == 'beep-effect/beep-effect/.github/workflows/cache-producer.yml@refs/heads/main'",
          ],
          " "
        )
      );
      expect(yamlAt(heavy, ["jobs", "producer-execute", "environment"])).toBe("turbo-cache-write");
      expect(yamlAt(heavy, ["jobs", "producer-execute", "timeout-minutes"])).toBe(60);
      expect(yamlAt(heavy, ["jobs", "producer-execute", "permissions"])).toEqual({ contents: "read", actions: "read" });
      expect(yamlAt(heavy, ["jobs", "producer-execute", "env"])).toEqual({
        BEEP_TURBO_HOST_CACHE_DISABLED: "true",
        BEEP_CACHE_PRODUCER_CHANNEL: "${{ inputs.producer_channel }}",
      });
      const producerDiagnostics = yield* workflowPolicyDiagnostics("cache-producer.yml", text);
      expect(producerDiagnostics).toEqual([]);
      const heavyDiagnostics = yield* workflowPolicyDiagnostics("heavy.yml", heavyText);
      expect(heavyDiagnostics).toEqual([]);
    })
  );

  it.effect("binds producer installation and publication to their approved capabilities", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      const jobs = yield* workflowJobs(heavy);
      const steps = jobSteps(jobs, "producer-execute");
      const setup = stepByName(steps, "Setup pinned toolchain without trial capabilities");
      expect(setup.with).toEqual({
        "turbo-remote-cache": "false",
        "r2-enabled": "false",
        "app-secrets": "false",
      });
      expect(setup.env).toEqual({ PYTHONDONTWRITEBYTECODE: "1" });
      expect(A.filter(steps, (step) => step.env?.PYTHONDONTWRITEBYTECODE !== undefined)).toEqual([setup]);
      const download = stepByName(steps, "Download independently selected candidate");
      expect(download.with?.["artifact-ids"]).toBe("${{ steps.selection.outputs.artifact }}");
      expect(download.with?.["digest-mismatch"]).toBe("error");
      const installName = "Install independently approved issuer only";
      const runName = "Execute closed signed trial and retain private observation";
      const publishName = "Publish issued observation using storage capabilities only";
      expect(stepRun(steps, "Reserve exclusive private trial directory")).toContain(
        'trial_root="$HOME/.cache/beep/cache-producer-trial-v1"'
      );
      const install = stepByName(steps, installName);
      expect(A.sort(R.keys(install.env ?? {}), Order.String)).toEqual([
        "BEEP_CACHE_PRODUCER_APPROVAL_JSON",
        "BEEP_CACHE_PRODUCER_ISSUER_MATERIAL_BASE64",
        "BEEP_CACHE_PRODUCER_RUNTIME_JSON",
      ]);
      // Name each secret statically; a missing stable value must not fall back to canary material.
      expect(install.env?.BEEP_CACHE_PRODUCER_APPROVAL_JSON).toBe(
        "${{ inputs.producer_channel == 'stable' && secrets.BEEP_CACHE_PRODUCER_STABLE_APPROVAL_JSON || inputs.producer_channel == 'canary' && secrets.BEEP_CACHE_PRODUCER_CANARY_APPROVAL_JSON || '' }}"
      );
      expect(install.env?.BEEP_CACHE_PRODUCER_RUNTIME_JSON).toBe(
        "${{ inputs.producer_channel == 'stable' && secrets.BEEP_CACHE_PRODUCER_STABLE_RUNTIME_JSON || inputs.producer_channel == 'canary' && secrets.BEEP_CACHE_PRODUCER_CANARY_RUNTIME_JSON || '' }}"
      );
      expect(install.env?.BEEP_CACHE_PRODUCER_ISSUER_MATERIAL_BASE64).toBe(
        "${{ inputs.producer_channel == 'stable' && secrets.BEEP_CACHE_PRODUCER_STABLE_ISSUER_MATERIAL_BASE64 || inputs.producer_channel == 'canary' && secrets.BEEP_CACHE_PRODUCER_CANARY_ISSUER_MATERIAL_BASE64 || '' }}"
      );
      expect(install.run).toContain("producer-install --from-environment");
      expect(stepIndexByName(steps, "Verify selected candidate before issuer delivery")).toBeLessThan(
        stepIndexByName(steps, installName)
      );
      expect(stepIndexByName(steps, "Prepare fixed full-pilot inputs without credentials")).toBeLessThan(
        stepIndexByName(steps, installName)
      );
      expect(stepRun(steps, runName)).toContain("timeout --signal=TERM --kill-after=30s 50m");
      expect(stepRun(steps, runName)).toContain("cache producer-run");
      expect(stepRun(steps, "Prepare fixed full-pilot inputs without credentials")).toBe(
        "bun --no-env-file run beep ci cache-pilot-inputs signed"
      );
      const inputSource = yield* fs.readFileString(`${root}/${CACHE_PILOT_INPUTS_SOURCE}`);
      expect(inputSource).toContain('selection: "full"');
      expect(inputSource).toContain("Signed execution remains restricted to identity lint.");
      expect(stepByName(steps, publishName).env).toEqual({
        R2_ACCESS_KEY_ID: "${{ secrets.BEEP_CACHE_TRIAL_R2_ACCESS_KEY_ID }}",
        R2_SECRET_ACCESS_KEY: "${{ secrets.BEEP_CACHE_TRIAL_R2_SECRET_ACCESS_KEY }}",
      });
    })
  );

  it.effect("keeps other producer steps unprivileged and bounds public artifacts and cleanup", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      const jobs = yield* workflowJobs(heavy);
      const steps = jobSteps(jobs, "producer-execute");
      const installName = "Install independently approved issuer only";
      const runName = "Execute closed signed trial and retain private observation";
      const publishName = "Publish issued observation using storage capabilities only";
      for (const step of A.filter(steps, (step) => step.name !== installName)) {
        expect(step.run ?? "").not.toContain("producer-install");
      }
      const unprivilegedValues = pipe(
        steps,
        A.filter((step) => !A.contains([installName, runName, publishName], step.name ?? "")),
        A.flatMap((step) => [...R.values(step.env ?? {}), ...R.values(step.with ?? {}), step.run ?? ""]),
        A.filter(S.is(S.String))
      );
      for (const value of unprivilegedValues) expect(value).not.toMatch(/\bsecrets\s*(?:\.|\[)/iu);
      for (const step of steps) {
        expect(step.uses ?? "").not.toContain("actions/cache");
        expect(step.run ?? "").not.toContain("op read");
      }
      expect(stepByName(steps, "Retain only digest publication for one day").with).toEqual({
        name: "cache-producer-${{ github.run_id }}-${{ github.run_attempt }}",
        path: "${{ steps.private.outputs.root }}/publication/cache-producer.json",
        "if-no-files-found": "error",
        "retention-days": 1,
        "compression-level": 0,
      });
      expect(stepRun(steps, "Check bounded public digest report")).toContain("64*1024");
      expect(stepByName(steps, "Remove only this trial's private files and worktrees").if).toBe(
        "always() && steps.private.outputs.root != ''"
      );
      expect(stepRun(steps, "Remove only this trial's private files and worktrees")).toBe(
        "bun --no-env-file run beep ci cache-pilot-cleanup signed"
      );
      const cleanupSource = yield* fs.readFileString(`${root}/${CACHE_PILOT_HOST_SOURCE}`);
      expect(cleanupSource).toContain('trialRoot === `${yield* variable("HOME")}/.cache/beep/cache-producer-trial-v1`');
      expect(cleanupSource).toContain('runInherited("git", ["worktree", "remove", "--", tree])');
      expect(cleanupSource).not.toContain("--force");
    })
  );

  it.effect("refuses disabled or malformed producer selection before any private trial setup", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      const jobs = yield* workflowJobs(heavy);
      const script = stepRun(jobSteps(jobs, "producer-execute"), "Require independent frozen trial selection");
      const directory = yield* fs.makeTempDirectoryScoped();
      const source = "1111111111111111111111111111111111111111";
      const base = {
        PATH: "/usr/bin:/bin",
        TRIAL_ENABLED: "true",
        EXPECTED_SOURCE: source,
        GITHUB_SHA: source,
        ADAPTER_RUN: "12",
        ADAPTER_ARTIFACT: "34",
        ADAPTER_SHA256: "1111111111111111111111111111111111111111111111111111111111111111",
      };
      const cases: ReadonlyArray<readonly [Readonly<Record<string, string>>, boolean]> = [
        [{}, true],
        [{ TRIAL_ENABLED: "" }, false],
        [{ EXPECTED_SOURCE: "private-marker" }, false],
        [{ ADAPTER_RUN: "" }, false],
        [{ ADAPTER_RUN: "1\nprivate-marker" }, false],
        [{ ADAPTER_ARTIFACT: "-1" }, false],
        [{ ADAPTER_SHA256: "private-marker" }, false],
      ];
      let index = 0;
      for (const [override, succeeds] of cases) {
        const output = `${directory}/output-${index++}`;
        yield* fs.writeFileString(output, "");
        const result = Bun.spawnSync(["/usr/bin/bash", "-c", script], {
          env: { ...base, ...override, GITHUB_OUTPUT: output },
          stdout: "pipe",
          stderr: "pipe",
        });
        expect(result.exitCode).toBe(succeeds ? 0 : 1);
        const record = yield* fs.readFileString(output);
        if (succeeds) expect(record).toContain("run=12\nartifact=34\n");
        else expect(record).toBe("");
        expect(result.stdout.toString()).not.toContain("private-marker");
        expect(result.stderr.toString()).not.toContain("private-marker");
      }
    })
  );

  it.effect("keeps native Windows pipe verification read-only and bound to the collected scripts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const readFileString30 = yield* fs.readFileString(`${root}/.github/workflows/hub-pipe-security.yml`);
      const workflow = parseWorkflowYaml(readFileString30);
      const jobs = yield* workflowJobs(workflow);
      expect(yamlAt(workflow, ["permissions", "contents"])).toBe("read");
      expect(yamlAt(workflow, ["jobs", "pipe-scripts", "steps", 0, "with", "persist-credentials"])).toBe(false);
      expect(yamlAt(workflow, ["jobs", "pipe-scripts", "steps", 0, "with", "sparse-checkout"])).toBe(
        "/apps/practice-review-hub/deploy/windows/"
      );
      expect(yamlAt(workflow, ["jobs", "windows-pipe", "needs"])).toBe("pipe-scripts");
      expect(yamlAt(workflow, ["jobs", "windows-pipe", "runs-on"])).toBe("windows-latest");
      expect(yamlAt(workflow, ["jobs", "pipe-scripts", "steps", 1, "with", "name"])).toBe(
        yamlAt(workflow, ["jobs", "windows-pipe", "steps", 0, "with", "name"])
      );
      const verification = stepByName(
        jobSteps(jobs, "windows-pipe"),
        "Check same-user transfer and foreign-owned replacements"
      );
      expect(verification.run).toBe("./apps/practice-review-hub/deploy/windows/test-send-token.ps1");
      expect(yamlAt(workflow, ["jobs", "windows-pipe", "steps", 1, "shell"])).toBe("powershell");
    })
  );
  it.effect("passes the admission route outputs to the optional hosted route inputs", () =>
    Effect.gen(function* () {
      const policy = yield* readCredentialPolicySources();
      for (const name of ["route_skips", "route_receipt", "lane_skips"]) {
        expect(yamlAt(policy.heavyWorkflow, ["on", "workflow_call", "inputs", name, "type"])).toBe("string");
        expect(yamlAt(policy.heavyWorkflow, ["on", "workflow_call", "inputs", name, "default"])).toBe("");
        expect(yamlAt(policy.workflow, ["jobs", "heavy", "with", name])).toBe(
          `\${{ needs.admission.outputs.${name} }}`
        );
        expect(yamlAt(policy.workflow, ["jobs", "admission", "outputs", name])).toBe(
          `\${{ steps.decide.outputs.${name} }}`
        );
      }
      // The label-triggered caller is usually a pull request's first admission, so it forwards the
      // same route outputs as check.yml.
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const admitText = yield* fs.readFileString(`${root}/.github/workflows/heavy-admit.yml`);
      const admit = parseWorkflowYaml(admitText);
      for (const name of ["route_skips", "route_receipt", "lane_skips"]) {
        expect(yamlAt(admit, ["jobs", "heavy", "with", name])).toBe(`\${{ needs.admission.outputs.${name} }}`);
        expect(yamlAt(admit, ["jobs", "admission", "outputs", name])).toBe(`\${{ steps.decide.outputs.${name} }}`);
      }
      // The job-level guards are the only deciders (goals/heavy-pool-diet slice 6): no heavy lane job
      // runs an in-VM lane gate or gates a step on its output.
      const jobs = yield* workflowJobs(policy.heavyWorkflow);
      for (const jobId of ["verify", "check", "docgen", "doctest", "build"]) {
        const steps = jobSteps(jobs, jobId);
        expect(A.some(steps, (step) => step.name === "Determine lane execution")).toBe(false);
        expect(A.some(steps, (step) => Str.includes("steps.lane-gate")(step.if ?? ""))).toBe(false);
      }
    })
  );
  it.effect("keeps coverage comparison separate from Heavy and validates same-run producer artifacts", () =>
    Effect.gen(function* () {
      const policy = yield* readCredentialPolicySources();
      const jobs = yield* workflowJobs(policy.workflow);
      const comparison = jobSteps(jobs, "coverage-regression");
      expect(yamlAt(policy.workflow, ["jobs", "heavy", "needs"])).toEqual(["change-profile", "admission"]);
      // Audit M4: the comparison waits for Test Unit and the Labs producer, not
      // the whole verify matrix, and never starts inside a cancelled run. It reads
      // Test Plan and both Test Unit halves too: an aggregate skipped on success
      // passes only beside a successful plan whose hosted and overflow halves each
      // succeeded or, holding nothing, were never allocated.
      expect(yamlAt(policy.workflow, ["jobs", "coverage-regression", "needs"])).toEqual([
        "change-profile",
        "admission",
        "test-plan",
        "test-unit",
        "test-unit-shard",
        "test-unit-overflow",
        "labs",
      ]);
      expect(yamlAt(policy.workflow, ["jobs", "coverage-regression", "if"])).toBe(
        "${{ !cancelled() && needs.change-profile.outputs.docs_only != 'true' && needs.admission.outputs.docs_only != 'true' }}"
      );
      expect(yamlAt(policy.workflow, ["jobs", "coverage-regression", "name"])).toBe(
        "${{ needs.admission.outputs.legacy_coverage == 'true' && 'Coverage Artifact Migration' || 'Heavy / Coverage Regression' }}"
      );
      const heavyLaneParameters31 = yield* heavyLaneParameters(policy.heavyWorkflow);
      expect(A.some(heavyLaneParameters31, (lane) => A.contains(lane.ids, "coverage"))).toBe(false);
      expect(policy.heavyWorkflowText).not.toContain("Verify coverage runtime features");
      expect(policy.heavyWorkflowText).not.toContain("append-turbo-summary --all");
      const download = stepByName(comparison, "Download coverage evidence");
      expect(download.uses).toBe("actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333");
      expect(download.with).toMatchObject({
        pattern: "unit-coverage-${{ github.run_id }}-*",
        path: ".beep/ci-coverage-inputs",
        "merge-multiple": false,
      });
      const compare = stepByName(comparison, "Compare coverage evidence");
      expect(compare.run).toContain("ci lane coverage --compare-only --coverage-input .beep/ci-coverage-inputs");
      expect(compare.run).not.toContain("ci lane test");
      assertNone(A.findFirst(comparison, (step) => step.uses === SETUP_MONOREPO_ACTION));
      expect(stepRun(comparison, "Install dependencies for coverage comparison")).toBe(
        "bun install --frozen-lockfile --ignore-scripts"
      );
      expect(stepByName(comparison, "Setup Node.js for coverage comparison").with?.["node-version"]).toBe("22.23.4");
      expect(
        A.every(comparison, (step) =>
          A.every(
            [...R.values(stepInputs(step)), ...R.values(stepEnvironment(step))],
            (value) => !Str.includes("secrets.")(String(value))
          )
        )
      ).toBe(true);
      expect(jobs["coverage-regression"]?.permissions).toEqual({ contents: "read", actions: "read" });
      for (const { job, name } of [
        { job: "test-unit-shard", name: "Upload Unit coverage evidence" },
        { job: "labs", name: "Upload Labs coverage evidence" },
      ]) {
        const upload = stepByName(jobSteps(jobs, job), name);
        expect(upload.if).toContain("always()");
        expect(upload.with?.["include-hidden-files"]).toBe(true);
        expect(upload.with?.["if-no-files-found"]).toBe("error");
        expect(upload.with?.name).toContain("${{ github.run_id }}-${{ github.run_attempt }}");
      }
      const labs = stepByName(jobSteps(jobs, "labs"), "Run Labs lane");
      expect(labs.run).toContain("--coverage-output .beep/ci-coverage/labs");
      expect(labs.run).toContain("--coverage-only");
      const gate = stepByName(comparison, "Determine comparison execution");
      expect(gate.env).toMatchObject({
        PLAN_RESULT: "${{ needs.test-plan.result }}",
        UNIT_RESULT: "${{ needs.test-unit.result }}",
        UNIT_SHARDS_RESULT: "${{ needs.test-unit-shard.result }}",
        UNIT_OVERFLOW_RESULT: "${{ needs.test-unit-overflow.result }}",
        HOSTED_PARTITIONS: "${{ needs.test-plan.outputs.test_unit_hosted }}",
        OVERFLOW_PARTITIONS: "${{ needs.test-plan.outputs.test_unit_overflow }}",
      });
      // Every Test Unit outcome the comparison can meet, across both halves: the checked-in lines proceed on a
      // passed verdict only.
      const gateLines = Str.split(gate.run ?? "", "\n");
      const unitLines = A.filter(gateLines, (line) => Str.includes("unit_half")(line));
      expect(A.length(unitLines)).toBe(2);
      const unitCheck = A.join(["set -euo pipefail", ...A.map(unitLines, Str.trim)], "\n");
      const one = '["unit-a"]';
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
        ["", "", "", "", "", "", false],
      ] as const) {
        const check = Bun.spawnSync(["bash", "-c", unitCheck], {
          env: {
            UNIT_RESULT: unit,
            PLAN_RESULT: plan,
            HOSTED_PARTITIONS: hosted,
            UNIT_SHARDS_RESULT: shards,
            OVERFLOW_PARTITIONS: overflow,
            UNIT_OVERFLOW_RESULT: routed,
          },
        });
        expect(check.exitCode === 0, `${unit}/${plan}/${hosted}:${shards}/${overflow}:${routed}`).toBe(proceeds);
      }
      expect(gate.run).toContain('[[ "$ADMISSION_RESULT" == "success" ]]');
      expect(gate.run).not.toContain("verify.result");
    })
  );

  for (const scenario of [
    {
      name: "carried Labs execution",
      original: true,
      conclusion: "success",
      started: "08:00:00",
      completed: "08:04:00",
      output: "attempt=1\n",
    },
    {
      name: "actual Labs rerun",
      original: true,
      conclusion: "success",
      started: "09:00:00",
      completed: "09:04:00",
      output: "attempt=2\n",
    },
    {
      name: "failed latest Labs execution",
      original: true,
      conclusion: "failure",
      started: "09:00:00",
      completed: "09:04:00",
      output: "",
    },
    {
      name: "missing Labs attempt history",
      original: false,
      conclusion: "success",
      started: "08:00:00",
      completed: "08:04:00",
      output: "",
    },
  ]) {
    it.effect(`authenticates ${scenario.name} using the actual paginated workflow guard`, () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* findRepoRoot();
        const policy = yield* readCredentialPolicySources();
        const workflowJobs32 = yield* workflowJobs(policy.workflow);
        const comparison = jobSteps(workflowJobs32, "coverage-regression");
        const authenticate = stepByName(comparison, "Authenticate latest Labs execution").run ?? "";
        const manifestGuard =
          Str.split(stepByName(comparison, "Compare coverage evidence").run ?? "", "shape_args=")[0] ?? "";
        expect(authenticate).toContain("--paginate --slurp");
        // A 100-job page of a rerun attempt's listing is the request GitHub answers 502 to.
        expect(authenticate).toContain("/jobs?per_page=30");
        expect(authenticate).not.toContain("per_page=100");
        expect(manifestGuard).toContain('"$labs_manifest"');
        const temp = yield* fs.makeTempDirectoryScoped();
        const output = path.join(temp, "github-output");
        const calls = path.join(temp, "api-calls");
        yield* fs.writeFileString(output, "");
        yield* fs.writeFileString(
          path.join(temp, "gh"),
          '#!/bin/bash\nset -euo pipefail\n[[ "${@: -1}" =~ /attempts/([0-9]+)/jobs ]] || exit 24\nattempt="${BASH_REMATCH[1]}"\nprintf "%s\\n" "$attempt" >> "$API_CALLS"\nif (( $(grep -c -x "$attempt" "$API_CALLS") <= ${FAILING_CALLS:-0} )); then echo "gh: Server Error (HTTP 502)" >&2; exit 1; fi\ncat "$JOBS_FIXTURES/$attempt.json"\n'
        );
        yield* fs.chmod(path.join(temp, "gh"), 0o700);
        // The retry waits between tries; the stand-in records the wait instead of sleeping.
        yield* fs.writeFileString(
          path.join(temp, "sleep"),
          '#!/bin/bash\nprintf "%s\\n" "$1" >> "$API_CALLS.sleeps"\n'
        );
        yield* fs.chmod(path.join(temp, "sleep"), 0o700);
        const original = {
          name: "Labs",
          run_attempt: 1,
          status: "completed",
          conclusion: "success",
          started_at: "2026-10-21T08:00:00Z",
          completed_at: "2026-10-21T08:04:00Z",
        };
        if (scenario.original) {
          const argument1 = path.join(temp, "1.json");
          const encodedJobsFixture1 = yield* encodeJobsFixture([
            { jobs: [{ name: "Unrelated verification" }] },
            { jobs: [original] },
          ]);
          yield* fs.writeFileString(argument1, encodedJobsFixture1);
        }
        const argument2 = path.join(temp, "2.json");
        const encodedJobsFixture2 = yield* encodeJobsFixture([
          { jobs: [{ name: "Unrelated verification" }] },
          {
            jobs: [
              {
                ...original,
                run_attempt: 2,
                conclusion: scenario.conclusion,
                started_at: `2026-10-21T${scenario.started}Z`,
                completed_at: `2026-10-21T${scenario.completed}Z`,
              },
            ],
          },
        ]);
        yield* fs.writeFileString(argument2, encodedJobsFixture2);
        const ambientPath = yield* Config.String("PATH");
        const env = {
          ...process.env,
          PATH: `${temp}:${ambientPath}`,
          RUNNER_TEMP: temp,
          GITHUB_OUTPUT: output,
          GITHUB_RUN_ID: "123",
          GITHUB_RUN_ATTEMPT: "2",
          GITHUB_REPOSITORY: "beep-effect/beep-effect",
          JOBS_FIXTURES: temp,
          API_CALLS: calls,
        };
        const result = Bun.spawnSync(["bash", "-c", authenticate], { cwd: root, env, stdout: "pipe", stderr: "pipe" });
        expect(result.exitCode === 0).toBe(Str.isNonEmpty(scenario.output));
        const readFileString33 = yield* fs.readFileString(output);
        expect(readFileString33).toBe(scenario.output);
        const readFileString34 = yield* fs.readFileString(calls);
        // A listing that cannot be read is tried four times, then the step fails.
        expect(readFileString34).toBe(scenario.original ? "1\n2\n" : "1\n1\n1\n1\n");
        if (scenario.original) {
          // Two 502 answers per attempt are retried after 10 and 20 seconds and change nothing else.
          yield* fs.writeFileString(output, "");
          yield* fs.writeFileString(calls, "");
          const retried = Bun.spawnSync(["bash", "-c", authenticate], {
            cwd: root,
            env: { ...env, FAILING_CALLS: "2" },
            stdout: "pipe",
            stderr: "pipe",
          });
          expect(retried.exitCode === 0).toBe(Str.isNonEmpty(scenario.output));
          const retriedOutput = yield* fs.readFileString(output);
          expect(retriedOutput).toBe(scenario.output);
          const retriedCalls = yield* fs.readFileString(calls);
          expect(retriedCalls).toBe("1\n1\n1\n2\n2\n2\n");
          const waits = yield* fs.readFileString(`${calls}.sleeps`);
          expect(waits).toBe("10\n20\n10\n20\n");
        }
        if (Str.isNonEmpty(scenario.output)) {
          const attempt = parseProfileOutput(scenario.output).attempt ?? "";
          const manifest = path.join(temp, `.beep/ci-coverage-inputs/unit-coverage-123-${attempt}-labs/manifest.json`);
          yield* fs.makeDirectory(path.dirname(manifest), { recursive: true });
          const encodedJobsFixture = yield* encodeJobsFixture({
            partitionId: "labs",
            identity: { runId: "123", runAttempt: Number(attempt) },
          });
          yield* fs.writeFileString(manifest, encodedJobsFixture);
          const accepted = Bun.spawnSync(["bash", "-c", manifestGuard], {
            cwd: temp,
            env: { ...env, LABS_PRODUCER_ATTEMPT: attempt },
            stdout: "pipe",
            stderr: "pipe",
          });
          expect(accepted.exitCode).toBe(0);
          yield* fs.remove(manifest);
          const missing = Bun.spawnSync(["bash", "-c", manifestGuard], {
            cwd: temp,
            env: { ...env, LABS_PRODUCER_ATTEMPT: attempt },
            stdout: "pipe",
            stderr: "pipe",
          });
          expect(missing.exitCode).not.toBe(0);
        }
      })
    );
  }

  it.effect("reports Heavy coverage and integration contexts without a resolved reusable workflow probe", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* findRepoRoot();
      const text = yield* fs.readFileString(path.join(root, ".github/workflows/check.yml"));
      const workflow = parseWorkflowYaml(text);
      const jobs = yield* workflowJobs(workflow);
      // heavy.yml@main declares neither context any more, so admission no longer
      // reads the resolved reusable revision to choose a migration name.
      const admission = jobSteps(jobs, "admission");
      expect(A.some(admission, (step) => step.name === "Determine coverage rollout context")).toBe(false);
      expect(text).not.toContain("steps.coverage-rollout");
      expect(text).not.toContain(".referenced_workflows[]?");
      expect(text).not.toContain("legacy_integration");
      expect(yamlAt(workflow, ["jobs", "admission", "outputs", "legacy_coverage"])).toBe("false");
      expect(yamlAt(workflow, ["jobs", "test-integration", "name"])).toBe("Heavy / Test Integration");
      const laneGate = stepByName(jobSteps(jobs, "coverage-regression"), "Determine comparison execution");
      expect(laneGate.env).not.toHaveProperty("LEGACY_COVERAGE");
      expect(laneGate.run ?? "").not.toContain("LEGACY_COVERAGE");
    })
  );
  it.effect("executes local and signed pilots with the private activation creation mask", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const jobs = yield* workflowJobs(parseWorkflowYaml(heavyText));
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const pilotSteps: ReadonlyArray<readonly [string, string]> = [
        ["local-pilot-observe", "Observe the existing local pilot"],
        ["producer-execute", "Execute closed signed trial and retain private observation"],
      ];
      for (const [job, name] of pilotSteps) {
        const script = stepRun(jobSteps(jobs, job), name);
        // Observe the mask at the real shell's execution boundary, without running a pilot.
        // `--norc`: bash reads ~/.bashrc when its stdin is a socket, as it is here, and
        // a user file that writes to stderr would fail the empty-stderr assertion.
        const child = yield* spawner.spawn(
          ChildProcess.make("/usr/bin/bash", ["--norc", "-c", `umask 022\ntimeout() { umask; }\n${script}`], {
            env: { BEEP_CACHE_PRODUCER_PRIVATE_ROOT: "/private-pilot-fixture" },
            stdout: "pipe",
            stderr: "pipe",
          })
        );
        const [status, stdout, stderr] = yield* Effect.all(
          [
            child.exitCode,
            child.stdout.pipe(Stream.decodeText(), Stream.mkString),
            child.stderr.pipe(Stream.decodeText(), Stream.mkString),
          ],
          { concurrency: "unbounded" }
        );
        expect(Number(status)).toBe(0);
        expect(Str.trim(stdout)).toBe("0077");
        expect(stderr).toBe("");
      }
    })
  );
  it.effect("keeps manual local observations separate from protected producers and quality verdicts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* findRepoRoot();
      const heavyText = yield* fs.readFileString(`${root}/.github/workflows/heavy.yml`);
      const callerText = yield* fs.readFileString(`${root}/.github/workflows/cache-local-observe.yml`);
      const heavy = parseWorkflowYaml(heavyText);
      const caller = parseWorkflowYaml(callerText);
      expect(yamlAt(caller, ["on", "workflow_dispatch", "inputs", "computation", "options"])).toEqual([
        "@beep/types#lint",
        "@beep/identity#lint",
      ]);
      expect(yamlAt(caller, ["jobs", "observe", "secrets"])).toBeUndefined();
      expect(yamlAt(caller, ["concurrency", "cancel-in-progress"])).toBe(false);
      expect(yamlAt(heavy, ["on", "workflow_call", "inputs", "local_pilot_observation", "default"])).toBe(false);
      expect(yamlAt(heavy, ["jobs", "local-pilot-observe", "environment"])).toBeUndefined();
      expect(yamlAt(heavy, ["jobs", "local-pilot-observe", "timeout-minutes"])).toBe(20);
      expect(yamlAt(heavy, ["jobs", "local-pilot-observe", "runs-on"])).toBe("beep-fleet-heavy");
      expect(yamlAt(heavy, ["jobs", "local-pilot-observe", "if"])).toContain(
        "github.workflow_ref == 'beep-effect/beep-effect/.github/workflows/cache-local-observe.yml@refs/heads/main'"
      );
      const jobs = yield* workflowJobs(heavy);
      expect(setupMonorepoInputs(jobs, "local-pilot-observe")).toEqual({
        "turbo-remote-cache": "false",
        "r2-enabled": "false",
        "app-secrets": "false",
      });
      const localSteps = jobSteps(jobs, "local-pilot-observe");
      expect(stepRun(localSteps, "Observe the existing local pilot")).toContain("15m");
      expect(stepRun(localSteps, "Observe the existing local pilot")).toContain("cache pilot");
      expect(stepRun(localSteps, "Project only bounded digest and count evidence")).toContain(
        "bun --no-env-file run beep ci cache-local-summary"
      );
      expect(stepByName(localSteps, "Retain only the public summary for one day").with).toMatchObject({
        "retention-days": 1,
        path: "${{ steps.summary.outputs.path }}",
      });
      const local = yield* encodeJobsFixture(yamlAt(heavy, ["jobs", "local-pilot-observe"]));
      for (const forbidden of [
        "secrets.",
        "producer-install",
        "producer-run",
        "producer-publish",
        "BEEP_CACHE_PRODUCER_STORE",
      ])
        expect(local).not.toContain(forbidden);
      for (const job of ["verify", "producer-inspect", "producer-prepare", "producer-execute"])
        expect(yamlAt(heavy, ["jobs", job, "if"])).toContain("!inputs.local_pilot_observation");
    })
  );
});
const OperationalPatternsJson = S.fromJsonString(CiOperationalPatterns);
