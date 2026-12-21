import * as NodeOs from "node:os";
import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { GateRecord } from "@beep/gate-report/GateRecord";
import {
  CiLaneRunOptions,
  ciLaneStepsForTesting,
  ciNixCommand,
  ciNixSteps,
  TaskOutcomeRecordV2,
} from "@beep/repo-cli/commands/Ci";
import { runCapturedStreams } from "@beep/repo-cli-kit/process/StepExec";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const decodeRecord = S.decodeUnknownEffect(S.fromJsonString(GateRecord));
const decodeOutcomes = S.decodeUnknownEffect(S.fromJsonString(TaskOutcomeRecordV2));
const compileFixture = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* findRepoRoot();
  const cache = path.join(NodeOs.homedir(), ".cache", "beep");
  yield* fs.makeDirectory(cache, { recursive: true });
  const scratch = yield* fs.makeTempDirectoryScoped({ directory: cache, prefix: "perih-05-" });
  const binary = path.join(scratch, "beep");
  const entry = path.join(repoRoot, "packages/tooling/tool/cli/src/bin.ts");
  const runtime = yield* runCapturedStreams({
    command: "bun",
    args: ["-p", "process.execPath"],
    cwd: repoRoot,
    extendEnv: true,
  });
  expect(runtime.exitCode, runtime.stderr).toBe(0);
  const bun = Str.trim(runtime.stdout);
  const compiled = yield* runCapturedStreams({
    command: bun,
    args: ["build", "--compile", path.join(repoRoot, "packages/tooling/tool/cli/src/bin-ci.ts"), "--outfile", binary],
    cwd: repoRoot,
    extendEnv: true,
  });
  expect(compiled.exitCode, compiled.stderr).toBe(0);
  return { scratch, binary, entry, bun };
});
const expectedArgs = [
  ["--option", "warn-dirty", "false", "flake", "check", "--all-systems"],
  ["--option", "warn-dirty", "false", "develop", "--command", "echo", "Dev shell OK"],
];
const options = CiLaneRunOptions.make({
  affected: false,
  base: "origin/main",
  head: "HEAD",
  summarize: false,
  mode: "affected",
  to: "HEAD",
  last: false,
  changesetStatus: false,
  validateEnvelopes: false,
});

it("pins the complete Nix argv against the full lane, including warn-dirty false", () => {
  const full = ciLaneStepsForTesting("/repo", "nix", options);
  expect(A.map(full, (step) => step.args)).toEqual(expectedArgs);
  expect(ciNixSteps("/repo")).toEqual(full);
});

it.layer(Layer.merge(NodeServices.layer, NodeCrypto.layer), { timeout: "120 seconds", excludeTestServices: true })(
  "Nix pre-toolchain binary",
  (it) => {
    it.effect(
      "collects both checks and returns the first failure in execution order",
      Effect.fnUntraced(function* () {
        const run = Command.runWith(ciNixCommand, { version: "0.0.0" });
        const environment = Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({}));
        const passing = ScriptedSpawner.make(() => ({ exit: 0 }));
        yield* run([]).pipe(environment, provideSpawner(passing));
        expect(A.map(passing.spawns, (spawn) => spawn.args)).toEqual(expectedArgs);
        for (const flakeExit of [0, 5]) {
          const failing = ScriptedSpawner.make((_command, args) => ({
            exit: A.contains(args, "flake") ? flakeExit : 3,
          }));
          const failure = yield* run([]).pipe(environment, provideSpawner(failing), Effect.flip);
          expect(failure).toMatchObject({ _tag: "CliReportedExit", exitCode: flakeExit === 0 ? 3 : 5 });
          expect(A.map(failing.spawns, (spawn) => spawn.args)).toEqual(expectedArgs);
        }
      })
    );
    it.effect.each(A.flatMap([0, 3], (exitCode) => A.map(["full", "binary"], (runner) => ({ exitCode, runner }))))(
      "records $runner exit $exitCode without a workspace and preserves the report carrier",
      ({ exitCode, runner }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { scratch, binary, entry, bun } = yield* compileFixture();
          const bin = path.join(scratch, "bin");
          yield* fs.makeDirectory(bin);
          yield* fs.writeFileString(
            path.join(bin, "nix"),
            '#!/bin/sh\nprintf "%s\\n" "$@" >> "$NIX_ARGV_LOG"\necho "nix fixture output"\nexit "$NIX_STATUS"\n'
          );
          yield* fs.chmod(path.join(bin, "nix"), 0o755);

          const cwd = path.join(scratch, `${runner}-${exitCode}`);
          yield* fs.makeDirectory(cwd);
          yield* fs.writeFileString(path.join(cwd, "bun.lock"), "");
          const log = path.join(cwd, "argv.log");
          const env = {
            ...process.env,
            GITHUB_ACTIONS: "true",
            GITHUB_RUN_ID: "123",
            GITHUB_RUN_ATTEMPT: "2",
            BEEP_CI_LANE_RECORDED: undefined,
            BEEP_GATE_HISTORY: "off",
            NODE_PATH: "",
            PATH: `${bin}:/usr/bin:/bin`,
            NIX_STATUS: `${exitCode}`,
            NIX_ARGV_LOG: log,
          };
          const command = runner === "full" ? bun : binary;
          const args = runner === "full" ? [entry, "ci", "lane", "nix"] : ["ci", "nix"];
          const result = yield* runCapturedStreams({ command, args, cwd, env, extendEnv: false });
          expect(result.exitCode, result.stderr).toBe(exitCode);
          const installed = yield* fs.exists(path.join(cwd, "node_modules"));
          const argvLog = yield* fs.readFileString(log);
          expect(installed).toBe(false);
          expect(argvLog).toBe(`${A.join(A.flatten(expectedArgs), "\n")}\n`);
          const recordsDir = path.join(cwd, ".beep/gates/lane");
          const recordNames = yield* fs.readDirectory(recordsDir);
          const records = A.filter(recordNames, Str.endsWith(".json"));
          expect(records).toHaveLength(1);
          const recordPath = path.join(recordsDir, O.getOrThrow(A.head(records)));
          const recordText = yield* fs.readFileString(recordPath);
          const record = yield* decodeRecord(recordText);
          expect(record.report.subject).toBe("nix");
          expect(record.report.gate).toBe("lane");
          expect(record.report.reason).toBe(exitCode === 0 ? "passed" : "errored");
          expect(A.map(record.report.items, (item) => [item.name, item.outcome])).toEqual(
            exitCode === 0 ? [["ci lane nix", "passed"]] : [["errored", "failed"]]
          );
          const rawLog = yield* fs.readFileString(Str.replace(/\.json$/u, ".log")(recordPath));
          expect(rawLog).toContain("nix fixture output");

          const outcomeArgs = [
            "ci",
            "task-outcomes",
            "--job-name",
            "Nix Shell",
            "--out",
            ".beep/ci-task-outcomes/record.json",
          ];
          const projected = yield* runCapturedStreams({
            command: binary,
            args: outcomeArgs,
            cwd,
            env,
            extendEnv: false,
          });
          expect(projected.exitCode, projected.stderr).toBe(0);
          const outcomePath = path.join(cwd, ".beep/ci-task-outcomes/record.json");
          const binaryOutcomes = yield* fs.readFileString(outcomePath);
          const reference = yield* runCapturedStreams({
            command: bun,
            args: [entry, ...outcomeArgs],
            cwd,
            env,
            extendEnv: false,
          });
          expect(reference.exitCode, reference.stderr).toBe(0);
          expect(projected.stdout).toBe(reference.stdout);
          const referenceOutcomes = yield* fs.readFileString(outcomePath);
          expect(referenceOutcomes).toBe(binaryOutcomes);
          const outcomes = yield* decodeOutcomes(binaryOutcomes);
          expect(outcomes.job).toBe("Nix Shell");
          expect(outcomes.tasks).toEqual([]);
          expect(outcomes.reports).toHaveLength(1);
          assertSome(outcomes.runId, 123);
          assertSome(outcomes.runAttempt, 2);
          const reportArgs = ["ci", "append-gate-reports", "--artifact", "task-outcomes-123-2-nix-single"];
          const binarySummary = path.join(cwd, "binary-summary.md");
          const fullSummary = path.join(cwd, "full-summary.md");
          const projection = yield* runCapturedStreams({
            command: binary,
            args: reportArgs,
            cwd,
            env: { ...env, GITHUB_STEP_SUMMARY: binarySummary },
            extendEnv: false,
          });
          const fullProjection = yield* runCapturedStreams({
            command: bun,
            args: [entry, ...reportArgs],
            cwd,
            env: { ...env, GITHUB_STEP_SUMMARY: fullSummary },
            extendEnv: false,
          });
          expect(projection.exitCode, projection.stderr).toBe(0);
          expect(fullProjection.exitCode, fullProjection.stderr).toBe(0);
          expect(projection.stdout).toBe(fullProjection.stdout);
          const binarySummaryText = yield* fs.readFileString(binarySummary);
          const fullSummaryText = yield* fs.readFileString(fullSummary);
          expect(binarySummaryText).toBe(fullSummaryText);
        }),
      { timeout: 90_000 }
    );
    it.effect("records a real malformed flake when the Nix flake evaluator is available", (context) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { scratch, binary } = yield* compileFixture();
        const broken = path.join(scratch, "broken-flake");
        yield* fs.makeDirectory(broken);
        yield* fs.writeFileString(path.join(broken, "bun.lock"), "");
        yield* fs.writeFileString(path.join(broken, "flake.nix"), "{ outputs = { self }: {}; }");
        const capability = yield* runCapturedStreams({
          command: "nix",
          args: ["flake", "metadata", "--offline", "--no-write-lock-file"],
          cwd: broken,
          extendEnv: true,
        }).pipe(Effect.timeout("10 seconds"), Effect.result);
        const unavailable = Result.match(capability, {
          onFailure: (error) => O.some(error.message),
          onSuccess: (result) => (result.exitCode === 0 ? O.none() : O.some(Str.trim(result.stderr))),
        });
        if (O.isSome(unavailable)) {
          return yield* Effect.sync(() => context.skip(`Nix flake evaluator unavailable: ${unavailable.value}`));
        }
        yield* fs.writeFileString(path.join(broken, "flake.nix"), "{ broken");
        const failed = yield* runCapturedStreams({
          command: binary,
          args: ["ci", "nix"],
          cwd: broken,
          env: { ...process.env, GITHUB_ACTIONS: "true", BEEP_GATE_HISTORY: "off" },
          extendEnv: false,
        });
        expect(failed.exitCode).toBe(1);
        expect(`${failed.stdout}${failed.stderr}`).toContain("syntax error");
        const failedRecordNames = yield* fs.readDirectory(path.join(broken, ".beep/gates/lane"));
        const failedRecords = A.filter(failedRecordNames, Str.endsWith(".json"));
        expect(failedRecords).toHaveLength(1);
        const failedRecordText = yield* fs.readFileString(
          path.join(broken, ".beep/gates/lane", O.getOrThrow(A.head(failedRecords)))
        );
        const failedRecord = yield* decodeRecord(failedRecordText);
        expect(failedRecord.report.reason).toBe("errored");
        expect(A.map(failedRecord.report.items, (item) => item.outcome)).toEqual(["failed"]);
      })
    );
  }
);
