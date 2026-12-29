import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import * as Package from "@beep/review-domain"

describe("@beep/review-domain", () => {
  it.effect("resolves the package entry point through its alias", () =>
    Effect.sync(() => {
      expect(Package).toBeTypeOf("object")
    })
  )
})
