import { NodeServices } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"

import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem"

import { errnoCases } from "../ErrnoParityContract.ts"
import { fileSystemCases } from "../FileSystemContract.ts"

layer(NodeServices.layer, { timeout: "30 seconds" })((it) => {
  it.effect("the reference resolves a link it created on the host temp volume", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const madeTempDirectoryScoped = yield* fs.makeTempDirectoryScoped({ prefix: "memfs-node-" })
      const d = yield* fs.realPath(madeTempDirectoryScoped)
      yield* fs.writeFileString(`${d}/target.txt`, "x")
      yield* fs.symlink(`${d}/target.txt`, `${d}/link`)
      const realPath1 = yield* fs.realPath(`${d}/link`)
      assert.strictEqual(
        realPath1,
        `${d}/target.txt`,
        "both contracts lean on POSIX links; the host temp volume must create and resolve them natively"
      )
      const readLink2 = yield* fs.readLink(`${d}/link`)
      assert.strictEqual(readLink2, `${d}/target.txt`)
    })
  )

  describe("FileSystem (node), the reference a disagreeing memory run is wrong against, in scoped os.tmpdir()", () =>
    fileSystemCases(it))
  describe(
    "FileSystem errno parity (node), not concurrent so a just-closed fd is never reused by another test",
    { concurrent: false },
    () => errnoCases(it, "node")
  )
})

layer(NodeServices.layer)((it) => {
  it.effect("realPath matches the pinned Node adapter while ordinary reads traverse links before dot-dot", () =>
    Effect.gen(function* () {
      const host = yield* FileSystem.FileSystem
      const memory = yield* MemoryFileSystem.make
      const temp = yield* host.makeTempDirectoryScoped()
      const root = yield* host.realPath(temp)
      for (const fs of [host, memory]) {
        yield* fs.makeDirectory(`${root}/dir/sub`, { recursive: true })
        yield* fs.writeFileString(`${root}/package.json`, "root")
        yield* fs.writeFileString(`${root}/dir/package.json`, "nested")
        yield* fs.symlink("dir/sub", `${root}/link`)
        const nested = yield* fs.readFileString(`${root}/link/../package.json`)
        assert.strictEqual(nested, "nested")
      }
      for (const suffix of [
        "missing/..",
        "link/..",
        "link/../package.json",
        "package.json/.",
        "package.json/",
        "package.json/x/..",
        "link/."
      ]) {
        const path = `${root}/${suffix}`
        const expected = yield* host.realPath(path)
        const actual = yield* memory.realPath(path)
        assert.strictEqual(actual, expected, suffix)
      }
    })
  )
})
