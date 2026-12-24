import { ChangeAtom } from "@beep/repo-cli/commands/Ci";
import { CoverageNoopScope } from "@beep/repo-cli/test/Quality";
import {
  FinalCheckPlannedStep,
  FinalCheckSkip,
  planFinalCheckRoute,
  planFinalCheckSteps,
  routeFinalCheckStepsForProfile,
  runFinalCheckGatesForTesting,
} from "@beep/repo-cli/test/Yeet";
import { QualityTaskStep } from "@beep/repo-cli-kit/process/index";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Ref from "effect/Ref";
import * as Str from "effect/String";
import { NodeCommandTestLayer } from "./support/CommandTest.ts";
import { git } from "./support/YeetHeadMove.ts";
import type { FinalCheckGate } from "@beep/repo-cli/test/Yeet";

const HEAD = Str.repeat(40)("a");
const slotEnv = "BEEP_HOST_RUN";

const stepOf = (root: string, gate: FinalCheckGate, takesHostSlot = true, width = "2") =>
  FinalCheckPlannedStep.make({
    gate,
    hostedContext: gate,
    takesHostSlot,
    step: QualityTaskStep.make({
      label: `final-check:${gate}`,
      command: "sh",
      args: ["-c", `mkdir -p .beep; echo ${gate} ${width} >> .beep/log`],
      cwd: root,
    }),
  });

const scratch = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const madeRoot = yield* fs.makeTempDirectoryScoped({ prefix: "final-check-slot-" });
  const root = yield* fs.realPath(madeRoot);
  const callerSlot = Bun.env[slotEnv];
  yield* fs.makeDirectory(`${root}/.beep`);
  yield* fs.writeFileString(`${root}/.gitignore`, ".beep/\n");
  yield* git(root, ["init", "-q", "-b", "main"]);
  yield* git(root, ["config", "user.name", "Final Check"]);
  yield* git(root, ["config", "user.email", "final-check@example.invalid"]);
  yield* git(root, ["config", "commit.gpgsign", "false"]);
  yield* git(root, ["add", "."]);
  yield* git(root, ["commit", "-q", "-m", "base"]);
  yield* git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  const append = (line: string) => fs.writeFileString(`${root}/.beep/log`, `${line}\n`, { flag: "a" });
  const readLog = Effect.map(fs.readFileString(`${root}/.beep/log`).pipe(Effect.orElseSucceed(() => "")), (text) =>
    A.filter(Str.split(text, "\n"), Str.isNonEmpty)
  );
  const slots = yield* Ref.make(0);
  const slotAt = (planned: ReadonlyArray<FinalCheckPlannedStep>) => (gate: FinalCheckGate) =>
    Effect.acquireRelease(
      Effect.gen(function* () {
        const count = yield* Ref.updateAndGet(slots, (value) => value + 1);
        Bun.env[slotEnv] = `slot-${count}`;
        yield* append(`take for ${gate}`);
        return { planned, rootTurbo: 2 };
      }).pipe(Effect.orDie),
      () =>
        Effect.andThen(
          Effect.sync(() => {
            if (callerSlot === undefined) delete Bun.env[slotEnv];
            else Bun.env[slotEnv] = callerSlot;
          }),
          append("release").pipe(Effect.orDie)
        )
    );
  return { root, readLog, slotAt };
});

describe("the host slot of a final-check run", () => {
  it.layer(NodeCommandTestLayer, { timeout: "60 seconds" })((it) => {
    it.effect("is never taken when every heavy gate is skipped, routed away or has nothing to measure", () =>
      Effect.gen(function* () {
        const { root, readLog, slotAt } = yield* scratch;
        const planned = [
          stepOf(root, "lint"),
          stepOf(root, "repo-sanity", false),
          stepOf(root, "check"),
          stepOf(root, "coverage"),
        ];
        const packet = ChangeAtom.make({
          kind: "packet",
          path: "goals/demo/README.md",
          digest: "packet",
        });
        const result = yield* runFinalCheckGatesForTesting(
          {
            repoRoot: root,
            headSha: HEAD,
            mergeBase: "HEAD",
            planned,
            skips: [FinalCheckSkip.make({ gate: "lint", reason: "hosted CI proves it" })],
            resume: false,
            route: planFinalCheckRoute([packet], "footprint", []),
            coverageScope: CoverageNoopScope.make({}),
            takeHostSlot: slotAt(planned),
          },
          ["lint", "repo-sanity", "check", "coverage"],
          false
        );
        expect(A.map(result.steps, (step) => step.status)).toEqual(["skipped", "passed", "skipped", "passed"]);
        const log = yield* readLog;
        expect(log).toEqual(["repo-sanity 2"]);
      })
    );

    it.effect("is taken once at the first heavy gate and given back after the last one", () =>
      Effect.gen(function* () {
        const { root, readLog, slotAt } = yield* scratch;
        const planned = [
          stepOf(root, "cheap-gates", false),
          stepOf(root, "lint"),
          stepOf(root, "check"),
          stepOf(root, "doctest", false),
        ];
        const run = { repoRoot: root, mergeBase: "HEAD", planned, skips: [], resume: false };
        yield* runFinalCheckGatesForTesting(
          { ...run, takeHostSlot: slotAt(planned) },
          ["cheap-gates", "lint", "check", "doctest"],
          false
        );
        const log = yield* readLog;
        expect(log).toEqual(["cheap-gates 2", "take for lint", "lint 2", "check 2", "release", "doctest 2"]);
      })
    );

    it.effect("is given back when fail-fast stops the run", () =>
      Effect.gen(function* () {
        const { root, readLog, slotAt } = yield* scratch;
        const lint = stepOf(root, "lint");
        const failing = FinalCheckPlannedStep.make({
          ...lint,
          step: QualityTaskStep.make({ ...lint.step, args: ["-c", "exit 1"] }),
        });
        const planned = [failing, stepOf(root, "check")];
        const run = { repoRoot: root, mergeBase: "HEAD", planned, skips: [], resume: false };
        yield* runFinalCheckGatesForTesting({ ...run, takeHostSlot: slotAt(planned) }, ["lint", "check"], true);
        const log = yield* readLog;
        expect(log).toEqual(["take for lint", "release"]);
      })
    );

    it.effect("is not taken for steps --resume reuses from a run that held another slot", () =>
      Effect.gen(function* () {
        const { root, readLog, slotAt } = yield* scratch;
        const planned = [stepOf(root, "lint"), stepOf(root, "check")];
        const run = { repoRoot: root, mergeBase: "HEAD", planned, skips: [], takeHostSlot: slotAt(planned) };
        yield* runFinalCheckGatesForTesting({ ...run, resume: false }, ["lint"], false);
        yield* runFinalCheckGatesForTesting({ ...run, resume: true }, ["lint", "check"], false);
        yield* runFinalCheckGatesForTesting({ ...run, resume: true }, ["lint", "check"], false);
        const log = yield* readLog;
        expect(log).toEqual(["take for lint", "lint 2", "release", "take for check", "check 2", "release"]);
      })
    );

    it.effect("runs a step at the widths it was given, and saves no proof for the planned widths", () =>
      Effect.gen(function* () {
        const { root, readLog, slotAt } = yield* scratch;
        const planned = [stepOf(root, "doctest")];
        const narrower = [stepOf(root, "doctest", true, "1")];
        const run = { repoRoot: root, mergeBase: "HEAD", planned, skips: [], resume: true };
        const first = yield* runFinalCheckGatesForTesting(
          { ...run, takeHostSlot: slotAt(narrower) },
          ["doctest"],
          false
        );
        expect(first.steps[0]?.command).toContain("echo doctest 1");
        yield* runFinalCheckGatesForTesting({ ...run, takeHostSlot: slotAt(planned) }, ["doctest"], false);
        const log = yield* readLog;
        expect(log).toEqual(["take for doctest", "doctest 1", "release", "take for doctest", "doctest 2", "release"]);
      })
    );
  });

  it("is not wanted by the steps that finish in seconds", () => {
    const changedFiles = ["packages/tooling/tool/cli/test/demo.test.ts"];
    const light = (profile: "worker" | "workstation") =>
      A.map(
        A.filter(
          routeFinalCheckStepsForProfile({
            planned: planFinalCheckSteps("/repo", "abc123", changedFiles),
            profile,
            forceLocal: false,
            changedFiles,
          }),
          (entry) => !entry.takesHostSlot
        ),
        (entry) => entry.step.label
      );
    expect(light("workstation")).toEqual(["final-check:lint:changed-files"]);
    expect(light("worker")).toEqual([
      "final-check:lint:changed-files",
      "final-check:lint:effect-vitest-files",
      "final-check:repo-sanity",
    ]);
  });
});
