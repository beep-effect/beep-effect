/**
 * Package identity for the duckdb driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives duckdb identifiers without loading the workspace registry.
 *
 * **Example** (Identify DuckDb)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("duckdb").create("DuckDb.service")
 * console.log(id.make("DuckDb"))
 * // "@beep/duckdb/DuckDb.service/DuckDb"
 * ```
 *
 * @category configuration
 */
export const $DuckdbId = /*#__PURE__*/ $BeepId.create("duckdb")
