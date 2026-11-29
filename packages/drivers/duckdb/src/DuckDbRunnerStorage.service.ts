/**
 * DuckDB runner registration and shard leases for a single process (D65).
 *
 * **Details**
 *
 * Ported from effect 4.0.6. DuckDB serializes writes on one connection.
 * Cluster storages cannot coordinate across processes sharing a DuckDB file.
 * Deviations from the upstream SQLite implementation carry `// beep:` markers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $DuckdbId } from "@beep/identity/packages";
import { quotedString, quotedString as quoteString } from "@duckdb/node-api";
import * as A from "effect/Array";
import { PersistenceError } from "effect/cluster/ClusterError";
import * as RunnerStorage from "effect/cluster/RunnerStorage";
import * as ShardingConfig from "effect/cluster/ShardingConfig";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { runPrefixedMigrations } from "./internal/storage.ts";
import type * as Scope from "effect/Scope";
import type { SqlError } from "effect/sql/SqlError";
import type * as Statement from "effect/sql/Statement";

const withTracerDisabled = Effect.withTracerEnabled(false);

const $I = $DuckdbId.create("DuckDbRunnerStorage.service");

// beep: Public Effect leaf imports and SQLite-only branches specialize the 4.0.6 service for DuckDB.
const RunnerRegistration = S.Struct({ machine_id: S.Finite }).pipe(
  $I.annoteSchema("RunnerRegistration", { description: "Registered DuckDB runner machine id." })
);
const RunnerRegistrationRequest = S.Struct({ address: S.String, runner: S.String, healthy: S.Boolean }).pipe(
  $I.annoteSchema("RunnerRegistrationRequest", { description: "DuckDB runner registration upsert input." })
);
const ShardLeaseRequest = S.Struct({ address: S.String, shardIds: S.Array(S.String) }).pipe(
  $I.annoteSchema("ShardLeaseRequest", { description: "Runner address and the shard ids it leases." })
);
const ShardIdRow = S.Struct({ shard_id: S.String }).pipe(
  $I.annoteSchema("ShardIdRow", { description: "Shard id leased by a DuckDB runner." })
);
const RunnerHealthRow = S.Struct({ runner: S.String, healthy: S.Finite }).pipe(
  $I.annoteSchema("RunnerHealthRow", { description: "Encoded runner with its stored 0 or 1 health flag." })
);

// beep: DuckDB uses shared-client table leases only (single process, D65).
const makeStorage = Effect.fnUntraced(function* (options: { readonly prefix?: string | undefined }) {
  const config = yield* ShardingConfig.ShardingConfig;
  const lockOperationInterval = Duration.min(
    Duration.fromInputUnsafe(config.shardLockRefreshInterval),
    Duration.divideUnsafe(Duration.fromInputUnsafe(config.shardLockExpiration), 3)
  );
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const layerScope = yield* Effect.scope;
  const prefix = options?.prefix ?? "cluster";
  const table = (name: string) => `${prefix}_${name}`;

  const withDeadline = Effect.fnUntraced(function* <A, E, R>(operation: Effect.Effect<A, E, R>) {
    const fiber = yield* Effect.forkIn(operation, layerScope, { startImmediately: true });
    return yield* Fiber.join(fiber).pipe(
      Effect.timeout(lockOperationInterval),
      Effect.ensuring(
        Effect.suspend(() =>
          fiber.pollUnsafe() !== undefined
            ? Effect.void
            : Fiber.interrupt(fiber).pipe(Effect.forkIn(layerScope, { startImmediately: true }), Effect.asVoid)
        )
      )
    );
  });

  const runnersTable = table("runners");
  const runnersTableSql = sql(runnersTable);

  const locksTable = table("locks");
  const locksTableSql = sql(locksTable);

  // beep: Explicit function syntax avoids DuckDB ON CONFLICT binding CURRENT_TIMESTAMP as a column.
  const sqlNowString = "get_current_timestamp()";
  const sqlNow = sql.literal(sqlNowString);

  const expiresSeconds = sql.literal(
    Math.ceil(Duration.toSeconds(Duration.fromInputUnsafe(config.shardLockExpiration))).toString()
  );
  // beep: timestamp intervals replace SQLite datetime().
  const lockExpiresAt = sql`${sqlNow} - INTERVAL '${expiresSeconds} seconds'`;

  const encodeBoolean = (b: boolean) => (b ? 1 : 0);

  const insertRunner = SqlSchema.findNonEmpty({
    Request: RunnerRegistrationRequest,
    Result: RunnerRegistration,
    execute: ({ address, runner, healthy }) => sql`
        INSERT INTO ${runnersTableSql} (address, runner, last_heartbeat, healthy)
        VALUES (${address}, ${runner}, ${sqlNow}, ${encodeBoolean(healthy)})
        ON CONFLICT(address) DO UPDATE SET
          runner = excluded.runner,
          last_heartbeat = excluded.last_heartbeat,
          healthy = excluded.healthy
        RETURNING machine_id;
      `,
  });

  const execWithLockConn = <A>(effect: Statement.Statement<A>) => effect;

  const acquireLock = (address: string, shardIds: ReadonlyArray<string>) => {
    const values = A.map(shardIds, (shardId) => sql`(${stringLiteral(shardId)}, ${stringLiteral(address)}, ${sqlNow})`);
    return sql`
        WITH source(shard_id, address, acquired_at) AS (VALUES ${sql.csv(values)})
        INSERT INTO ${locksTableSql} (shard_id, address, acquired_at)
        SELECT source.shard_id, source.address, source.acquired_at
        FROM source
        WHERE NOT EXISTS (
          SELECT 1 FROM ${locksTableSql}
          WHERE shard_id = source.shard_id
          AND address != ${address}
          AND acquired_at >= ${lockExpiresAt}
        )
        ON CONFLICT(shard_id) DO UPDATE
        SET address = ${address}, acquired_at = ${sqlNow}
      `.pipe(Effect.andThen(acquiredLocks(address, shardIds)), sql.withTransaction);
  };

  // beep: Advisory lock maps are unnecessary for the shared DuckDB writer.
  const findAcquiredLocks = SqlSchema.findAll({
    Request: ShardLeaseRequest,
    Result: ShardIdRow,
    execute: ({ address, shardIds }) => sql`
      SELECT shard_id FROM ${sql(locksTable)}
      WHERE address = ${address}
      AND acquired_at >= ${lockExpiresAt}
      AND shard_id IN ${stringLiteralArr(shardIds)}
    `,
  });
  const acquiredLocks = (address: string, shardIds: ReadonlyArray<string>) =>
    findAcquiredLocks({ address, shardIds }).pipe(
      // beep: DuckDB hash scans are unordered; preserve the upstream input shard order.
      Effect.map((rows) => A.filter(shardIds, (id) => A.some(rows, (row) => row.shard_id === id)))
    );

  const wrapString = quotedString;
  const stringLiteral = (s: string) => sql.literal(wrapString(s));
  const stringLiteralArr = (arr: ReadonlyArray<string>) => sql.literal(`(${A.join(A.map(arr, wrapString), ",")})`);

  const refreshLocks = SqlSchema.findAll({
    Request: ShardLeaseRequest,
    Result: ShardIdRow,
    execute: ({ address, shardIds }) => sql`
        UPDATE ${locksTableSql}
        SET acquired_at = ${sqlNow}
        WHERE address = ${address} AND shard_id IN ${stringLiteralArr(shardIds)}
        RETURNING shard_id
      `,
  });
  const refreshShards = (address: string, shardIds: ReadonlyArray<string>) =>
    refreshLocks({ address, shardIds }).pipe(Effect.map(A.map((row) => row.shard_id)));

  const findRunners = SqlSchema.findAll({
    Request: S.Void,
    Result: RunnerHealthRow,
    execute: () => sql`SELECT runner, healthy FROM ${runnersTableSql} WHERE last_heartbeat > ${lockExpiresAt}`,
  });

  const withLockOperationDeadline = withDeadline;

  const releaseShard = (address: string, shardId: string) =>
    sql`DELETE FROM ${locksTableSql} WHERE address = ${address} AND shard_id = ${shardId}`;

  const releaseAllShards = (address: string) => sql`DELETE FROM ${locksTableSql} WHERE address = ${address}`;

  return RunnerStorage.makeEncoded({
    getRunners: findRunners().pipe(
      PersistenceError.refail,
      Effect.map(A.map(({ runner, healthy }): readonly [string, boolean] => [runner, Boolean(healthy)])),
      withTracerDisabled
    ),

    register: (address, runner, healthy) =>
      insertRunner({ address, runner, healthy }).pipe(
        Effect.map((rows) => Number(A.headNonEmpty(rows).machine_id)),
        PersistenceError.refail,
        withTracerDisabled
      ),

    unregister: (address) =>
      sql`DELETE FROM ${runnersTableSql} WHERE address = ${address} OR last_heartbeat < ${lockExpiresAt}`.pipe(
        Effect.asVoid,
        PersistenceError.refail,
        withTracerDisabled
      ),

    setRunnerHealth: (address, healthy) =>
      sql`UPDATE ${runnersTableSql} SET healthy = ${encodeBoolean(healthy)} WHERE address = ${address}`.pipe(
        Effect.asVoid,
        PersistenceError.refail,
        withTracerDisabled
      ),

    acquire: (address, shardIds) =>
      withLockOperationDeadline(acquireLock(address, shardIds)).pipe(PersistenceError.refail, withTracerDisabled),

    refresh: (address, shardIds) => {
      const heartbeat = sql`UPDATE ${runnersTableSql} SET last_heartbeat = ${sqlNow} WHERE address = ${address}`;
      const isLivenessProbe = shardIds.length === 0;
      if (isLivenessProbe) {
        return withDeadline(heartbeat).pipe(Effect.as([]), PersistenceError.refail, withTracerDisabled);
      }
      return withLockOperationDeadline(
        heartbeat.pipe(execWithLockConn, Effect.andThen(refreshShards(address, shardIds)))
      ).pipe(PersistenceError.refail, withTracerDisabled);
    },

    release: (address, shardId) =>
      withLockOperationDeadline(releaseShard(address, shardId)).pipe(
        Effect.asVoid,
        PersistenceError.refail,
        withTracerDisabled
      ),

    releaseAll: (address) =>
      withLockOperationDeadline(releaseAllShards(address)).pipe(
        Effect.asVoid,
        PersistenceError.refail,
        withTracerDisabled
      ),
  });
}, withTracerDisabled);

/**
 * DuckDbRunnerStorage constructor.
 *
 * **Gotchas**
 *
 * Every lock operation runs under a deadline of the shorter of
 * `shardLockRefreshInterval` and a third of `shardLockExpiration`. The
 * operation is forked into the layer scope and the join is timed out:
 * `Effect.timeout` waits for the timed-out effect to finish interrupting, so
 * an operation stuck in an uninterruptible region (such as a scope finalizer
 * releasing an unresponsive connection) would outlive its deadline. Stalled
 * cleanup finishes detached in the layer scope.
 *
 * **Example** (Compose DuckDB storage)
 *
 * ```ts
 * import * as Storage from "@beep/duckdb/DuckDbRunnerStorage"
 * const storage = Storage.layer
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const make = (options: {
  readonly prefix?: string | undefined;
}): Effect.Effect<
  RunnerStorage.RunnerStorage["Service"],
  SqlError,
  SqlClient.SqlClient | ShardingConfig.ShardingConfig | Scope.Scope
> => Effect.andThen(runRunnerMigrations(options), makeStorage(options));

/**
 * DuckDbRunnerStorage migration loader.
 *
 * **Gotchas**
 *
 * `0001_create_tables` creates its tables `IF NOT EXISTS`, because existing
 * deployments may hold them with no migration history. The history table
 * (`<prefix>_runner_migrations`) is kept apart from DuckDbMessageStorage's
 * because the two storages' migration ids overlap.
 *
 * **Example** (Compose DuckDB storage)
 *
 * ```ts
 * import * as Storage from "@beep/duckdb/DuckDbRunnerStorage"
 * const storage = Storage.layer
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const migrations = (options: { readonly prefix?: string | undefined }): Migrator.Loader => {
  const prefix = options.prefix ?? "cluster";
  const table = (name: string) => `${prefix}_${name}`;
  const runnersTable = table("runners");
  const locksTable = table("locks");

  return Migrator.fromRecord({
    "0001_create_tables": Effect.gen(function* () {
      const sql = (yield* SqlClient.SqlClient).withoutTransforms();
      const runnersTableSql = sql(runnersTable);
      const locksTableSql = sql(locksTable);
      // beep: A DuckDB sequence replaces AUTOINCREMENT.
      // beep: lease timestamps are TIMESTAMPTZ (instants), so a file reopened under another session TimeZone keeps its lease windows (D69).
      yield* sql`CREATE SEQUENCE IF NOT EXISTS ${sql(`${runnersTable}_sequence`)}`;

      yield* sql`
            CREATE TABLE IF NOT EXISTS ${runnersTableSql} (
              machine_id BIGINT PRIMARY KEY DEFAULT nextval(${sql.literal(quoteString(sql`${sql(`${runnersTable}_sequence`)}`.compile()[0]))}),
              address TEXT NOT NULL,
              runner TEXT NOT NULL,
              healthy INTEGER NOT NULL DEFAULT 1,
              last_heartbeat TIMESTAMPTZ NOT NULL DEFAULT (CURRENT_TIMESTAMP),
              UNIQUE(address)
            )
          `;

      yield* sql`
            CREATE TABLE IF NOT EXISTS ${locksTableSql} (
              shard_id TEXT PRIMARY KEY,
              address TEXT NOT NULL,
              acquired_at TIMESTAMPTZ NOT NULL
            )
          `;
    }),
  });
};

const runRunnerMigrations = runPrefixedMigrations({ migrations, historySuffix: "runner_migrations" });

/**
 * Run the DuckDbRunnerStorage migrations and provide nothing.
 *
 * Creates the RunnerStorage tables, sequences and indexes under `prefix` (history in a
 * per-storage migrations table) when the layer is built. Pair it with `layerStorage` when
 * the schema should be migrated separately from the storage service.
 *
 * **Example** (Migrate the schema)
 *
 * ```ts
 * import { DuckDbClient, DuckDbRunnerStorage } from "@beep/duckdb"
 * import * as Layer from "effect/Layer"
 *
 * const MigrationsLive = DuckDbRunnerStorage.layerMigrations({ prefix: "cluster" }).pipe(
 *   Layer.provide(DuckDbClient.layer({ databasePath: ":memory:" }))
 * )
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerMigrations = (options: {
  readonly prefix?: string | undefined;
}): Layer.Layer<never, never, SqlClient.SqlClient> => Layer.effectDiscard(runRunnerMigrations(options));

/**
 * Provide `RunnerStorage` over DuckDB without running any migrations.
 *
 * Builds the RunnerStorage service against tables that must already exist; it requires
 * `SqlClient` and `ShardingConfig`.
 *
 * **Gotchas**
 *
 * Runs no migrations: provide `layerMigrations` with the same `prefix` first, or use
 * `layerWith` / `layer`, otherwise the first storage call fails on missing tables.
 *
 * **Example** (Provide storage after explicit migrations)
 *
 * ```ts
 * import { DuckDbClient, DuckDbRunnerStorage } from "@beep/duckdb"
 * import * as ShardingConfig from "effect/cluster/ShardingConfig"
 * import * as Layer from "effect/Layer"
 *
 * const options = { prefix: "cluster" }
 * const StorageLive = DuckDbRunnerStorage.layerStorage(options).pipe(
 *   Layer.provide(DuckDbRunnerStorage.layerMigrations(options)),
 *   Layer.provide(DuckDbClient.layer({ databasePath: ":memory:" })),
 *   Layer.provide(ShardingConfig.layer())
 * )
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerStorage = (options: {
  readonly prefix?: string | undefined;
}): Layer.Layer<RunnerStorage.RunnerStorage, never, SqlClient.SqlClient | ShardingConfig.ShardingConfig> =>
  Layer.effect(RunnerStorage.RunnerStorage)(makeStorage(options));

/**
 * Migrate the DuckDbRunnerStorage schema for `prefix`, then provide `RunnerStorage`.
 *
 * Equivalent to `layerStorage(options)` provided with `layerMigrations(options)`.
 *
 * **Example** (Provide migrated storage with a prefix)
 *
 * ```ts
 * import { DuckDbClient, DuckDbRunnerStorage } from "@beep/duckdb"
 * import * as ShardingConfig from "effect/cluster/ShardingConfig"
 * import * as Layer from "effect/Layer"
 *
 * const StorageLive = DuckDbRunnerStorage.layerWith({ prefix: "cluster" }).pipe(
 *   Layer.provide(DuckDbClient.layer({ databasePath: ":memory:" })),
 *   Layer.provide(ShardingConfig.layer())
 * )
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerWith = (options: {
  readonly prefix?: string | undefined;
}): Layer.Layer<RunnerStorage.RunnerStorage, SqlError, SqlClient.SqlClient | ShardingConfig.ShardingConfig> =>
  Layer.effect(RunnerStorage.RunnerStorage)(make(options));

/**
 * `layerWith({})`: migrate and provide `RunnerStorage` with the default table prefix.
 *
 * Single-process deployments only (`SingleRunner`, D65): DuckDB locks the file per process.
 *
 * **Example** (Provide default storage)
 *
 * ```ts
 * import { DuckDbClient, DuckDbRunnerStorage } from "@beep/duckdb"
 * import * as ShardingConfig from "effect/cluster/ShardingConfig"
 * import * as Layer from "effect/Layer"
 *
 * const StorageLive = DuckDbRunnerStorage.layer.pipe(
 *   Layer.provide(DuckDbClient.layer({ databasePath: ":memory:" })),
 *   Layer.provide(ShardingConfig.layer())
 * )
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layer: Layer.Layer<
  RunnerStorage.RunnerStorage,
  SqlError,
  SqlClient.SqlClient | ShardingConfig.ShardingConfig
> = layerWith({});
