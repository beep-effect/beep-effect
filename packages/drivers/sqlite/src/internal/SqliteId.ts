/**
 * Package identity for the sqlite driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives sqlite identifiers without loading the workspace registry.
 *
 * **Example** (Identify SqliteError)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("sqlite").create("Sqlite.errors")
 * console.log(id.make("SqliteError"))
 * // "@beep/sqlite/Sqlite.errors/SqliteError"
 * ```
 *
 * @category configuration
 */
export const $SqliteId = /*#__PURE__*/ $BeepId.create("sqlite")
