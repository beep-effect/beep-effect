import { assert } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { flow } from "effect/Function"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { CiCommandError } from "@beep/repo-cli/commands/Ci"
import { it } from "@beep/test-runner"

import recorded from "./fixtures/ci-gate-needs.json" with { type: "json" }
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts"

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow)
const isText = S.is(S.String)

const NEEDS = [
  "change-profile",
  "test-plan",
  "verify",
  "codegen",
  "lint-shard",
  "heavy",
  "laws",
  "test-unit-shard",
  "test-unit-overflow",
  "test-integration-shard",
  "commitlint",
  "sast",
  "docs-policy",
  "coverage-regression",
  "property-laws-shard",
  "fallow-advisory"
]

type Texts = Readonly<Record<string, string>>
type Case = {
  readonly recordedNeeds?: unknown
  readonly results?: Texts
  readonly profile?: Texts
  readonly plan?: Texts
  readonly lanes?: Texts | string
  readonly heavyLanesRun?: string
  readonly without?: string
}

const greenLanes = {
  "lint-policy": "skipped",
  check: "success",
  doctest: "success",
  build: "success"
}
const greenProfile = {
  docs_only: "false",
  codegen_relevant: "true",
  sast_relevant: "true"
}
const greenPlan = {
  test_unit: '["repo-cli-1","unit-a"]',
  test_unit_hosted: '["repo-cli-1","unit-a"]',
  test_unit_overflow: "[]",
  test_integration: '["int-rest"]'
}
const routed = { test_unit_hosted: '["unit-a"]', test_unit_overflow: '["repo-cli-1"]' }
const allRouted = { test_unit_hosted: "[]", test_unit_overflow: greenPlan.test_unit }
const emptyUnitPlan = { test_unit: "[]", test_unit_hosted: "[]", test_unit_overflow: "[]" }
const documentation: Case = {
  profile: { docs_only: "true" },
  plan: { ...emptyUnitPlan, test_integration: "[]" },
  lanes: "",
  results: {
    "docs-policy": "success",
    "coverage-regression": "skipped",
    "property-laws-shard": "skipped",
    "fallow-advisory": "skipped",
    laws: "skipped",
    codegen: "skipped",
    "lint-shard": "skipped",
    "test-unit-shard": "skipped",
    "test-integration-shard": "skipped",
    sast: "skipped"
  }
}

const needsOf = (state: Case) => {
  const lanes = isText(state.lanes) ? state.lanes : encodeJson({ ...greenLanes, ...state.lanes })
  const outputs: Readonly<Record<string, Texts>> = {
    "change-profile": { ...greenProfile, ...state.profile },
    "test-plan": { ...greenPlan, ...state.plan },
    heavy: { lane_results: lanes }
  }
  const results: Texts = { "docs-policy": "skipped", "test-unit-overflow": "skipped", ...state.results }
  return R.fromEntries(
    A.map(
      A.filter(NEEDS, (id) => id !== state.without),
      (id) => [id, { result: results[id] ?? "success", outputs: outputs[id] ?? {} }] as const
    )
  )
}

const GREEN: Readonly<Record<string, Case>> = {
  "a code change with every check green": {},
  "a push to main": { heavyLanesRun: "true" },
  "a documentation change": documentation,
  "a documentation change whose heavy call reports skipped": {
    ...documentation,
    results: { ...documentation.results, heavy: "skipped" }
  },
  "a change that Codegen does not read": { profile: { codegen_relevant: "false" }, results: { codegen: "skipped" } },
  "a change that SAST does not read": { profile: { sast_relevant: "false" }, results: { sast: "skipped" } },
  "a code change that selects no unit tests": { plan: emptyUnitPlan, results: { "test-unit-shard": "skipped" } },
  "both halves of a routed unit plan": { plan: routed, results: { "test-unit-overflow": "success" } },
  "a unit plan that is routed whole": {
    plan: allRouted,
    results: { "test-unit-shard": "skipped", "test-unit-overflow": "success" }
  }
}

const plainJobs: ReadonlyArray<string> = A.filter(NEEDS, (id) => id !== "docs-policy" && id !== "test-unit-overflow")
const withoutReason = A.flatMap(plainJobs, (id): ReadonlyArray<readonly [string, Case]> => [
  ...A.map(["failure", "cancelled", "skipped", ""], (result): readonly [string, Case] => [
    `${id} with the result "${result}"`,
    { results: { [id]: result } }
  ]),
  [`${id} missing`, { without: id }] as const
])
const requiredLanes = A.flatMap(R.keys(greenLanes), (lane) =>
  A.map(
    ["failure", "cancelled", lane === "lint-policy" ? "success" : "skipped", "", "unknown"],
    (result): readonly [string, Case] => [
      `the heavy lane ${lane} with the result "${result}"`,
      { lanes: { [lane]: result } }
    ]
  )
)
const RED: Readonly<Record<string, Case>> = {
  ...R.fromEntries(withoutReason),
  ...R.fromEntries(requiredLanes),
  ...R.fromEntries(
    A.map(R.keys(greenLanes), (lane): readonly [string, Case] => [
      `missing heavy lane ${lane}`,
      { lanes: encodeJson(R.remove(greenLanes, lane)) }
    ])
  ),
  ...R.fromEntries(
    A.map(["failure", "cancelled", "skipped", ""], (result): readonly [string, Case] => [
      `docs policy ${result}`,
      { ...documentation, results: { ...documentation.results, "docs-policy": result } }
    ])
  ),
  ...R.fromEntries(
    A.map(["coverage-regression", "property-laws-shard", "fallow-advisory"], (id): readonly [string, Case] => [
      `unexpected ${id} on docs`,
      { ...documentation, results: { ...documentation.results, [id]: "success" } }
    ])
  ),
  ...R.fromEntries(
    A.map(["failure", "cancelled", "success", "", "unknown"], (result): readonly [string, Case] => [
      `laws on docs with result "${result}"`,
      { ...documentation, results: { ...documentation.results, laws: result } }
    ])
  ),
  "missing laws on docs": { ...documentation, without: "laws" },
  "unknown laws result on code": { results: { laws: "unknown" } },
  "missing docs policy": { ...documentation, without: "docs-policy" },
  "unexpected docs policy on code": { results: { "docs-policy": "success" } },
  "missing routed result": { plan: routed, without: "test-unit-overflow" },
  "a draft": { heavyLanesRun: "false", results: { heavy: "skipped" }, lanes: "" },
  "a fork": { heavyLanesRun: "false", results: { heavy: "skipped" }, lanes: "" },
  "a documentation change on a draft or a fork": {
    ...documentation,
    heavyLanesRun: "false",
    results: { ...documentation.results, heavy: "skipped" }
  },
  "a code change whose heavy lanes all skip": {
    lanes: { "lint-policy": "skipped", check: "skipped", doctest: "skipped", build: "skipped" }
  },
  "a cancelled heavy call": { results: { heavy: "cancelled" }, lanes: "" },
  "heavy results that are not JSON": { lanes: "{" },
  "a documentation change with a failed heavy lane": { ...documentation, lanes: { check: "failure" } },
  "a documentation change with a cancelled heavy call": {
    ...documentation,
    results: { ...documentation.results, heavy: "cancelled" }
  },
  "a documentation change with a red Repo Sanity": {
    ...documentation,
    results: { ...documentation.results, verify: "failure" }
  },
  "a change profile without an answer": { profile: { docs_only: "" } },
  "a change profile with a strange answer": { profile: { docs_only: "yes" } },
  "a skipped Codegen without the profile's answer": {
    profile: { codegen_relevant: "" },
    results: { codegen: "skipped" }
  },
  "a failed Codegen on a change it does not read": {
    profile: { codegen_relevant: "false" },
    results: { codegen: "failure" }
  },
  "a code change with an empty integration list": {
    plan: { test_integration: "[]" },
    results: { "test-integration-shard": "skipped" }
  },
  "an integration list without int-rest": { plan: { test_integration: '["other"]' } },
  "an integration list that is only near int-rest": { plan: { test_integration: '["int-rest-2"]' } },
  "an integration list that is not a list": { plan: { test_integration: '"int-rest"' } },
  "a unit plan that is missing": { plan: { test_unit: "" } },
  "a unit plan that is null": { plan: { test_unit: "null" } },
  "a hosted half that is missing": { plan: { test_unit_hosted: "" } },
  "an overflow half that is missing": { plan: { test_unit_overflow: "" } },
  "a unit plan that loses a partition": { plan: { test_unit_hosted: '["unit-a"]' } },
  "a unit plan that runs a partition in both halves": {
    plan: { test_unit_overflow: '["unit-a"]' },
    results: { "test-unit-overflow": "success" }
  },
  "a unit plan that repeats a partition": {
    plan: { test_unit: '["unit-a","unit-a"]', test_unit_hosted: '["unit-a","unit-a"]' }
  },
  "a unit plan whose half names another partition": {
    plan: { test_unit_hosted: '["unit-a"]', test_unit_overflow: '["unit-b"]' },
    results: { "test-unit-overflow": "success" }
  },
  "an overflow half that ran without partitions": { results: { "test-unit-overflow": "success" } },
  ...R.fromEntries(
    A.map(["failure", "cancelled", "skipped", ""], (result): readonly [string, Case] => [
      `a routed half with the result "${result}"`,
      { plan: routed, results: { "test-unit-overflow": result } }
    ])
  ),
  "a hosted half that failed beside a green routed half": {
    plan: routed,
    results: { "test-unit-shard": "failure", "test-unit-overflow": "success" }
  }
}

const readGate = Effect.map(
  Effect.tryPromise({
    try: () => Bun.file(new URL("../../../../../.github/workflows/check.yml", import.meta.url)).text(),
    catch: CiCommandError.new("Unable to read the workflow of the Gate job.")
  }),
  (text) => yamlAt(parseWorkflowYaml(text), ["jobs", "gate"])
)

const verdicts = (script: string, cases: ReadonlyArray<Case>): ReadonlyArray<string> => {
  const entries = A.map(
    cases,
    (state) =>
      `( export NEEDS='${encodeJson(state.recordedNeeds ?? needsOf(state))}' HEAVY_LANES_RUN='${state.heavyLanesRun ?? "true"}'\n${script}\n) > /dev/null 2>&1; echo $?`
  )
  const ran = Bun.spawnSync(["bash"], {
    stdin: new TextEncoder().encode(`${A.join(entries, "\n")}\n`),
    stdout: "pipe",
    stderr: "pipe"
  })
  return A.map(A.filter(Str.split(ran.stdout.toString(), "\n"), Str.isNonEmpty), (status) =>
    status === "0" ? "green" : "red"
  )
}

const gateScript = Effect.map(readGate, (gate) => {
  const script = yamlAt(gate, ["steps", 0, "run"])
  assert.isTrue(isText(script))
  return `${script}`
})

it.effect(
  "always runs under its literal name, on a hosted runner, over the shard jobs and not their joins",
  Effect.fnUntraced(function* () {
    const gate = yield* readGate
    assert.strictEqual(yamlAt(gate, ["name"]), "Gate")
    assert.strictEqual(yamlAt(gate, ["if"]), "${{ always() }}")
    assert.strictEqual(yamlAt(gate, ["runs-on"]), "ubuntu-24.04")
    assert.strictEqual(yamlAt(gate, ["timeout-minutes"]), 5)
    assert.deepEqual(yamlAt(gate, ["needs"]), NEEDS)
    assert.deepEqual(yamlAt(gate, ["steps", 0, "env"]), {
      NEEDS: "${{ toJSON(needs) }}",
      HEAVY_LANES_RUN:
        "${{ github.event_name != 'pull_request' || (github.event.pull_request.draft == false && github.event.pull_request.head.repo.full_name == github.repository) }}"
    })
  })
)

it.effect(
  "is green only when each check a merge needs passed or was skipped for a stated reason",
  Effect.fnUntraced(function* () {
    const script = yield* gateScript
    const expected = [
      ...A.map(R.keys(GREEN), (name) => `green: ${name}`),
      ...A.map(R.keys(RED), (name) => `red: ${name}`)
    ]
    const names = [...R.keys(GREEN), ...R.keys(RED)]
    const found = verdicts(script, [...R.values(GREEN), ...R.values(RED)])
    assert.deepEqual(
      A.zipWith(found, names, (verdict, name) => `${verdict}: ${name}`),
      expected
    )
  }),
  30_000
)

it.effect(
  "replays 40 green and 18 failed Check runs with reconstructed plan and lane outputs",
  Effect.fnUntraced(function* () {
    const script = yield* gateScript
    const groups: Readonly<Record<string, Readonly<Record<string, unknown>>>> = recorded
    const runs = A.flatMap(R.toEntries(groups), ([expected, group]) =>
      A.flatMap(R.toEntries(group), ([ids, recordedNeeds]) =>
        A.map(Str.split(ids, ","), (id) => ({
          expected,
          id,
          recordedNeeds,
          heavyLanesRun: id === "51986045029" ? "false" : "true"
        }))
      )
    )
    assert.strictEqual(A.length(A.dedupe(A.map(runs, (run) => run.id))), 58)
    assert.strictEqual(A.length(A.filter(runs, (run) => run.expected === "green")), 40)
    assert.deepEqual(
      A.zipWith(runs, verdicts(script, runs), (run, verdict) => [run.id, verdict]),
      A.map(runs, (run) => [run.id, run.expected])
    )
  }),
  30_000
)

it.effect(
  "names every red check including heavy lanes",
  Effect.fnUntraced(function* () {
    const script = yield* gateScript
    const state: Case = {
      results: { "lint-shard": "failure", heavy: "failure", laws: "failure" },
      lanes: { check: "failure" }
    }
    const ran = Bun.spawnSync(["bash", "-c", script], {
      env: { PATH: Bun.env.PATH, NEEDS: encodeJson(needsOf(state)), HEAVY_LANES_RUN: "true" },
      stdout: "pipe",
      stderr: "pipe"
    })
    const lines = Str.split(ran.stdout.toString(), "\n")
    assert.strictEqual(ran.exitCode, 1)
    assert.deepEqual(A.filter(lines, Str.startsWith("RED")), [
      "RED   Lint: failure",
      "RED   Heavy: failure",
      "RED   Heavy / Check: failure",
      "RED   Laws: failure"
    ])
    assert.include(lines, "green Heavy / Build: success")
    assert.include(lines, "Gate: red")
  })
)

it.effect(
  "checks the live owner hold and exact queue candidate after the shard verdict",
  Effect.fnUntraced(function* () {
    const gate = yield* readGate
    assert.deepEqual(yamlAt(gate, ["permissions"]), { contents: "read", "pull-requests": "read" })
    assert.strictEqual(yamlAt(gate, ["steps", 1, "if"]), "github.event_name == 'merge_group'")
    assert.match(`${yamlAt(gate, ["steps", 1, "uses"])}`, /^actions\/github-script@[a-f0-9]{40}$/)
    const script = yield* S.decodeUnknownEffect(S.String)(yamlAt(gate, ["steps", 1, "with", "script"]))
    assert.notInclude(script, "${{")
    const result = Bun.spawnSync(
      [
        "node",
        "--input-type=module",
        "-e",
        `
      import assert from "node:assert/strict"
      const base = "a".repeat(40)
      const head = "b".repeat(40)
      const ref = "refs/heads/gh-readonly-queue/main/pr-42-" + base
      const entry = { headCommit: { oid: head }, baseCommit: { oid: base } }
      const run = async ({ group = {}, member = entry, held = false, cursor = "next", branch = "main" } = {}) => {
        const context = {
          repo: { owner: "org", repo: "repo" }, ref, sha: head,
          payload: { merge_group: { base_ref: "refs/heads/main", head_ref: ref, base_sha: base, head_sha: head, ...group } }
        }
        let calls = 0
        const github = {
          async graphql(query, variables) {
            assert.match(query, /mergeQueueEntry/)
            assert.match(query, /labels\\(first: 100, after: \\$after\\)/)
            assert.deepEqual(variables, { owner: "org", repo: "repo", number: 42, after: calls === 0 ? null : "next" })
            calls++
            assert.ok(calls <= 2)
            const labels = {
              nodes: [{ name: held && calls === 2 ? "Owner-Merge-Hold" : "other" }],
              pageInfo: { hasNextPage: calls === 1, endCursor: cursor }
            }
            return { repository: { pullRequest: { baseRefName: branch, mergeQueueEntry: member, labels } } }
          }
        }
        await (async () => { ${script} })()
        assert.equal(calls, 2)
      }
      await run()
      await assert.rejects(run({ held: true }), /merge hold/)
      await assert.rejects(run({ cursor: null }), /all owner labels/)
      await assert.rejects(run({ branch: "other" }), /membership changed/)
      for (const member of [null, { ...entry, headCommit: null }, { ...entry, baseCommit: { oid: head } }]) {
        await assert.rejects(run({ member }), /membership changed/)
      }
      for (const group of [{ head_ref: "refs/pull/42/merge" }, { head_sha: base }, { base_sha: head }, { base_ref: "refs/heads/other" }]) {
        await assert.rejects(run({ group }), /Cannot identify/)
      }
    `
      ],
      { stdout: "pipe", stderr: "pipe" }
    )
    assert.strictEqual(result.exitCode, 0, result.stderr.toString())
  })
)
