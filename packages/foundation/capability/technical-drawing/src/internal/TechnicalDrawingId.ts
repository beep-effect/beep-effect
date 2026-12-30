/**
 * Package identity for Technical Drawing schemas and errors.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Builds Technical Drawing identifiers directly from the root without loading the package registry.
 *
 * **Example** (Derive the model specification identifier)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * console.log($BeepId.create("technical-drawing").create("Geometry.schemas").make("ModelSpec"))
 * // "@beep/technical-drawing/Geometry.schemas/ModelSpec"
 * ```
 *
 * @category configuration
 */
export const $TechnicalDrawingId = /*#__PURE__*/ $BeepId.create("technical-drawing")
