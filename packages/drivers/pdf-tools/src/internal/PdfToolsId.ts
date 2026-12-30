/**
 * Package identity for the pdf-tools driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives pdf-tools identifiers without loading the workspace registry.
 *
 * **Example** (Identify Dpi)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("pdf-tools").create("PdfTools.models")
 * console.log(id.make("Dpi"))
 * // "@beep/pdf-tools/PdfTools.models/Dpi"
 * ```
 *
 * @category configuration
 */
export const $PdfToolsId = /*#__PURE__*/ $BeepId.create("pdf-tools")
