import { InvalidIntegrityHashError } from "@beep/npm-spec/IntegrityHash";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

it.effect("integrity failures describe the input and expected grammar", () =>
  Effect.sync(() => {
    assert.include(InvalidIntegrityHashError.make({ input: "bad" }).message, 'Invalid integrity hash "bad"');
  })
);
