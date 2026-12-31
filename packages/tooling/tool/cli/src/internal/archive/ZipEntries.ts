/**
 * Bounded reads of in-memory zip archives through `effect/encoding/Zip`.
 *
 * **Details**
 *
 * Entries are read from their local headers in archive order. Every body is
 * inflated to reach the next entry, so every inflated byte counts against
 * `maxTotalBytes`, and the read fails once the archive inflates past it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Bytes from "effect/Bytes"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Zip from "effect/encoding/Zip"

import { $RepoCliId } from "../RepoCliId.ts"

const $I = $RepoCliId.create("internal/archive/ZipEntries")

const ByteCount = S.Int.check(S.isGreaterThanOrEqualTo(0))

/**
 * One zip entry as read: its path, its inflated size, and its content when it
 * was kept.
 *
 * **Example** (An entry that was not kept)
 *
 * ```ts
 * import { ZipEntryRead } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(ZipEntryRead.make({ path: "logs/1.log", size: 12, content: undefined }).size) // 12
 * ```
 *
 * @category models
 */
export class ZipEntryRead extends S.Opaque<ZipEntryRead, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.String,
    size: ByteCount,
    content: S.UndefinedOr(S.Uint8Array)
  }).pipe(
    $I.annoteSchema("ZipEntryRead", {
      description: "One zip entry as read: its path, its inflated size and, when kept, its content."
    })
  )
) {}

/**
 * The archive inflated past the bytes the caller allows.
 *
 * **Example** (Inspect the archive limit)
 *
 * ```ts
 * import { ZipInflateLimit } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(new ZipInflateLimit({ maxTotalBytes: 4096 }).maxTotalBytes) // 4096
 * ```
 *
 * @category errors
 */
export class ZipInflateLimit extends S.TaggedError<ZipInflateLimit, { readonly brand: unique symbol }>(
  $I`ZipInflateLimit`
)(
  "ZipInflateLimit",
  { maxTotalBytes: ByteCount },
  $I.annoteError<ZipInflateLimit>("ZipInflateLimit", {
    description: "A zip archive inflated past the total bytes its reader allows."
  })
) {}

type ZipReadOptions = {
  readonly keep: (path: string) => boolean
  readonly maxKeptEntryBytes: number
  readonly maxKeptTotalBytes?: number | undefined
  readonly maxTotalBytes: number
}

/**
 * Read every entry of a zip archive, keeping the content of the files `keep`
 * selects that inflate to at most `maxKeptEntryBytes`, while the kept content
 * stays within `maxKeptTotalBytes`.
 *
 * **Details**
 *
 * An entry that would take the kept total past `maxKeptTotalBytes` is still
 * read and sized, but its content is dropped.
 *
 * **Example** (Read an archive)
 *
 * ```ts
 * import { readZipEntries } from "@beep/repo-cli/test/SharedInternals"
 * import * as Effect from "effect/Effect"
 *
 * const read = readZipEntries(new Uint8Array(), { keep: () => true, maxKeptEntryBytes: 1024, maxTotalBytes: 4096 })
 * console.log(Effect.isEffect(read)) // true
 * ```
 *
 * @category utilities
 */
export const readZipEntries = Effect.fnUntraced(function* (
  bytes: Uint8Array,
  options: ZipReadOptions
): Effect.fn.Return<ReadonlyArray<ZipEntryRead>, Zip.ZipError | ZipInflateLimit> {
  const entries: Array<ZipEntryRead> = []
  let total = 0
  let keptTotal = 0
  const keptRoom = () =>
    Math.min(options.maxKeptEntryBytes, (options.maxKeptTotalBytes ?? Number.POSITIVE_INFINITY) - keptTotal)
  yield* Stream.make(bytes).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.runForEach((entry) => {
      const kept = entry.header.type === "File" && options.keep(entry.header.path)
      const chunks: Array<Uint8Array> = []
      let size = 0
      return entry.body.pipe(
        Stream.runForEachArray((parts) => {
          for (const part of parts) {
            size += part.length
            total += part.length
            if (total > options.maxTotalBytes) {
              return Effect.fail(ZipInflateLimit.make({ maxTotalBytes: options.maxTotalBytes }))
            }
            if (kept && size <= keptRoom()) chunks.push(part)
          }
          return Effect.void
        }),
        Effect.map(() => {
          const content = kept && size <= keptRoom() ? Bytes.concat(chunks) : undefined
          if (content !== undefined) keptTotal += size
          entries.push(
            ZipEntryRead.make({
              path: entry.header.path,
              size,
              content
            })
          )
        })
      )
    })
  )
  return entries
})

/**
 * The `[path, content]` pairs of the entries a read kept, in archive order.
 *
 * **Example** (Pair kept entries with their paths)
 *
 * ```ts
 * import { keptEntries, ZipEntryRead } from "@beep/repo-cli/test/SharedInternals"
 *
 * const read = [
 *   ZipEntryRead.make({ path: "a.json", size: 2, content: new Uint8Array([123, 125]) }),
 *   ZipEntryRead.make({ path: "b.log", size: 3, content: undefined }),
 * ]
 * console.log(keptEntries(read).map(([path]) => path)) // ["a.json"]
 * ```
 *
 * @category utilities
 */
export const keptEntries = (entries: ReadonlyArray<ZipEntryRead>): ReadonlyArray<readonly [string, Uint8Array]> =>
  A.flatMap(entries, (entry) => (entry.content === undefined ? [] : [[entry.path, entry.content] as const]))
