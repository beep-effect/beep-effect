/**
 * Shared helpers for pinned Free Law Project data archives.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as NodeZlib from "node:zlib";
import { A, O, Str } from "@beep/utils";
import * as NodeStream from "@effect/platform-node/NodeStream";
import * as Effect from "effect/Effect";
import * as Tar from "effect/encoding/Tar";
import { constant, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as R from "effect/Record";
import * as Stream from "effect/Stream";
import { SyncDataToTsError } from "../SyncDataToTs.errors.ts";
import { formatJson } from "./Source.ts";
import type { SyncDataFetchedSource } from "./Source.ts";

/**
 * Assert that a fetched archive matches its pinned SHA-256 digest.
 *
 * @param options - Pinned digest and fetched source to validate.
 * @returns The fetched source when its digest matches the pin.
 * @category validation
 * @since 0.0.0
 */
export const assertPinnedArchive = (options: {
  readonly targetId: string;
  readonly source: SyncDataFetchedSource;
  readonly expectedSha256: string;
}): Effect.Effect<SyncDataFetchedSource, SyncDataToTsError> =>
  options.source.sha256 === options.expectedSha256
    ? Effect.succeed(options.source)
    : Effect.fail(
        SyncDataToTsError.make({
          message: `SHA-256 mismatch for ${options.source.url}: expected ${options.expectedSha256}, received ${options.source.sha256}.`,
          targetId: options.targetId,
        })
      );

const GZIP_MAGIC = [0x1f, 0x8b];
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const MAX_DECOMPRESSION_RATIO = 1000;
const archiveTextDecoder = new TextDecoder("utf-8", { ignoreBOM: true });

const startsWithMagic =
  (magic: ReadonlyArray<number>) =>
  (bytes: Uint8Array): boolean =>
    bytes.byteLength >= magic.length && A.every(magic, (byte, index) => bytes[index] === byte);

const inflateArchive = (bytes: Uint8Array, inflater: () => NodeZlib.Gunzip | NodeZlib.ZstdDecompress) =>
  Stream.make(bytes).pipe(
    NodeStream.pipeThroughSimple(inflater),
    Stream.mapAccumEffect(constant(0), (inflated: number, chunk: Uint8Array) => {
      const total = inflated + chunk.byteLength;
      const ratio = total / bytes.byteLength;
      return ratio > MAX_DECOMPRESSION_RATIO
        ? Effect.fail(`max decompression ratio exceeded: ${ratio.toFixed(2)} > ${MAX_DECOMPRESSION_RATIO}`)
        : Effect.succeed([total, [chunk]] as const);
    })
  );

const archiveTarBytes = (bytes: Uint8Array) =>
  Match.value(bytes).pipe(
    Match.when(startsWithMagic(GZIP_MAGIC), () => inflateArchive(bytes, NodeZlib.createGunzip)),
    Match.when(startsWithMagic(ZSTD_MAGIC), () => inflateArchive(bytes, NodeZlib.createZstdDecompress)),
    Match.orElse(() => Stream.make(bytes))
  );

/**
 * Extract selected UTF-8 files from a tar archive by unique path suffix.
 *
 * **Details**
 *
 * A gzip or zstd archive is decompressed as it streams, failing once it inflates past 1000 times its compressed
 * size. Only the entries whose path ends with a requested suffix are read into memory, and an archive that decodes to
 * zero bytes fails like an unreadable one.
 *
 * @param options - Archive bytes, required paths, and error context.
 * @returns The extracted UTF-8 text keyed by requested path suffix.
 * @category parsing
 * @since 0.0.0
 */
export const extractArchiveTextEntries = Effect.fn("FreeLawProject.extractArchiveTextEntries")(function* (options: {
  readonly targetId: string;
  readonly bytes: Uint8Array;
  readonly pathSuffixes: ReadonlyArray<string>;
  readonly errorMessage?: string;
}): Effect.fn.Return<Readonly<Record<string, string>>, SyncDataToTsError> {
  const message = options.errorMessage ?? "Failed to extract pinned Free Law Project archive.";
  const extractionFailure = (file: O.Option<string>) => (cause: unknown) =>
    SyncDataToTsError.make({
      message,
      targetId: options.targetId,
      cause,
      ...O.getSomesStruct({ file }),
    });
  const matchingSuffix = (path: string) =>
    A.findFirst(options.pathSuffixes, (suffix) => {
      const rootRelativeSuffix = Str.startsWith("/")(suffix) ? Str.slice(1)(suffix) : suffix;
      return path === rootRelativeSuffix || Str.endsWith(`/${rootRelativeSuffix}`)(path);
    });
  const collectEntry = <E>(entries: Readonly<Record<string, string>>, entry: Tar.Entry<E>) =>
    O.match(matchingSuffix(entry.header.path), {
      onNone: () => Effect.succeed(entries),
      onSome: (suffix) =>
        R.has(entries, suffix)
          ? Effect.fail(
              SyncDataToTsError.make({
                message: `Archive contains duplicate entry for ${suffix}.`,
                targetId: options.targetId,
                file: entry.header.path,
              })
            )
          : Stream.mkUint8Array(entry.body).pipe(
              Effect.mapBoth({
                onSuccess: (body) => R.set(entries, suffix, archiveTextDecoder.decode(body)),
                onFailure: extractionFailure(O.some(entry.header.path)),
              })
            ),
    });
  const entries = yield* archiveTarBytes(options.bytes).pipe(
    Stream.filter((chunk) => chunk.byteLength > 0),
    Stream.orElseIfEmpty(() => Stream.fail("The archive decodes to zero bytes.")),
    Stream.pipeThroughChannel(Tar.decode()),
    Stream.mapError(extractionFailure(O.none())),
    Stream.runFoldEffect(R.empty<string, string>, collectEntry)
  );
  const missing = A.filter(options.pathSuffixes, (suffix) => !R.has(entries, suffix));
  if (A.isReadonlyArrayNonEmpty(missing)) {
    return yield* SyncDataToTsError.make({
      message: `Archive is missing required entries: ${A.join(missing, ", ")}.`,
      targetId: options.targetId,
    });
  }
  return entries;
});

/**
 * Render an internal generated module that decodes canonical JSON through Effect Schema.
 *
 * @param options - Export name, JSON value, and refresh command to render.
 * @returns A deterministic TypeScript module containing the encoded JSON.
 * @category formatting
 * @since 0.0.0
 */
export const renderUnknownJsonModule = (options: {
  readonly exportName: string;
  readonly value: unknown;
  readonly refreshCommand: string;
}): string => {
  const encodedJsonText = pipe(options.value, formatJson, formatJson, Str.trimEnd);

  return `/**
 * Generated from a pinned Free Law Project data archive.
 *
 * Refresh with \`${options.refreshCommand}\`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Result from "effect/Result";
import * as S from "effect/Schema";

const decodeJson = S.decodeUnknownResult(S.fromJsonString(S.Unknown));

/**
 * Schema-decoded generated data.
 *
 * @category constants
 * @since 0.0.0
 */
export const ${options.exportName}: unknown = Result.getOrThrow(decodeJson(${encodedJsonText}));
`;
};
