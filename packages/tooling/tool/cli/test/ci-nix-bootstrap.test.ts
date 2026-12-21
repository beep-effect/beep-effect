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
import { findRepoRoot } from "@beep/repo-utils/Root";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const decodeRecord = S.decodeUnknownEffect(S.fromJsonString(GateRecord));
const decodeOutcomes = S.decodeUnknownEffect(S.fromJsonString(TaskOutcomeRecordV2));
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

it.layer(NodeServices.layer, { timeout: "120 seconds" })("Nix pre-toolchain binary", (it) => {
  it.effect(
    "collects both checks and returns the first failure in execution order",
    Effect.fnUntraced(function* () {
      const run = Command.runWith(ciNixCommand, { version: "0.0.0" });
      const environment = Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({}));
      const passing = ScriptedSpawner.make(() => ({ exit: 0 }));
      yield* run([]).pipe(environment, provideSpawner(passing));
      expect(A.map(passing.spawns, (spawn) => spawn.args)).toEqual(expectedArgs);
      for (const flakeExit of [0, 5]) {
        const failing = ScriptedSpawner.make((_command, args) => ({ exit: A.contains(args, "flake") ? flakeExit : 3 }));
        const failure = yield* run([]).pipe(environment, provideSpawner(failing), Effect.flip);
        expect(failure).toMatchObject({ _tag: "CliReportedExit", exitCode: flakeExit === 0 ? 3 : 5 });
        expect(A.map(failing.spawns, (spawn) => spawn.args)).toEqual(expectedArgs);
      }
    })
  );
  it.effect(
    "runs without a workspace on red and green and retains real lane records and identical report carriers",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const cache = path.join(NodeOs.homedir(), ".cache", "beep");
      yield* fs.makeDirectory(cache, { recursive: true });
      const scratch = yield* fs.makeTempDirectoryScoped({ directory: cache, prefix: "perih-05-" });
      const binary = path.join(scratch, "beep");
      const entry = path.join(repoRoot, "packages/tooling/tool/cli/src/bin.ts");
      const bun = O.getOrThrow(O.fromNullishOr(Bun.which("bun")));
      const compiled = Bun.spawnSync(
        [
          bun,
          "build",
          "--compile",
          path.join(repoRoot, "packages/tooling/tool/cli/src/bin-ci.ts"),
          "--outfile",
          binary,
        ],
        { cwd: repoRoot, stdout: "pipe", stderr: "pipe" }
      );
      expect(compiled.exitCode, compiled.stderr.toString()).toBe(0);
      const bin = path.join(scratch, "bin");
      yield* fs.makeDirectory(bin);
      yield* fs.writeFileString(
        path.join(bin, "nix"),
        '#!/bin/sh\nprintf "%s\\n" "$@" >> "$NIX_ARGV_LOG"\necho "nix fixture output"\nexit "$NIX_STATUS"\n'
      );
      yield* fs.chmod(path.join(bin, "nix"), 0o755);

      for (const exitCode of [0, 3]) {
        for (const runner of ["full", "binary"]) {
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
          const argv = runner === "full" ? [bun, entry, "ci", "lane", "nix"] : [binary, "ci", "nix"];
          const result = Bun.spawnSync(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
          expect(result.exitCode, result.stderr.toString()).toBe(exitCode);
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
          const projected = Bun.spawnSync([binary, ...outcomeArgs], { cwd, env, stdout: "pipe", stderr: "pipe" });
          expect(projected.exitCode, projected.stderr.toString()).toBe(0);
          const outcomePath = path.join(cwd, ".beep/ci-task-outcomes/record.json");
          const binaryOutcomes = yield* fs.readFileString(outcomePath);
          const reference = Bun.spawnSync([bun, entry, ...outcomeArgs], { cwd, env, stdout: "pipe", stderr: "pipe" });
          expect(reference.exitCode, reference.stderr.toString()).toBe(0);
          expect(projected.stdout.toString()).toBe(reference.stdout.toString());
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
          const projection = Bun.spawnSync([binary, ...reportArgs], {
            cwd,
            env: { ...env, GITHUB_STEP_SUMMARY: binarySummary },
            stdout: "pipe",
            stderr: "pipe",
          });
          const fullProjection = Bun.spawnSync([bun, entry, ...reportArgs], {
            cwd,
            env: { ...env, GITHUB_STEP_SUMMARY: fullSummary },
            stdout: "pipe",
            stderr: "pipe",
          });
          expect(projection.exitCode, projection.stderr.toString()).toBe(0);
          expect(fullProjection.exitCode, fullProjection.stderr.toString()).toBe(0);
          expect(projection.stdout.toString()).toBe(fullProjection.stdout.toString());
          const binarySummaryText = yield* fs.readFileString(binarySummary);
          const fullSummaryText = yield* fs.readFileString(fullSummary);
          expect(binarySummaryText).toBe(fullSummaryText);
        }
      }

      const broken = path.join(scratch, "broken-flake");
      yield* fs.makeDirectory(broken);
      yield* fs.writeFileString(path.join(broken, "bun.lock"), "");
      yield* fs.writeFileString(path.join(broken, "flake.nix"), "{ broken");
      const failed = Bun.spawnSync([binary, "ci", "nix"], {
        cwd: broken,
        env: { ...process.env, GITHUB_ACTIONS: "true", BEEP_GATE_HISTORY: "off" },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(failed.exitCode).toBe(1);
      expect(`${failed.stdout.toString()}${failed.stderr.toString()}`).toContain("syntax error");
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
});
