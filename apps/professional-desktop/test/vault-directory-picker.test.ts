import { it } from "@beep/test-runner";
import * as O from "@beep/utils/Option";
import { assert, describe } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { fcDeepSweepActive, vitestCoverageRunActive } from "../../../vitest.shared.ts";
import { pickVaultDirectoryOnHost } from "../src/intake/VaultDirectoryPickerOrchestrator";

const encoder = new TextEncoder();
const pickerLayerTimeout = vitestCoverageRunActive || fcDeepSweepActive ? "5 minutes" : "10 seconds";

const mockHandle = (result: { stdout?: string; code?: number }) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(result.code ?? 0)),
    exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({
      _tag: "Exited",
      code: ChildProcessSpawner.ExitCode(result.code ?? 0),
    }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout: Stream.make(encoder.encode(result.stdout ?? "")),
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });

const spawnNotFound = PlatformError.systemError({
  _tag: "NotFound",
  module: "ChildProcess",
  method: "spawn",
  cause: new Error("executable not found"),
});

const mockSpawnerLayer = (
  handler: (command: ChildProcess.StandardCommand) => { stdout?: string; code?: number } | "missing"
): Layer.Layer<ChildProcessSpawner.ChildProcessSpawner> =>
  Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make((command) => {
      if (!ChildProcess.isStandardCommand(command)) return Effect.die("Expected a standard picker command");
      const result = handler(command);
      return result === "missing" ? Effect.fail(spawnNotFound) : Effect.succeed(mockHandle(result));
    })
  );

describe("pickVaultDirectoryOnHost", () => {
  it.layer(
    mockSpawnerLayer((command) => {
      assert.strictEqual(command.command, "kdialog");
      assert.deepStrictEqual(command.args, [
        "--title",
        "Select workspace vault",
        "--getexistingdirectory",
        "/home/user",
      ]);
      assert.strictEqual(command.options.stdin, "ignore");
      assert.strictEqual(command.options.stdout, "pipe");
      assert.strictEqual(command.options.stderr, "ignore");
      return { stdout: "/home/user/vault1\n" };
    }),
    { timeout: pickerLayerTimeout }
  )("with a kdialog selection", (it) => {
    it.effect(
      "returns the picked path from kdialog stdout",
      Effect.fnUntraced(function* () {
        const selected = yield* pickVaultDirectoryOnHost("/home/user");
        assert.deepStrictEqual(selected, O.some("/home/user/vault1"));
      })
    );
  });

  it.layer(
    mockSpawnerLayer(() => ({ code: 1 })),
    { timeout: pickerLayerTimeout }
  )("with a cancelled dialog", (it) => {
    it.effect(
      "returns None",
      Effect.fnUntraced(function* () {
        const selected = yield* pickVaultDirectoryOnHost("/home/user");
        assertNone(selected);
      })
    );
  });

  it.layer(
    mockSpawnerLayer(() => ({ stdout: "  \n" })),
    { timeout: pickerLayerTimeout }
  )("with a clean exit but no selection", (it) => {
    it.effect(
      "returns None",
      Effect.fnUntraced(function* () {
        const selected = yield* pickVaultDirectoryOnHost("/home/user");
        assertNone(selected);
      })
    );
  });

  it.layer(
    mockSpawnerLayer((command) => (command.command === "kdialog" ? "missing" : { stdout: "/home/user/vault2\n" })),
    { timeout: pickerLayerTimeout }
  )("with kdialog missing and zenity available", (it) => {
    it.effect(
      "falls back to zenity",
      Effect.fnUntraced(function* () {
        const selected = yield* pickVaultDirectoryOnHost("/home/user");
        assert.deepStrictEqual(selected, O.some("/home/user/vault2"));
      })
    );
  });

  it.layer(
    mockSpawnerLayer(() => "missing"),
    { timeout: pickerLayerTimeout }
  )("with no picker command available", (it) => {
    it.effect(
      "fails with a client-safe error",
      Effect.fnUntraced(function* () {
        const error = yield* pickVaultDirectoryOnHost("/home/user").pipe(Effect.flip);
        assert.strictEqual(error._tag, "VaultDirectoryPickError");
        assert.strictEqual(error.message, "Native folder dialog unavailable on this host.");
      })
    );
  });
});
