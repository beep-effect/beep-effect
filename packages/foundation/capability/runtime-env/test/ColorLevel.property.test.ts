import { assert, describe, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { ColorLevel, fromEnv } from "@beep/runtime-env/ColorLevel"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const runs = { arbitrary: fcRuns(100) }

describe("ColorLevel.fromEnv", () => {
  it("honors forced color over NO_COLOR on a pipe in both call forms", () => {
    const env = { FORCE_COLOR: "2", NO_COLOR: "1" }
    assert.strictEqual(fromEnv(env, false), "256")
    assert.strictEqual(fromEnv(false)(env), "256")
    assert.strictEqual(fromEnv({ NO_COLOR: "1" }, true), "none")
  })
})

describe("ColorLevel schema property floor", () => {
  it.effect.prop(
    "ColorLevel: decode(encode(x)) equals x and never fails",
    [Arbitrary.schema(ColorLevel)],
    ([value]) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(ColorLevel)(value)
        const decoded = yield* S.decodeEffect(ColorLevel)(encoded)
        assert.isTrue(S.toEquivalence(ColorLevel)(decoded, value))
        const value1 = yield* S.encodeEffect(ColorLevel)(decoded)
        assert.deepStrictEqual(value1, encoded)
      }),
    runs
  )
})
