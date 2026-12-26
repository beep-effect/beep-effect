import { CiCommandError, decideHeavyAdmission, HeavyAdmissionEvent } from "@beep/repo-cli/commands/Ci";
import { it } from "@beep/test-runner";
import { assert } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";

// Non-test hosted lanes also wait on Test Plan so GitHub creates them no earlier than the test
// shards, and they do not depend on its result: `!cancelled()` keeps a lane running when it fails
// and the explicit Change Profile check keeps the fail-closed skip.
const afterShardsNeeds = ["change-profile", "test-plan"];
const afterShardsGuard = "${{ !cancelled() && needs.change-profile.result == 'success' }}";
const afterShardsDocsGuard =
  "${{ !cancelled() && needs.change-profile.result == 'success' && needs.change-profile.outputs.docs_only != 'true' }}";
// Lanes with a `lanes.<id>` row in the change-profile pattern data also skip, before runner
// allocation, when the profile reports them irrelevant. `!= 'false'` keeps a pinned binary that
// predates the output (empty) running the lane.
const afterShardsRelevanceGuard = (lane: string) =>
  `\${{ !cancelled() && needs.change-profile.result == 'success' && needs.change-profile.outputs.docs_only != 'true' && needs.change-profile.outputs.${lane}_relevant != 'false' }}`;
const sameRepository = "github.event.pull_request.head.repo.full_name == github.repository";
const heavyLaneGuard = (lane: string, afterRequiredLanes = false) =>
  `\${{ ${afterRequiredLanes ? "!cancelled() && " : ""}inputs.admitted && !contains(format(',{0},', inputs.lane_skips), ',${lane},') && (github.event_name != 'pull_request' || ${sameRepository}) }}`;
const DOCGEN_SHARD_JOBS = ["docgen-1", "docgen-2", "docgen-3"];
const docgenAggregateGuard = `${Str.slice(0, -" }}".length)(heavyLaneGuard("docgen", true))} && !(${A.join(
  A.map(DOCGEN_SHARD_JOBS, (job) => `needs.${job}.result == 'success'`),
  " && "
)}) }}`;
const heavyLaneContracts = [
  {
    job: "verify",
    id: "lint-policy",
    name: "Lint Policy",
    docgen: "3",
    typos: "true",
    guard: heavyLaneGuard("lint-policy", true),
  },
  {
    job: "check",
    id: "check",
    name: "Check",
    docgen: "3",
    typos: "false",
    guard: heavyLaneGuard("check"),
  },
  ...A.map(DOCGEN_SHARD_JOBS, (job, position) => ({
    job,
    id: "docgen",
    name: `Docgen (${position + 1})`,
    docgen: "6",
    shard: `${position + 1}/${A.length(DOCGEN_SHARD_JOBS)}`,
    typos: "false",
    guard: heavyLaneGuard("docgen"),
  })),
  {
    job: "doctest",
    id: "doctest",
    name: "Doctest",
    docgen: "3",
    typos: "false",
    guard: heavyLaneGuard("doctest"),
  },
  {
    job: "build",
    id: "build",
    name: "Build",
    docgen: "3",
    typos: "false",
    guard: heavyLaneGuard("build"),
  },
];
const verificationLaneContracts = [
  {
    job: "verify",
    id: "repo-sanity",
    name: "Repo Sanity",
    // No job guard: a goals_only diff skips the lane body but still runs the
    // private home path law (see the lane gate's home_paths_only output).
    guard: afterShardsGuard,
  },
  {
    job: "codegen",
    id: "codegen",
    name: "Codegen Drift",
    guard: afterShardsRelevanceGuard("codegen"),
  },
];

const aggregateCases = A.flatMap(["success", "failure", "skipped", "cancelled", ""], (classification) =>
  A.flatMap(["true", "false", "", "invalid"], (docs) =>
    A.map(["success", "failure", "skipped", "cancelled"], (result) => ({ classification, docs, result }))
  )
);
const passingStates = ["success:true:skipped", "success:false:success"];
// The test lanes also read the run's partition plan: its job result and the planned list.
const planCases = A.flatMap(["success", "failure", "skipped", "cancelled", ""], (plan) =>
  A.map(["[]", '["int-rest"]', '["unit-a","int-rest"]', "", "null", '"unit-a"'], (planned) => ({ plan, planned }))
);
const decodeWorkflowSteps = S.decodeUnknownEffect(S.Array(S.Unknown));
const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const isWorkflowText = S.is(S.String);
const isWorkflowTextList = S.is(S.Array(S.String));
const isWorkflowRecord = S.is(S.Record(S.String, S.Unknown));
// A mapping node's entries; anything else (an absent `outputs`, a scalar) has none.
const workflowRecord = (value: unknown): Readonly<Record<string, unknown>> => (isWorkflowRecord(value) ? value : {});
const changeProfileOk = "needs.change-profile.result == 'success'";
const docsTrue = "needs.change-profile.outputs.docs_only == 'true'";
const docsFalse = "needs.change-profile.outputs.docs_only == 'false'";
const planOk = "needs.test-plan.result == 'success'";
// Test Unit's two halves (shard overflow): each succeeded, or held nothing and was skipped.
const hostedHalfOk =
  "((needs.test-plan.outputs.test_unit_hosted != '[]' && needs.test-unit-shard.result == 'success') || (needs.test-plan.outputs.test_unit_hosted == '[]' && needs.test-unit-shard.result == 'skipped'))";
const overflowHalfOk =
  "((needs.test-plan.outputs.test_unit_overflow != '[]' && needs.test-unit-overflow.result == 'success') || (needs.test-plan.outputs.test_unit_overflow == '[]' && needs.test-unit-overflow.result == 'skipped'))";
const aggregateGuards: Readonly<Record<string, string>> = {
  lint: `\${{ !cancelled() && !(${changeProfileOk} && ((${docsTrue} && needs.lint-shard.result == 'skipped') || (${docsFalse} && needs.lint-shard.result == 'success'))) }}`,
  "property-laws": `\${{ !cancelled() && !(${changeProfileOk} && ((${docsTrue} && needs.property-laws-shard.result == 'skipped') || (${docsFalse} && needs.property-laws-shard.result == 'success'))) }}`,
  "test-unit": `\${{ !cancelled() && !(${changeProfileOk} && ${planOk} && ((${docsTrue} && needs.test-plan.outputs.test_unit == '[]' && needs.test-unit-shard.result == 'skipped' && needs.test-unit-overflow.result == 'skipped') || (${docsFalse} && needs.test-plan.outputs.test_unit != '[]' && ${hostedHalfOk} && ${overflowHalfOk}))) }}`,
  "test-integration": `\${{ !cancelled() && !(${changeProfileOk} && ${planOk} && ((${docsTrue} && needs.test-plan.outputs.test_integration == '[]' && needs.test-integration-shard.result == 'skipped') || (${docsFalse} && contains(needs.test-plan.outputs.test_integration, '"int-rest"') && needs.test-integration-shard.result == 'success'))) }}`,
};
const heavyCallerGuard = `\${{ !cancelled() && ${changeProfileOk} && (github.event_name != 'pull_request' || (github.event.pull_request.draft == false && ${sameRepository})) }}`;

const readCheckWorkflow = Effect.map(
  Effect.tryPromise({
    try: () => Bun.file(new URL("../../../../../.github/workflows/check.yml", import.meta.url)).text(),
    catch: CiCommandError.new("Unable to read the checked-in workflow for the admission regression."),
  }),
  parseWorkflowYaml
);

const aggregateScript = (workflow: unknown, job: string): string => {
  const script = yamlAt(workflow, ["jobs", job, "steps", 0, "run"]);
  assertTrue(isWorkflowText(script));
  return script;
};

type AggregateState = {
  readonly classification: string;
  readonly docs: string;
  readonly plan: string;
  readonly planned: string;
  readonly result: string;
  // Test Unit's overflow half (shard overflow, 2026-11-13). Absent, the overflow step routed nothing:
  // the hosted half is the whole plan and the overflow job was skipped.
  readonly hosted?: string;
  readonly overflow?: string;
  readonly overflowResult?: string;
};
const hostedOf = (state: AggregateState): string => state.hosted ?? state.planned;
const overflowOf = (state: AggregateState): string => state.overflow ?? "[]";
const overflowResultOf = (state: AggregateState): string => state.overflowResult ?? "skipped";

// One bash process judges a batch of entries, each printing its exit status on one line, so the exhaustive
// suites below spawn once per batch instead of once per state and stay fast on a busy host.
const bashBatch = (entries: ReadonlyArray<string>): ReadonlyArray<boolean> => {
  const ran = Bun.spawnSync(["bash"], {
    stdin: new TextEncoder().encode(`${A.join(entries, "\n")}\n`),
    stdout: "pipe",
    stderr: "pipe",
  });
  const statuses = A.filter(Str.split(ran.stdout.toString(), "\n"), Str.isNonEmpty);
  assert.strictEqual(A.length(statuses), A.length(entries), "one status per batch entry");
  return A.map(statuses, (status) => status === "0");
};

// One aggregate's real script with every `needs` expression rendered, run in a subshell with the plan in its
// environment; the subshell keeps the script's `set -e` in force and prints its exit status.
const aggregateScriptEntry = (script: string, shard: string, state: AggregateState): string =>
  `( export PLANNED_PARTITIONS='${state.planned}' HOSTED_PARTITIONS='${hostedOf(state)}' OVERFLOW_PARTITIONS='${overflowOf(state)}'\n${pipe(
    script,
    Str.replaceAll("${{ needs.change-profile.result }}", state.classification),
    Str.replaceAll("${{ needs.test-plan.result }}", state.plan),
    Str.replaceAll("${{ needs.change-profile.outputs.docs_only }}", state.docs),
    Str.replaceAll(`\${{ needs.${shard}.result }}`, state.result),
    Str.replaceAll("${{ needs.test-unit-overflow.result }}", overflowResultOf(state))
  )}\n) > /dev/null 2>&1; echo $?`;

const aggregatePasses = (script: string, shard: string, state: AggregateState): boolean =>
  O.getOrThrow(A.head(bashBatch([aggregateScriptEntry(script, shard, state)])));

type PlannedLane = {
  readonly emptyPlanSkips: boolean;
  readonly isSome: (planned: string) => boolean;
  readonly job: string;
  readonly needs: ReadonlyArray<string>;
  readonly output: string;
  // The Test Plan output the hosted shard matrix reads.
  readonly shardOutput: string;
  readonly shard: string;
  // The lane's own extra dimension over the shared states: the overflow half for Test Unit.
  readonly expand: (state: AggregateState) => ReadonlyArray<AggregateState>;
};

// Test Unit's overflow dimension: every exact split of each plan (all hosted, part routed, all routed)
// against every result of the overflow caller. A successful Test Plan publishes only an exact split (its
// settle step is executed below), so no other split exists beside one.
const routedSplits: Readonly<Record<string, ReadonlyArray<readonly [hosted: string, overflow: string]>>> = {
  '["int-rest"]': [["[]", '["int-rest"]']],
  '["unit-a","int-rest"]': [
    ['["int-rest"]', '["unit-a"]'],
    ["[]", '["unit-a","int-rest"]'],
  ],
};
const jobResults = ["success", "failure", "skipped", "cancelled"];
const overflowStates = (state: AggregateState): ReadonlyArray<AggregateState> =>
  A.flatMap(
    A.prepend(O.getOrElse(R.get(routedSplits, state.planned), A.empty), [state.planned, "[]"]),
    ([hosted, overflow]) => A.map(jobResults, (overflowResult) => ({ ...state, hosted, overflow, overflowResult }))
  );

// A planned lane passes in exactly these states: a documentation-only diff whose shards were
// skipped, a plan that allocated shards which all passed, and (Test Unit only) a plan that
// selected no partition. Test Integration always plans its catch-all, so an empty plan fails.
const plannedLanes: ReadonlyArray<PlannedLane> = [
  {
    job: "test-unit",
    shard: "test-unit-shard",
    output: "test_unit",
    shardOutput: "test_unit_hosted",
    needs: ["change-profile", "test-plan", "test-unit-shard", "test-unit-overflow"],
    emptyPlanSkips: true,
    isSome: (planned) => planned !== "[]",
    expand: overflowStates,
  },
  {
    job: "test-integration",
    shard: "test-integration-shard",
    output: "test_integration",
    shardOutput: "test_integration",
    needs: ["change-profile", "test-plan", "test-integration-shard"],
    emptyPlanSkips: false,
    isSome: Str.includes('"int-rest"'),
    expand: A.of,
  },
];

const plannedLaneShouldPass = (lane: PlannedLane, state: AggregateState): boolean => {
  const healthy = state.classification === "success" && state.plan === "success" && Str.startsWith("[")(state.planned);
  const stated = A.contains(
    [
      "true:skipped",
      ...(lane.isSome(state.planned) ? ["false:success"] : []),
      ...(lane.emptyPlanSkips && state.planned === "[]" ? ["false:skipped"] : []),
    ],
    `${state.docs}:${state.result}`
  );
  return healthy && stated;
};

// What one aggregate does in one state: skipped at job level by its condition (a passing required
// check), or started, when its script passes or fails.
type AggregateOutcome = "skipped" | "passed" | "failed";
const aggregateOutcomes = (
  workflow: unknown,
  job: string,
  shard: string,
  output: string,
  states: ReadonlyArray<AggregateState>
): ReadonlyArray<AggregateOutcome> => {
  const guard = yamlAt(workflow, ["jobs", job, "if"]);
  assertTrue(isWorkflowText(guard));
  const script = aggregateScript(workflow, job);
  const starts = bashBatch(
    A.map(states, (state) =>
      conditionEntry(
        renderCondition(guard, {
          "needs.change-profile.result": state.classification,
          "needs.change-profile.outputs.docs_only": state.docs,
          "needs.test-plan.result": state.plan,
          [`needs.test-plan.outputs.${output}`]: state.planned,
          [`needs.${shard}.result`]: state.result,
          "needs.test-plan.outputs.test_unit_hosted": hostedOf(state),
          "needs.test-plan.outputs.test_unit_overflow": overflowOf(state),
          "needs.test-unit-overflow.result": overflowResultOf(state),
        })
      )
    )
  );
  const passes = bashBatch(A.map(states, (state) => aggregateScriptEntry(script, shard, state)));
  return A.zipWith(
    starts,
    passes,
    (started, passed): AggregateOutcome => (started ? (passed ? "passed" : "failed") : "skipped")
  );
};

// One half of a split passed: it held partitions and succeeded, or held none and was skipped.
const halfPassed = (partitions: string, result: string): boolean =>
  partitions === "[]" ? result === "skipped" : result === "success";
// A code diff's shards all passed: each half passed and at least one of them ran. A lane without an
// overflow half reads as its whole plan hosted and an overflow half that held nothing.
const codeShardsPassed = (planned: boolean, state: AggregateState): boolean =>
  planned
    ? halfPassed(hostedOf(state), state.result) &&
      halfPassed(overflowOf(state), overflowResultOf(state)) &&
      (state.result === "success" || overflowResultOf(state) === "success")
    : state.result === "success";
const docsShardsSkipped = (state: AggregateState): boolean =>
  state.result === "skipped" && overflowResultOf(state) === "skipped";

// The fail-closed property: an aggregate is skipped only beside shards that all succeeded on a code diff
// (for Test Unit, both the hosted and the overflow half), or that were all skipped on a documentation
// diff; never beside a failed, cancelled or otherwise skipped shard of either half, an unsuccessful
// Change Profile, or (planned lanes) an unsuccessful Test Plan.
const skipIsSound = (planned: boolean, state: AggregateState): boolean =>
  state.classification === "success" &&
  (!planned || state.plan === "success") &&
  ((state.docs === "true" && docsShardsSkipped(state)) || (state.docs === "false" && codeShardsPassed(planned, state)));

it.effect(
  "skips the unplanned aggregates only on a verdict already passed, across classification and shard outcomes",
  Effect.fnUntraced(function* () {
    const workflow = yield* readCheckWorkflow;
    for (const { job, shard } of [
      { job: "lint", shard: "lint-shard" },
      { job: "property-laws", shard: "property-laws-shard" },
    ]) {
      assert.strictEqual(yamlAt(workflow, ["jobs", job, "if"]), aggregateGuards[job]);
      const states = A.map(aggregateCases, (state) => ({ ...state, plan: "", planned: "" }));
      const outcomes = aggregateOutcomes(workflow, job, shard, "unused", states);
      A.forEach(A.zip(states, outcomes), ([state, outcome]) => {
        const label = `${job}: ${state.classification}/${state.docs}/${state.result} -> ${outcome}`;
        // The verdict is the script's, whether or not the job ran.
        assert.strictEqual(
          outcome !== "failed",
          A.contains(passingStates, `${state.classification}:${state.docs}:${state.result}`),
          label
        );
        // Every passing state takes no runner, and no failing one is skipped.
        assert.strictEqual(outcome === "skipped", skipIsSound(false, state), label);
      });
      assert.deepEqual(yamlAt(workflow, ["jobs", job, "needs"]), ["change-profile", shard]);
    }
    for (const job of ["lint-shard", "fallow-advisory"]) {
      assert.deepEqual(yamlAt(workflow, ["jobs", job, "needs"]), afterShardsNeeds);
      assert.strictEqual(yamlAt(workflow, ["jobs", job, "if"]), afterShardsDocsGuard);
    }
    // Property Laws is a test lane: its slices wait on what the test shards wait on and keep the same
    // fail-closed condition.
    assert.deepEqual(yamlAt(workflow, ["jobs", "property-laws-shard", "needs"]), ["change-profile", "test-plan"]);
    assert.strictEqual(yamlAt(workflow, ["jobs", "property-laws-shard", "if"]), afterShardsDocsGuard);
    // Security and SAST start once Change Profile reports; a docs_only diff or an
    // irrelevant change skips them, and a failed profile (empty outputs) runs them.
    for (const lane of ["security", "sast"]) {
      assert.deepEqual(yamlAt(workflow, ["jobs", lane, "needs"]), ["change-profile"]);
      assert.strictEqual(
        yamlAt(workflow, ["jobs", lane, "if"]),
        `\${{ !cancelled() && needs.change-profile.outputs.docs_only != 'true' && needs.change-profile.outputs.${lane}_relevant != 'false' }}`
      );
    }
    // Secret scanning and commitlint read every change, prose included.
    assert.isUndefined(yamlAt(workflow, ["jobs", "secrets", "if"]));
    assert.isUndefined(yamlAt(workflow, ["jobs", "commitlint", "if"]));
  })
);

// Test Plan publishes only a JSON array its publish step validated (jq, compact output), so a malformed
// plan exists only beside an unsuccessful Test Plan; the cases pair them that way.
const validPlans = ["[]", '["int-rest"]', '["unit-a","int-rest"]'];
const plannedStates = (classifications: ReadonlyArray<string>, docsValues: ReadonlyArray<string>) =>
  A.flatMap(classifications, (classification) =>
    A.flatMap(docsValues, (docs) =>
      A.flatMap(["success", "failure", "skipped", "cancelled"], (result) =>
        A.flatMap(planCases, ({ plan, planned }) =>
          plan === "success" && !A.contains(validPlans, planned)
            ? []
            : [{ classification, docs, result, plan, planned }]
        )
      )
    )
  );

// Test Unit multiplies the shared states by the overflow half's splits and results. Every Change Profile result but
// `success` reads the same to a condition and a script, as does every docs value but `true` and `false`,
// so one of each stands for the rest.
const plannedLaneStates = (lane: PlannedLane): ReadonlyArray<AggregateState> =>
  A.flatMap(plannedStates(["success", "failure", ""], ["true", "false", "invalid"]), (state) => lane.expand(state));

// A documentation diff: nothing was planned and every shard was skipped.
const isDocumentationPass = (state: AggregateState): boolean =>
  state.classification === "success" &&
  state.docs === "true" &&
  state.plan === "success" &&
  state.planned === "[]" &&
  docsShardsSkipped(state);

// The hosted shards' result as the Test Unit script reads it with the overflow half folded in: an empty
// overflow half must be skipped, a routed one must succeed, and an empty hosted half beside a routed one
// was never allocated. A lane without an overflow half reads its shard result unchanged.
const foldedShardResult = (state: AggregateState): string => {
  if (overflowOf(state) === "[]") {
    return overflowResultOf(state) === "skipped" ? state.result : "failure";
  }
  if (overflowResultOf(state) !== "success") {
    return "failure";
  }
  return hostedOf(state) === "[]" && state.result === "skipped" ? "success" : state.result;
};

const plannedVerdict = (lane: PlannedLane, state: AggregateState): boolean =>
  isDocumentationPass(state) || plannedLaneShouldPass(lane, { ...state, result: foldedShardResult(state) });

// One state's outcome against its expected verdict, and a skip only where it is sound.
const assertPlannedOutcome = (lane: PlannedLane, state: AggregateState, outcome: AggregateOutcome): void => {
  const label = `${lane.job}: ${state.classification}/${state.docs}/${state.result}/${state.plan}/${state.planned}/${hostedOf(state)}+${overflowOf(state)}:${overflowResultOf(state)} -> ${outcome}`;
  assert.strictEqual(outcome !== "failed", plannedVerdict(lane, state), label);
  assert.isTrue(outcome !== "skipped" || skipIsSound(true, state), label);
};

// Skip on success: a code diff whose planned shards all passed takes no aggregate runner.
const greenCodeState: AggregateState = {
  classification: "success",
  docs: "false",
  plan: "success",
  planned: '["unit-a","int-rest"]',
  result: "success",
};
// Skip on success across both Test Unit halves: part of the plan routed with both halves green, and every
// partition routed with the empty hosted half skipped.
const greenRoutedStates: ReadonlyArray<AggregateState> = [
  { ...greenCodeState, hosted: '["int-rest"]', overflow: '["unit-a"]', overflowResult: "success" },
  { ...greenCodeState, hosted: "[]", overflow: greenCodeState.planned, result: "skipped", overflowResult: "success" },
];
const greenStates = (lane: PlannedLane): ReadonlyArray<AggregateState> =>
  lane.job === "test-unit" ? [greenCodeState, ...greenRoutedStates] : [greenCodeState];

it.effect(
  "skips the planned aggregates only on a verdict already passed, across classification, plan and shard outcomes",
  Effect.fnUntraced(function* () {
    const workflow = yield* readCheckWorkflow;
    for (const lane of plannedLanes) {
      assert.strictEqual(yamlAt(workflow, ["jobs", lane.job, "if"]), aggregateGuards[lane.job]);
      const greens = greenStates(lane);
      const states = A.appendAll(plannedLaneStates(lane), greens);
      const outcomes = aggregateOutcomes(workflow, lane.job, lane.shard, lane.output, states);
      A.forEach(A.zip(states, outcomes), ([state, outcome]) => assertPlannedOutcome(lane, state, outcome));
      assert.deepEqual(
        A.takeRight(outcomes, A.length(greens)),
        A.map(greens, () => "skipped"),
        `${lane.job} on green shards`
      );
      assert.deepEqual(yamlAt(workflow, ["jobs", lane.job, "needs"]), lane.needs);
      assert.strictEqual(
        yamlAt(workflow, ["jobs", lane.job, "steps", 0, "env", "PLANNED_PARTITIONS"]),
        `\${{ needs.test-plan.outputs.${lane.output} }}`
      );
      assert.deepEqual(yamlAt(workflow, ["jobs", lane.shard, "needs"]), ["change-profile", "test-plan"]);
      assert.strictEqual(
        yamlAt(workflow, ["jobs", lane.shard, "if"]),
        `needs.change-profile.outputs.docs_only != 'true' && needs.test-plan.outputs.${lane.shardOutput} != '[]'`
      );
    }
  })
);

it.effect(
  "executes the Test Unit aggregate across the hosted and overflow halves of the plan",
  Effect.fnUntraced(function* () {
    const workflow = yield* readCheckWorkflow;
    const script = aggregateScript(workflow, "test-unit");
    const base = { classification: "success", docs: "false", plan: "success" };
    const passes = (state: Omit<AggregateState, keyof typeof base>) =>
      aggregatePasses(script, "test-unit-shard", { ...base, ...state });
    const plan = '["repo-cli-1","unit-a"]';
    const split = { planned: plan, hosted: '["unit-a"]', overflow: '["repo-cli-1"]' };
    assert.isTrue(passes({ ...split, result: "success", overflowResult: "success" }), "both halves passed");
    assert.isTrue(
      passes({ planned: plan, hosted: "[]", overflow: plan, result: "skipped", overflowResult: "success" }),
      "every partition routed"
    );
    for (const overflowResult of ["failure", "cancelled", "skipped", ""]) {
      assert.isFalse(passes({ ...split, result: "success", overflowResult }), `overflow ${overflowResult}`);
    }
    for (const result of ["failure", "cancelled", "skipped", ""]) {
      assert.isFalse(passes({ ...split, result, overflowResult: "success" }), `hosted ${result}`);
    }
    // An empty half that reports anything but a skip, and halves that lose or repeat a partition.
    assert.isFalse(
      passes({ planned: plan, hosted: plan, overflow: "[]", result: "success", overflowResult: "success" })
    );
    assert.isFalse(
      passes({ planned: plan, hosted: '["unit-a"]', overflow: "[]", result: "success", overflowResult: "skipped" })
    );
    assert.isFalse(
      passes({ planned: plan, hosted: plan, overflow: '["unit-a"]', result: "success", overflowResult: "success" })
    );
    assert.isFalse(
      passes({
        planned: plan,
        hosted: '["unit-a"]',
        overflow: '["unit-b"]',
        result: "success",
        overflowResult: "success",
      })
    );
    assert.isFalse(passes({ ...split, hosted: "null", result: "success", overflowResult: "success" }));

    // The overflow caller: the routed half only, never for a fork, proving the whole plan.
    assert.deepEqual(yamlAt(workflow, ["jobs", "test-unit-overflow", "needs"]), ["change-profile", "test-plan"]);
    assert.strictEqual(
      yamlAt(workflow, ["jobs", "test-unit-overflow", "if"]),
      `needs.change-profile.outputs.docs_only != 'true' && needs.test-plan.outputs.test_unit_overflow != '[]' && (github.event_name == 'push' || ${sameRepository})`
    );
    assert.strictEqual(
      yamlAt(workflow, ["jobs", "test-unit-overflow", "strategy", "matrix", "partition"]),
      "${{ fromJSON(needs.test-plan.outputs.test_unit_overflow) }}"
    );
    assert.strictEqual(
      yamlAt(workflow, ["jobs", "test-unit-overflow", "with", "planned_partitions"]),
      "${{ needs.test-plan.outputs.test_unit }}"
    );
    // The halves are published by the settle step alone, which is executed below.
    assert.strictEqual(
      yamlAt(workflow, ["jobs", "test-plan", "outputs", "test_unit_hosted"]),
      "${{ steps.split.outputs.test_unit_hosted }}"
    );
    assert.strictEqual(
      yamlAt(workflow, ["jobs", "test-plan", "outputs", "test_unit_overflow"]),
      "${{ steps.split.outputs.test_unit_overflow }}"
    );
  })
);

// Test Plan's settle step: the routed split is published only when it holds the plan exactly once; anything
// else publishes every partition hosted. A successful Test Plan therefore never carries a split that drops,
// repeats or invents a partition, which the Test Unit aggregate's skip on success relies on.
const settleCases: ReadonlyArray<
  readonly [label: string, plan: string, hosted: string, overflow: string, expected: readonly [string, string]]
> = [
  ["overflow off", '["unit-a","repo-cli-1"]', "", "", ['["unit-a","repo-cli-1"]', "[]"]],
  ["nothing routed", '["unit-a","repo-cli-1"]', '["unit-a","repo-cli-1"]', "[]", ['["unit-a","repo-cli-1"]', "[]"]],
  ["part routed", '["unit-a","repo-cli-1"]', '["unit-a"]', '["repo-cli-1"]', ['["unit-a"]', '["repo-cli-1"]']],
  ["all routed", '["unit-a","repo-cli-1"]', "[]", '["unit-a","repo-cli-1"]', ["[]", '["unit-a","repo-cli-1"]']],
  ["half written", '["unit-a","repo-cli-1"]', '["unit-a"]', "", ['["unit-a","repo-cli-1"]', "[]"]],
  ["a partition dropped", '["unit-a","repo-cli-1"]', '["unit-a"]', "[]", ['["unit-a","repo-cli-1"]', "[]"]],
  [
    "a partition repeated",
    '["unit-a","repo-cli-1"]',
    '["unit-a"]',
    '["unit-a","repo-cli-1"]',
    ['["unit-a","repo-cli-1"]', "[]"],
  ],
  ["a partition invented", '["unit-a","repo-cli-1"]', '["unit-a"]', '["unit-b"]', ['["unit-a","repo-cli-1"]', "[]"]],
  ["malformed", '["unit-a","repo-cli-1"]', "unit-a", '["repo-cli-1"]', ['["unit-a","repo-cli-1"]', "[]"]],
  ["not arrays", '["unit-a","repo-cli-1"]', '{"a":1}', '"repo-cli-1"', ['["unit-a","repo-cli-1"]', "[]"]],
  ["empty plan", "[]", "", "", ["[]", "[]"]],
];

it.effect(
  "settles the Test Unit split to an exact partition of the plan or to every partition hosted",
  Effect.fnUntraced(function* () {
    const workflow = yield* readCheckWorkflow;
    const steps = yield* decodeWorkflowSteps(yamlAt(workflow, ["jobs", "test-plan", "steps"]));
    const settle = O.getOrThrow(A.findFirst(steps, (step) => yamlAt(step, ["id"]) === "split"));
    assert.deepEqual(yamlAt(settle, ["env"]), {
      PLANNED_TEST_UNIT: "${{ steps.plan.outputs.test_unit }}",
      ROUTED_HOSTED: "${{ steps.overflow.outputs.test_unit_hosted }}",
      ROUTED_OVERFLOW: "${{ steps.overflow.outputs.test_unit_overflow }}",
    });
    // It runs after the routing step, and nothing lets it fail without failing Test Plan.
    assert.isUndefined(yamlAt(settle, ["if"]));
    assert.isUndefined(yamlAt(settle, ["continue-on-error"]));
    const position = (id: string) => O.getOrThrow(A.findFirstIndex(steps, (step) => yamlAt(step, ["id"]) === id));
    assert.isBelow(position("overflow"), position("split"));
    const script = yamlAt(settle, ["run"]);
    assertTrue(isWorkflowText(script));
    const outputs = bashBatch(
      A.map(
        settleCases,
        ([, plan, hosted, overflow, [settledHosted, settledOverflow]]) =>
          `( out="$(mktemp)"; trap 'rm -f "$out"' EXIT; export GITHUB_OUTPUT="$out" PLANNED_TEST_UNIT='${plan}' ROUTED_HOSTED='${hosted}' ROUTED_OVERFLOW='${overflow}'\n${script}\n[[ "$(cat "$out")" == "$(printf 'test_unit_hosted=%s\\ntest_unit_overflow=%s' '${settledHosted}' '${settledOverflow}')" ]] ) > /dev/null 2>&1; echo $?`
      )
    );
    A.forEach(A.zip(settleCases, outputs), ([[label], settled]) => assert.isTrue(settled, label));
  })
);

// Runner-request simulation. Each check.yml job's real `if` is rendered with its `needs` and `github`
// contexts and judged by bash, the way the aggregate scripts above are. A job with no status function
// in its `if` is skipped when a needed job did not succeed (GitHub's implicit `success()`), and a
// skipped job publishes no outputs. A job that starts is taken to succeed unless the scenario forces
// its result.
type JobResult = "success" | "failure" | "skipped";
type RunnerScenario = {
  readonly forced: Readonly<Record<string, JobResult>>;
  readonly github: Readonly<Record<string, string>>;
  readonly outputs: Readonly<Record<string, string>>;
};

const jobNeeds = (job: unknown): ReadonlyArray<string> => {
  const needs = yamlAt(job, ["needs"]);
  return isWorkflowTextList(needs) ? needs : isWorkflowText(needs) ? [needs] : [];
};

// A job condition rendered for bash: every context name replaced by its quoted value.
const renderCondition = (expression: string, context: Readonly<Record<string, string>>): string => {
  const rendered = pipe(
    R.toEntries(context),
    A.sortBy(([left], [right]) => (left.length === right.length ? 0 : left.length > right.length ? -1 : 1)),
    A.reduce(
      pipe(
        expression,
        Str.replaceAll("${{", ""),
        Str.replaceAll("}}", ""),
        Str.replaceAll("!cancelled()", "'ok' == 'ok'"),
        Str.replaceAll("always()", "'ok' == 'ok'"),
        // GitHub's `contains(text, 'item')` on a string is a substring test: a bash glob match.
        Str.replaceAll(/contains\(([a-z0-9_.-]+), ('[^']*')\)/gu, "$1 == *$2*"),
        Str.replaceAll("!(", "! ("),
        Str.trim
      ),
      (text, [name, value]) => Str.replaceAll(name, `'${value}'`)(text)
    )
  );
  // Every context the expression reads must be one the simulation supplies.
  for (const unresolved of ["needs.", "github.", "inputs.", "()"]) {
    assert.isFalse(Str.includes(unresolved)(rendered), `unresolved ${unresolved} in: ${rendered}`);
  }
  return rendered;
};

const conditionEntry = (rendered: string): string => `[[ ${rendered} ]]; echo $?`;

const expressionHolds = (expression: string, context: Readonly<Record<string, string>>): boolean =>
  O.getOrThrow(A.head(bashBatch([conditionEntry(renderCondition(expression, context))])));

const simulateJobs = (workflow: unknown, scenario: RunnerScenario): Readonly<Record<string, JobResult>> => {
  const jobs = workflowRecord(yamlAt(workflow, ["jobs"]));
  const resultOf = (id: string): JobResult => {
    const forced = R.get(scenario.forced, id);
    if (O.isSome(forced)) {
      return forced.value;
    }
    const job = R.get(jobs, id).pipe(O.getOrThrow);
    const needs = jobNeeds(job);
    const needed = A.map(needs, (need) => ({ need, result: resultOf(need) }));
    const guard = yamlAt(job, ["if"]);
    if (!isWorkflowText(guard)) {
      return A.every(needed, ({ result }) => result === "success") ? "success" : "skipped";
    }
    const runsAfterRed = Str.includes("cancelled()")(guard) || Str.includes("always()")(guard);
    if (!runsAfterRed && A.some(needed, ({ result }) => result !== "success")) {
      return "skipped";
    }
    const context = R.fromEntries([
      ...R.toEntries(scenario.github),
      ...A.flatMap(needed, ({ need, result }) => [
        [`needs.${need}.result`, result] as const,
        ...A.map(
          R.keys(workflowRecord(yamlAt(jobs, [need, "outputs"]))),
          (output) =>
            [
              `needs.${need}.outputs.${output}`,
              result === "success" ? O.getOrElse(R.get(scenario.outputs, `${need}.${output}`), () => "") : "",
            ] as const
        ),
      ]),
    ]);
    return expressionHolds(guard, context) ? "success" : "skipped";
  };
  return R.fromEntries(A.map(R.keys(jobs), (id) => [id, resultOf(id)] as const));
};

// The jobs that asked GitHub for a runner: they started and they declare `runs-on`.
const runnerRequests = (workflow: unknown, results: Readonly<Record<string, JobResult>>): ReadonlyArray<string> =>
  pipe(
    R.keys(results),
    A.filter((id) => R.get(results, id).pipe(O.getOrThrow) !== "skipped"),
    A.filter((id) => isWorkflowText(yamlAt(workflow, ["jobs", id, "runs-on"]))),
    A.sort(Str.Order)
  );

const thisRepository = {
  "github.event_name": "pull_request",
  "github.event.pull_request.draft": "false",
  "github.event.pull_request.head.repo.full_name": "beep-effect/beep-effect",
  "github.repository": "beep-effect/beep-effect",
};
const docsOutputs = {
  "change-profile.docs_only": "true",
  "test-plan.test_unit": "[]",
  "test-plan.test_unit_hosted": "[]",
  "test-plan.test_unit_overflow": "[]",
  "test-plan.test_integration": "[]",
};
// What a documentation diff can fail, the three jobs that classify or label every pull request, and Gate.
const docsRunnerJobs = [
  "change-profile",
  "commitlint",
  "docs-policy",
  "gate",
  "pr-size",
  "secrets",
  "test-plan",
  "verify",
];
const aggregateJobs = ["lint", "property-laws", "test-integration", "test-unit"];
const shardJobs = ["lint-shard", "property-laws-shard", "test-integration-shard", "test-unit-shard"];

it.effect(
  "requests no test, lint or heavy runner for a documentation-only pull request",
  Effect.fnUntraced(function* () {
    const workflow = yield* readCheckWorkflow;
    const results = simulateJobs(workflow, { forced: {}, github: thisRepository, outputs: docsOutputs });

    assert.deepEqual(runnerRequests(workflow, results), docsRunnerJobs);
    // The required aggregates are skipped at job level: no runner, no queue slot, and GitHub reports a
    // job-level skip as a passing required check.
    for (const job of [
      ...aggregateJobs,
      ...shardJobs,
      "test-unit-overflow",
      "coverage-regression",
      "security",
      "sast",
    ]) {
      assert.strictEqual(R.get(results, job).pipe(O.getOrThrow), "skipped", job);
    }
    // The Heavy caller still starts, with `admitted: false`, so every `Heavy / <lane>` context exists
    // and reports skipped (each lane's guard in heavy.yml begins with `inputs.admitted`, pinned below).
    assert.strictEqual(R.get(results, "heavy").pipe(O.getOrThrow), "success");
    assert.isUndefined(yamlAt(workflow, ["jobs", "heavy", "runs-on"]));
    const admitted = yamlAt(workflow, ["jobs", "heavy", "with", "admitted"]);
    assertTrue(isWorkflowText(admitted));
    assert.isFalse(expressionHolds(admitted, { "needs.change-profile.outputs.docs_only": "true" }));
    // Repo Sanity, the required documentation gate, waits on nothing that queues for a runner after
    // Change Profile: Test Plan starts with the run.
    assert.deepEqual(jobNeeds(yamlAt(workflow, ["jobs", "verify"])), ["change-profile", "test-plan"]);
    assert.deepEqual(jobNeeds(yamlAt(workflow, ["jobs", "test-plan"])), []);
  })
);

// `decideHeavyAdmission` tells the monitor loops what the condition of the `heavy` job does, so the two
// are judged on the same pull requests.
it.effect(
  "starts the Heavy caller for the pull requests the monitor loops expect it on",
  Effect.fnUntraced(function* () {
    const workflow = yield* readCheckWorkflow;
    assert.strictEqual(yamlAt(workflow, ["jobs", "heavy", "if"]), heavyCallerGuard);
    assert.strictEqual(
      yamlAt(workflow, ["jobs", "heavy", "with", "admitted"]),
      "${{ needs.change-profile.outputs.docs_only != 'true' }}"
    );
    // A pull request that leaves its draft state starts a run, which is the run that starts the lanes.
    assert.deepEqual(yamlAt(workflow, ["on", "pull_request", "types"]), [
      "opened",
      "synchronize",
      "reopened",
      "ready_for_review",
    ]);
    for (const { event, outputs, repository, started } of heavyCallerRows) {
      const results = simulateJobs(workflow, {
        forced: {},
        github: {
          ...thisRepository,
          "github.event.pull_request.draft": `${event.draft}`,
          "github.event.pull_request.head.repo.full_name": repository,
        },
        outputs,
      });
      const { verdict } = decideHeavyAdmission(event);
      assert.strictEqual(R.get(results, "heavy").pipe(O.getOrThrow), started, verdict);
      assert.strictEqual(verdict !== "hold", started === "success", verdict);
    }
    const push = { ...thisRepository, "github.event_name": "push", "github.event.pull_request.draft": "" };
    const pushed = simulateJobs(workflow, { forced: {}, github: push, outputs: codeOutputs });
    assert.strictEqual(R.get(pushed, "heavy").pipe(O.getOrThrow), "success");
  })
);

const codeOutputs = {
  "change-profile.docs_only": "false",
  "test-plan.test_unit": '["unit-a","repo-cli-1"]',
  "test-plan.test_unit_hosted": '["unit-a","repo-cli-1"]',
  "test-plan.test_unit_overflow": "[]",
  "test-plan.test_integration": '["int-rest"]',
};
// The same code diff with part of the Test Unit plan, or all of it, routed to the overflow pool.
const routedOutputs = {
  ...codeOutputs,
  "test-plan.test_unit_hosted": '["unit-a"]',
  "test-plan.test_unit_overflow": '["repo-cli-1"]',
};
const allRoutedOutputs = {
  ...codeOutputs,
  "test-plan.test_unit_hosted": "[]",
  "test-plan.test_unit_overflow": '["unit-a","repo-cli-1"]',
};

const heavyCallerRow = (
  outputs: Readonly<Record<string, string>>,
  changedPaths: ReadonlyArray<string>,
  draft: boolean,
  fork: boolean,
  started: "success" | "skipped"
) => ({
  event: HeavyAdmissionEvent.make({ draft, fork, changedPaths }),
  outputs,
  repository: fork ? "contributor/fork" : "beep-effect/beep-effect",
  started,
});
const heavyCallerRows = A.flatMap(
  [
    [codeOutputs, ["packages/a/src/index.ts"]],
    [docsOutputs, ["README.md"]],
  ] as const,
  ([outputs, changedPaths]) => [
    heavyCallerRow(outputs, changedPaths, false, false, "success"),
    heavyCallerRow(outputs, changedPaths, true, false, "skipped"),
    heavyCallerRow(outputs, changedPaths, false, true, "skipped"),
    heavyCallerRow(outputs, changedPaths, true, true, "skipped"),
  ]
);

// Which of the four aggregates a simulated code run starts: exactly `started`, every other one skipped.
const assertAggregatesStarted = (
  results: Readonly<Record<string, JobResult>>,
  started: ReadonlyArray<string>,
  label: string
): void =>
  A.forEach(aggregateJobs, (job) =>
    assert.strictEqual(
      R.get(results, job).pipe(O.getOrThrow),
      A.contains(started, job) ? "success" : "skipped",
      `${job} ${label}`
    )
  );

// A red shard, a failed plan and an unreadable profile each start the aggregates they reach,
// whose scripts (executed above) then fail; an aggregate whose own shards and checks passed still takes no
// runner. An empty or malformed docs_only output is not a documentation diff.
const startedAggregateCases: ReadonlyArray<{
  readonly forced: Readonly<Record<string, JobResult>>;
  readonly docs: string;
  readonly started: ReadonlyArray<string>;
}> = [
  { forced: { "test-unit-shard": "failure", "lint-shard": "failure" }, docs: "false", started: ["lint", "test-unit"] },
  {
    forced: { "test-integration-shard": "failure", "property-laws-shard": "failure" },
    docs: "false",
    started: ["property-laws", "test-integration"],
  },
  { forced: { "test-plan": "failure" }, docs: "false", started: ["test-integration", "test-unit"] },
  { forced: { "change-profile": "failure" }, docs: "false", started: aggregateJobs },
  { forced: {}, docs: "", started: aggregateJobs },
  { forced: {}, docs: "invalid", started: aggregateJobs },
];

it.effect(
  "starts an aggregate, fail-closed, unless its verdict already passed on documentation or on green shards",
  Effect.fnUntraced(function* () {
    const workflow = yield* readCheckWorkflow;
    const code = simulateJobs(workflow, { forced: {}, github: thisRepository, outputs: codeOutputs });
    // A green code diff requests every hosted job except Docs Policy and the four aggregates, whose
    // shards all passed (skip on success).
    const hosted = pipe(
      R.keys(code),
      A.filter((id) => isWorkflowText(yamlAt(workflow, ["jobs", id, "runs-on"]))),
      A.sort(Str.Order)
    );
    assert.deepEqual(
      runnerRequests(workflow, code),
      A.filter(hosted, (id) => id !== "docs-policy" && !A.contains(aggregateJobs, id))
    );
    assertAggregatesStarted(code, [], "on green shards");
    assert.strictEqual(R.get(code, "heavy").pipe(O.getOrThrow), "success");
    A.forEach(startedAggregateCases, ({ forced, docs, started }) =>
      assertAggregatesStarted(
        simulateJobs(workflow, {
          forced,
          github: thisRepository,
          outputs: { ...codeOutputs, "change-profile.docs_only": docs },
        }),
        started,
        `under ${R.keys(forced)} with docs_only=${docs}`
      )
    );
    // Both Test Unit halves green, or every partition routed and green, still skip the aggregate; a routed
    // half that failed, or was skipped although it held partitions, starts it.
    for (const outputs of [routedOutputs, allRoutedOutputs]) {
      assertAggregatesStarted(simulateJobs(workflow, { forced: {}, github: thisRepository, outputs }), [], "routed");
      for (const overflow of ["failure", "skipped"] as const) {
        assertAggregatesStarted(
          simulateJobs(workflow, { forced: { "test-unit-overflow": overflow }, github: thisRepository, outputs }),
          ["test-unit"],
          `with the overflow half ${overflow}`
        );
      }
    }
    // The routed half runs only from this repository: a fork's routed plan starts no overflow caller.
    const fork = { ...thisRepository, "github.event.pull_request.head.repo.full_name": "contributor/fork" };
    const forked = simulateJobs(workflow, { forced: {}, github: fork, outputs: routedOutputs });
    assert.strictEqual(R.get(forked, "test-unit-overflow").pipe(O.getOrThrow), "skipped");
    const unknown = simulateJobs(workflow, {
      forced: { "change-profile": "failure" },
      github: thisRepository,
      outputs: codeOutputs,
    });
    // A failed Change Profile leaves the Heavy caller unstarted, so the heavy contexts stay "Expected"
    // and the pull request stays blocked.
    assert.strictEqual(R.get(unknown, "heavy").pipe(O.getOrThrow), "skipped");
  })
);

const readRepositoryFile = (path: string) =>
  Effect.tryPromise({
    try: () => Bun.file(new URL(`../../../../../${path}`, import.meta.url)).text(),
    catch: CiCommandError.new(`Unable to read ${path} for the workflow path-filter contract.`),
  });
// JSON is YAML, so the manifests and the VERCEL_APPS table read through the same parser and guards.
const isWorkflowList = S.is(S.Array(S.Unknown));

it.effect(
  "creates the Vercel workflow on a pull request only for the app roots its plan deploys",
  Effect.fnUntraced(function* () {
    const source = yield* readRepositoryFile(".github/workflows/vercel-deploy.yml");
    const workflow = parseWorkflowYaml(source);
    const table = yamlAt(workflow, ["env", "VERCEL_APPS"]);
    assertTrue(isWorkflowText(table));
    const apps = parseWorkflowYaml(table);
    assertTrue(isWorkflowList(apps));
    const roots = pipe(
      A.filter(apps, (app) => yamlAt(app, ["auto"]) === true),
      A.map((app) => `${String(yamlAt(app, ["root"]))}/**`),
      A.dedupe
    );
    assert.strictEqual(roots.length, 1);
    assert.deepEqual(yamlAt(workflow, ["on", "pull_request", "paths"]), [
      ...roots,
      ".github/workflows/vercel-deploy.yml",
    ]);
    // Main pushes diff against the last production deployment, not the push: never filtered.
    assert.deepEqual(yamlAt(workflow, ["on", "push"]), { branches: ["main"] });
  })
);

it.effect.each([
  {
    file: "check.yml",
    contracts: verificationLaneContracts,
    runner: "ubuntu-24.04",
    artifactSuffix: "${{ env.BEEP_CI_LANE_ID }}",
  },
  {
    file: "heavy.yml",
    contracts: heavyLaneContracts,
    runner: "beep-fleet-heavy",
    artifactSuffix: "${{ env.BEEP_DOCGEN_SHARD != '' && github.job || env.BEEP_CI_LANE_ID }}",
  },
])(
  "keeps trusted summary artifact names stable when verification jobs split in $file",
  Effect.fnUntraced(function* ({ file, contracts, runner, artifactSuffix }) {
    const source = yield* Effect.tryPromise({
      try: () => Bun.file(new URL(`../../../../../.github/workflows/${file}`, import.meta.url)).text(),
      catch: CiCommandError.new("Unable to read the trusted artifact naming contract."),
    });
    const workflow = parseWorkflowYaml(source);
    const steps = yield* decodeWorkflowSteps(yamlAt(workflow, ["jobs", "verify", "steps"]));
    const uploads = A.filter(steps, (step) => yamlAt(step, ["name"]) === "Upload trusted Turbo summaries");
    assert.strictEqual(uploads.length, 1);
    const artifact = yamlAt(A.head(uploads).pipe(O.getOrThrow), ["with", "name"]);
    assertTrue(isWorkflowText(artifact));
    assert.strictEqual(artifact, `turbo-summary-verify-${artifactSuffix}`);
    const summaryNames = A.map(contracts, (contract) => ("shard" in contract ? contract.job : contract.id));
    assert.deepEqual(A.dedupe(summaryNames), summaryNames);
    for (const contract of contracts) {
      assert.isUndefined(yamlAt(workflow, ["jobs", contract.job, "strategy"]));
      assert.strictEqual(yamlAt(workflow, ["jobs", contract.job, "name"]), contract.name);
      assert.strictEqual(yamlAt(workflow, ["jobs", contract.job, "if"]), contract.guard);
      assert.strictEqual(yamlAt(workflow, ["jobs", contract.job, "runs-on"]), runner);
      assert.deepEqual(yamlAt(workflow, ["jobs", contract.job, "permissions"]), { contents: "read" });
      assert.deepEqual(yamlAt(workflow, ["jobs", contract.job, "steps"]), steps);
      assert.strictEqual(yamlAt(workflow, ["jobs", contract.job, "env", "BEEP_CI_LANE_ID"]), contract.id);
      assert.strictEqual(yamlAt(workflow, ["jobs", contract.job, "env", "BEEP_CI_LANE_NAME"]), contract.name);
    }
  })
);

it.effect(
  "preserves each Heavy lane's effective toolchain and cache writer parameters",
  Effect.fnUntraced(function* () {
    const source = yield* Effect.tryPromise({
      try: () => Bun.file(new URL("../../../../../.github/workflows/heavy.yml", import.meta.url)).text(),
      catch: CiCommandError.new("Unable to read the Heavy parameter contract."),
    });
    const workflow = parseWorkflowYaml(source);
    for (const contract of heavyLaneContracts) {
      assert.deepEqual(yamlAt(workflow, ["jobs", contract.job, "env"]), {
        BEEP_CI_LANE_ID: contract.id,
        BEEP_CI_LANE_NAME: contract.name,
        BEEP_CI_LANE_USES_TURBO: "true",
        BEEP_CI_LANE_INSTALL_TYPOS: contract.typos,
        BEEP_DOCGEN_CONCURRENCY: contract.docgen,
        ...("shard" in contract ? { BEEP_DOCGEN_SHARD: contract.shard } : {}),
      });
      assert.strictEqual(
        yamlAt(workflow, ["jobs", contract.job, "environment"]),
        "${{ github.event_name == 'push' && inputs.admitted && 'turbo-cache-write' || null }}"
      );
    }
  })
);

it.effect(
  "reports Heavy / Docgen from an aggregate that is skipped only when every shard succeeded or the lane is skipped",
  Effect.fnUntraced(function* () {
    const source = yield* Effect.tryPromise({
      try: () => Bun.file(new URL("../../../../../.github/workflows/heavy.yml", import.meta.url)).text(),
      catch: CiCommandError.new("Unable to read the Docgen aggregate contract."),
    });
    const workflow = parseWorkflowYaml(source);
    assert.strictEqual(yamlAt(workflow, ["jobs", "docgen", "name"]), "Docgen");
    assert.strictEqual(yamlAt(workflow, ["jobs", "docgen", "runs-on"]), "ubuntu-24.04");
    assert.deepEqual(yamlAt(workflow, ["jobs", "docgen", "needs"]), DOCGEN_SHARD_JOBS);
    assert.strictEqual(yamlAt(workflow, ["jobs", "docgen", "if"]), docgenAggregateGuard);
    const script = aggregateScript(workflow, "docgen");
    const states = A.flatMap(jobResults, (first) =>
      A.flatMap(jobResults, (second) => A.map(jobResults, (third) => [first, second, third]))
    );
    const passes = bashBatch(
      A.map(
        states,
        (results) =>
          `( ${A.reduce(A.zip(DOCGEN_SHARD_JOBS, results), script, (text, [job, result]) =>
            Str.replaceAll(`\${{ needs.${job}.result }}`, result)(text)
          )}\n) > /dev/null 2>&1; echo $?`
      )
    );
    A.forEach(A.zip(states, passes), ([results, passed]) =>
      assert.strictEqual(
        passed,
        A.every(results, (result) => result === "success"),
        A.join(results, "/")
      )
    );
  })
);

it.effect(
  "gives the caller each heavy lane's own result, with the Docgen shards judged as one lane",
  Effect.fnUntraced(function* () {
    const source = yield* Effect.tryPromise({
      try: () => Bun.file(new URL("../../../../../.github/workflows/heavy.yml", import.meta.url)).text(),
      catch: CiCommandError.new("Unable to read the heavy lane results contract."),
    });
    const workflow = parseWorkflowYaml(source);
    const job = "lane-results";
    const laneJobs = ["verify", "check", ...DOCGEN_SHARD_JOBS, "doctest", "build"];
    assert.deepEqual(yamlAt(workflow, ["jobs", job, "needs"]), laneJobs);
    assert.strictEqual(yamlAt(workflow, ["jobs", job, "if"]), "${{ !cancelled() && inputs.admitted }}");
    assert.deepEqual(yamlAt(workflow, ["jobs", job, "steps", 0, "env"]), { NEEDS: "${{ toJSON(needs) }}" });
    assert.strictEqual(
      yamlAt(workflow, ["on", "workflow_call", "outputs", "lane_results", "value"]),
      "${{ jobs.lane-results.outputs.lane_results }}"
    );
    assert.strictEqual(
      yamlAt(workflow, ["jobs", job, "outputs", "lane_results"]),
      "${{ steps.results.outputs.lane_results }}"
    );
    assert.strictEqual(yamlAt(workflow, ["jobs", job, "steps", 0, "id"]), "results");
    const script = aggregateScript(workflow, job);

    const oneLaneEach = A.flatMap(laneJobs, (lane) =>
      A.map(jobResults, (result) => A.map(laneJobs, (other) => (other === lane ? result : "success")))
    );
    const docgenShards = A.flatMap(jobResults, (first) =>
      A.flatMap(jobResults, (second) =>
        A.map(jobResults, (third) => ["success", "success", first, second, third, "success", "success"])
      )
    );
    const states = [...oneLaneEach, ...docgenShards];
    const needsOf = (results: ReadonlyArray<string>) =>
      encodeJson(R.fromEntries(A.map(A.zip(laneJobs, results), ([lane, result]) => [lane, { result, outputs: {} }])));
    const entries = A.map(
      states,
      (results) => `( export NEEDS='${needsOf(results)}' GITHUB_OUTPUT=/dev/null\n${script}\n)`
    );
    const ran = Bun.spawnSync(["bash"], {
      stdin: new TextEncoder().encode(`${A.join(entries, "\n")}\n`),
      stdout: "pipe",
      stderr: "pipe",
    });
    const reported = A.filter(Str.split(ran.stdout.toString(), "\n"), Str.isNonEmpty);
    const docgenOf = (shards: ReadonlyArray<string>): string => {
      const distinct = A.dedupe(shards);
      return A.length(distinct) === 1
        ? O.getOrThrow(A.head(distinct))
        : A.contains(distinct, "cancelled")
          ? "cancelled"
          : "failure";
    };
    assert.deepEqual(
      reported,
      A.map(states, (results) => {
        const [lintPolicy, check] = results;
        const [doctest, build] = A.drop(results, 5);
        const docgen = docgenOf(A.take(A.drop(results, 2), 3));
        return `lane_results=${encodeJson({ "lint-policy": lintPolicy, check, docgen, doctest, build })}`;
      })
    );
  })
);
