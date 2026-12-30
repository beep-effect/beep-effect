/**
 * Package identity for CLI Kit schemas and errors.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Builds CLI Kit identifiers directly from the root without loading the package registry.
 *
 * **Example** (Derive the logger options identifier)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * console.log($BeepId.create("cli-kit").create("CliLogger").make("CliLoggerOptions"))
 * // "@beep/cli-kit/CliLogger/CliLoggerOptions"
 * ```
 *
 * @category configuration
 */
export const $CliKitId = /*#__PURE__*/ $BeepId.create("cli-kit")
