/**
 * Schema models of the corpus provenance manifest.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CorpusRestoreId } from "@beep/identity/packages";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { LiteralKit, Sha256Hex } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $CorpusRestoreId.create("internal/Salvage.schemas");

const CorpusCopyMode = LiteralKit(["copied", "provenance-only"]).pipe(
  $I.annoteSchema("CorpusCopyMode", {
    title: "Corpus Copy Mode",
    description:
      "Whether salvage copied bytes into raw storage or only recorded provenance for content already present by digest.",
  })
);

/**
 * One salvaged-file row of the corpus provenance manifest.
 *
 * **Example** (Decode provenance record)
 *
 * ```ts
 * import { CorpusProvenanceRecord } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 *
 * const record = S.decodeUnknownSync(CorpusProvenanceRecord)({
 *   destPath: "/corpus/raw/source-a/a.txt",
 *   mtimeEpoch: 1718000000,
 *   mtimeIso: "2024-06-10T06:13:20Z",
 *   originPath: "/origin/a.txt",
 *   relativePath: "a.txt",
 *   salvagedAt: "2026-06-11T15:00:00Z",
 *   sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   sizeBytes: 0,
 *   sourceLabel: "source-a"
 * })
 * console.log(record.sourceLabel) // "source-a"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CorpusProvenanceRecord extends S.Opaque<CorpusProvenanceRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    copyMode: S.optionalKey(CorpusCopyMode),
    dedupeOfPath: S.optionalKey(S.NonEmptyString),
    destPath: S.NonEmptyString,
    mtimeEpoch: S.Int,
    mtimeIso: S.NonEmptyString,
    originPath: S.NonEmptyString,
    relativePath: S.NonEmptyString,
    salvagedAt: S.NonEmptyString,
    sha256: Sha256Hex,
    sizeBytes: S.Natural,
    sourceLabel: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("CorpusProvenanceRecord", {
      title: "Corpus Provenance Record",
      description: "JSONL-safe provenance record written for one verified salvaged corpus file.",
    })
  )
) {}

/**
 * JSONL decoder for {@link CorpusProvenanceRecord}.
 *
 * **Example** (Decode provenance JSONL line)
 *
 * ```ts
 * import { decodeCorpusProvenanceRecordJson } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const line = JSON.stringify({
 *   destPath: "/corpus/raw/source-a/a.txt",
 *   mtimeEpoch: 1718000000,
 *   mtimeIso: "2024-06-10T06:13:20Z",
 *   originPath: "/origin/a.txt",
 *   relativePath: "a.txt",
 *   salvagedAt: "2026-06-11T15:00:00Z",
 *   sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   sizeBytes: 0,
 *   sourceLabel: "source-a"
 * })
 *
 * Effect.runPromise(decodeCorpusProvenanceRecordJson(line)).then((record) => console.log(record.sourceLabel)) // "source-a"
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const decodeCorpusProvenanceRecordJson = JsonStringCodec(CorpusProvenanceRecord).decode;

/**
 * JSONL encoder for {@link CorpusProvenanceRecord}.
 *
 * **Example** (Encode provenance record JSON)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { CorpusProvenanceRecord, encodeCorpusProvenanceRecordJson } from "@beep/corpus-restore"
 * import { Sha256Hex } from "@beep/schema"
 * import * as Effect from "effect/Effect";
 * const record = CorpusProvenanceRecord.make({
 *   copyMode: "copied",
 *   destPath: "/corpus/raw/source-a/a.txt",
 *   mtimeEpoch: 1718000000,
 *   mtimeIso: "2024-06-10T06:13:20Z",
 *   originPath: "/origin/a.txt",
 *   relativePath: "a.txt",
 *   salvagedAt: "2026-06-11T15:00:00Z",
 *   sha256: Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 *   sizeBytes: S.Natural.make(0),
 *   sourceLabel: "source-a"
 * })
 *
 * Effect.runPromise(encodeCorpusProvenanceRecordJson(record)).then((json) => console.log(json.includes("copied"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const encodeCorpusProvenanceRecordJson = JsonStringCodec(CorpusProvenanceRecord).encode;
