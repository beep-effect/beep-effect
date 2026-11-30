/**
 * Bounded reads of in-memory zip archives through `effect/encoding/Zip`.
 *
 * **Details**
 *
 * Entries are read from their local headers in archive order. Every body is
 * inflated to reach the next entry, so every inflated byte counts against
 * `maxTotalBytes`, and the read fails once the archive inflates past it.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as Bytes from "effect/Bytes";
import * as Effect from "effect/Effect";
import * as Zip from "effect/encoding/Zip";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";

const $I = $RepoCliId.create("internal/archive/ZipEntries");

const ByteCount = S.Int.check(S.isGreaterThanOrEqualTo(0));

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
 * @internal
 * @category models
 * @since 0.0.0
 */
export class ZipEntryRead extends S.Class<ZipEntryRead, { readonly brand: unique symbol }>($I`ZipEntryRead`)(
  {
    path: S.String,
    size: ByteCount,
    content: S.UndefinedOr(S.Uint8Array),
  },
  $I.annote("ZipEntryRead", {
    description: "One zip entry as read: its path, its inflated size and, when kept, its content.",
  })
) {}

/**
 * The archive inflated past the bytes the caller allows.
 *
 * @internal
 * @category errors
 * @since 0.0.0
 */
export class ZipInflateLimit extends S.TaggedError<ZipInflateLimit, { readonly brand: unique symbol }>(
  $I`ZipInflateLimit`
)(
  "ZipInflateLimit",
  { maxTotalBytes: ByteCount },
  $I.annoteError<ZipInflateLimit>("ZipInflateLimit", {
    description: "A zip archive inflated past the total bytes its reader allows.",
  })
) {}

/**
 * Which entries a read keeps, and how many bytes it may inflate.
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export interface ZipReadOptions {
  readonly keep: (path: string) => boolean;
  readonly maxKeptEntryBytes: number;
  readonly maxTotalBytes: number;
}

/**
 * Read every entry of a zip archive, keeping the content of the files `keep`
 * selects that inflate to at most `maxKeptEntryBytes`.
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
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const readZipEntries = Effect.fnUntraced(function* (
  bytes: Uint8Array,
  options: ZipReadOptions
): Effect.fn.Return<ReadonlyArray<ZipEntryRead>, Zip.ZipError | ZipInflateLimit> {
  const entries: Array<ZipEntryRead> = [];
  let total = 0;
  yield* Stream.make(bytes).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.runForEach((entry) => {
      const kept = entry.header.type === "File" && options.keep(entry.header.path);
      const chunks: Array<Uint8Array> = [];
      let size = 0;
      return entry.body.pipe(
        Stream.runForEachArray((parts) => {
          for (const part of parts) {
            size += part.length;
            total += part.length;
            if (total > options.maxTotalBytes) {
              return Effect.fail(ZipInflateLimit.make({ maxTotalBytes: options.maxTotalBytes }));
            }
            if (kept && size <= options.maxKeptEntryBytes) chunks.push(part);
          }
          return Effect.void;
        }),
        Effect.map(() => {
          entries.push(
            ZipEntryRead.make({
              path: entry.header.path,
              size,
              content: kept && size <= options.maxKeptEntryBytes ? Bytes.concat(chunks) : undefined,
            })
          );
        })
      );
    })
  );
  return entries;
});
