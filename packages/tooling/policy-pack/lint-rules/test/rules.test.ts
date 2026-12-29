import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertFailure } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Str from "effect/String";
import { LinterProcessError, validateLinterProcess } from "./codec.ts";

describe("native linter process outcomes", () => {
  for (const exitCode of [0, 1]) {
    it.effect(`accepts lint exit ${exitCode} with stderr`, () =>
      Effect.gen(function* () {
        const result = yield* Effect.sync(() =>
          Bun.spawnSync([
            "bun",
            "-e",
            `process.stdout.write("{}"); process.stderr.write("warning"); process.exit(${exitCode})`,
          ])
        );
        const accepted = yield* validateLinterProcess(result);
        expect(accepted.exitCode).toBe(exitCode);
        expect(accepted.stderr.toString()).toBe("warning");
      })
    );
  }

  it.effect("retains abnormal exit status and both diagnostic streams", () =>
    Effect.gen(function* () {
      const result = yield* Effect.sync(() =>
        Bun.spawnSync([
          "bun",
          "-e",
          'process.stdout.write("partial report"); process.stderr.write("invalid configuration"); process.exit(2)',
        ])
      );
      const result1 = yield* Effect.result(validateLinterProcess(result));
      assertFailure(
        result1,
        LinterProcessError.make({
          exitCode: 2,
          stdout: "partial report",
          stderr: "invalid configuration",
          signal: O.none(),
          timedOut: false,
          outputTruncated: false,
        })
      );
    })
  );

  for (const { name, ...termination } of [
    { name: "timeout", exitedDueToTimeout: true },
    { name: "buffer limit", exitedDueToMaxBuffer: true },
    { name: "signal", signalCode: "SIGTERM" as const },
    { name: "numeric signal", signalCode: 15 },
  ]) {
    it.effect(`rejects interrupted output ${name}`, () =>
      Effect.gen(function* () {
        const result = yield* Effect.sync(() => Bun.spawnSync(["bun", "-e", 'process.stdout.write("{}");']));
        const interrupted = { ...result, ...termination };
        const result2 = yield* Effect.result(validateLinterProcess(interrupted));
        assertFailure(
          result2,
          LinterProcessError.make({
            exitCode: 0,
            stdout: "{}",
            stderr: "",
            signal: O.map(O.fromNullishOr(interrupted.signalCode), String),
            timedOut: name === "timeout",
            outputTruncated: name === "buffer limit",
          })
        );
      })
    );
  }
});

it.effect("bounds abnormal subprocess stream diagnostics", () =>
  Effect.gen(function* () {
    const result = yield* Effect.sync(() =>
      Bun.spawnSync([
        "bun",
        "-e",
        'process.stdout.write("x".repeat(5000)); process.stderr.write("y".repeat(5000)); process.exit(2)',
      ])
    );
    const result3 = yield* Effect.result(validateLinterProcess(result));
    assertFailure(
      result3,
      LinterProcessError.make({
        exitCode: 2,
        stdout: Str.repeat(4096)("x"),
        stderr: Str.repeat(4096)("y"),
        signal: O.none(),
        timedOut: false,
        outputTruncated: false,
      })
    );
  })
);
