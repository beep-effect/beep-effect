import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import * as Package from "@beep/infra-ci-runners"

describe("@beep/infra-ci-runners", () => {
  it.effect("resolves the package entry point through its alias", () =>
    Effect.sync(() => {
      expect(Package).toBeTypeOf("object")
    })
  )
})
