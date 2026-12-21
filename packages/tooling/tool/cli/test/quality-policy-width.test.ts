import { QualityProfileDetectionInput } from "@beep/repo-cli/commands/Quality";
import {
  detectQualityProfileForTesting,
  resolveQualityConcurrencyPlan,
  rootLintPolicyStagesForTesting,
} from "@beep/repo-cli/test/Quality";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const decodeWidth = S.decodeUnknownOption(S.FiniteFromString);
const profiles = [
  { name: "ci", ci: true, cpus: 8, memory: 32 },
  { name: "current", ci: false, cpus: 8, memory: 16 },
  { name: "workstation", ci: false, cpus: 64, memory: 128 },
  { name: "one-cpu-budget", ci: false, cpus: 2, memory: 8 },
];

describe("changed-scope policy width", () => {
  for (const profile of profiles) {
    const detection = detectQualityProfileForTesting(
      QualityProfileDetectionInput.make({
        ci: profile.ci,
        cpuCount: profile.cpus,
        totalMemoryBytes: profile.memory * 1024 * 1024 * 1024,
      })
    );
    for (const override of profile.ci ? [undefined, "2", "3", "4"] : [undefined, "1", "2", "3", "4", "8", "16"]) {
      const plan = resolveQualityConcurrencyPlan(detection, { BEEP_QUALITY_CHECK_CONCURRENCY: override }, O.none());
      it(`${profile.name}, override ${override ?? "none"}: bounds each stage and preserves selection`, () => {
        const stages = rootLintPolicyStagesForTesting("/repo", { base: "review-base", hosted: profile.ci, plan });
        const steps = A.flatten(stages);
        const medium = O.getOrThrow(A.findFirst(steps, (step) => step.label === "lint:policy:medium"));
        const state = O.getOrThrow(A.findFirst(steps, (step) => step.label === "lint:policy:state"));
        const width = (args: ReadonlyArray<string>) =>
          A.findFirst(args, Str.startsWith("--concurrency=")).pipe(
            O.map(Str.slice("--concurrency=".length)),
            O.flatMap(decodeWidth),
            O.getOrThrow
          );
        for (const stage of stages) {
          expect(
            A.reduce(stage, 0, (sum, step) => sum + (step.command === "bunx" ? width(step.args) : 0))
          ).toBeLessThanOrEqual(plan.policyLint);
        }
        expect(width(medium.args)).toBeGreaterThanOrEqual(plan.policyLint === 1 ? 1 : 2);
        expect(width(state.args)).toBeGreaterThanOrEqual(1);
        expect(width(state.args)).toBeLessThanOrEqual(2);
        if (plan.policyLint >= 4) expect(width(state.args)).toBe(2);
        expect(state.args).not.toContain("--affected");
        expect(state.args).not.toContain("--filter");
        expect(state.env).toMatchObject({ BEEP_PROOF_BASE: "review-base" });
        expect(medium.args).toContain("--affected");
        const doctor = O.getOrThrow(A.findFirst(steps, (step) => step.label === "knowledge:doctor"));
        expect(A.takeRight(doctor.args, 5)).toEqual(["knowledge", "doctor", "ci", "--base", "review-base"]);
        const graphStages = A.filter(stages, (stage) =>
          A.some(stage, (step) => step === medium || step === state || step === doctor)
        );
        expect(A.map(graphStages, A.length)).toEqual(plan.policyLint < 3 ? [1, 1, 1] : [3]);
        const full = rootLintPolicyStagesForTesting("/repo", { hosted: true, plan });
        expect(A.map(full, (stage) => A.map(stage, (step) => step.label))).toEqual([
          ["lint:policy:cheap"],
          ["lint:policy:medium", "knowledge:doctor"],
          ["lint:jsdoc", "lint:deprecated-apis", "quality:test-tsgo"],
        ]);
        const fullSteps = A.flatten(full);
        const fullMedium = O.getOrThrow(A.findFirst(fullSteps, (step) => step.label === "lint:policy:medium"));
        expect(width(fullMedium.args)).toBe(plan.policyLint);
        const fullDoctor = O.getOrThrow(A.findFirst(fullSteps, (step) => step.label === "knowledge:doctor"));
        expect(A.takeRight(fullDoctor.args, 3)).toEqual(["knowledge", "doctor", "ci"]);
        expect(A.dropRight(doctor.args, 2)).toEqual(fullDoctor.args);
      });
    }
  }
});
