/**
 * Bun SQLite-backed Effect SQL client wiring.
 *
 * **Details**
 *
 * `@effect/sql-sqlite-bun` opens a `bun:sqlite` database in-process and exposes
 * it as the generic Effect {@link SqlClient.SqlClient}. This module opens that
 * client and normalizes connection failures into {@link SqliteError}.
 *
 * **Gotchas**
 *
 * The underlying client imports `bun:sqlite`, so this module only loads under
 * the Bun runtime.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Sqlite from "@effect/sql-sqlite-bun/SqliteClient";
import * as Effect from "effect/Effect";
import { SqliteError } from "./Sqlite.errors.ts";
import type * as Reactivity from "effect/reactivity/Reactivity";
import type * as Scope from "effect/Scope";
import type * as SqlClient from "effect/sql/SqlClient";

/**
 * Acquire a managed Bun SQLite client, normalizing connection failures into a
 * {@link SqliteError}.
 *
 * **Example** (Create managed SQLite client)
 *
 * ```ts
 * import { make } from "@beep/sqlite"
 *
 * const effect = make({ filename: ":memory:" })
 * console.log(effect)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const make = (
  options: Sqlite.SqliteClientConfig
): Effect.Effect<Sqlite.SqliteClient & SqlClient.SqlClient, SqliteError, Scope.Scope | Reactivity.Reactivity> =>
  Sqlite.make(options).pipe(Effect.mapError((cause) => SqliteError.fromUnknown("connect", cause)));
