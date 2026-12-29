import { ActionEnvironment } from "@beep/github-actions/ActionEnvironment";
import { isWindowsRunner } from "@beep/github-actions/internal/runner";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

it.layer(MemoryFileSystem.layer, { timeout: 10000 })("runner dependencies", (it) => {
  it.effect("runner defaults and case-insensitive Windows lookup", () =>
    Effect.gen(function* () {
      const absent = yield* ActionEnvironment.makeTest({ RUNNER_OS: "" });
      const isWindowsRunner1 = yield* isWindowsRunner(absent);
      assert.strictEqual(isWindowsRunner1, false);
      const windows = yield* ActionEnvironment.makeTest({ RUNNER_OS: "wInDoWs" });
      const isWindowsRunner2 = yield* isWindowsRunner(windows);
      assert.strictEqual(isWindowsRunner2, true);
    })
  );
});
