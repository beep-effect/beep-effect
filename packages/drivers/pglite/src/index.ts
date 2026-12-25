/**
 * `@beep/pglite` driver-level in-process PGlite (embedded PostgreSQL) runtime.
 *
 * **Details**
 *
 * Wraps `@effect/sql-pglite` and reports connection failures as one tagged
 * driver error.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Public PGlite driver error exports.
 *
 * **Example** (Create error from unknown)
 *
 * ```ts
 * import { PgliteError } from "@beep/pglite"
 *
 * const error = PgliteError.fromUnknown("connect", new Error("boom"))
 * console.log(error.operation)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export * from "./Pglite.errors.ts";
/**
 * Public PGlite client service and layer exports.
 *
 * **Example** (Create layer with dataDir)
 *
 * ```ts
 * import { makeLayer } from "@beep/pglite"
 *
 * const layer = makeLayer({ dataDir: "./.beep/chat-db" })
 * console.log(layer)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * from "./PgliteClient.service.ts";
