/**
 * Package identity for shared UI components.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives UI identifiers without loading the workspace registry.
 *
 * **Example** (Identify ThemeMode)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $UiId } from "./UiId.ts"
 *
 * const id = $UiId.create("themes/theme-provider")
 * strictEqual(
 *   id.make("ThemeMode"),
 *   "@beep/ui/themes/theme-provider/ThemeMode"
 * )
 * ```
 *
 * @category configuration
 */
export const $UiId = /*#__PURE__*/ $BeepId.create("ui")
