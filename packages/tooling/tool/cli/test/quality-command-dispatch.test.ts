import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git } from "@beep/git/Git";
import { qualityCommand } from "@beep/repo-cli/commands/Quality";
import { runTsgoSmokeCheck } from "@beep/repo-cli/test/Quality";
import {
  MemoryStats,
  provideRuntimeRootForTesting,
  QualitySchedulerLive,
  RuntimeRootChoice,
} from "@beep/repo-cli/test/RepoRun";
import { FsUtilsLive } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { ScriptResult } from "@beep/commands/ScriptedSpawner";

const FixedMemoryStatsLayer = Layer.succeed(
  MemoryStats,
  MemoryStats.of({ availableGib: Effect.succeed(64), totalGib: Effect.succeed(128), ceilingGib: Effect.succeed(128) })
);
const CommandTestLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  Git.layer.pipe(Layer.provide(NodeServices.layer)),
  FixedMemoryStatsLayer,
  QualitySchedulerLive
);
const runQualityCommand = Command.runWith(qualityCommand, { version: "0.0.0" });

const recordingSpawner = (result: ScriptResult.Encoded = {}) => ScriptedSpawner.make(() => result);
const spawnedLines = (spawner: ScriptedSpawner) =>
  A.map(spawner.spawns, (spawn) => A.join([spawn.command, ...spawn.args], " "));

const decodeEnvelopeStatus = S.decodeUnknownEffect(
  S.fromJsonString(S.Struct({ advisory: S.Boolean, status: S.String, exitStatus: S.Finite }))
);

const decodeOkEnvelope = S.decodeUnknownEffect(
  S.fromJsonString(
    S.Struct({
      advisory: S.Boolean,
      status: S.String,
      exitStatus: S.Finite,
      report: S.Struct({ findingCount: S.Finite }),
    })
  )
);

// `github-checks` scales its widths by the admission state under the runtime root. An
// empty root keeps live leases from other sessions, and the systemd scope probes they
// trigger, out of the recorded process list.
const withEmptyAdmissionRoot = Effect.fn("QualityCommandDispatchTest.withEmptyAdmissionRoot")(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>
) {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "quality-command-admission-" });
  return yield* provideRuntimeRootForTesting(effect, RuntimeRootChoice.make({ kind: "test-override", root }));
});

// Admission adopts the run into a systemd user scope when the host has a user
// manager, then reads the scope's telemetry through the spawner under test. A
// recording spawner must not see that host-dependent probe, so the tests that
// assert on spawned commands pin run scopes off and keep the ambient env for the rest.
const RunScopesDisabled = ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" }).pipe(
  ConfigProvider.orElse(ConfigProvider.fromEnv())
);

const consoleText = Effect.fn("QualityCommandDispatchTest.consoleText")(function* () {
  const logLines1 = yield* TestConsole.logLines;
  const logs = A.filter(logLines1, P.isString);
  const errorLines2 = yield* TestConsole.errorLines;
  const errors = A.filter(errorLines2, P.isString);
  return A.join(A.appendAll(logs, errors), "\n");
});

it.layer(CommandTestLayer, { timeout: "10 seconds" })("quality command dispatch", (it) => {
  it.effect("creates the tsgo smoke parent in a fresh repository before invoking the compiler", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const originalCwd = process.cwd();
      const repoRoot = yield* fs.makeTempDirectoryScoped({ directory: originalCwd, prefix: "tsgo-smoke-test-" });
      const tempRoot = path.join(repoRoot, "node_modules", ".tmp");
      yield* fs.writeFileString(path.join(repoRoot, "bun.lock"), "");
      const exists3 = yield* fs.exists(tempRoot);
      expect(exists3).toBe(false);
      yield* Effect.acquireRelease(
        Effect.sync(() => process.chdir(repoRoot)),
        () => Effect.sync(() => process.chdir(originalCwd))
      );
      const spawner = recordingSpawner({ stdout: "effect(effectFnOpportunity)", exit: 1 });

      yield* runTsgoSmokeCheck().pipe(provideSpawner(spawner));

      expect(spawnedLines(spawner)).toEqual([
        expect.stringContaining(path.join(repoRoot, "node_modules", ".bin", "effect-tsgo")),
      ]);
      const exists4 = yield* fs.exists(tempRoot);
      expect(exists4).toBe(true);
      const readDirectory5 = yield* fs.readDirectory(tempRoot);
      expect(readDirectory5).toEqual([]);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("renders the root command index", () =>
    Effect.gen(function* () {
      yield* runQualityCommand([]);

      const output = yield* consoleText();
      expect(output).toContain("Quality commands:");
      expect(output).toContain("bun run beep quality profile detect");
      expect(output).toContain("bun run beep quality tmpfs-reap");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("dispatches the nested command indexes without external services", () =>
    Effect.gen(function* () {
      yield* runQualityCommand(["profile"]);
      yield* runQualityCommand(["scheduler"]);

      const output = yield* consoleText();
      expect(output).toContain("Quality profile commands:");
      expect(output).toContain("Quality scheduler commands:");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("dispatches catalog-usage against the live checkout", () =>
    Effect.gen(function* () {
      yield* runQualityCommand(["catalog-usage"]);

      const consoleText6 = yield* consoleText();
      expect(consoleText6).toMatch(/\[catalog-usage\] catalog_entries=\d+ .*findings=0/);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("parses and dispatches pure profile commands", () =>
    Effect.gen(function* () {
      yield* runQualityCommand(["profile", "config", "workstation"]);
      yield* runQualityCommand(["profile", "detect", "--json"]);

      const output = yield* consoleText();
      expect(output).toContain("profile=workstation");
      expect(output).toContain('"cpuCount"');
      expect(output).toContain('"memoryGiB"');
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("maps the GitHub check collection flag before using a fake process layer", () => {
    const spawner = recordingSpawner();

    return Effect.gen(function* () {
      yield* runQualityCommand(["github-checks", "security"]).pipe(withEmptyAdmissionRoot);
      yield* runQualityCommand(["github-checks", "security", "--collect-all"]).pipe(withEmptyAdmissionRoot);

      expect(spawnedLines(spawner)).toEqual([
        expect.stringMatching(/^docker run --rm /),
        expect.stringMatching(/^docker run --rm /),
      ]);
    }).pipe(
      provideSpawner(spawner),
      Effect.provideService(ConfigProvider.ConfigProvider, RunScopesDisabled),
      Effect.provideServiceEffect(Console.Console, TestConsole.make)
    );
  });

  it.effect("fails the security check when the OSV scan fails", () => {
    const spawner = recordingSpawner({ exit: 1 });

    return Effect.gen(function* () {
      const exit = yield* runQualityCommand(["github-checks", "security"]).pipe(withEmptyAdmissionRoot, Effect.exit);

      exit.pipe(Exit.isFailure, assertTrue);
      expect(spawnedLines(spawner)).toEqual([expect.stringMatching(/^docker run --rm /)]);
    }).pipe(
      provideSpawner(spawner),
      Effect.provideService(ConfigProvider.ConfigProvider, RunScopesDisabled),
      Effect.provideServiceEffect(Console.Console, TestConsole.make)
    );
  });

  it.effect("fails an advisory Fallow run whose tool failed, so a cached task never replays it", () => {
    const isFallowHealth = Str.includes("fallow -- health");
    const spawner = ScriptedSpawner.make((command, args) =>
      isFallowHealth(A.join([command, ...args], " ")) ? { stderr: "simulated fallow failure", exit: 2 } : {}
    );

    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const madeTempDirectoryScoped = yield* fs.makeTempDirectoryScoped({ prefix: "fallow-tool-failed-" });
      const out = path.join(madeTempDirectoryScoped, "health.json");

      const exit = yield* runQualityCommand(["fallow", "health", "--advisory", "--base", "HEAD", "--out", out]).pipe(
        Effect.exit
      );

      exit.pipe(Exit.isFailure, assertTrue);
      expect(A.some(spawnedLines(spawner), isFallowHealth)).toBe(true);
      const readFileString7 = yield* fs.readFileString(out);
      const envelope = yield* decodeEnvelopeStatus(readFileString7);
      expect(envelope).toEqual({ advisory: true, status: "tool-failed", exitStatus: 2 });
    }).pipe(provideSpawner(spawner), Effect.provideServiceEffect(Console.Console, TestConsole.make));
  });

  it.effect("passes the health check with an ok envelope when the diff has no analyzable source file", () => {
    const isFallowHealth = Str.includes("fallow -- health");
    const sourcelessHealthReport = A.join(
      [
        '{"kind":"health","schema_version":12,"version":"3.34.1","elapsed_ms":1,"findings":[],',
        '"summary":{"files_analyzed":0,"functions_analyzed":0,"functions_above_threshold":0,"files_scored":0,',
        '"severity_critical_count":0,"severity_high_count":0,"severity_moderate_count":0}}',
      ],
      ""
    );
    const spawner = ScriptedSpawner.make((command, args) =>
      isFallowHealth(A.join([command, ...args], " ")) ? { stdout: sourcelessHealthReport, exit: 0 } : {}
    );

    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const madeTempDirectoryScoped = yield* fs.makeTempDirectoryScoped({ prefix: "fallow-health-sourceless-" });
      const out = path.join(madeTempDirectoryScoped, "health.json");

      const exit = yield* runQualityCommand(["fallow", "health", "--check", "--base", "HEAD", "--out", out]).pipe(
        Effect.exit
      );

      exit.pipe(Exit.isSuccess, assertTrue);
      const envelopeText = yield* fs.readFileString(out);
      const envelope = yield* decodeOkEnvelope(envelopeText);
      expect(envelope).toEqual({ advisory: false, status: "ok", exitStatus: 0, report: { findingCount: 0 } });
    }).pipe(provideSpawner(spawner), Effect.provideServiceEffect(Console.Console, TestConsole.make));
  });

  it.effect("dispatches scheduler status and dry-run/apply branches in an isolated runtime root", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const runtimeRoot = yield* fs.makeTempDirectoryScoped({ prefix: "quality-command-scheduler-" });
      const choice = RuntimeRootChoice.make({ kind: "test-override", root: runtimeRoot });

      const exits = yield* Effect.forEach(
        [
          ["scheduler", "status", "--no-json"],
          ["scheduler", "status", "--json"],
          ["scheduler", "reap", "--no-apply"],
          ["scheduler", "reap", "--apply"],
        ],
        (argv) => Effect.exit(runQualityCommand(argv)),
        { concurrency: 1 }
      ).pipe(provideRuntimeRootForTesting(choice));

      expect(A.map(exits, (exit) => exit._tag)).toEqual(["Success", "Success", "Success", "Success"]);

      const output = yield* consoleText();
      expect(output).toContain("admission capacity: 0/10 tokens");
      expect(output).toContain('"capacityTokens": 10');
      expect(output).toContain("dry run — would reap:");
      expect(output).toContain("reaped dead admission state:");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("renders nested help and option descriptions", () =>
    Effect.gen(function* () {
      yield* runQualityCommand(["github-checks", "--help"]);
      yield* runQualityCommand(["turbo-config-proof", "--help"]);
      yield* runQualityCommand(["tmpfs-reap", "--help"]);

      const output = yield* consoleText();
      expect(output).toContain("Run repository GitHub verification lanes");
      expect(output).toContain("Run every local GitHub-check wave");
      expect(output).toContain("Dry-run selector");
      expect(output).toContain("Emit the encoded tmpfs-reap/v1 report as JSON");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("rejects invalid positional choices and flag values before execution", () =>
    Effect.gen(function* () {
      const exits = yield* Effect.forEach(
        [
          ["github-checks", "not-a-mode"],
          ["profile", "config", "not-a-profile"],
          ["turbo-config-proof", "--selector", "not-a-selector"],
          ["residue-reap", "--qualification-views-keep", "not-an-integer"],
          ["residue-reap", "--session-max-age-days", "179"],
        ],
        (argv) => Effect.exit(runQualityCommand(argv)),
        { concurrency: 1 }
      );

      expect(A.every(exits, (exit) => exit._tag === "Failure")).toBe(true);

      const output = yield* consoleText();
      expect(output).toContain("not-a-mode");
      expect(output).toContain("not-a-profile");
      expect(output).toContain("not-a-selector");
      expect(output).toContain("not-an-integer");
      expect(output).toContain("The Codex session age limit must be at least 180 days");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );
});
