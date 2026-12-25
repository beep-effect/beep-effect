/**
 * PGlite-backed Effect SQL client wiring.
 *
 * **Details**
 *
 * `@effect/sql-pglite` runs PGlite (embedded PostgreSQL) in-process and exposes
 * it as the generic Effect {@link SqlClient.SqlClient}. This module wraps it as a
 * `@beep/pglite` driver layer.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Pglite from "@effect/sql-pglite/PgliteClient";
import * as Effect from "effect/Effect";
import { PgliteError } from "./Pglite.errors.ts";
import type * as Layer from "effect/Layer";
import type * as Reactivity from "effect/reactivity/Reactivity";
import type * as Scope from "effect/Scope";
import type * as SqlClient from "effect/sql/SqlClient";

/**
 * PGlite client service tag re-exported from `@effect/sql-pglite`. Yield it to
 * reach PGlite-specific capabilities (the raw `pglite` instance,
 * `dumpDataDir`, `listen`/`notify`) beyond the generic SQL client surface.
 *
 * **Example** (Yield PgliteClient service tag)
 *
 * ```ts
 * import { PgliteClient } from "@beep/pglite"
 *
 * const service = PgliteClient
 * console.log(service)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const PgliteClient = Pglite.PgliteClient;

/**
 * PGlite client value type re-exported from `@effect/sql-pglite`.
 *
 * **Example** (Access raw pglite instance)
 *
 * ```ts
 * import type { PgliteClientValue } from "@beep/pglite"
 *
 * const readPglite = (client: PgliteClientValue) => client.pglite
 * console.log(readPglite)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PgliteClientValue = Pglite.PgliteClient;

/**
 * Options accepted when creating a managed in-process PGlite client. A
 * `dataDir` makes PGlite file-backed (durable); omitting it yields an in-memory
 * instance suited to tests.
 *
 * **Example** (File-backed dataDir options)
 *
 * ```ts
 * import type { PgliteClientOptions } from "@beep/pglite"
 *
 * const options: PgliteClientOptions = { dataDir: "./.beep/chat-db" }
 * console.log(options)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PgliteClientOptions = Pglite.PgliteClientConfig.Create;

/**
 * Acquire a managed in-process PGlite client, normalizing connection failures
 * into a {@link PgliteError}.
 *
 * **Example** (Create managed PGlite client)
 *
 * ```ts
 * import { make } from "@beep/pglite"
 *
 * const effect = make({ dataDir: "./.beep/chat-db" })
 * console.log(effect)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const make = (
  options: PgliteClientOptions = {}
): Effect.Effect<PgliteClientValue & SqlClient.SqlClient, PgliteError, Scope.Scope | Reactivity.Reactivity> =>
  Pglite.make(options).pipe(Effect.mapError((cause) => PgliteError.fromUnknown("connect", cause)));

/**
 * Build a Layer that provisions an in-process PGlite database and exposes it
 * under the `@effect/sql-pglite` {@link PgliteClient} and the generic
 * {@link SqlClient.SqlClient} tags.
 *
 * **Example** (Provision PGlite layer)
 *
 * ```ts
 * import { makeLayer } from "@beep/pglite"
 *
 * const layer = makeLayer({ dataDir: "./.beep/chat-db" })
 * console.log(layer)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeLayer = (
  options: PgliteClientOptions = {}
): Layer.Layer<PgliteClientValue | SqlClient.SqlClient, PgliteError> => Pglite.layerFrom(make(options));
