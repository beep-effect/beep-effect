/**
 * The one SQLite database the party model lives in, and the migrations that
 * give it its tables.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";
import { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/database");

const firstSchema = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE parties (id INTEGER PRIMARY KEY, body TEXT NOT NULL)`;
  yield* sql`
    CREATE TABLE party_references (
      party INTEGER NOT NULL,
      asset TEXT NOT NULL,
      canonical INTEGER NOT NULL,
      position INTEGER NOT NULL,
      PRIMARY KEY (party, asset)
    )`;
  yield* sql`
    CREATE TABLE accounts (
      seq INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL,
      native TEXT,
      handle TEXT,
      body TEXT NOT NULL
    )`;
  yield* sql`CREATE UNIQUE INDEX accounts_native ON accounts (platform, native) WHERE native IS NOT NULL`;
  yield* sql`CREATE UNIQUE INDEX accounts_handle ON accounts (platform, handle) WHERE handle IS NOT NULL`;
  yield* sql`
    CREATE TABLE account_handles (
      account TEXT NOT NULL,
      handle TEXT NOT NULL,
      until INTEGER NOT NULL
    )`;
  yield* sql`CREATE INDEX account_handles_account ON account_handles (account)`;
  yield* sql`
    CREATE TABLE links (
      party INTEGER NOT NULL,
      account TEXT NOT NULL,
      confirmed INTEGER NOT NULL,
      body TEXT NOT NULL,
      PRIMARY KEY (party, account)
    )`;
  yield* sql`CREATE UNIQUE INDEX links_claim ON links (account) WHERE confirmed = 1`;
  yield* sql`
    CREATE TABLE surfaces (
      account TEXT NOT NULL,
      listing TEXT NOT NULL,
      body TEXT NOT NULL,
      PRIMARY KEY (account, listing)
    )`;
  yield* sql`
    CREATE TABLE posts (
      seq INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL UNIQUE,
      author TEXT NOT NULL,
      native TEXT,
      published_at INTEGER,
      observed_at INTEGER NOT NULL
    )`;
  yield* sql`CREATE INDEX posts_author ON posts (author)`;
  yield* sql`
    CREATE TABLE post_accounts (
      post TEXT NOT NULL,
      role TEXT NOT NULL,
      position INTEGER NOT NULL,
      account TEXT NOT NULL,
      PRIMARY KEY (post, role, position)
    )`;
  yield* sql`CREATE INDEX post_accounts_account ON post_accounts (account, role)`;
  yield* sql`
    CREATE TABLE post_surfaces (
      post TEXT NOT NULL,
      account TEXT NOT NULL,
      listing TEXT NOT NULL,
      position INTEGER NOT NULL,
      PRIMARY KEY (post, account, listing)
    )`;
  yield* sql`CREATE INDEX post_surfaces_surface ON post_surfaces (account, listing)`;
  yield* sql`
    CREATE TABLE slots (
      post TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      kind TEXT NOT NULL,
      media TEXT,
      asset TEXT,
      PRIMARY KEY (post, ordinal)
    )`;
  yield* sql`CREATE INDEX slots_asset ON slots (asset)`;
  yield* sql`
    CREATE TABLE slot_tags (
      post TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      position INTEGER NOT NULL,
      account TEXT NOT NULL,
      point TEXT,
      PRIMARY KEY (post, ordinal, position)
    )`;
  yield* sql`CREATE INDEX slot_tags_account ON slot_tags (account)`;
  yield* sql`CREATE TABLE assets (id TEXT PRIMARY KEY, kind TEXT NOT NULL, extension TEXT NOT NULL, body TEXT NOT NULL)`;
  yield* sql`
    CREATE TABLE depictions (
      party INTEGER NOT NULL,
      asset TEXT NOT NULL,
      verdict TEXT NOT NULL,
      body TEXT NOT NULL,
      PRIMARY KEY (party, asset)
    )`;
});

const migrate = Migrator.make({})({
  loader: Migrator.fromRecord({ "1_party_model": firstSchema }),
  table: "social_mapper_migrations",
});

/**
 * Turns any failure of a statement or of decoding its rows into the
 * `StorageFailed` every store reports, keeping the message for the log.
 *
 * **Example** (Report a failed statement as a storage failure)
 *
 * ```ts import.meta.vitest name="Report a failed statement as a storage failure"
 * import { stored } from "@/core/database"
 * import * as Effect from "effect/Effect"
 *
 * const outcome = stored(Effect.fail(new Error("database is locked"))).pipe(
 *   Effect.catchTag("StorageFailed", ({ detail }) => Effect.succeed(detail))
 * )
 * Effect.runSync(outcome) // => "database is locked"
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const stored = <A, R>(
  effect: Effect.Effect<A, { readonly message: string }, R>
): Effect.Effect<A, StorageFailed, R> => Effect.mapError(effect, StorageFailed.of);

/**
 * Decodes the rows a query returns through a schema of the model, so no row
 * type is written by hand.
 *
 * **Example** (Decode rows through a model schema)
 *
 * ```ts import.meta.vitest name="Decode rows through a model schema"
 * import { decodeRows } from "@/core/database"
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 *
 * const rows = decodeRows(S.Struct({ id: S.Number }))(Effect.succeed([{ id: 1 }, { id: 2 }]))
 * Effect.runSync(rows) // => [{ id: 1 }, { id: 2 }]
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const decodeRows = <A, I>(schema: S.Codec<A, I>) => {
  const decode = S.decodeUnknownEffect(S.Array(schema));
  return <R>(
    rows: Effect.Effect<ReadonlyArray<unknown>, { readonly message: string }, R>
  ): Effect.Effect<ReadonlyArray<A>, StorageFailed, R> => stored(Effect.flatMap(rows, decode));
};

/**
 * Takes the first row of a result, or fails with the error the caller names
 * for a record that is not held.
 *
 * **Example** (Fail when no row came back)
 *
 * ```ts import.meta.vitest name="Fail when no row came back"
 * import { firstRow } from "@/core/database"
 * import * as Effect from "effect/Effect"
 *
 * const found = firstRow(() => "absent" as const)([{ id: 1 }])
 * Effect.runSync(found) // => { id: 1 }
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const firstRow =
  <E>(absent: () => E) =>
  <Row>(rows: ReadonlyArray<Row>): Effect.Effect<Row, E> =>
    Effect.mapError(Effect.fromOption(A.head(rows)), absent);

/**
 * **Details**
 *
 * Building the layer runs every migration the database has not yet seen, in
 * order, each in its own transaction and recorded in
 * `social_mapper_migrations`, so opening the same file twice changes nothing
 * and a later phase adds its own numbered migration. Every store of the party
 * model takes the client from here, which is how they share one file and its
 * transactions.
 *
 * **Example** (Open the database in memory)
 *
 * ```ts import.meta.vitest name="Open the database in memory"
 * import { LibraryDatabase } from "@/core/database"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(LibraryDatabase.layer) // => true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class LibraryDatabase extends Context.Service<
  LibraryDatabase,
  {
    readonly sql: SqlClient.SqlClient;
    readonly transaction: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | StorageFailed, R>;
  }
>()($I`LibraryDatabase`) {
  static readonly layer: Layer.Layer<LibraryDatabase, StorageFailed, SqlClient.SqlClient> = Layer.effect(
    LibraryDatabase,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* migrate.pipe(Effect.mapError(StorageFailed.of));
      return {
        sql,
        transaction: Effect.fn("LibraryDatabase.transaction")(<A, E, R>(effect: Effect.Effect<A, E, R>) =>
          sql.withTransaction(effect).pipe(Effect.catchIf(SqlError.isSqlError, flow(StorageFailed.of, Effect.fail)))
        ),
      };
    })
  );
}
