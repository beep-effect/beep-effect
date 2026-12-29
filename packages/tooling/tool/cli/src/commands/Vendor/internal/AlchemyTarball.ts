/**
 * Reading and rebuilding the npm archives a repin keeps: the Effect tar codec, the runtime's gzip streams, and the digests
 * `sources.json` and `bun.lock` carry.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as O from "effect/Option"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"
import * as Base64 from "effect/encoding/Base64"
import * as Tar from "effect/encoding/Tar"

import { DomainError } from "@beep/repo-utils"

/**
 * One entry of an archive with its body read.
 *
 * @category models
 * @since 0.0.0
 */
export interface ArchiveEntry {
  readonly header: Tar.Header
  readonly body: Uint8Array
}

/**
 * An npm archive read whole: its entries in order, the folder they share, its manifest and its symbolic links.
 *
 * @category models
 * @since 0.0.0
 */
export interface Archive {
  readonly top: string
  readonly entries: ReadonlyArray<ArchiveEntry>
  readonly manifestRaw: string
  readonly links: ReadonlyArray<string>
}

const textDecoder = new TextDecoder("utf-8", { fatal: true })
const textEncoder = new TextEncoder()

const unsafePath = (path: string): boolean =>
  Str.startsWith("/")(path) ||
  Str.includes("\\")(path) ||
  A.some(Str.split(path, "/"), (segment) => segment === ".." || segment === ".")

const topOf = (path: string): string => A.headNonEmpty(Str.split(path, "/"))

const withinTop = (path: string, top: string): string => Str.slice(Str.length(top) + 1)(path)

const transformed =
  (transform: () => CompressionStream | DecompressionStream, failure: string) =>
  (bytes: Uint8Array): Effect.Effect<Uint8Array, DomainError> =>
    Stream.fromReadableStream({
      evaluate: () => Stream.toReadableStream(Stream.make(new Uint8Array(bytes))).pipeThrough(transform()),
      onError: DomainError.newCause(failure)
    }).pipe(Stream.mkUint8Array)

/**
 * Unpack gzip bytes with the runtime's `DecompressionStream`.
 *
 * **Example** (Unpack what gzip packed)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { gunzip, gzip } from "@beep/repo-cli/test/Vendor"
 *
 * const program = Effect.map(Effect.flatMap(gzip(new Uint8Array([1, 2, 3])), gunzip), (bytes) => bytes.length)
 * Effect.runPromise(program).then(console.log) // 3
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const gunzip = transformed(() => new DecompressionStream("gzip"), "The archive is not gzip")

/**
 * Pack bytes with the runtime's `CompressionStream`, whose gzip has no time in its header, so the same input gives
 * the same output.
 *
 * **Example** (Pack twice, get the same bytes)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { gzip } from "@beep/repo-cli/test/Vendor"
 *
 * const data = new TextEncoder().encode("alchemy")
 * const program = Effect.map(Effect.all([gzip(data), gzip(data)]), ([a, b]) => a.join() === b.join())
 * Effect.runPromise(program).then(console.log) // true
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const gzip = transformed(() => new CompressionStream("gzip"), "The archive could not be packed")

/**
 * The SHA-256 of bytes in lowercase hexadecimal.
 *
 * **Example** (Digest nothing)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Digest from "effect/crypto/Digest"
 * import { sha256Hex } from "@beep/repo-cli/test/Vendor"
 *
 * const program = sha256Hex(new Uint8Array()).pipe(Effect.provide(Digest.layerWebCrypto))
 * console.log(program) // Effect
 * ```
 *
 * @param bytes - The bytes to digest.
 * @returns The digest as 64 lowercase hex characters.
 * @category digests
 * @since 0.0.0
 */
export const sha256Hex = (bytes: Uint8Array): Effect.Effect<string, never, Digest.Digest> =>
  Effect.flatMap(Digest.Digest, (digest) => digest.digestHex(Digest.sha256, bytes))

/**
 * The integrity `bun.lock` records for bytes: `sha512-` and the base64 SHA-512.
 *
 * **Example** (Digest nothing)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Digest from "effect/crypto/Digest"
 * import { sha512Integrity } from "@beep/repo-cli/test/Vendor"
 *
 * const program = sha512Integrity(new Uint8Array()).pipe(Effect.provide(Digest.layerWebCrypto))
 * console.log(program) // Effect
 * ```
 *
 * @param bytes - The bytes to digest.
 * @returns The `sha512-` integrity of the bytes.
 * @category digests
 * @since 0.0.0
 */
export const sha512Integrity = (bytes: Uint8Array): Effect.Effect<string, never, Digest.Digest> =>
  Effect.flatMap(Digest.Digest, (digest) =>
    Effect.map(digest.digest(Digest.sha512, bytes), (hash) => `sha512-${Base64.encode(hash)}`)
  )

const readEntries = (tar: Uint8Array): Effect.Effect<ReadonlyArray<ArchiveEntry>, DomainError> =>
  Stream.make(tar).pipe(
    Stream.pipeThroughChannel(Tar.decode()),
    Stream.mapEffect((entry) =>
      Effect.map(Stream.mkUint8Array(entry.body), (body) => ({ header: entry.header, body }))
    ),
    Stream.runCollect,
    Effect.mapError(DomainError.newCauseMessage("The archive is not a tar archive"))
  )

/**
 * Read a gzip npm archive: every entry under one folder, only files, folders and symbolic links, no path that leaves
 * the folder, and a `package.json` directly in it.
 *
 * **Example** (Read an archive)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { readArchive, writeArchive } from "@beep/repo-cli/test/Vendor"
 *
 * const program = Effect.flatMap(
 *   writeArchive([{ header: { path: "package/package.json", type: "File", typeflag: "0", size: 2, mode: 0o644, uid: 0, gid: 0, uname: "", gname: "", mtime: new Date(0), pax: {} }, body: new TextEncoder().encode("{}") }]),
 *   readArchive
 * )
 * Effect.runPromise(Effect.map(program, (archive) => archive.manifestRaw)).then(console.log) // "{}"
 * ```
 *
 * @category decoding
 * @since 0.0.0
 */
export const readArchive = Effect.fn("RepoCli.Vendor.readArchive")(function* (gz: Uint8Array) {
  const entries = yield* Effect.flatMap(gunzip(gz), readEntries)
  const first = yield* Effect.fromOption(A.head(entries)).pipe(
    Effect.mapError(() => DomainError.newMessage("The archive is empty"))
  )
  const top = topOf(first.header.path)
  const strange = A.findFirst(
    entries,
    ({ header }) =>
      unsafePath(header.path) ||
      topOf(header.path) !== top ||
      (header.type !== "File" && header.type !== "Directory" && header.type !== "Symlink")
  )
  if (O.isSome(strange)) {
    const { path, type } = strange.value.header
    return yield* DomainError.newMessage(`The archive holds ${path} (${type}), which a repin does not keep`)
  }
  const manifestPath = `${top}/package.json`
  const manifest = yield* Effect.fromOption(
    A.findFirst(entries, ({ header }) => header.type === "File" && header.path === manifestPath)
  ).pipe(Effect.mapError(() => DomainError.newMessage(`The archive has no ${manifestPath}`)))
  const manifestRaw = yield* Effect.try({
    try: () => textDecoder.decode(manifest.body),
    catch: DomainError.newCause(`${manifestPath} is not UTF-8`)
  })
  const links = pipe(
    A.filter(entries, ({ header }) => header.type === "Symlink"),
    A.map(({ header }) => withinTop(header.path, top))
  )
  return { top, entries, manifestRaw, links } satisfies Archive
})

/**
 * Write entries as a gzip tar archive in their order, each with its own header fields, packed with {@link gzip}.
 *
 * **Example** (Write one file)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { writeArchive } from "@beep/repo-cli/test/Vendor"
 *
 * const header = { path: "package/a.txt", type: "File", typeflag: "0", size: 1, mode: 0o644, uid: 0, gid: 0, uname: "", gname: "", mtime: new Date(0), pax: {} } as const
 * Effect.runPromise(writeArchive([{ header, body: new Uint8Array([97]) }])).then((bytes) => console.log(bytes.length > 0)) // true
 * ```
 *
 * @param entries - The entries with their headers and bodies.
 * @returns The gzip archive.
 * @category encoding
 * @since 0.0.0
 */
export const writeArchive = (entries: ReadonlyArray<ArchiveEntry>): Effect.Effect<Uint8Array, DomainError> =>
  Stream.fromIterable(
    A.map(entries, ({ header, body }) => {
      const options = {
        mode: header.mode,
        uid: header.uid,
        gid: header.gid,
        uname: header.uname,
        gname: header.gname,
        mtime: header.mtime,
        pax: header.pax
      }
      return header.type === "Directory"
        ? Tar.directory(header.path, options)
        : header.type === "Symlink"
          ? Tar.symlink(header.path, header.linkTarget ?? "", options)
          : Tar.file(header.path, body, options)
    })
  ).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.mapError(DomainError.newCauseMessage("The archive could not be written")),
    Effect.flatMap(gzip)
  )

/**
 * The archive a repin keeps: the same entries in the same order, the manifest replaced and the symbolic links left
 * out.
 *
 * **Example** (Keep an archive with a new manifest)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { keptArchive, readArchive, writeArchive } from "@beep/repo-cli/test/Vendor"
 *
 * const header = { path: "package/package.json", type: "File", typeflag: "0", size: 2, mode: 0o644, uid: 0, gid: 0, uname: "", gname: "", mtime: new Date(0), pax: {} } as const
 * const program = Effect.gen(function* () {
 *   const archive = yield* readArchive(yield* writeArchive([{ header, body: new TextEncoder().encode("{}") }]))
 *   const kept = yield* readArchive(yield* keptArchive('{"a":1}')(archive))
 *   return kept.manifestRaw
 * })
 * Effect.runPromise(program).then(console.log) // '{"a":1}'
 * ```
 *
 * @param manifestRaw - The text of the manifest the kept archive holds.
 * @returns A function from the archive as read to the kept archive's bytes.
 * @category encoding
 * @since 0.0.0
 */
export const keptArchive =
  (manifestRaw: string) =>
  (archive: Archive): Effect.Effect<Uint8Array, DomainError> => {
    const manifestPath = `${archive.top}/package.json`
    const body = textEncoder.encode(manifestRaw)
    return writeArchive(
      pipe(
        A.filter(archive.entries, ({ header }) => header.type !== "Symlink"),
        A.map((entry) =>
          entry.header.path === manifestPath ? { header: { ...entry.header, size: body.length }, body } : entry
        )
      )
    )
  }
