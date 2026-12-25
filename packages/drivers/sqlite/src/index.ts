/**
 * `@beep/sqlite` driver-level Bun SQLite runtime.
 *
 * **Details**
 *
 * Opens `@effect/sql-sqlite-bun` clients with typed {@link SqliteError}
 * failures.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Public SQLite driver error exports.
 *
 * **Example** (Create error from unknown)
 *
 * ```ts
 * import { SqliteError } from "@beep/sqlite"
 *
 * const error = SqliteError.fromUnknown("connect", new Error("boom"))
 * console.log(error.operation)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export * from "./Sqlite.errors.ts";
/**
 * Public SQLite client constructor exports.
 *
 * **Example** (Open a file-backed client)
 *
 * ```ts
 * import { make } from "@beep/sqlite"
 *
 * const effect = make({ filename: "./.beep/history.db" })
 * console.log(effect)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export * from "./SqliteClient.service.ts";
