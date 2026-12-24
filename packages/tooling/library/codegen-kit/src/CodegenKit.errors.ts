/**
 * Typed failures raised while checking generated modules.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CodegenKitId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import { DriftReport } from "./CodegenKit.models.ts";

const $I = $CodegenKitId.create("CodegenKit.errors");
const FailureFields = {
  message: S.String,
  cause: S.Defect({ includeStack: true }),
};

/**
 * **Example** (Create a read failure)
 *
 * ```ts
 * import { CodegenReadError } from "@beep/codegen-kit"
 *
 * const error = CodegenReadError.make({ message: "module unreadable", cause: new Error("denied") })
 * console.log(error._tag)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CodegenReadError extends S.TaggedError<CodegenReadError, { readonly brand: unique symbol }>(
  $I`CodegenReadError`
)(
  "CodegenReadError",
  FailureFields,
  $I.annoteError<CodegenReadError>("CodegenReadError", {
    description: "Reading the committed copy of a generated module failed.",
  })
) {}

/**
 * **Example** (Create a formatting failure)
 *
 * ```ts
 * import { CodegenFormatError } from "@beep/codegen-kit"
 *
 * const error = CodegenFormatError.make({ message: "biome failed", cause: new Error("exit 1") })
 * console.log(error._tag)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CodegenFormatError extends S.TaggedError<CodegenFormatError, { readonly brand: unique symbol }>(
  $I`CodegenFormatError`
)(
  "CodegenFormatError",
  FailureFields,
  $I.annoteError<CodegenFormatError>("CodegenFormatError", {
    description: "The pinned Biome formatter failed for a generated artifact.",
  })
) {}

/**
 * **Example** (Create a drift failure)
 *
 * ```ts
 * import { CodegenDriftError } from "@beep/codegen-kit"
 *
 * const error = CodegenDriftError.make({
 *   message: "generated output drifted",
 *   reports: [{ path: "schema.gen.ts", status: "changed", diffLines: 2 }]
 * })
 * console.log(error.reports[0]?.status)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CodegenDriftError extends S.TaggedError<CodegenDriftError, { readonly brand: unique symbol }>(
  $I`CodegenDriftError`
)(
  "CodegenDriftError",
  {
    message: S.String,
    reports: S.Array(DriftReport),
  },
  $I.annoteError<CodegenDriftError>("CodegenDriftError", {
    description: "Check mode found generated output that is absent or out of date.",
  })
) {}
