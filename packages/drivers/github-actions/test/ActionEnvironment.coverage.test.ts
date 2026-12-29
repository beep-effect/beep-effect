import { ActionEnvironment, ActionEnvironmentError } from "@beep/github-actions/ActionEnvironment";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { assert, it } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

it.layer(ActionEnvironment.layerFrom({ X: "", RUNNER_DEBUG: "0" }).pipe(Layer.provide(MemoryFileSystem.layer)), {
  timeout: "30 seconds",
})((it) => {
  it.effect("empty values and a present non-debug flag remain absent and disabled", () =>
    Effect.gen(function* () {
      const env = yield* ActionEnvironment;
      const gotOptional = yield* env.getOptional("X");
      assertNone(gotOptional);
      const isDebug1 = yield* env.isDebug;
      assert.isFalse(isDebug1);
      assert.strictEqual((yield* Effect.flip(env.get("X"))).reason, "missing");
    })
  );
});
it.layer(ActionEnvironment.layer.pipe(Layer.provide(MemoryFileSystem.layer)), { timeout: "30 seconds" })((it) => {
  it.effect("the live layer reads the environment of the process", () =>
    Effect.gen(function* () {
      const env = yield* ActionEnvironment;
      const underVitest = yield* env.get("VITEST");
      assert.strictEqual(underVitest, "true");
    })
  );
});
it.effect("malformed environment diagnostics allow missing detail", () =>
  Effect.sync(() => {
    assert.strictEqual(
      ActionEnvironmentError.make({ reason: "malformed", variable: "X" }).message,
      'Environment variable "X" is malformed'
    );
    assert.strictEqual(
      ActionEnvironmentError.make({ reason: "malformed", variable: "X", detail: "bad" }).message,
      'Environment variable "X" is malformed: bad'
    );
  })
);
