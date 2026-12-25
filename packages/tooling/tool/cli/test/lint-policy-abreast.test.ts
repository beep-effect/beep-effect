import { LawsSweepShard } from "@beep/repo-cli/commands/Laws/LawsPackage.model";
import { LintPolicySweeps, QualityProfileDetectionInput, QualityTaskInvocation } from "@beep/repo-cli/commands/Quality";
import {
  detectQualityProfileForTesting,
  LintPolicyAffectedTargets,
  resolveQualityConcurrencyPlan,
  rootLintPolicyStagesForTesting,
  rootQualityStepsForTesting,
} from "@beep/repo-cli/test/Quality";
import { describe, expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { holdEnvironment } from "./support/ProcessEnvironment.ts";
import type { QualityTaskStep } from "@beep/repo-cli/test/Quality";

type StagesRequest = Parameters<typeof rootLintPolicyStagesForTesting>[1];
type Stages = ReadonlyArray<ReadonlyArray<QualityTaskStep>>;

const BASE = "origin/main";
const lintInvocation = QualityTaskInvocation.make({ task: "lint", args: [], fix: false });
const LONG_SCANS = ["lint:schema-first", "lint:opaque-roundtrips"];
const decodeWidth = S.decodeUnknownOption(S.FiniteFromString);

const planOn = (ci: boolean, cpuCount: number, memoryGiB: number) =>
  resolveQualityConcurrencyPlan(
    detectQualityProfileForTesting(
      QualityProfileDetectionInput.make({ ci, cpuCount, totalMemoryBytes: memoryGiB * 1024 * 1024 * 1024 })
    ),
    {},
    O.none()
  );
const heavyPlan = planOn(true, 8, 62);
const narrowPlan = planOn(true, 8, 32);
const workstationPlan = planOn(false, 64, 128);

const targetsOf = (laws: ReadonlyArray<string>) =>
  LintPolicyAffectedTargets.make({ jsdoc: ["packages/a"], deprecatedApis: ["packages/a"], laws });
const targets = targetsOf(["packages/a", "packages/b"]);
const packageDirs = (count: number): ReadonlyArray<string> => A.makeBy(count, (index) => `packages/p${index}`);

const hostedStages = (request: StagesRequest): Stages =>
  rootLintPolicyStagesForTesting("/repo", { hosted: true, plan: heavyPlan, ...request });

const labels = (stages: Stages) => A.map(stages, (stage) => A.map(stage, (step) => step.label));
const stepLabelled = (stages: Stages, label: string): QualityTaskStep =>
  O.getOrThrow(A.findFirst(A.flatten(stages), (step) => step.label === label));
const isTurboStep = (step: QualityTaskStep): boolean => step.args[0] === "turbo";
const turboTaskNames = (step: QualityTaskStep): ReadonlyArray<string> =>
  isTurboStep(step) ? A.takeWhile(A.drop(step.args, 2), (arg) => !Str.startsWith("--")(arg)) : [];
const turboWidth = (step: QualityTaskStep): number =>
  isTurboStep(step)
    ? A.findFirst(step.args, Str.startsWith("--concurrency=")).pipe(
        O.map(Str.slice("--concurrency=".length)),
        O.flatMap(decodeWidth),
        O.getOrThrow
      )
    : 0;
const sortedNames = (names: ReadonlyArray<string>): ReadonlyArray<string> => A.sort(A.dedupe(names), Order.String);
const isLawsStep = (step: QualityTaskStep): boolean => Str.startsWith("lint:laws")(step.label);
const checksOf = (stages: Stages): ReadonlyArray<string> =>
  sortedNames(
    A.flatMap(A.flatten(stages), (step) => {
      if (isTurboStep(step)) return turboTaskNames(step);
      return [isLawsStep(step) ? "lint:laws" : step.label];
    })
  );
const lawsArgs = (stages: Stages) =>
  A.map(A.filter(A.flatten(stages), isLawsStep), (step) => [step.label, ...A.drop(step.args, 3)]);

describe("hosted lint policy width", () => {
  for (const { cpus, memory, width } of [
    { cpus: 8, memory: 62, width: 6 },
    { cpus: 16, memory: 123, width: 6 },
    { cpus: 4, memory: 16, width: 4 },
    { cpus: 8, memory: 32, width: 4 },
    { cpus: 4, memory: 64, width: 4 },
  ]) {
    it(`gives a runner with ${cpus} CPUs and ${memory} GiB ${width} Turbo slots`, () => {
      expect(planOn(true, cpus, memory).policyLint).toBe(width);
    });
  }

  it("keeps the ordered stages for a local plan, a workstation and a narrower runner", () => {
    for (const request of [{ hosted: false }, { plan: workstationPlan }, { plan: narrowPlan }]) {
      assertSome(A.head(labels(hostedStages(request))), ["lint:policy:cheap"]);
      assertSome(A.head(labels(hostedStages({ ...request, base: BASE, targets }))), ["lint:policy:cheap"]);
    }
  });
});

describe("lint policy steps on a heavy hosted runner", () => {
  it("starts every step of the full sweep at once, the two longest scans first", () => {
    const stages = hostedStages({});
    expect(labels(stages)).toEqual([
      [
        ...LONG_SCANS,
        "lint:laws:1/2",
        "lint:laws:2/2",
        "lint:policy:medium",
        "knowledge:doctor",
        "lint:jsdoc",
        "lint:deprecated-apis",
        "quality:test-tsgo",
      ],
    ]);
    expect(turboWidth(stepLabelled(stages, "lint:policy:medium"))).toBe(4);
  });

  it("starts every step of a changed scope at once, the two longest scans first", () => {
    const stages = hostedStages({ base: BASE, targets });
    expect(labels(stages)).toEqual([
      [
        ...LONG_SCANS,
        "lint:laws",
        "lint:policy:medium",
        "lint:policy:state",
        "knowledge:doctor",
        "lint:jsdoc",
        "lint:deprecated-apis",
        "quality:test-tsgo",
      ],
    ]);
    expect(turboWidth(stepLabelled(stages, "lint:policy:medium"))).toBe(2);
    expect(turboWidth(stepLabelled(stages, "lint:policy:state"))).toBe(2);
    expect(stepLabelled(stages, "lint:policy:state").env?.BEEP_PROOF_BASE).toBe(BASE);
  });

  it("keeps the Turbo graphs of a stage within the policy width", () => {
    const sweeps = LintPolicySweeps.make({ schemaVersion: "lint-policy-sweeps/v1", deprecatedApis: "turbo" });
    for (const request of [{}, { sweeps }, { base: BASE }, { base: BASE, targets }, { base: BASE, targets, sweeps }]) {
      for (const stage of hostedStages(request)) {
        expect(A.reduce(stage, 0, (sum, step) => sum + turboWidth(step))).toBeLessThanOrEqual(heavyPlan.policyLint);
      }
    }
  });

  it("runs the same checks as the ordered stages, and scopes the same Turbo tasks to the base", () => {
    const scoped = (stages: Stages) => A.filter(A.flatten(stages), (step) => A.contains(step.args, "--affected"));
    const scopedTasks = (stages: Stages) =>
      A.filter(sortedNames(A.flatMap(scoped(stages), turboTaskNames)), (task) => task !== "lint:laws");
    for (const request of [{}, { base: BASE }, { base: BASE, targets }]) {
      const abreast = hostedStages(request);
      const ordered = hostedStages({ ...request, plan: narrowPlan });
      expect(checksOf(abreast)).toEqual(checksOf(ordered));
      expect(scopedTasks(abreast)).toEqual(scopedTasks(ordered));
      expect(A.every(scoped(abreast), (step) => step.env?.TURBO_SCM_BASE === BASE)).toBe(true);
    }
  });

  it("plans no Turbo task twice", () => {
    for (const request of [{}, { base: BASE }, { base: BASE, targets }]) {
      const tasks = A.flatMap(A.flatten(hostedStages(request)), turboTaskNames);
      expect(A.length(tasks)).toBe(A.length(A.dedupe(tasks)));
    }
  });

  it("gives a Turbo deprecated-API sweep the whole width in a stage of its own", () => {
    const sweeps = LintPolicySweeps.make({ schemaVersion: "lint-policy-sweeps/v1", deprecatedApis: "turbo" });
    for (const request of [{ sweeps }, { base: BASE }, { base: BASE, targets, sweeps }]) {
      const stages = hostedStages(request);
      expect(A.drop(labels(stages), 1)).toEqual([["lint:deprecated-apis"]]);
      expect(turboWidth(stepLabelled(stages, "lint:deprecated-apis"))).toBe(heavyPlan.policyLint);
    }
  });
});

describe("package laws on a heavy hosted runner", () => {
  it("splits the full sweep over one process per shard", () => {
    expect(lawsArgs(hostedStages({}))).toEqual(
      A.map(LawsSweepShard.literals, (shard) => [
        `lint:laws:${shard}`,
        "lint",
        "laws",
        "--all-packages",
        "--shard",
        shard,
      ])
    );
  });

  it("scans the packages Turbo selected in one process", () => {
    expect(lawsArgs(hostedStages({ base: BASE, targets }))).toEqual([
      ["lint:laws", "lint", "laws", "--target", "packages/a", "--target", "packages/b"],
    ]);
    expect(lawsArgs(hostedStages({ base: BASE, targets: targetsOf(packageDirs(60)) }))).toHaveLength(1);
  });

  it("deals more than sixty selected packages over two processes, each package once", () => {
    const selected = packageDirs(61);
    const steps = lawsArgs(hostedStages({ base: BASE, targets: targetsOf(selected) }));
    expect(A.map(steps, (args) => args[0])).toEqual(["lint:laws:1/2", "lint:laws:2/2"]);
    const dealt = A.map(steps, (args) => A.filter(args, Str.startsWith("packages/")));
    expect(A.map(dealt, A.length)).toEqual([31, 30]);
    expect(A.sort(A.flatten(dealt), Order.String)).toEqual(A.sort(selected, Order.String));
  });

  it("plans no law process when Turbo selected no package", () => {
    const stages = hostedStages({ base: BASE, targets: targetsOf([]) });
    expect(checksOf(stages)).not.toContain("lint:laws");
  });

  it("leaves the laws to Turbo when the target probe did not answer", () => {
    const stages = hostedStages({ base: BASE });
    expect(lawsArgs(stages)).toEqual([]);
    expect(turboTaskNames(stepLabelled(stages, "lint:policy:medium"))).toContain("lint:laws");
  });
});

describe("the time a policy step may stay silent", () => {
  const minutesOf = (stages: Stages) =>
    A.dedupe(A.map(A.flatten(stages), (step) => (step.captureTimeoutMillis ?? 0) / 60_000));

  it.effect("ends a step before the seven-minute limit of its job and gives one without a job fifteen minutes", () =>
    Effect.gen(function* () {
      for (const { minutes, runId } of [
        { minutes: 4, runId: "51763193838" },
        { minutes: 15, runId: undefined },
      ]) {
        yield* holdEnvironment({ GITHUB_RUN_ID: runId });
        expect(minutesOf([rootQualityStepsForTesting("/repo", lintInvocation)])).toContain(minutes);
        for (const request of [{}, { base: BASE }, { base: BASE, targets }]) {
          expect(minutesOf(hostedStages(request))).toEqual([minutes]);
          expect(minutesOf(hostedStages({ ...request, plan: narrowPlan }))).toEqual([minutes]);
          expect(minutesOf(hostedStages({ ...request, hosted: false }))).toEqual([minutes]);
        }
      }
    })
  );
});

describe("checks a heavy hosted runner leaves to a required lane", () => {
  const requiredContexts = ["JSDoc Ratchet", "Repo Sanity"];

  it("leaves out exactly the JSDoc pair and the home path law", () => {
    for (const request of [{}, { base: BASE }, { base: BASE, targets }]) {
      const kept = checksOf(hostedStages({ ...request, requiredContexts }));
      expect(A.difference(checksOf(hostedStages(request)), kept)).toEqual([
        "jsdoc:inventory:check",
        "jsdoc:ratchet:check",
        "lint:private-home-paths",
      ]);
      expect(kept).toContain("lint:comment-law");
    }
  });

  it("keeps them all in a local plan", () => {
    for (const request of [{}, { base: BASE, targets }]) {
      const local = { ...request, hosted: false };
      expect(checksOf(hostedStages({ ...local, requiredContexts }))).toEqual(checksOf(hostedStages(local)));
      expect(checksOf(hostedStages(local))).toContain("lint:private-home-paths");
    }
  });
});
