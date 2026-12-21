import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { CiCommandError } from "@beep/repo-cli/commands/Ci/Ci.errors";
import { ciBinaryCommand } from "@beep/repo-cli/commands/Ci/CiBinary";
import * as Recording from "@beep/repo-cli/commands/Ci/CiLaneRecording";
import { CiLaneRecordingRequest, CiLaneSelfCommand } from "@beep/repo-cli/commands/Ci/CiLaneRecording";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "@effect/vitest";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeCommandTestLayer } from "./support/CommandTest.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const originalArgv = process.argv;
const record = vi.spyOn(Recording, "recordCiLaneStep");

const run = Command.runWith(ciBinaryCommand, { version: "0.0.0" });
const environment = (values: Readonly<Record<string, unknown>>) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(values));
const expectedArgs = [
  ["--option", "warn-dirty", "false", "flake", "check", "--all-systems"],
  ["--option", "warn-dirty", "false", "develop", "--command", "echo", "Dev shell OK"],
];

beforeEach(() => {
  record.mockReset();
  record.mockImplementation(() => Effect.undefined);
});

afterEach(() => {
  process.argv = originalArgv;
});

afterAll(() => {
  record.mockRestore();
});

it.layer(Layer.provideMerge(NodeCommandTestLayer, MemoryFileSystem.layerWith({ [`${process.cwd()}/bun.lock`]: "" })), {
  timeout: "10 seconds",
})("registered Nix command", (it) => {
  it.effect.each([{}, { GITHUB_ACTIONS: "false" }, { GITHUB_ACTIONS: "true", BEEP_CI_LANE_RECORDED: "1" }])(
    "dispatches both Nix steps without recording for markers %j",
    (markers) =>
      Effect.gen(function* () {
        const spawner = ScriptedSpawner.make(() => ({ exit: 0 }));
        yield* run(["ci", "nix"]).pipe(environment(markers), provideSpawner(spawner));
        expect(A.map(spawner.spawns, (spawn) => [spawn.command, spawn.args])).toEqual(
          A.map(expectedArgs, (args) => ["nix", args])
        );
        expect(record).not.toHaveBeenCalled();
      })
  );

  it.effect.each([
    {
      entry: "/fixture/packages/tooling/tool/cli/src/bin-ci.ts",
      args: ["/fixture/packages/tooling/tool/cli/src/bin-ci.ts", "ci", "nix"],
    },
    { entry: "/$bunfs/root/beep", args: ["ci", "nix"] },
  ])("records the hosted Nix child using the executable form for $entry", ({ entry, args }) =>
    Effect.gen(function* () {
      process.argv = [process.execPath, entry];
      const spawner = ScriptedSpawner.make(() => ({ exit: 0 }));
      const repoRoot = yield* findRepoRoot();
      yield* run(["ci", "nix"]).pipe(environment({ GITHUB_ACTIONS: "true" }), provideSpawner(spawner));
      expect(record).toHaveBeenCalledExactlyOnceWith(
        CiLaneRecordingRequest.make({
          repoRoot,
          lane: "nix",
          self: CiLaneSelfCommand.make({ command: process.execPath, args }),
        })
      );
      expect(spawner.spawns).toEqual([]);
    })
  );

  it.effect(
    "keeps running the shell after a flake spawn failure and reports the failed step",
    Effect.fnUntraced(function* () {
      const spawner = ScriptedSpawner.make((command, args) =>
        A.contains(args, "flake") ? ScriptedSpawner.notFound(command) : { exit: 0 }
      );
      const failed = yield* run(["ci", "nix"]).pipe(environment({}), provideSpawner(spawner), Effect.flip);
      expect(failed).toMatchObject({ _tag: "CliReportedExit", message: "Nix checks failed", exitCode: 1 });
      expect(A.map(spawner.spawns, (spawn) => spawn.args)).toEqual(expectedArgs);
      const errors = yield* TestConsole.errorLines;
      expect(errors).toContain("Failed to spawn ci:nix:flake-check.");
      expect(record).not.toHaveBeenCalled();
    })
  );

  it.effect(
    "collects both nonzero exits and preserves the first failing exit",
    Effect.fnUntraced(function* () {
      const spawner = ScriptedSpawner.make((_command, args) => ({ exit: A.contains(args, "flake") ? 5 : 3 }));
      const failed = yield* run(["ci", "nix"]).pipe(environment({}), provideSpawner(spawner), Effect.flip);
      expect(failed).toMatchObject({ _tag: "CliReportedExit", exitCode: 5 });
      expect(A.map(spawner.spawns, (spawn) => spawn.args)).toEqual(expectedArgs);
      expect(record).not.toHaveBeenCalled();
    })
  );

  it.effect(
    "reports a missing hosted executable entrypoint before recording or spawning",
    Effect.fnUntraced(function* () {
      process.argv = [process.execPath];
      const spawner = ScriptedSpawner.make(() => ({ exit: 0 }));
      const failed = yield* run(["ci", "nix"]).pipe(
        environment({ GITHUB_ACTIONS: "true" }),
        provideSpawner(spawner),
        Effect.flip
      );
      expect(failed).toMatchObject({
        _tag: "CliReportedExit",
        message: "[ci] Missing Nix command entrypoint.",
        exitCode: 1,
      });
      expect(record).not.toHaveBeenCalled();
      expect(spawner.spawns).toEqual([]);
    })
  );

  it.effect(
    "reports a recorder failure without falling through to an unrecorded lane",
    Effect.fnUntraced(function* () {
      process.argv = [process.execPath, "/fixture/bin-ci.ts"];
      record.mockImplementation(() => Effect.fail(CiCommandError.make({ message: "Nix recorder unavailable." })));
      const spawner = ScriptedSpawner.make(() => ({ exit: 0 }));
      const failed = yield* run(["ci", "nix"]).pipe(
        environment({ GITHUB_ACTIONS: "true" }),
        provideSpawner(spawner),
        Effect.flip
      );
      expect(failed).toMatchObject({ _tag: "CliReportedExit", message: "[ci] Nix recorder unavailable.", exitCode: 1 });
      const errors = yield* TestConsole.errorLines;
      expect(errors).toContain("[ci] Nix recorder unavailable.");
      expect(record).toHaveBeenCalledOnce();
      expect(spawner.spawns).toEqual([]);
    })
  );

  it.effect(
    "reports an absent checkout root before recording or spawning",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const spawner = ScriptedSpawner.make(() => ({ exit: 0 }));
      const failed = yield* run(["ci", "nix"]).pipe(
        environment({ GITHUB_ACTIONS: "true" }),
        Effect.provideService(
          FileSystem.FileSystem,
          FileSystem.FileSystem.of({
            ...fs,
            exists: Effect.fn("FileSystem.FileSystem.exists")(() => Effect.succeed(false)),
          })
        ),
        provideSpawner(spawner),
        Effect.flip
      );
      expect(failed).toMatchObject({
        _tag: "CliReportedExit",
        message: "[ci] Failed to locate repository root.",
        exitCode: 1,
      });
      expect(record).not.toHaveBeenCalled();
      expect(spawner.spawns).toEqual([]);
    })
  );
});
