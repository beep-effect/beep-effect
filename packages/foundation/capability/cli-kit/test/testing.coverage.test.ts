import { TestTerminal as DirectTerminal } from "@beep/cli-kit/TestTerminal";
import { TestTerminal } from "@beep/cli-kit/testing";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

it.effect("testing entrypoint reexports the terminal implementation", () =>
  Effect.sync(() => {
    assert.strictEqual(TestTerminal, DirectTerminal);
  })
);
