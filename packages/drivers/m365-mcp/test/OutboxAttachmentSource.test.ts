import * as NodeCrypto from "@effect/platform-node/NodeCrypto"
import * as NodePath from "@effect/platform-node/NodePath"
import { assert, describe, expectTypeOf } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as S from "effect/Schema"

import { OutboxAttachmentPolicy, OutboxAttachmentSource } from "@beep/m365-mcp"
import { OUTBOX_DEFAULT_MAX_ATTACHMENTS } from "@beep/m365-mcp/OutboxAttachmentSource"
import { it } from "@beep/test-runner"
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem"

const PlatformLayer = Layer.mergeAll(MemoryFileSystem.layer, NodePath.layer, NodeCrypto.layer)

const FIPS_180_2_ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
const encoder = new TextEncoder()

const stage = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const madeTempDirectoryScoped = yield* fs.makeTempDirectoryScoped({ prefix: "outbox-attachments-" })
  const base = yield* fs.realPath(madeTempDirectoryScoped)
  const root = path.join(base, "root")
  const outside = path.join(base, "outside")
  const sibling = path.join(base, "root-evil")
  yield* Effect.forEach(
    [root, outside, sibling, path.join(root, "folder")],
    (directory) => fs.makeDirectory(directory, { recursive: true }),
    { concurrency: 1 }
  )
  yield* fs.writeFile(path.join(root, "abc.txt"), encoder.encode("abc"))
  yield* fs.writeFile(path.join(root, "big.bin"), new Uint8Array(64).fill(7))
  yield* fs.writeFile(path.join(root, "empty.txt"), new Uint8Array(0))
  yield* Effect.forEach(
    ["NOTICE", "letter.PDF", "draft.docx", "mail.msg", "scan.jpg", "clip.mp4", "file.unknownext"],
    (name) => fs.writeFile(path.join(root, name), encoder.encode("synthetic")),
    { concurrency: 1 }
  )
  yield* fs.writeFile(path.join(outside, "secret.txt"), encoder.encode("synthetic"))
  yield* fs.writeFile(path.join(sibling, "sibling.txt"), encoder.encode("synthetic"))
  yield* fs.symlink(path.join(outside, "secret.txt"), path.join(root, "escape"))
  yield* fs.symlink(path.join(root, "abc.txt"), path.join(root, "alias"))
  return { at: (name: string) => path.join(root, name), outside, root, sibling }
})

const resolveWith = Effect.fnUntraced(function* (policy: OutboxAttachmentPolicy, paths: ReadonlyArray<string>) {
  const context = yield* Layer.build(OutboxAttachmentSource.layer(policy))
  return yield* Context.get(context, OutboxAttachmentSource).resolve(paths)
})

const denied = (method: string) =>
  Effect.fail(PlatformError.systemError({ _tag: "PermissionDenied", method, module: "FileSystem" }))

const reasonOnFileSystem = Effect.fnUntraced(function* (
  policy: OutboxAttachmentPolicy,
  paths: ReadonlyArray<string>,
  faults: (fs: FileSystem.FileSystem) => Partial<FileSystem.FileSystem>
) {
  const fs = yield* FileSystem.FileSystem
  return yield* reasonWith(policy, paths).pipe(
    Effect.provideService(FileSystem.FileSystem, FileSystem.FileSystem.of({ ...fs, ...faults(fs) }))
  )
})

const reasonWith = (policy: OutboxAttachmentPolicy, paths: ReadonlyArray<string>) =>
  resolveWith(policy, paths).pipe(
    Effect.flip,
    Effect.map((error) => error.reason)
  )

describe("@beep/m365-mcp outbox attachment source", () => {
  it.effect(
    "defaults to twenty attachments in both constructed and decoded policies",
    Effect.fnUntraced(function* () {
      const input = { roots: ["/staging"] as const }
      expectTypeOf(OUTBOX_DEFAULT_MAX_ATTACHMENTS).toEqualTypeOf<number>()
      assert.strictEqual(OUTBOX_DEFAULT_MAX_ATTACHMENTS, 20)
      assert.strictEqual(OutboxAttachmentPolicy.make(input).maxAttachments, 20)
      const decoded = yield* S.decodeEffect(OutboxAttachmentPolicy)(input)
      assert.strictEqual(decoded.maxAttachments, 20)
    })
  )

  it.layer(PlatformLayer, { timeout: "10 seconds" })("with a staged attachment root", (it) => {
    it.effect(
      "reads a file under the root and hashes its bytes",
      Effect.fnUntraced(function* () {
        const staged = yield* stage
        const policy = OutboxAttachmentPolicy.make({ roots: [staged.root] })

        const attachments = yield* resolveWith(policy, [staged.at("abc.txt"), staged.at("alias"), staged.at("big.bin")])

        assert.deepStrictEqual(
          A.map(attachments, (attachment) => [attachment.name, attachment.size, attachment.contentType]),
          [
            ["abc.txt", 3, "text/plain"],
            ["abc.txt", 3, "text/plain"],
            ["big.bin", 64, "application/octet-stream"]
          ]
        )
        assert.deepStrictEqual(
          A.map(A.take(attachments, 2), (attachment) => attachment.sha256),
          [FIPS_180_2_ABC_SHA256, FIPS_180_2_ABC_SHA256]
        )
        assert.deepStrictEqual(
          A.map(attachments, (attachment) => attachment.digest.sha256),
          A.map(attachments, (attachment) => attachment.sha256)
        )
      })
    )

    it.effect(
      "refuses relative paths, paths outside the roots, escaping symlinks and non-files",
      Effect.fnUntraced(function* () {
        const staged = yield* stage
        const policy = OutboxAttachmentPolicy.make({ roots: [staged.root] })
        const reason = (candidate: string) => reasonWith(policy, [candidate])

        const reason1 = yield* reason("abc.txt")
        assert.strictEqual(reason1, "not-absolute")
        const reason2 = yield* reason(`${staged.outside}/secret.txt`)
        assert.strictEqual(reason2, "outside-roots")
        const reason3 = yield* reason(`${staged.root}/../outside/secret.txt`)
        assert.strictEqual(reason3, "outside-roots")
        const reason4 = yield* reason(`${staged.sibling}/sibling.txt`)
        assert.strictEqual(reason4, "outside-roots", "a sibling sharing the root's name prefix is not under it")
        const reason5 = yield* reason(staged.at("escape"))
        assert.strictEqual(reason5, "outside-roots")
        const reason6 = yield* reason(staged.at("folder"))
        assert.strictEqual(reason6, "not-a-file")
        const reason7 = yield* reason(staged.root)
        assert.strictEqual(reason7, "outside-roots")
        const reason8 = yield* reason(staged.at("empty.txt"))
        assert.strictEqual(reason8, "empty")
        const reason9 = yield* reason(staged.at("missing.pdf"))
        assert.strictEqual(reason9, "unreadable")
      })
    )

    it.effect(
      "takes the content type from the extension in any case, and calls a file without a known one opaque bytes",
      Effect.fnUntraced(function* () {
        const staged = yield* stage

        const attachments = yield* resolveWith(OutboxAttachmentPolicy.make({ roots: [staged.root] }), [
          staged.at("letter.PDF"),
          staged.at("draft.docx"),
          staged.at("mail.msg"),
          staged.at("scan.jpg"),
          staged.at("clip.mp4"),
          staged.at("NOTICE"),
          staged.at("file.unknownext")
        ])

        assert.deepStrictEqual(
          A.map(attachments, (attachment) => [attachment.name, attachment.contentType]),
          [
            ["letter.PDF", "application/pdf"],
            ["draft.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
            ["mail.msg", "application/vnd.ms-outlook"],
            ["scan.jpg", "image/jpeg"],
            ["clip.mp4", "video/mp4"],
            ["NOTICE", "application/octet-stream"],
            ["file.unknownext", "application/octet-stream"]
          ]
        )
      })
    )

    it.effect(
      "refuses when the file system denies creating or inspecting the root, or inspecting or reading the file",
      Effect.fnUntraced(function* () {
        const staged = yield* stage
        const roots = [staged.root] as const
        const abc = staged.at("abc.txt")
        const policy = OutboxAttachmentPolicy.make({ roots })

        const uncreatableRoot = yield* reasonOnFileSystem(
          OutboxAttachmentPolicy.make({ createMissingRoots: true, roots }),
          [abc],
          () => ({ makeDirectory: () => denied("makeDirectory") })
        )
        const unreadableRoot = yield* reasonOnFileSystem(policy, [abc], () => ({ stat: () => denied("stat") }))
        const unreadableFile = yield* reasonOnFileSystem(policy, [abc], (fs) => ({
          stat: (path) => (path === abc ? denied("stat") : fs.stat(path))
        }))
        const unreadableBytes = yield* reasonOnFileSystem(policy, [abc], () => ({
          readFile: () => denied("readFile")
        }))

        assert.deepStrictEqual(
          [uncreatableRoot, unreadableRoot, unreadableFile, unreadableBytes],
          ["unreadable", "unreadable", "unreadable", "unreadable"]
        )
      })
    )

    it.effect(
      "refuses a file that grew past a limit between the size check and the read",
      Effect.fnUntraced(function* () {
        const staged = yield* stage
        const roots = [staged.root] as const
        const abc = staged.at("abc.txt")
        const grown = () => ({ readFile: () => Effect.succeed(new Uint8Array(64).fill(7)) })

        const pastFileLimit = yield* reasonOnFileSystem(
          OutboxAttachmentPolicy.make({ maxAttachmentBytes: 63, roots }),
          [abc],
          grown
        )
        const emptied = yield* reasonOnFileSystem(OutboxAttachmentPolicy.make({ roots }), [abc], () => ({
          readFile: () => Effect.succeed(new Uint8Array(0))
        }))
        const pastMessageLimit = yield* reasonOnFileSystem(
          OutboxAttachmentPolicy.make({ maxMessageAttachmentBytes: 100, roots }),
          [abc, abc],
          grown
        )

        assert.deepStrictEqual(
          [pastFileLimit, emptied, pastMessageLimit],
          ["too-large", "too-large", "total-too-large"]
        )
      })
    )

    it.effect(
      "enforces the per-file, count and total limits before reading",
      Effect.fnUntraced(function* () {
        const staged = yield* stage
        const roots = [staged.root] as const
        const abc = staged.at("abc.txt")

        const reasonWith10 = yield* reasonWith(OutboxAttachmentPolicy.make({ maxAttachmentBytes: 63, roots }), [
          staged.at("big.bin")
        ])
        assert.strictEqual(reasonWith10, "too-large")
        const reasonWith11 = yield* reasonWith(OutboxAttachmentPolicy.make({ maxAttachments: 2, roots }), [
          abc,
          abc,
          abc
        ])
        assert.strictEqual(reasonWith11, "too-many")
        const reasonWith12 = yield* reasonWith(OutboxAttachmentPolicy.make({ maxMessageAttachmentBytes: 66, roots }), [
          abc,
          staged.at("big.bin")
        ])
        assert.strictEqual(reasonWith12, "total-too-large")
        const resolvedWith = yield* resolveWith(OutboxAttachmentPolicy.make({ maxMessageAttachmentBytes: 67, roots }), [
          abc,
          staged.at("big.bin")
        ])
        assert.lengthOf(resolvedWith, 2)
        const reasonWith13 = yield* reasonWith(OutboxAttachmentPolicy.make({ roots }), [abc, staged.at("escape")])
        assert.strictEqual(reasonWith13, "outside-roots", "one bad path refuses the whole list")
      })
    )

    it.effect(
      "does not start with a root it cannot enforce, and creates only the default root",
      Effect.fnUntraced(function* () {
        const staged = yield* stage
        const fs = yield* FileSystem.FileSystem
        const missing = `${staged.root}/not-there`
        const build = (policy: OutboxAttachmentPolicy) => Layer.build(OutboxAttachmentSource.layer(policy))

        const missingRoot = yield* build(OutboxAttachmentPolicy.make({ roots: [missing] })).pipe(Effect.flip)
        const relativeRoot = yield* build(OutboxAttachmentPolicy.make({ roots: ["staging"] })).pipe(Effect.flip)
        const fileRoot = yield* build(OutboxAttachmentPolicy.make({ roots: [staged.at("abc.txt")] })).pipe(Effect.flip)
        const exists14 = yield* fs.exists(missing)
        assert.isFalse(exists14)
        yield* build(OutboxAttachmentPolicy.make({ createMissingRoots: true, roots: [missing] }))
        const created = yield* fs.stat(missing)

        assert.deepStrictEqual(
          [missingRoot.reason, relativeRoot.reason, fileRoot.reason],
          ["unreadable", "not-absolute", "not-a-file"]
        )
        assert.strictEqual(created.type, "Directory")
        assert.strictEqual(created.mode & 0o777, 0o700)
      })
    )
  })
})
