import { assert, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { MemoryFileSystem, MemoryFileSystemSeedEntry } from "@beep/test-runner/MemoryFileSystem"

it.effect("seed modes fail at the filesystem boundary for both file and directory entries", () =>
  Effect.gen(function* () {
    for (const entry of [
      MemoryFileSystem.file("x", { mode: Number.NaN }),
      MemoryFileSystem.directory({ mode: Infinity })
    ]) {
      const seed = { "/entry": entry }
      const refusedInput = yield* Effect.isFailure(S.decodeEffect(MemoryFileSystemSeedEntry)(entry))
      const refusedOutput = yield* Effect.isFailure(S.encodeEffect(MemoryFileSystemSeedEntry)(entry))
      assert.isTrue(refusedInput)
      assert.isTrue(refusedOutput)
      const failure = yield* Effect.flip(MemoryFileSystem.makeWith(seed))
      assert.strictEqual(failure.reason._tag, "BadArgument")
      assert.throws(() => MemoryFileSystem.makeSync(seed), /EINVAL/)
    }
  })
)

it.effect("the utility class has no instance state even under reflective construction", () =>
  Effect.sync(() => {
    assert.strictEqual(Object.getPrototypeOf(Reflect.construct(MemoryFileSystem, [])), MemoryFileSystem.prototype)
  })
)

it.effect("invalid seed times retain the BadArgument-to-EINVAL translation", () =>
  Effect.sync(() => {
    assert.throws(
      () => MemoryFileSystem.makeSync({ "/file": MemoryFileSystem.file("content", { mtime: Number.NaN }) }),
      /EINVAL/
    )
  })
)

it.layer(MemoryFileSystem.layerWith({ "/dir/file.txt": "x", "/dir/nested/inner.txt": "y" }), {
  timeout: "30 seconds"
})((it) =>
  it.effect("readDirectoryEntries reports each entry's own type and refuses a file path", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      yield* fs.symlink("/dir/file.txt", "/dir/link")
      const entries = yield* fs.readDirectoryEntries("/dir")
      const typeOf = (name: string) =>
        A.findFirst(entries, (entry) => entry.name === name).pipe(O.map((entry) => entry.type))
      assert.deepStrictEqual(typeOf("file.txt"), O.some("File"))
      assert.deepStrictEqual(typeOf("link"), O.some("SymbolicLink"))
      assert.deepStrictEqual(typeOf("nested"), O.some("Directory"))
      const failure = yield* Effect.flip(fs.readDirectoryEntries("/dir/file.txt"))
      assert.include(failure.message, "BadResource: FileSystem.readDirectoryEntries")
    })
  )
)
