/**
 * File format families and engine preferences for file-processing operations.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $FileProcessingId } from "@beep/identity";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $FileProcessingId.create("Strategy");

/**
 * Engine families an operation may ask for.
 *
 * **Example** (Check libpff option included)
 *
 * ```ts import.meta.vitest name="Check libpff option included"
 * import { FileProcessingEngineFamily } from "@beep/file-processing/Strategy"
 *
 * FileProcessingEngineFamily.literals.includes("libpff") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const FileProcessingEngineFamily = LiteralKit(["auto", "libpff"]).pipe(
  $I.annoteSchema("FileProcessingEngineFamily", {
    description: "Engine families selectable by a file-processing operation.",
  })
);

/**
 * **Example** (Type libpff engine guard)
 *
 * ```ts import.meta.vitest name="Type libpff engine guard"
 * import { FileProcessingEngineFamily } from "@beep/file-processing/Strategy"
 *
 * const engine: FileProcessingEngineFamily = "libpff"
 * FileProcessingEngineFamily.is.libpff(engine) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type FileProcessingEngineFamily = typeof FileProcessingEngineFamily.Type;

/**
 * **Example** (Check pdf-text-layer option)
 *
 * ```ts import.meta.vitest name="Check pdf-text-layer option"
 * import { FileFormatFamily } from "@beep/file-processing/Strategy"
 *
 * FileFormatFamily.literals.includes("pdf-text-layer") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const FileFormatFamily = LiteralKit([
  "doc",
  "docx",
  "docm",
  "rtf",
  "html",
  "xhtml",
  "pdf-text-layer",
  "pst",
  "eml",
  "msg",
  "plain-text",
  "markdown",
  "image-metadata",
  "xls",
  "xlsx",
  "unknown",
]).pipe(
  $I.annoteSchema("FileFormatFamily", {
    description: "File format families named by file-processing operations.",
  })
);

/**
 * **Example** (Type format family guard)
 *
 * ```ts import.meta.vitest name="Type format family guard"
 * import { FileFormatFamily } from "@beep/file-processing/Strategy"
 *
 * const format: FileFormatFamily = "pdf-text-layer"
 * FileFormatFamily.is["pdf-text-layer"](format) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type FileFormatFamily = typeof FileFormatFamily.Type;

/**
 * Preferred engine selection for an operation.
 *
 * **Example** (Make auto engine preference)
 *
 * ```ts
 * import { StrategyPreference } from "@beep/file-processing/Strategy"
 *
 * const preference = StrategyPreference.make({ engine: "auto" })
 * console.log(preference.engine)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class StrategyPreference extends S.Opaque<StrategyPreference, { readonly brand: unique symbol }>()(
  S.Struct({
    engine: FileProcessingEngineFamily,
  }).pipe(
    $I.annoteSchema("StrategyPreference", {
      description: "Engine preference requested for a file-processing operation.",
    })
  )
) {}
