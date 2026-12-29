import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import * as Package from "@beep/alchemy-aws-extras"

describe("@beep/alchemy-aws-extras", () => {
  it.effect("resolves the package entry point through its alias", () =>
    Effect.sync(() => {
      expect(Package).toBeTypeOf("object")
    })
  )
})
