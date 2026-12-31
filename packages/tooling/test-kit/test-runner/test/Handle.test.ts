import { assert, describe, it } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"

import { MemoryFileSystem, MemoryFileSystemOptions } from "@beep/test-runner/MemoryFileSystem"
import { runNode, syscallForMethod } from "@beep/test-runner/internal/ports"

import { denied, thrown } from "./helpers.ts"

describe("MemoryFileSystem.makeHandle", () => {
  it.effect("returns every view over one volume, seeded", () =>
    Effect.gen(function* () {
      const handle = yield* MemoryFileSystem.makeHandle({ "/a.txt": "a" })
      yield* handle.fileSystem.writeFileString("/b.txt", "b")
      assert.deepStrictEqual(handle.volume.paths(), ["/a.txt", "/b.txt"])
    })
  )

  it.effect("makeHandle() builds an empty volume", () =>
    Effect.gen(function* () {
      const { volume } = yield* MemoryFileSystem.makeHandle()
      assert.deepStrictEqual(volume.paths(), [])
    })
  )

  it.effect("handle.layer provides FileSystem, Volume and Path over the SAME volume, stable across builds", () =>
    Effect.gen(function* () {
      const handle = yield* MemoryFileSystem.makeHandle()
      const first = yield* Layer.build(handle.layer)
      yield* Context.get(first, FileSystem.FileSystem).writeFileString("/w.txt", "w")
      const second = yield* Layer.build(handle.layer)
      const seen = [
        Context.get(second, MemoryFileSystem.Volume).text("/w.txt"),
        Context.get(second, Path.Path).join("/a", "b")
      ] as const
      assert.deepStrictEqual(seen, ["w", "/a/b"])
      assert.strictEqual(handle.volume.text("/w.txt"), "w")
    })
  )

  it.effect("with faults: fileSystem is faulted, inspection remains available", () =>
    Effect.gen(function* () {
      assert.isDefined(MemoryFileSystemOptions.make({ faults: () => ({}) }))
      const handle = yield* MemoryFileSystem.makeHandle(
        {},
        MemoryFileSystemOptions.make({ faults: { writeFile: (path) => Effect.fail(denied("writeFile", path)) } })
      )
      assert.isFalse(handle.volume.has("/x.txt"))
      const error = yield* Effect.flip(handle.fileSystem.writeFileString("/x.txt", "x"))
      assert.strictEqual(error.reason._tag, "PermissionDenied")
    })
  )

  it.effect("fails typed on a contradictory seed", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(MemoryFileSystem.makeHandle({ "/a": "file", "/a/b": "child" }))
      assert.strictEqual(error.reason._tag, "AlreadyExists")
    })
  )
})

describe("MemoryFileSystem.makeHandle — the volume half", () => {
  it.effect("the value-level pair shares one volume, seeded or bare", () =>
    Effect.gen(function* () {
      const bare = yield* MemoryFileSystem.makeHandle()
      yield* bare.fileSystem.writeFileString("/direct.txt", "by value")
      assert.strictEqual(bare.volume.text("/direct.txt"), "by value")

      const seeded = yield* MemoryFileSystem.makeHandle({ "/seed.txt": "seeded" })
      assert.strictEqual(seeded.volume.text("/seed.txt"), "seeded")
      assert.isFalse(seeded.volume.has("/direct.txt"), "the two pairs are independent volumes")
      assert.isFalse(bare.volume.has("/seed.txt"))
    })
  )

  it.effect("makeHandle fails typed on a contradictory seed", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(MemoryFileSystem.makeHandle({ "/a": "file", "/a/b": "child" }))
      assert.strictEqual(error._tag, "PlatformError")
      assert.strictEqual(error.reason._tag, "AlreadyExists")
    })
  )
})

describe("MemoryFileSystem.makeSync", () => {
  it("builds synchronously at describe scope with root", () => {
    const vol = MemoryFileSystem.makeSync({ "package.json": "{}" }, { root: "/ws-1/repo" })
    assert.strictEqual(vol.volume.text("/ws-1/repo/package.json"), "{}")
  })

  it("a contradictory seed throws a node-shaped error synchronously", () => {
    const e = thrown(() => MemoryFileSystem.makeSync({ "/a": "x", "/a/b": "y" }))
    assert.strictEqual(
      e.code,
      "EEXIST",
      'seeding "/a/b" runs a recursive mkdir over the file "/a": EEXIST, as mkdirSync({ recursive: true }) reports it'
    )
    assert.strictEqual(e.syscall, "mkdir", "node's syscall for the failing seed step, never the Effect method name")
    assert.strictEqual(e.path, "/a")
    assert.notStrictEqual(e.name, "FiberFailure")
    assert.strictEqual(e._tag, "NodeErrno")
    assert.strictEqual(e.name, "Error")
    assert.strictEqual(e.errno, -17)
    assert.strictEqual(e.message, "EEXIST: file already exists, mkdir '/a'")
  })

  it("each seed step reports node's syscall: an invalid directory mode fails in chmod", () => {
    const e = thrown(() => MemoryFileSystem.makeSync({ "/d": MemoryFileSystem.directory({ mode: -1 }) }))
    assert.strictEqual(e.code, "EINVAL")
    assert.strictEqual(e.syscall, "chmod")
  })

  it("a bad root is EINVAL, node-shaped, naming the root", () => {
    const e = thrown(() => MemoryFileSystem.makeSync({ a: "" }, { root: "ws" }))
    assert.strictEqual(e.code, "EINVAL")
    assert.strictEqual(e.syscall, "seed")
    assert.strictEqual(e.path, "ws")
    assert.include(String(e.message), "'ws'")
    assert.strictEqual(e._tag, "NodeErrno")
    assert.strictEqual(e.name, "Error")
    assert.strictEqual(e.errno, -22)
    assert.strictEqual(e.message, "EINVAL: invalid argument, seed 'ws'")
  })

  it("a bad seed key is EINVAL naming the key in the path slot and the message", () => {
    const e = thrown(() => MemoryFileSystem.makeSync({ "/abs.txt": "" }, { root: "/ws" }))
    assert.strictEqual(e.code, "EINVAL")
    assert.strictEqual(e.path, "/abs.txt")
    assert.include(String(e.message), "'/abs.txt'")
  })

  it.effect("layer is stable across builds: two programs, one volume", () =>
    Effect.gen(function* () {
      const vol = MemoryFileSystem.makeSync()
      const write = Effect.fnUntraced(function* () {
        const context = yield* Layer.build(vol.layer)
        const path = Context.get(context, Path.Path)
        yield* Context.get(context, FileSystem.FileSystem).makeDirectory(path.join("/data", "repo"), {
          recursive: true
        })
      })
      const read = Effect.fnUntraced(function* () {
        const build2 = yield* Layer.build(vol.layer)
        return yield* Context.get(build2, FileSystem.FileSystem).exists("/data/repo")
      })
      yield* write()
      const read3 = yield* read()
      assert.isTrue(read3)
      assert.isTrue(vol.volume.isDirectory("/data/repo"))
    })
  )
})

describe("runNode", () => {
  it("unknown methods retain their syscall name", () => {
    assert.strictEqual(syscallForMethod("customRead"), "customRead")
  })
  it("rethrows a defect unchanged rather than converting it to an errno", () => {
    const defect = new Error("boom")
    const e = thrown(() => runNode(Effect.die(defect), () => ({ syscall: "open", path: "/x" })))
    assert.strictEqual(e, defect)
  })

  it("translates a typed filesystem failure even when a defect precedes it", () => {
    const cause = Cause.combine(Cause.die(new Error("earlier")), Cause.fail(denied("open", "/x")))
    const failure = thrown(() => runNode(Effect.failCause(cause), () => ({ syscall: "open", path: "/x" })))
    assert.strictEqual(failure.code, "EACCES")
    assert.strictEqual(failure.syscall, "open")
    assert.strictEqual(failure.path, "/x")
  })

  it("preserves interruption and empty causes without assigning an errno", () => {
    const run = runNode(() => ({ syscall: "open", path: "/x" }))
    const interrupted = thrown(() => run(Effect.failCause(Cause.interrupt(1))))
    const empty = thrown(() => run(Effect.failCause(Cause.empty)))
    assert.strictEqual(interrupted.message, "All fibers interrupted without error")
    assert.strictEqual(empty.message, "Empty cause")
    assert.isUndefined(interrupted.code)
    assert.isUndefined(empty.code)
  })

  it("a typed failure without an errno cause takes its code from the tag", () => {
    const code = (tag: "NotFound" | "AlreadyExists" | "PermissionDenied" | "Unknown") =>
      thrown(() =>
        runNode(Effect.fail(PlatformError.systemError({ _tag: tag, module: "FileSystem", method: "m" })), () => ({
          syscall: "mkdir",
          path: "/x"
        }))
      ).code
    assert.strictEqual(code("NotFound"), "ENOENT")
    assert.strictEqual(code("AlreadyExists"), "EEXIST")
    assert.strictEqual(code("PermissionDenied"), "EACCES")
    assert.strictEqual(code("Unknown"), "EIO")
  })

  it("a BadArgument is EINVAL", () => {
    const bad = PlatformError.badArgument({ module: "FileSystem", method: "m", description: "d" })
    assert.strictEqual(thrown(() => runNode(Effect.fail(bad), () => ({ syscall: "mkdir", path: "/x" }))).code, "EINVAL")
  })
})
