import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem"
import { ErrnoException } from "@beep/test-runner/internal/errno"

import { denied } from "./helpers.ts"

const manifest = "/repo/package.json"
const contents = '{"name":"fixture"}'
const seeded = MemoryFileSystem.makeWith({
  [manifest]: contents,
  "/repo/link": MemoryFileSystem.symlink("package.json")
})

it.effect("package.json reads reject a terminal dot through a file or its symlink", () =>
  Effect.gen(function* () {
    const fs = yield* seeded
    for (const path of [manifest, "/repo/link"]) {
      const actual = yield* fs.readFileString(path)
      assert.strictEqual(actual, contents)
      for (const suffix of ["/.", "/"]) {
        const invalid = path + suffix
        for (const operation of [
          Effect.asVoid(fs.stat(invalid)),
          Effect.asVoid(fs.lstat(invalid)),
          Effect.asVoid(fs.readFileString(invalid))
        ]) {
          const error = yield* Effect.flip(operation)
          assert.strictEqual(error.reason._tag, "BadResource")
          assert.instanceOf(error.reason.cause, ErrnoException)
          assert.strictEqual(error.reason.cause.code, "ENOTDIR")
        }
      }
    }
    const direct = yield* fs.readFileString("/repo/./package.json")
    assert.strictEqual(direct, contents)
  })
)

it.effect("a primitive read fault reaches a derived package.json read once and leaves the file intact", () =>
  Effect.gen(function* () {
    const base = yield* seeded
    const error = denied("readFile", manifest)
    const fs = MemoryFileSystem.makeFaulty(base, { readFile: MemoryFileSystem.failTimes(1, error) })
    const read = fs.readFileString(manifest)
    const failure = yield* Effect.flip(read)
    assert.strictEqual(failure, error)
    const retry = yield* read
    assert.strictEqual(retry, contents)
  })
)

it.effect("root renames check unresolved parents before EBUSY and leave the manifest intact", () =>
  Effect.gen(function* () {
    const fs = yield* seeded
    for (const [from, to] of [
      ["/", "/moved"],
      ["//", "/repo/moved"],
      [manifest, "/"],
      ["/missing", "/"],
      ["/repo", "/"]
    ] as const) {
      const error = yield* Effect.flip(fs.rename(from, to))
      assert.strictEqual(error.reason._tag, "Busy")
      assert.instanceOf(error.reason.cause, ErrnoException)
      assert.strictEqual(error.reason.cause.code, "EBUSY")
    }
    for (const [from, to] of [
      ["/missing/x", "/"],
      ["/", "/missing/x"]
    ] as const) {
      const error = yield* Effect.flip(fs.rename(from, to))
      assert.strictEqual(error.reason._tag, "NotFound")
    }
    const unchanged = yield* fs.readFileString(manifest)
    assert.strictEqual(unchanged, contents)
  })
)
