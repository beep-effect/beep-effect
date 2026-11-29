import {
  CI_LANE_PARTITIONS,
  CI_PUSH_LEG_BUDGET_SECONDS,
  CI_PUSH_LEG_SETUP_SECONDS,
  CI_PUSH_LEG_TIMEOUT_SECONDS,
  CI_PUSH_LEGS,
  CI_SHARDED_PARTITION_SOURCES,
  CiLanePartition,
  CiLanePartitionShard,
  CiMainReplayJob,
  CiMainReplayRun,
  CiMainReplayWorkload,
  CiPushLeg,
  ciMainReplayPushLegs,
  ciMainReplayScenario,
  ciPushLegId,
  ciPushLegPartitionIds,
  ciPushLegs,
  testUnitJobPartition,
} from "@beep/repo-cli/commands/Ci";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import lawPracticeIntegrationPlan from "../../../../law-practice/server/vitest.integration.shards.json" with {
  type: "json",
};
import lawPracticeUnitPlan from "../../../../law-practice/server/vitest.shards.json" with { type: "json" };
import repoCliUnitPlan from "../vitest.shards.json" with { type: "json" };
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";

const checkWorkflowText = O.getOrThrow(
  R.get(
    import.meta.glob<string>("../../../../../.github/workflows/check.yml", {
      eager: true,
      import: "default",
      query: "?raw",
    }),
    "../../../../../.github/workflows/check.yml"
  )
);
const checkWorkflow = parseWorkflowYaml(checkWorkflowText);
const isText = S.is(S.String);
const isStepList = S.is(S.Array(S.Unknown));
const isLegList = S.is(S.Array(S.Array(S.String)));

const shardFiles: Readonly<Record<string, ReadonlyArray<ReadonlyArray<string>>>> = {
  "@beep/repo-cli unit": repoCliUnitPlan.shards,
  "@beep/law-practice-server unit": lawPracticeUnitPlan.shards,
  "@beep/law-practice-server integration": lawPracticeIntegrationPlan.shards,
};

const testIdsOf = (partition: CiLanePartition): ReadonlyArray<string> => {
  const kind = partition.lane === "test-integration" ? "integration" : "unit";
  return O.match(O.fromUndefinedOr(partition.shard), {
    onNone: () =>
      A.isReadonlyArrayEmpty(partition.packages)
        ? [`${partition.id}::*`]
        : A.map(partition.packages, (packageName) => `${packageName}::*`),
    onSome: (shard) =>
      A.flatMap(partition.packages, (packageName) =>
        A.map(
          O.getOrElse(O.flatMap(R.get(shardFiles, `${packageName} ${kind}`), A.get(shard.index - 1)), A.empty<string>),
          (file) => `${packageName}::${file}`
        )
      ),
  });
};

const partitionById = (id: string): CiLanePartition =>
  O.getOrThrow(A.findFirst(CI_LANE_PARTITIONS, (partition) => partition.id === id));

const fullCensus = (lane: CiPushLeg["lane"]): ReadonlyArray<string> =>
  A.sort(
    A.flatMap(
      A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane === lane),
      testIdsOf
    ),
    Order.String
  );

const pushCensus = (legs: ReadonlyArray<CiPushLeg>, lane: CiPushLeg["lane"]): ReadonlyArray<string> =>
  pipe(
    legs,
    A.filter((leg) => leg.lane === lane),
    A.flatMap((leg) => A.flatMap(leg.partitions, (id) => testIdsOf(partitionById(id)))),
    A.sort(Order.String)
  );

const shard = (id: CiLanePartition["id"], index: number, total: number, weightSeconds: number) =>
  CiLanePartition.make({
    id,
    lane: "test-unit",
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index, total }),
    weightSeconds,
  });

describe("ciPushLegs", () => {
  it("keeps the canonical test-id census of each lane equal to the full profile", () => {
    for (const lane of ["test-unit", "test-integration"] as const) {
      const census = fullCensus(lane);
      assertTrue(A.length(census) > A.length(A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane === lane)));
      deepStrictEqual(pushCensus(CI_PUSH_LEGS, lane), census);
      strictEqual(A.length(A.dedupe(census)), A.length(census));
    }
  });

  it("projects every push leg inside the budget, and the budget inside both shard timeouts", () => {
    for (const job of ["test-unit-shard", "test-integration-shard"]) {
      strictEqual(yamlAt(checkWorkflow, ["jobs", job, "timeout-minutes"]), "${{ matrix.leg.timeoutMinutes }}");
    }
    assertTrue(CI_PUSH_LEG_BUDGET_SECONDS < CI_PUSH_LEG_TIMEOUT_SECONDS);
    for (const leg of CI_PUSH_LEGS) {
      const members = A.map(leg.partitions, partitionById);
      strictEqual(
        leg.projectedSeconds,
        CI_PUSH_LEG_SETUP_SECONDS + A.reduce(members, 0, (total, member) => total + member.weightSeconds)
      );
      assertTrue(leg.projectedSeconds <= CI_PUSH_LEG_BUDGET_SECONDS, leg.id);
    }
  });

  it("runs fewer push jobs than partitions, one package per leg, and keeps every unsharded bin its own leg", () => {
    deepStrictEqual(
      A.map(["test-unit", "test-integration"] as const, (lane) => [
        A.length(A.filter(CI_PUSH_LEGS, (leg) => leg.lane === lane)),
        A.length(A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane === lane)),
      ]),
      [
        [16, 24],
        [11, 20],
      ]
    );
    for (const leg of CI_PUSH_LEGS) {
      const members = A.map(leg.partitions, partitionById);
      strictEqual(leg.id, ciPushLegId(leg.partitions));
      strictEqual(A.length(A.dedupe(A.map(members, (member) => A.join(member.packages, " ")))), 1);
      if (A.some(members, (member) => member.shard === undefined)) {
        strictEqual(A.length(leg.partitions), 1);
        strictEqual(leg.partitions[0], leg.id);
      }
    }
    assertTrue(
      A.every(CI_SHARDED_PARTITION_SOURCES, (source) =>
        A.some(CI_PUSH_LEGS, (leg) => A.length(leg.partitions) > 1 && Str.startsWith(`${source.family}-`)(leg.id))
      )
    );
  });

  it("packs a family into the fewest legs that fit, and leaves an oversized shard alone", () => {
    const family = [shard("repo-cli-1", 1, 3, 300), shard("repo-cli-2", 2, 3, 300), shard("repo-cli-3", 3, 3, 300)];
    deepStrictEqual(
      A.map(ciPushLegs(family, 2000, 100), (leg) => [leg.id, leg.projectedSeconds]),
      [["repo-cli-1+repo-cli-2+repo-cli-3", 1000]]
    );
    deepStrictEqual(
      A.map(ciPushLegs(family, 700, 100), (leg) => leg.id),
      ["repo-cli-1+repo-cli-3", "repo-cli-2"]
    );
    deepStrictEqual(
      A.map(ciPushLegs(family, 200, 100), (leg) => [leg.id, leg.projectedSeconds]),
      [
        ["repo-cli-1", 400],
        ["repo-cli-2", 400],
        ["repo-cli-3", 400],
      ]
    );
    deepStrictEqual(
      ciPushLegs(
        A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane === "lint"),
        960,
        160
      ),
      []
    );
    deepStrictEqual(ciPushLegs(960, 160)(family), ciPushLegs(family, 960, 160));
  });

  it("round-trips leg ids", () => {
    strictEqual(ciPushLegId(["lps-int-2", "lps-int-13"]), "lps-int-2+lps-int-13");
    deepStrictEqual(ciPushLegPartitionIds("lps-int-2+lps-int-13"), ["lps-int-2", "lps-int-13"]);
    deepStrictEqual(ciPushLegPartitionIds("unit-a"), ["unit-a"]);
  });
});

describe("check.yml push legs", () => {
  const testPlanEnv = (name: string): ReadonlyArray<ReadonlyArray<string>> => {
    const text = yamlAt(checkWorkflow, ["jobs", "test-plan", "env", name]);
    assertTrue(isText(text));
    const legs = parseWorkflowYaml(text);
    assertTrue(isLegList(legs));
    return legs;
  };

  it("publishes exactly the generator's legs on a push", () => {
    deepStrictEqual(
      testPlanEnv("PUSH_TEST_UNIT_LEGS"),
      A.map(
        A.filter(CI_PUSH_LEGS, (leg) => leg.lane === "test-unit"),
        (leg) => leg.partitions
      )
    );
    deepStrictEqual(
      testPlanEnv("PUSH_TEST_INTEGRATION_LEGS"),
      A.map(
        A.filter(CI_PUSH_LEGS, (leg) => leg.lane === "test-integration"),
        (leg) => leg.partitions
      )
    );
  });

  it("groups only a push, only without Test Unit overflow, and proves the legs hold the hosted half once", () => {
    const steps = yamlAt(checkWorkflow, ["jobs", "test-plan", "steps"]);
    assertTrue(isStepList(steps));
    const legs = O.getOrThrow(A.findFirst(steps, (step) => yamlAt(step, ["id"]) === "legs"));
    const run = yamlAt(legs, ["run"]);
    assertTrue(isText(run));
    expect(run).toContain('if [[ "$GITHUB_EVENT_NAME" == "push" ]]; then');
    expect(run).toContain(`if [[ "$(jq --raw-output 'length' <<<"$OVERFLOW_TEST_UNIT")" == "0" ]]; then`);
    expect(run).toContain('unit="$PUSH_TEST_UNIT_LEGS"');
    expect(run).toContain('integration="$PUSH_TEST_INTEGRATION_LEGS"');
    expect(run).toContain(
      `'map({id: join("+"), partitions: ., timeoutMinutes: (${CI_PUSH_LEG_TIMEOUT_SECONDS / 60} * length)})'`
    );
    expect(run).toContain("([$legs[].partitions[]] | sort) == ($hosted | sort)");
    expect(yamlAt(legs, ["env", "HOSTED_TEST_UNIT"])).toBe("${{ steps.split.outputs.test_unit_hosted }}");
    expect(yamlAt(legs, ["env", "PLANNED_TEST_INTEGRATION"])).toBe("${{ steps.plan.outputs.test_integration }}");
  });

  it("runs each leg's partitions in turn and keeps a one-partition leg's coverage where its own job put it", () => {
    for (const job of ["test-unit-shard", "test-integration-shard"]) {
      expect(yamlAt(checkWorkflow, ["jobs", job, "strategy", "fail-fast"])).toBe(false);
    }
    expect(yamlAt(checkWorkflow, ["jobs", "test-unit-shard", "name"])).toBe("Test Unit (${{ matrix.leg.id }})");
    expect(yamlAt(checkWorkflow, ["jobs", "test-integration-shard", "name"])).toBe(
      "Test Integration (${{ matrix.leg.id }})"
    );
    expect(checkWorkflowText).toContain("for partition in $(jq --raw-output '.[]' <<<\"$LEG_PARTITIONS\"); do");
    expect(checkWorkflowText).toContain(
      'if [[ "$partition" != "$LEG_ID" ]]; then coverage_output="$coverage_output/$partition"; fi'
    );
    expect(checkWorkflowText).toContain("path: .beep/ci-coverage/${{ matrix.leg.id }}/");
    expect(checkWorkflowText).toContain(
      "name: unit-coverage-${{ github.run_id }}-${{ github.run_attempt }}-${{ matrix.leg.id }}"
    );
  });

  it("projects each partition's timings and sets its raw reports aside before the next partition runs", () => {
    const steps = yamlAt(checkWorkflow, ["jobs", "test-unit-shard", "steps"]);
    expect(A.isArray(steps)).toBe(true);
    const stepNames = A.isArray(steps) ? A.map(steps, (step) => yamlAt(step, ["name"])) : [];
    expect(stepNames).not.toContain("Project Unit test timings");
    expect(checkWorkflowText).toMatch(
      /run_lane ci lane test-unit --partition "\$partition".*\n\s+bun run beep ci unit-timings --partition "\$partition".*\n\s+if .*keep_partition_reports "\$partition"; fi\n\s+done/
    );
    expect(checkWorkflowText).toContain("            .beep/ci-unit-reports/${{ matrix.leg.id }}/\n");
  });
});

describe("testUnitJobPartition", () => {
  it("reads a push leg's job as its first partition", () => {
    assertSome(testUnitJobPartition("Test Unit (repo-cli-1+repo-cli-6)"), "repo-cli-1");
    assertNone(testUnitJobPartition("Test Unit (repo-cli-1+retired-9)"));
  });
});

describe("ciMainReplayPushLegs", () => {
  const job = (
    name: string,
    durationMillis: number,
    predecessor: O.Option<number>,
    pool: CiMainReplayJob["pool"] = "hosted"
  ) =>
    CiMainReplayJob.make({
      durationMillis,
      lagMillis: name === "Test Unit (repo-cli-6)" ? 1_000 : 5_000,
      name,
      pool,
      predecessor,
    });
  const run = (kind: CiMainReplayRun["kind"], jobs: ReadonlyArray<CiMainReplayJob>) =>
    CiMainReplayRun.make({
      arrivalMillis: 0,
      codeHead: true,
      docsOnly: false,
      headSha: "5e09d90a6da0000000000000000000000000000",
      inWindow: true,
      jobs,
      kind,
      measured: false,
      producer: "check.yml",
    });
  const leg = CiPushLeg.make({
    id: "repo-cli-1+repo-cli-6",
    lane: "test-unit",
    partitions: ["repo-cli-1", "repo-cli-6"],
    projectedSeconds: 944,
  });
  const testPlan = job("Test Plan", 60_000, O.none());
  const first = job("Test Unit (repo-cli-1)", 300_000, O.some(0));
  const aggregate = job("Test Unit", 10_000, O.some(2));
  const jobs = [testPlan, first, job("Test Unit (repo-cli-6)", 400_000, O.some(0)), aggregate];
  const workload = (runs: ReadonlyArray<CiMainReplayRun>) =>
    CiMainReplayWorkload.make({ days: 1, mainTemplates: 1, runs, sinceMillis: 0, untilMillis: 86_400_000 });

  it("merges a leg's shard jobs of a main run into its first member and releases their dependents from it", () => {
    const rewritten = ciMainReplayPushLegs(workload([run("main", jobs)]), [leg], 86_000);
    const merged = O.getOrThrow(A.get(rewritten.runs, 0)).jobs;
    deepStrictEqual(
      A.map(merged, (entry) => [
        entry.name,
        entry.durationMillis,
        entry.lagMillis,
        entry.pool,
        O.getOrNull(entry.predecessor),
      ]),
      [
        ["Test Plan", 60_000, 5_000, "hosted", null],
        ["Test Unit (repo-cli-1)", 614_000, 1_000, "hosted", 0],
        ["Test Unit (repo-cli-6)", 0, 1_000, "none", 0],
        ["Test Unit", 10_000, 5_000, "hosted", 1],
      ]
    );
    const floor = ciMainReplayPushLegs([leg], 1_000_000)(workload([run("main", jobs)]));
    strictEqual(O.getOrThrow(A.get(O.getOrThrow(A.get(floor.runs, 0)).jobs, 1)).durationMillis, 400_000);
  });

  it("leaves pull-request runs and legs with fewer than two executed members as they were", () => {
    const pullRequest = run("pull-request", jobs);
    const skipped = run("main", [testPlan, first, job("Test Unit (repo-cli-6)", 0, O.some(0), "none"), aggregate]);
    const rewritten = ciMainReplayPushLegs([leg], 86_000)(workload([pullRequest, skipped]));
    deepStrictEqual(rewritten.runs[0]?.jobs, pullRequest.jobs);
    deepStrictEqual(rewritten.runs[1]?.jobs, skipped.jobs);
  });

  it("offers the heavy pool exactly the heavy jobs it was offered", () => {
    const heavy = job("Heavy / Check", 900_000, O.some(0), "heavy");
    const main = run("main", [...jobs, heavy]);
    const rewritten = ciMainReplayPushLegs([leg], 86_000)(workload([main]));
    const heavyJobs = (entries: ReadonlyArray<CiMainReplayRun>) =>
      A.flatMap(entries, (entry) => A.filter(entry.jobs, (candidate) => candidate.pool === "heavy"));
    deepStrictEqual(heavyJobs(rewritten.runs), heavyJobs([main]));
    strictEqual(A.length(heavyJobs(rewritten.runs)), 1);
  });

  it("is the throughput-layout scenario with the committed legs", () => {
    const named = (id: string) => job(`Test Unit (${id})`, 300_000, O.some(0));
    const main = workload([run("main", [job("Test Plan", 60_000, O.none()), ...A.map(partitionsOfFirstLeg(), named)])]);
    deepStrictEqual(ciMainReplayScenario("throughput-layout")(main), ciMainReplayPushLegs(main, CI_PUSH_LEGS, 86_000));
  });
});

const partitionsOfFirstLeg = (): ReadonlyArray<string> =>
  O.getOrThrow(A.findFirst(CI_PUSH_LEGS, (leg) => A.length(leg.partitions) > 1)).partitions;
