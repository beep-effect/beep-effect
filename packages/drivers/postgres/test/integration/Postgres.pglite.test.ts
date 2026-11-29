import * as NodeURL from "node:url";
import {
  MigrationBundleConfig,
  MigrationBundleEntry,
  MigrationBundleLegacyNameSet,
  makeDrizzle,
  makeDrizzleLayer,
  migrate,
  migrateBundle,
  NativePgClient,
  PostgresClient,
  PostgresDrizzle,
} from "@beep/postgres";
import { it } from "@beep/test-runner";
import { makePgliteIntegrationGate, TestDatabaseInfo } from "@beep/test-utils";
import { A } from "@beep/utils";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect } from "@effect/vitest";
import { formatToMillis } from "drizzle-orm/migrator.utils";
import { integer, pgTable, serial, text } from "drizzle-orm/pg-core";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import * as Statement from "effect/sql/Statement";

const ArithmeticValueRow = S.Struct({ value: S.Finite });
const MigrationJournalEntryRow = S.Struct({ hash: S.String, name: S.String });
const MigrationJournalNameRow = S.Struct({ name: S.String });
const ColumnNameRow = S.Struct({ column_name: S.String });

const sha256Hex = Effect.fnUntraced(function* (text: string) {
  const crypto = yield* Digest.Digest;
  const digest1 = yield* crypto.digest(Digest.sha256, new TextEncoder().encode(text));
  return Hex.encode(digest1);
});

const { shouldRunPgliteIntegration, makePgliteLayer } = makePgliteIntegrationGate();
const migrationsFolder = NodeURL.fileURLToPath(new URL("./fixtures/migrations", import.meta.url));
const fixtureMigrationName = "20260101000000_create_driver_migrated_notes";

const driverNotes = pgTable("driver_notes", {
  body: text("body").notNull(),
  id: serial("id").primaryKey(),
  rating: integer("rating").notNull(),
});

const migratedNotes = pgTable("driver_migrated_notes", {
  body: text("body").notNull(),
  id: serial("id").primaryKey(),
});

const bundleNotes = pgTable("driver_bundle_notes", {
  body: text("body").notNull(),
  id: serial("id").primaryKey(),
});

const unmarkedMultiStatementBundle = {
  name: "20260102000000_create_driver_bundle_notes",
  sql: A.join(
    [
      "CREATE TABLE driver_bundle_notes (",
      "  id SERIAL PRIMARY KEY,",
      "  body TEXT NOT NULL",
      ");",
      "",
      "CREATE UNIQUE INDEX driver_bundle_notes_body_unique_idx",
      "  ON driver_bundle_notes (body);",
      "",
    ],
    "\n"
  ),
};

const makePostgresClientLayer = () =>
  NativePgClient.PgClient.pipe(
    Effect.service,
    Effect.map(PostgresClient.fromPgClient),
    Layer.unwrap,
    Layer.provideMerge(makePgliteLayer())
  );

const makePostgresDrizzleLayer = () =>
  makeDrizzleLayer().pipe(Layer.provideMerge(makePgliteLayer({ migrate: createDriverNotesTable })));

const createDriverNotesTable = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  yield* sql`
    CREATE TABLE driver_notes (
      id SERIAL PRIMARY KEY,
      body TEXT NOT NULL,
      rating INTEGER NOT NULL
    )
  `;
});

const bodiesWithRatings = (rows: ReadonlyArray<{ readonly body: string; readonly rating: number }>) =>
  pipe(
    rows,
    A.map((row) => `${row.body}:${row.rating}`)
  );

if (!shouldRunPgliteIntegration) {
  describe.skip("Postgres PgLite integration", () => {});
} else {
  describe("Postgres PgLite integration, layers acquired serially on the single-connection server", {
    concurrent: false,
  }, () => {
    it.layer(makePostgresClientLayer(), { timeout: "2 minutes" })((it) => {
      it.effect(
        "provides PostgresClient over the PgLite PgClient",
        Effect.fnUntraced(function* () {
          const beepClient = yield* PostgresClient;
          const nativeClient = yield* NativePgClient.PgClient;
          const sql = (yield* SqlClient.SqlClient).withoutTransforms();
          const info = yield* TestDatabaseInfo;
          const rows = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: ArithmeticValueRow,
            execute: () => sql`SELECT 41 + 1 AS value`,
          })();
          const value = pipe(
            rows,
            A.head,
            O.map((row) => row.value),
            O.getOrElse(() => 0)
          );

          expect(["pg-external", "pglite-testcontainers", "pglite-inprocess"]).toContain(info.driver);
          expect(beepClient).toBe(nativeClient);
          expect(value).toBe(42);
        }),
        120_000
      );
    });

    it.layer(makePostgresDrizzleLayer(), { timeout: "2 minutes" })((it) => {
      it.effect(
        "runs Drizzle CRUD and transactions through makeDrizzleLayer",
        Effect.fnUntraced(function* () {
          const db = yield* PostgresDrizzle;

          yield* db.insert(driverNotes).values([
            { body: "alpha", rating: 2 },
            { body: "beta", rating: 1 },
          ]);

          const selected = yield* db
            .select({ body: driverNotes.body, rating: driverNotes.rating })
            .from(driverNotes)
            .orderBy(driverNotes.rating);
          const transacted = yield* db.transaction(
            Effect.fnUntraced(function* (tx) {
              yield* tx.insert(driverNotes).values({ body: "tx", rating: 3 });
              return yield* tx
                .select({ body: driverNotes.body, rating: driverNotes.rating })
                .from(driverNotes)
                .orderBy(driverNotes.rating);
            })
          );

          expect(bodiesWithRatings(selected)).toEqual(["beta:1", "alpha:2"]);
          expect(bodiesWithRatings(transacted)).toEqual(["beta:1", "alpha:2", "tx:3"]);
        }),
        120_000
      );
    });

    it.layer(makePgliteLayer(), { timeout: "2 minutes" })((it) => {
      it.effect(
        "runs Drizzle migrations from a fixture folder through PgLite",
        Effect.fnUntraced(function* () {
          const info = yield* TestDatabaseInfo;
          const db = yield* makeDrizzle();
          const migrationsSchema = pipe(
            info.schema,
            O.getOrElse(() => "drizzle")
          );

          yield* migrate(db, {
            migrationsFolder,
            migrationsSchema,
          });
          yield* db.insert(migratedNotes).values({ body: "from migration" });
          const rows = yield* db.select({ body: migratedNotes.body }).from(migratedNotes);

          const result = pipe(
            rows,
            A.map((row) => row.body)
          );

          expect(result).toEqual(["from migration"]);
        }),
        120_000
      );
    });

    it.layer(Layer.mergeAll(makePgliteLayer(), NodeServices.layer, NodeCrypto.layerDigest), { timeout: "2 minutes" })(
      (it) => {
        it.effect(
          "continues a folder-migrated journal from an in-memory bundle",
          Effect.fnUntraced(function* () {
            const fs = yield* FileSystem.FileSystem;
            const info = yield* TestDatabaseInfo;
            const path = yield* Path.Path;
            const db = yield* makeDrizzle();
            const sql = (yield* SqlClient.SqlClient).withoutTransforms();
            const fixtureMigrationSql = yield* fs.readFileString(
              path.join(migrationsFolder, fixtureMigrationName, "migration.sql")
            );
            const fixtureMigrationHash = yield* sha256Hex(fixtureMigrationSql);
            const migrationsSchema = pipe(
              info.schema,
              O.getOrElse(() => "drizzle")
            );

            yield* migrate(db, { migrationsFolder, migrationsSchema });

            yield* migrateBundle(
              db,
              MigrationBundleConfig.make({
                migrations: [MigrationBundleEntry.make({ name: fixtureMigrationName, sql: fixtureMigrationSql })],
                migrationsSchema,
              })
            );

            const journalAfterHandoff = yield* SqlSchema.findAll({
              Request: S.Void,
              Result: MigrationJournalEntryRow,
              execute: () => sql`
                SELECT hash, name FROM ${Statement.identifier(migrationsSchema)}.__drizzle_migrations ORDER BY id
              `,
            })();

            expect(
              pipe(
                journalAfterHandoff,
                A.map(({ hash, name }) => ({ hash, name }))
              ),
              "the same migration delivered as a bundle is a no-op on the name-keyed journal"
            ).toEqual([
              {
                hash: fixtureMigrationHash,
                name: fixtureMigrationName,
              },
            ]);

            yield* migrateBundle(
              db,
              MigrationBundleConfig.make({
                migrations: [
                  MigrationBundleEntry.make({ name: fixtureMigrationName, sql: fixtureMigrationSql }),
                  MigrationBundleEntry.make(unmarkedMultiStatementBundle),
                ],
                migrationsSchema,
              })
            );

            yield* db.insert(bundleNotes).values({ body: "from bundle" });
            const rows = yield* db.select({ body: bundleNotes.body }).from(bundleNotes);
            const journalNames = yield* SqlSchema.findAll({
              Request: S.Void,
              Result: MigrationJournalNameRow,
              execute: () => sql`
                SELECT name FROM ${Statement.identifier(migrationsSchema)}.__drizzle_migrations ORDER BY id
              `,
            })();

            expect(
              pipe(
                rows,
                A.map((row) => row.body)
              )
            ).toEqual(["from bundle"]);
            expect(
              pipe(
                journalNames,
                A.map((row) => row.name)
              ),
              "a new bundle migration applies and journals normally"
            ).toEqual([fixtureMigrationName, unmarkedMultiStatementBundle.name]);

            const invalidNameError = yield* migrateBundle(
              db,
              MigrationBundleConfig.make(
                {
                  migrations: [MigrationBundleEntry.make({ name: "", sql: "SELECT 1;\n" }, { disableChecks: true })],
                  migrationsSchema,
                },
                { disableChecks: true }
              )
            ).pipe(Effect.flip);

            expect(
              invalidNameError._tag,
              "migrateBundle's own decode rejects an unnamed entry built with checks disabled"
            ).toBe("PostgresError");
          }),
          120_000
        );

        it.effect(
          "skips a re-baseline only after the complete legacy journal is present",
          Effect.fnUntraced(function* () {
            const info = yield* TestDatabaseInfo;
            const db = yield* makeDrizzle();
            const sql = (yield* SqlClient.SqlClient).withoutTransforms();
            const migrationsSchema = pipe(
              info.schema,
              O.getOrElse(() => "drizzle")
            );
            const firstLegacy = {
              name: "20260101000000_legacy_first",
              sql: "CREATE TABLE legacy_rebaseline_probe (id integer PRIMARY KEY);\n",
            };
            const secondLegacy = {
              name: "20260101000001_legacy_second",
              sql: "ALTER TABLE legacy_rebaseline_probe ADD COLUMN prior_value text;\n",
            };
            const canonicalBaseline = {
              name: "20260101000002_canonical_baseline",
              sql: "CREATE TABLE legacy_rebaseline_probe (id integer PRIMARY KEY, prior_value text);\n",
            };
            const compatibility = MigrationBundleLegacyNameSet.make({
              canonicalName: canonicalBaseline.name,
              legacyNames: [firstLegacy.name, secondLegacy.name],
            });

            yield* migrateBundle(
              db,
              MigrationBundleConfig.make({
                migrations: [MigrationBundleEntry.make(firstLegacy), MigrationBundleEntry.make(secondLegacy)],
                migrationsSchema,
              })
            );
            yield* migrateBundle(
              db,
              MigrationBundleConfig.make({
                legacyNameSets: [compatibility],
                migrations: [
                  MigrationBundleEntry.make(canonicalBaseline),
                  MigrationBundleEntry.make({
                    name: "20260101000003_after_rebaseline",
                    sql: "ALTER TABLE legacy_rebaseline_probe ADD COLUMN current_value text;\n",
                  }),
                ],
                migrationsSchema,
              })
            );

            const columns = yield* SqlSchema.findAll({
              Request: S.Void,
              Result: ColumnNameRow,
              execute: () => sql`
                SELECT column_name
                FROM information_schema.columns
                WHERE table_name = 'legacy_rebaseline_probe'
                ORDER BY ordinal_position
              `,
            })();
            expect(A.map(columns, (row) => row.column_name)).toEqual(["id", "prior_value", "current_value"]);
            const journalNames = yield* SqlSchema.findAll({
              Request: S.Void,
              Result: MigrationJournalNameRow,
              execute: () => sql`
                SELECT name FROM ${Statement.identifier(migrationsSchema)}.__drizzle_migrations ORDER BY id
              `,
            })();
            expect(
              A.takeRight(
                A.map(journalNames, (row) => row.name),
                3
              )
            ).toEqual([firstLegacy.name, secondLegacy.name, "20260101000003_after_rebaseline"]);
          }),
          120_000
        );

        it.effect(
          "upgrades a complete version-zero legacy journal before skipping a re-baseline",
          Effect.fnUntraced(function* () {
            const info = yield* TestDatabaseInfo;
            const db = yield* makeDrizzle();
            const sql = (yield* SqlClient.SqlClient).withoutTransforms();
            const migrationsSchema = pipe(
              info.schema,
              O.getOrElse(() => "drizzle")
            );
            const migrationsTable = "__drizzle_migrations_v0_rebaseline";
            const firstLegacy = {
              name: "20260103000000_legacy_first",
              sql: "CREATE TABLE legacy_v0_rebaseline_probe (id integer PRIMARY KEY);\n",
            };
            const secondLegacy = {
              name: "20260103000001_legacy_second",
              sql: "ALTER TABLE legacy_v0_rebaseline_probe ADD COLUMN prior_value text;\n",
            };
            const canonicalBaseline = {
              name: "20260103000002_canonical_baseline",
              sql: "CREATE TABLE legacy_v0_rebaseline_probe (id integer PRIMARY KEY, prior_value text);\n",
            };

            yield* sql`CREATE SCHEMA IF NOT EXISTS ${Statement.identifier(migrationsSchema)}`;
            yield* sql`
            CREATE TABLE ${Statement.identifier(migrationsSchema)}.${Statement.identifier(migrationsTable)} (
              id serial PRIMARY KEY,
              hash text NOT NULL,
              created_at bigint
            )
          `;
            yield* sql`CREATE TABLE legacy_v0_rebaseline_probe (id integer PRIMARY KEY)`;
            yield* sql`ALTER TABLE legacy_v0_rebaseline_probe ADD COLUMN prior_value text`;
            const firstLegacyHash = yield* sha256Hex(firstLegacy.sql);
            const secondLegacyHash = yield* sha256Hex(secondLegacy.sql);
            yield* sql`
            INSERT INTO ${Statement.identifier(migrationsSchema)}.${Statement.identifier(migrationsTable)}
              (hash, created_at)
            VALUES
              (
                ${firstLegacyHash},
                ${formatToMillis(Str.slice(0, 14)(firstLegacy.name))}
              ),
              (
                ${secondLegacyHash},
                ${formatToMillis(Str.slice(0, 14)(secondLegacy.name))}
              )
          `;

            yield* migrateBundle(
              db,
              MigrationBundleConfig.make({
                legacyNameSets: [
                  MigrationBundleLegacyNameSet.make({
                    canonicalName: canonicalBaseline.name,
                    legacyNames: [firstLegacy.name, secondLegacy.name],
                  }),
                ],
                migrations: [
                  MigrationBundleEntry.make(canonicalBaseline),
                  MigrationBundleEntry.make({
                    name: "20260103000003_after_rebaseline",
                    sql: "ALTER TABLE legacy_v0_rebaseline_probe ADD COLUMN current_value text;\n",
                  }),
                ],
                migrationsSchema,
                migrationsTable,
              })
            );

            const journalNames = yield* SqlSchema.findAll({
              Request: S.Void,
              Result: MigrationJournalNameRow,
              execute: () => sql`
                SELECT name
                FROM ${Statement.identifier(migrationsSchema)}.${Statement.identifier(migrationsTable)}
                ORDER BY id
              `,
            })();
            expect(A.map(journalNames, (row) => row.name)).toEqual([
              firstLegacy.name,
              secondLegacy.name,
              "20260103000003_after_rebaseline",
            ]);
          }),
          120_000
        );

        it.effect(
          "refuses a partial legacy journal instead of applying a conflicting baseline",
          Effect.fnUntraced(function* () {
            const info = yield* TestDatabaseInfo;
            const db = yield* makeDrizzle();
            const migrationsSchema = pipe(
              info.schema,
              O.getOrElse(() => "drizzle")
            );
            const firstLegacy = {
              name: "20260102000000_legacy_first",
              sql: "CREATE TABLE partial_rebaseline_probe (id integer PRIMARY KEY);\n",
            };
            const canonicalBaseline = {
              name: "20260102000002_canonical_baseline",
              sql: "CREATE TABLE partial_rebaseline_probe (id integer PRIMARY KEY);\n",
            };
            yield* migrateBundle(
              db,
              MigrationBundleConfig.make({ migrations: [MigrationBundleEntry.make(firstLegacy)], migrationsSchema })
            );

            const failure = yield* migrateBundle(
              db,
              MigrationBundleConfig.make({
                legacyNameSets: [
                  MigrationBundleLegacyNameSet.make({
                    canonicalName: canonicalBaseline.name,
                    legacyNames: [firstLegacy.name, "20260102000001_legacy_second"],
                  }),
                ],
                migrations: [MigrationBundleEntry.make(canonicalBaseline)],
                migrationsSchema,
              })
            ).pipe(Effect.flip);

            expect(failure._tag).toBe("PostgresError");
            expect(O.getOrElse(failure.message, () => "")).toContain("partial legacy migration history");
          }),
          120_000
        );
      }
    );
  });
}
