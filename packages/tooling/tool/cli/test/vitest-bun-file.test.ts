import { NodeServices } from "@effect/platform-node"
import { expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"

import { it } from "@beep/test-runner"

it.layer(NodeServices.layer)("Bun file shim", (it) => {
  it.effect("writes UTF-8 byte lengths and reads JSON and binary slices", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped()
      const file = path.join(root, "sample")
      const bytes = yield* Effect.promise(() => Bun.write(file, '"é"'))
      expect(bytes).toBe(4)
      const json = yield* Effect.promise(() => Bun.file(file).json())
      expect(json).toBe("é")
      const view = new Uint8Array([1, 2, 3, 4]).subarray(1, 3)
      const written = yield* Effect.promise(() => Bun.write(file, view))
      expect(written).toBe(2)
      const binary = yield* Effect.promise(() => Bun.file(file).arrayBuffer())
      expect(new Uint8Array(binary)).toEqual(new Uint8Array([2, 3]))
      const size = yield* Effect.promise(() => Bun.write(file, new Blob(["blob"])))
      expect(size).toBe(4)
      const text = yield* Effect.promise(() => Bun.file(file).text())
      expect(text).toBe("blob")
    })
  )

  it.effect("preserves filesystem errors when the destination is a directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.makeTempDirectoryScoped()
      const failure = yield* Effect.promise(() => Bun.write(root, "no").catch((error: unknown) => error))
      expect(P.hasProperty(failure, "code") && failure.code).toBe("EISDIR")
    })
  )
})
