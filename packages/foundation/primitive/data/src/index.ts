/**
 * Core data values and utilities for the beep platform.
 *
 * Provides vendored, edge-compatible MIME type lookup utilities and the
 * official IANA media type values used across packages.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * MIME type lookup utilities namespace.
 *
 * **Example** (Lookup JSON MIME type)
 *
 * ```ts import.meta.vitest name="Lookup JSON MIME type"
 * import { MimeTypesData } from "@beep/data"
 *
 * console.assert(MimeTypesData.lookup("asset.json") === "application/json")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export * as MimeTypesData from "./MimeTypes.ts";
