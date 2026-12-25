/**
 * Translation from technical libpff driver failures to file-processing
 * operation errors.
 *
 * **Details**
 *
 * The pffexport engine funnels its failures through this module so no process,
 * filesystem, or libpff error escapes the operation contract.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { FileProcessingOperationError } from "@beep/file-processing/Operation";
import { O } from "@beep/utils";
import { dual } from "effect/Function";
import * as Match from "effect/Match";
import type { ExportArchiveOperation } from "@beep/file-processing/Operation";
import type { LibpffError } from "./Libpff.errors.ts";

/**
 * Engine name reported by every archive export result and operation error.
 *
 * **Example** (Log engine name constant)
 *
 * ```ts
 * import { LIBPFF_ENGINE_NAME } from "@beep/libpff"
 *
 * console.log(LIBPFF_ENGINE_NAME) // "libpff"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const LIBPFF_ENGINE_NAME = "libpff";

/**
 * Message reported when a live pffexport runtime cannot be reached.
 *
 * **Example** (Log unavailable host message)
 *
 * ```ts
 * import { LIBPFF_ENGINE_UNAVAILABLE_MESSAGE } from "@beep/libpff"
 *
 * console.log(LIBPFF_ENGINE_UNAVAILABLE_MESSAGE) // "pffexport is not available on this host."
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const LIBPFF_ENGINE_UNAVAILABLE_MESSAGE = "pffexport is not available on this host.";

const timeoutMessage = "pffexport timed out while exporting the archive.";
const exportFailedMessage = "pffexport failed while exporting the archive.";
const outputLimitMessage = "libpff export exceeded the configured materialization limit.";

const operationErrorContext = (operation: ExportArchiveOperation) => ({
  artifactId: operation.source.id,
  engine: LIBPFF_ENGINE_NAME,
  format: operation.format,
  operationId: operation.operationId,
});

/**
 * Translate a technical {@link LibpffError} into a file-processing operation error.
 *
 * **Details**
 *
 * Missing-runtime failures surface as `engine-unavailable`; timeouts surface
 * as `operation-timed-out`; budget overruns surface as
 * `output-limit-exceeded`; configuration and process failures surface as
 * `archive-export-failed` carrying the process exit code in `details` when
 * one was available.
 *
 * **Example** (Translate timeout to timed-out)
 *
 * ```ts
 * import { libpffOperationError, makeLibpffError } from "@beep/libpff"
 * import { ExportArchiveOperation } from "@beep/file-processing/Operation"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const program = Effect.gen(function* () {
 *   const operation = yield* S.decodeUnknownEffect(ExportArchiveOperation)({
 *     format: "pst",
 *     operationId: "operation:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *     operationKind: "export-archive",
 *     preference: { engine: "libpff" },
 *     source: {
 *       digest: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *       extension: "pst",
 *       id: "artifact:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *       locator: { kind: "synthetic", value: "mailbox.pst" },
 *       name: "mailbox.pst",
 *       relativePath: "mailbox.pst",
 *       sizeBytes: 128
 *     }
 *   })
 *
 *   return libpffOperationError(operation, makeLibpffError("timeout")).reason
 * })
 *
 * Effect.runPromise(program).then(console.log) // "operation-timed-out"
 * ```
 *
 * @param operation - Archive export operation whose artifact, format, and operation id annotate the error.
 * @param error - Technical driver failure being translated.
 * @returns The sanitized operation error for this failure.
 * @category constructors
 * @since 0.0.0
 */
export const libpffOperationError: {
  (error: LibpffError): (operation: ExportArchiveOperation) => FileProcessingOperationError;
  (operation: ExportArchiveOperation, error: LibpffError): FileProcessingOperationError;
} = dual(
  2,
  (operation: ExportArchiveOperation, error: LibpffError): FileProcessingOperationError =>
    Match.value(error.reason).pipe(
      Match.when("engine-unavailable", () =>
        FileProcessingOperationError.fromReason("engine-unavailable", {
          ...operationErrorContext(operation),
          message: LIBPFF_ENGINE_UNAVAILABLE_MESSAGE,
        })
      ),
      Match.when("timeout", () =>
        FileProcessingOperationError.fromReason("operation-timed-out", {
          ...operationErrorContext(operation),
          message: timeoutMessage,
        })
      ),
      Match.when("output-limit", () =>
        FileProcessingOperationError.fromReason("output-limit-exceeded", {
          ...operationErrorContext(operation),
          message: outputLimitMessage,
        })
      ),
      Match.whenOr("config", "process", () =>
        FileProcessingOperationError.fromReason("archive-export-failed", {
          ...operationErrorContext(operation),
          message: exportFailedMessage,
          ...O.getSomesStruct({
            details: O.liftPredicate(
              {
                ...O.getSomesStruct({
                  exitCode: O.map(error.exitCode, (exitCode) => `${exitCode}`),
                  processClassification: error.processClassification,
                }),
              },
              (details) => details.exitCode !== undefined || details.processClassification !== undefined
            ),
          }),
        })
      ),
      Match.exhaustive
    )
);
