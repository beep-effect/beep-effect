/**
 * Windows Recycle Bin `$I` metadata parsing and `$I`/`$R` name classification.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { A, Str } from "@beep/utils";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { constant, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { CorpusCommandError } from "./CorpusRestore.errors.ts";
import { RecycleBinOriginal } from "./internal/RecycleBin.schemas.ts";
import type { RecycleBinEntryKind } from "./internal/RecycleBin.schemas.ts";

const headerBytes = 24;
const v1PathBytes = 520;
const v2PathLengthOffset = 24;
const v2PathOffset = 28;
const filetimeUnixEpochDiff = BigInt("116444736000000000");
const filetimeTicksPerMillisecond = BigInt(10_000);
const maxDateMilliseconds = BigInt(8_640_000_000_000_000);
const recycleBinNamePattern = /^\$([IR])([^.]+.*)$/u;
const utf16Decoder = new TextDecoder("utf-16le");

const decodeRecycleBinOriginal = S.decodeUnknownEffect(RecycleBinOriginal);

const metadataParseError = (message: string): CorpusCommandError =>
  CorpusCommandError.make({ message: `Invalid $I recycle-bin metadata: ${message}` });

const readUtf16PathUntilNul = (bytes: Uint8Array): string => {
  const decoded = utf16Decoder.decode(bytes);
  const nulIndex = O.getOrElse(Str.indexOf("\u0000")(decoded), constant(-1));
  return nulIndex === -1 ? decoded : Str.slice(0, nulIndex)(decoded);
};

const filetimeToIso = (filetime: bigint): Effect.Effect<string, CorpusCommandError> => {
  const epochMilliseconds = (filetime - filetimeUnixEpochDiff) / filetimeTicksPerMillisecond;
  return epochMilliseconds > maxDateMilliseconds || epochMilliseconds < -maxDateMilliseconds
    ? Effect.fail(metadataParseError(`deletion FILETIME ${filetime} is outside the representable date range`))
    : DateTime.makeUnsafe(Number(epochMilliseconds)).pipe(DateTime.formatIso, Effect.succeed);
};

const originalNameFromPath = (originalPath: string): string =>
  pipe(
    originalPath,
    Str.split(/[\\/]/u),
    A.filter(Str.isNonEmpty),
    A.last,
    O.getOrElse(() => originalPath)
  );

const v1Path = (bytes: Uint8Array): Effect.Effect<string, CorpusCommandError> =>
  bytes.length < headerBytes + v1PathBytes
    ? Effect.fail(metadataParseError(`v1 record needs ${headerBytes + v1PathBytes} bytes, found ${bytes.length}`))
    : Effect.succeed(readUtf16PathUntilNul(bytes.subarray(headerBytes, headerBytes + v1PathBytes)));

const v2Path = (bytes: Uint8Array, view: DataView): Effect.Effect<string, CorpusCommandError> => {
  if (bytes.length < v2PathOffset) {
    return Effect.fail(metadataParseError(`v2 record needs at least ${v2PathOffset} bytes, found ${bytes.length}`));
  }
  const pathCharacters = view.getUint32(v2PathLengthOffset, true);
  const pathEnd = v2PathOffset + pathCharacters * 2;
  return bytes.length < pathEnd
    ? Effect.fail(
        metadataParseError(`v2 record declares ${pathCharacters} path characters but holds ${bytes.length} bytes`)
      )
    : Effect.succeed(readUtf16PathUntilNul(bytes.subarray(v2PathOffset, pathEnd)));
};

/**
 * Parse one `$I` recycle-bin metadata file into its recovered original facts.
 *
 * **Details**
 *
 * Supports format v1 (Windows Vista-8.1, fixed 520-byte path) and v2
 * (Windows 10+, length-prefixed path).
 *
 * **Example** (Parse recycle-bin metadata bytes)
 *
 * ```ts
 * import { parseRecycleBinMetadata } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const path = "C:\\Clients\\spec.docx"
 * const bytes = new Uint8Array(28 + (path.length + 1) * 2)
 * const view = new DataView(bytes.buffer)
 * view.setBigUint64(0, 2n, true)
 * view.setBigUint64(8, 11n, true)
 * view.setBigUint64(16, 133_600_000_000_000_000n, true)
 * view.setUint32(24, path.length + 1, true)
 * Array.from(path).forEach((char, index) => view.setUint16(28 + index * 2, char.charCodeAt(0), true))
 *
 * Effect.runPromise(parseRecycleBinMetadata(bytes)).then((original) => console.log(original.originalName)) // "spec.docx"
 * ```
 *
 * @effects Parses the supplied bytes in memory and fails with `CorpusCommandError` for invalid metadata; it does not read or write files.
 * @category parsing
 * @since 0.0.0
 */
export const parseRecycleBinMetadata = Effect.fn("Corpus.parseRecycleBinMetadata")(function* (bytes: Uint8Array) {
  if (bytes.length < headerBytes) {
    return yield* metadataParseError(`record needs at least ${headerBytes} header bytes, found ${bytes.length}`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rawVersion = view.getBigUint64(0, true);
  const originalSize = view.getBigUint64(8, true);
  const filetime = view.getBigUint64(16, true);

  if (originalSize > BigInt(Number.MAX_SAFE_INTEGER)) {
    return yield* metadataParseError(`original size ${originalSize} exceeds the safe integer range`);
  }

  const versionAndPath = yield* Match.value(rawVersion).pipe(
    Match.when(BigInt(1), () => v1Path(bytes).pipe(Effect.map((path) => ({ path, version: "v1" as const })))),
    Match.when(BigInt(2), () => v2Path(bytes, view).pipe(Effect.map((path) => ({ path, version: "v2" as const })))),
    Match.orElse(() => Effect.fail(metadataParseError(`unsupported format version ${rawVersion}`)))
  );

  if (Str.isEmpty(versionAndPath.path)) {
    return yield* metadataParseError("recovered original path is empty");
  }

  const deletedAtIso = yield* filetimeToIso(filetime);

  return yield* decodeRecycleBinOriginal({
    deletedAtFiletime: filetime.toString(),
    deletedAtIso,
    originalName: originalNameFromPath(versionAndPath.path),
    originalPath: versionAndPath.path,
    originalSizeBytes: Number(originalSize),
    version: versionAndPath.version,
  }).pipe(CorpusCommandError.mapError("Recovered $I fields failed schema validation"));
});

/**
 * Classify a file name as a `$I` metadata or `$R` content artifact.
 *
 * **Details**
 *
 * The pair key is the shared suffix after the `$I`/`$R` prefix (random token
 * plus original extension), which is what Windows keeps identical across a
 * deleted file's metadata/content pair.
 *
 * **Example** (Classify recycle-bin file names)
 *
 * ```ts
 * import { classifyRecycleBinName } from "@beep/corpus-restore"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(classifyRecycleBinName("$I0CB4M9.docx"))) // true
 * console.log(O.isNone(classifyRecycleBinName("README.md"))) // true
 * ```
 *
 * @param fileName - Base file name to classify.
 * @returns The artifact kind and pair key, or none for non-recycle-bin names.
 * @category parsing
 * @since 0.0.0
 */
export const classifyRecycleBinName = (
  fileName: string
): O.Option<{ readonly kind: RecycleBinEntryKind; readonly pairKey: string }> =>
  pipe(
    Str.toLowerCase(fileName) === "$recycle.bin"
      ? O.none<RegExpExecArray>()
      : O.fromNullishOr(recycleBinNamePattern.exec(fileName)),
    O.map((match) => ({
      kind: match[1] === "I" ? ("metadata" as const) : ("content" as const),
      pairKey: match[2] ?? "",
    })),
    O.filter((entry) => Str.isNonEmpty(entry.pairKey))
  );
