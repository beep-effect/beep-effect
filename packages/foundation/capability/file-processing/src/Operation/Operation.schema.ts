/**
 * File-processing operation request schemas.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $FileProcessingId } from "@beep/identity";
import * as S from "effect/Schema";
import { OperationId, SourceArtifact } from "../Artifact/Artifact.schema.ts";
import { FileFormatFamily, StrategyPreference } from "../Strategy/Strategy.schema.ts";

const $I = $FileProcessingId.create("Operation");

/**
 * **Example** (Decode export-archive request)
 *
 * ```ts
 * import { ExportArchiveOperation } from "@beep/file-processing/Operation"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const program = S.decodeUnknownEffect(ExportArchiveOperation)({
 *   format: "pst",
 *   operationId: "operation:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   operationKind: "export-archive",
 *   preference: { engine: "libpff" },
 *   source: {
 *     digest: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *     extension: "pst",
 *     id: "artifact:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *     locator: { kind: "synthetic", value: "mailbox.pst" },
 *     name: "mailbox.pst",
 *     relativePath: "mailbox.pst",
 *     sizeBytes: 128
 *   }
 * })
 *
 * Effect.runPromise(program).then((operation) => console.log(operation.operationKind)) // "export-archive"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ExportArchiveOperation extends S.Opaque<ExportArchiveOperation, { readonly brand: unique symbol }>()(
  S.Struct({
    format: FileFormatFamily,
    maxMaterializedBytes: S.optionalKey(S.Finite),
    operationId: OperationId,
    operationKind: S.tag("export-archive"),
    preference: StrategyPreference,
    source: SourceArtifact,
  }).pipe(
    $I.annoteSchema("ExportArchiveOperation", {
      description: "Runtime-neutral request to export child artifacts from an archive source.",
    })
  )
) {}
