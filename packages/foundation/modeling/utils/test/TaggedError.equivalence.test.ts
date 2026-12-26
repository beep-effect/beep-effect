import { it } from "@beep/test-runner";
import * as FileSystem from "@beep/utils/FileSystem";
import * as NodeUrl from "@beep/utils/NodeUrl";
import { describe, expect } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";

class DifferentTagError extends S.TaggedError<DifferentTagError, { readonly brand: unique symbol }>()(
  "DifferentTagError",
  { module: S.tag("node:fs") }
) {}

const captureEffectDefect = (effect: Effect.Effect<unknown>) =>
  effect.pipe(
    Effect.exit,
    Effect.map((exit) => (Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit.value))
  );

const expectPrivateEquivalence = (first: unknown, second: unknown, different: unknown): void => {
  const schema = P.isObject(first) ? Reflect.get(first, "constructor") : first;
  expect(
    S.isSchema(schema),
    "the Node handles resolve lazily after getBuiltinModule is disabled; an earlier test file sharing the module instance would already have populated them"
  ).toBe(true);

  if (S.isSchema(schema)) {
    const same = S.toEquivalence(schema);
    expect(same(first, second)).toBe(true);
    expect(same(first, different)).toBe(false);
  }
};

describe("@beep/utils outside a Node-compatible runtime", () => {
  it.effect("reports the missing Node builtin as one tagged defect or one typed failure", () =>
    Effect.gen(function* () {
      const descriptor = Reflect.getOwnPropertyDescriptor(globalThis.process, "getBuiltinModule");
      Reflect.defineProperty(globalThis.process, "getBuiltinModule", {
        configurable: true,
        value: () => undefined,
      });

      try {
        const fileSystemFirst = yield* captureEffectDefect(FileSystem.existsSync("missing"));
        const fileSystemSecond = yield* captureEffectDefect(FileSystem.existsSync("missing"));
        const urlFailure = yield* Effect.flip(NodeUrl.toFileUrl("/tmp/one"));

        expectPrivateEquivalence(fileSystemFirst, fileSystemSecond, DifferentTagError.make({ module: "node:fs" }));
        expect(urlFailure.message).toContain("node:url is not available in this runtime");
      } finally {
        if (P.isNotUndefined(descriptor)) {
          Reflect.defineProperty(globalThis.process, "getBuiltinModule", descriptor);
        }
      }
    })
  );
});
