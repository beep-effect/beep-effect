import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as R from "effect/Record"

import { CommandNeutralizer } from "@beep/github-commands/CommandNeutralizer"

import { deliberatelyInvalid } from "./deliberatelyInvalid.ts"

describe("CommandNeutralizer runtime construction", () => {
  it.effect("reflective construction creates a stateless instance and preserves static neutralization", () =>
    Effect.sync(() => {
      const instance = new (deliberatelyInvalid<new () => CommandNeutralizer>(CommandNeutralizer))()
      assert.strictEqual(Object.getPrototypeOf(instance), CommandNeutralizer.prototype)
      assert.deepStrictEqual(R.keys(instance), [])
      assert.strictEqual(
        CommandNeutralizer.text("::error::x\rprefix ##[warning]y"),
        "\u200b::error::x\nprefix ##\u200b[warning]y"
      )
    })
  )
})
