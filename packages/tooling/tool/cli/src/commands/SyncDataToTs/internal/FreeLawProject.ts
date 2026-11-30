/**
 * Shared helpers for pinned Free Law Project data archives.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as NodeZlib from "node:zlib";
import { A, O, Str } from "@beep/utils";
import * as Bytes from "effect/Bytes";
import * as Effect from "effect/Effect";
import * as Tar from "effect/encoding/Tar";
import { pipe } from "effect/Function";
import * as R from "effect/Record";
import * as Stream from "effect/Stream";
import { SyncDataToTsError } from "../SyncDataToTs.errors.ts";
import { formatJson } from "./Source.ts";
import type { SyncDataFetchedSource } from "./Source.ts";

const utf8 = new TextDecoder();

const isGzip = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b;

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

/**
 * Extract selected UTF-8 files from a tar archive by unique path suffix.
 *
 * **Details**
 *
 * A gzip-compressed archive is inflated first; any other input is read as a
 * plain tar archive.
 *
 * @param options - Archive bytes, required paths, and error context.
 * @returns The extracted UTF-8 text keyed by requested path suffix.
 * @category parsing
 * @since 0.0.0
 */
export const extractArchiveTextEntries = Effect.fnUntraced(function* (options: {
  readonly targetId: string;
  readonly bytes: Uint8Array;
  readonly pathSuffixes: ReadonlyArray<string>;
  readonly errorMessage?: string;
}): Effect.fn.Return<Readonly<Record<string, string>>, SyncDataToTsError> {
  const failure = (message: string, cause?: unknown, file?: string) =>
    SyncDataToTsError.make({
      message,
      targetId: options.targetId,
      ...O.getSomesStruct({
        cause: O.fromUndefinedOr(cause),
        file: O.fromUndefinedOr(file),
      }),
    });
  const extractionFailure = (cause: unknown) =>
    failure(options.errorMessage ?? "Failed to extract pinned Free Law Project archive.", cause);
  const matchingSuffix = (path: string) =>
    A.findFirst(options.pathSuffixes, (suffix) => {
      const rootRelativeSuffix = Str.startsWith("/")(suffix) ? Str.slice(1)(suffix) : suffix;
      return path === rootRelativeSuffix || Str.endsWith(`/${rootRelativeSuffix}`)(path);
    });
  const archive = yield* Effect.try({
    try: () => (isGzip(options.bytes) ? NodeZlib.gunzipSync(options.bytes) : options.bytes),
    catch: extractionFailure,
  });
  let entries = R.empty<string, string>();
  yield* Stream.make(archive).pipe(
    Stream.pipeThroughChannel(Tar.decode()),
    Stream.mapError(extractionFailure),
    Stream.runForEach((entry) =>
      O.match(matchingSuffix(entry.header.path), {
        onNone: () => Effect.void,
        onSome: (suffix) =>
          R.has(entries, suffix)
            ? Effect.fail(failure(`Archive contains duplicate entry for ${suffix}.`, undefined, entry.header.path))
            : entry.body.pipe(
                Stream.runCollect,
                Effect.mapBoth({
                  onFailure: (cause) =>
                    failure(
                      options.errorMessage ?? "Failed to extract pinned Free Law Project archive.",
                      cause,
                      entry.header.path
                    ),
                  onSuccess: (chunks) => {
                    entries = R.set(entries, suffix, utf8.decode(Bytes.concat(chunks)));
                  },
                })
              ),
      })
    )
  );
  const missing = A.filter(options.pathSuffixes, (suffix) => !R.has(entries, suffix));
  if (A.isReadonlyArrayNonEmpty(missing)) {
    return yield* failure(`Archive is missing required entries: ${A.join(missing, ", ")}.`);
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
