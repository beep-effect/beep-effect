import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { CliColor } from "@beep/cli-kit/CliColor"

it.effect("CliColor retains its runtime class identity", () =>
  Effect.sync(() => {
    assert.isTrue(Reflect.construct(CliColor, []) instanceof CliColor)
  })
)
