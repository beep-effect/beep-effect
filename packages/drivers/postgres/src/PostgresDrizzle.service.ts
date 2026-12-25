/**
 * Postgres-backed Drizzle Effect composition.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PostgresId } from "@beep/identity";
import { A, Str } from "@beep/utils";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { readMigrationFiles } from "drizzle-orm/migrator";
import * as PgEffectSessionMigrator from "drizzle-orm/pg-core/effect";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { dual, flow } from "effect/Function";
import * as Layer from "effect/Layer";
import { PostgresError } from "./Postgres.errors.ts";
import type * as Pg from "@effect/sql-pg/PgClient";
import type { MigrationConfig, MigrationMeta } from "drizzle-orm/migrator";
import type { EffectDrizzlePgConfig } from "drizzle-orm/pg-core/effect/utils";
import type { AnyRelations, EmptyRelations } from "drizzle-orm/relations";
import type { NativeMigrationError } from "./PostgresInterop.models.ts";

const $I = $PostgresId.create("PostgresDrizzle.service");
const LegacyStatementBoundary =
  /;\s*\n(?=\s*(?:ALTER|BEGIN|COMMENT|CREATE|DELETE|DROP|GRANT|INSERT|REVOKE|SET|TRUNCATE|UPDATE|WITH)\b)/giu;

declare const PostgresDrizzleSchema: unique symbol;

type PostgresDrizzleSchemaPhantom<TSchema> = {
  readonly [PostgresDrizzleSchema]?: TSchema;
};

/**
 * Native Drizzle Effect Postgres database value.
 *
 * **Example** (Access underlying client)
 *
 * ```ts
 * import type { PostgresDrizzleDatabase } from "@beep/postgres"
 *
 * const readClient = (db: PostgresDrizzleDatabase) => db.$client
 * console.log(readClient)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PostgresDrizzleDatabase<
  TSchema extends Record<string, unknown> = Record<string, never>,
  TRelations extends AnyRelations = EmptyRelations,
> = PgDrizzle.EffectPgDatabase<NonNullable<TRelations>> &
  PostgresDrizzleSchemaPhantom<TSchema> & {
    readonly $client: Pg.PgClient;
  };

/**
 * Configuration accepted by {@link makeDrizzle}.
 *
 * **Example** (Empty config object)
 *
 * ```ts
 * import type { PostgresDrizzleConfig } from "@beep/postgres"
 *
 * const config: PostgresDrizzleConfig = {}
 * console.log(config)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PostgresDrizzleConfig<
  TSchema extends Record<string, unknown> = Record<string, never>,
  TRelations extends AnyRelations = EmptyRelations,
> = EffectDrizzlePgConfig<NonNullable<TRelations>> & PostgresDrizzleSchemaPhantom<TSchema>;

/**
 * Service key for a default-typed Postgres-backed Drizzle database.
 *
 * **Example** (Reference service key)
 *
 * ```ts
 * import { PostgresDrizzle } from "@beep/postgres"
 *
 * const service = PostgresDrizzle
 * console.log(service)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class PostgresDrizzle extends Context.Service<PostgresDrizzle, PostgresDrizzleDatabase>()($I`PostgresDrizzle`) {}

/**
 * Create a Postgres-backed Drizzle Effect database from a provided PgClient.
 *
 * **Example** (Create drizzle effect)
 *
 * ```ts
 * import { makeDrizzle } from "@beep/postgres"
 *
 * const effect = makeDrizzle()
 * console.log(effect)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const makeDrizzle = <
  TSchema extends Record<string, unknown> = Record<string, never>,
  TRelations extends AnyRelations = EmptyRelations,
>(
  config: PostgresDrizzleConfig<TSchema, TRelations> = {} as PostgresDrizzleConfig<TSchema, TRelations>
): Effect.Effect<PostgresDrizzleDatabase<TSchema, TRelations>, PostgresError, Pg.PgClient> =>
  PgDrizzle.makeWithDefaults<NonNullable<TRelations>>(config).pipe(
    Effect.mapBoth({
      onFailure: (cause) => PostgresError.fromUnknown("makeDrizzle", cause),
      onSuccess: (database) => database as PostgresDrizzleDatabase<TSchema, TRelations>,
    })
  );

/**
 * Build a Layer for a default-typed Postgres-backed Drizzle database.
 *
 * **Example** (Build drizzle layer)
 *
 * ```ts
 * import { makeDrizzleLayer } from "@beep/postgres"
 *
 * const layer = makeDrizzleLayer()
 * console.log(layer)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeDrizzleLayer = (
  config: PostgresDrizzleConfig = {}
): Layer.Layer<PostgresDrizzle, PostgresError, Pg.PgClient> => Layer.effect(PostgresDrizzle, makeDrizzle(config));

const splitLegacyMigrationStatement = flow(
  Str.trim,
  Str.split(LegacyStatementBoundary),
  A.map(Str.trim),
  A.filter(Str.isNonEmpty),
  A.map((part) => (Str.endsWith(";")(part) ? part : `${part};`))
);

const normalizeMigration = (migration: MigrationMeta): MigrationMeta => ({
  ...migration,
  sql: A.flatMap(migration.sql, splitLegacyMigrationStatement),
});

const readNormalizedMigrationFiles = (
  config: MigrationConfig
): Effect.Effect<ReadonlyArray<MigrationMeta>, PostgresError> =>
  Effect.try({
    try: () => A.map(readMigrationFiles(config), normalizeMigration),
    catch: (cause) => PostgresError.fromUnknown("migrate", cause),
  });

const getDrizzleSession = <TSchema extends Record<string, unknown>, TRelations extends AnyRelations>(
  db: PostgresDrizzleDatabase<TSchema, TRelations>
): unknown => (db as unknown as { readonly session: unknown }).session;

// decision: pg-session-migrator-cast
const runPgEffectMigrations = <TSchema extends Record<string, unknown>, TRelations extends AnyRelations>(
  db: PostgresDrizzleDatabase<TSchema, TRelations>,
  migrations: ReadonlyArray<MigrationMeta>,
  config: MigrationConfig
): Effect.Effect<undefined, PostgresError> =>
  (
    PgEffectSessionMigrator.migrate as (
      migrations: ReadonlyArray<MigrationMeta>,
      session: unknown,
      config: MigrationConfig
    ) => Effect.Effect<undefined, NativeMigrationError, never>
  )(migrations, getDrizzleSession(db), config).pipe(
    Effect.mapError((cause) => PostgresError.fromUnknown("migrate", cause))
  );

/**
 * Run Drizzle Effect Postgres migrations and normalize failures.
 *
 * **Example** (Run folder migrations)
 *
 * ```ts
 * import { migrate } from "@beep/postgres"
 * import type { PostgresDrizzleDatabase } from "@beep/postgres"
 *
 * const runMigration = (db: PostgresDrizzleDatabase) => {
 *   const effect = migrate(db, { migrationsFolder: "./drizzle" })
 *   const deferred = migrate({ migrationsFolder: "./drizzle" })(db)
 *   return { deferred, effect }
 * }
 * console.log(runMigration)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const migrate: {
  <TSchema extends Record<string, unknown>, TRelations extends AnyRelations>(
    db: PostgresDrizzleDatabase<TSchema, TRelations>,
    config: MigrationConfig
  ): Effect.Effect<undefined, PostgresError>;
  (
    config: MigrationConfig
  ): <TSchema extends Record<string, unknown>, TRelations extends AnyRelations>(
    db: PostgresDrizzleDatabase<TSchema, TRelations>
  ) => Effect.Effect<undefined, PostgresError>;
} = dual(
  2,
  <TSchema extends Record<string, unknown>, TRelations extends AnyRelations>(
    db: PostgresDrizzleDatabase<TSchema, TRelations>,
    config: MigrationConfig
  ): Effect.Effect<undefined, PostgresError> =>
    readNormalizedMigrationFiles(config).pipe(
      Effect.flatMap((migrations) => runPgEffectMigrations(db, migrations, config))
    )
);
