/**
 * Archive export result schemas for file processing.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $FileProcessingId } from "@beep/identity";
import * as S from "effect/Schema";
import { ArtifactId, ArtifactReference, OperationId } from "../Artifact/Artifact.schema.ts";

const $I = $FileProcessingId.create("Extraction");

/**
 * **Example** (Decode archive export result)
 *
 * ```ts
 * import { ArchiveExportResult } from "@beep/file-processing/Extraction"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const program = S.decodeUnknownEffect(ArchiveExportResult)({
 *   children: [],
 *   engine: "libpff",
 *   operationId: "operation:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   sourceArtifactId: "artifact:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   warnings: []
 * })
 *
 * Effect.runPromise(program).then((result) => console.log(result.engine)) // "libpff"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ArchiveExportResult extends S.Opaque<ArchiveExportResult, { readonly brand: unique symbol }>()(
  S.Struct({
    children: S.Array(ArtifactReference),
    engine: S.String,
    operationId: OperationId,
    sourceArtifactId: ArtifactId,
    warnings: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("ArchiveExportResult", {
      description: "Runtime-neutral child artifact export result for archive-like source files.",
    })
  )
) {}
