/**
 * Recycle-bin schema models of the corpus restore programs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CorpusRestoreId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $CorpusRestoreId.create("internal/RecycleBin.schemas");

/**
 * **Example** (Validate format version string)
 *
 * ```ts
 * import { RecycleBinFormatVersion } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(RecycleBinFormatVersion)("v2")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RecycleBinFormatVersion = LiteralKit(["v1", "v2"]).pipe(
  $I.annoteSchema("RecycleBinFormatVersion", {
    description: "Windows Recycle Bin $I metadata format family: v1 (Vista-8.1 fixed path) or v2 (10+ sized path).",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type RecycleBinFormatVersion = typeof RecycleBinFormatVersion.Type;

/**
 * Original-file facts recovered from one `$I` recycle-bin metadata file.
 *
 * **Example** (Decode original file facts)
 *
 * ```ts
 * import { RecycleBinOriginal } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 *
 * const original = S.decodeUnknownSync(RecycleBinOriginal)({
 *   deletedAtFiletime: "133600000000000000",
 *   deletedAtIso: "2024-06-10T06:13:20.000Z",
 *   originalName: "spec.docx",
 *   originalPath: "C:\\Clients\\spec.docx",
 *   originalSizeBytes: 11,
 *   version: "v2"
 * })
 * console.log(original.originalName) // "spec.docx"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RecycleBinOriginal extends S.Opaque<RecycleBinOriginal, { readonly brand: unique symbol }>()(
  S.Struct({
    deletedAtFiletime: S.NonEmptyString,
    deletedAtIso: S.NonEmptyString,
    originalName: S.NonEmptyString,
    originalPath: S.NonEmptyString,
    originalSizeBytes: S.Natural,
    version: RecycleBinFormatVersion,
  }).pipe(
    $I.annoteSchema("RecycleBinOriginal", {
      description: "Original path, name, size, and deletion time recovered from a $I recycle-bin metadata file.",
    })
  )
) {}

/**
 * Recycle-bin artifact kind derived from the `$I`/`$R` filename prefix.
 *
 * **Example** (Validate entry kind value)
 *
 * ```ts
 * import { RecycleBinEntryKind } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(RecycleBinEntryKind)("metadata")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RecycleBinEntryKind = LiteralKit(["metadata", "content"]).pipe(
  $I.annoteSchema("RecycleBinEntryKind", {
    description: "Whether a recycle-bin artifact is a $I metadata file or a $R content file.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type RecycleBinEntryKind = typeof RecycleBinEntryKind.Type;
