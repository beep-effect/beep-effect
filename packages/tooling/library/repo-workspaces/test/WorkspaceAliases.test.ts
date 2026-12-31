import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

const load = (name: string): Promise<unknown> => import(name)

it.effect("exposes the public memory filesystem without the runner's private seed alias", () =>
  Effect.gen(function* () {
    const api = yield* Effect.promise(() => load("@beep/test-runner/MemoryFileSystem"))
    expect(api).toHaveProperty("MemoryFileSystem")
    yield* Effect.promise(() =>
      expect(load("@beep/test-runner/internal/seed")).rejects.toThrow(/internal\/seed.*not exported/)
    )
  })
)
