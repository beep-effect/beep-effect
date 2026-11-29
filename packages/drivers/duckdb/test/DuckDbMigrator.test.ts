import { DuckDbMigrator, DuckDbTestLayer } from "@beep/duckdb";
import { it } from "@beep/test-runner";
import { assert, describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

// Ported from effect@4.0.5 packages/sql/pglite/test/Migrator.test.ts.

const MigrationIdRow = S.Struct({ migration_id: S.Finite });
const MigrationRow = MigrationIdRow.mapFields(Struct.assign({ name: S.String, created_at: S.Unknown }));

const withSql = <A, E>(f: (sql: SqlClient.SqlClient) => Effect.Effect<A, E>) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), f);

const recordedIds = (table: string) =>
  withSql((sql) =>
    Effect.map(
      SqlSchema.findAll({
        Request: S.Void,
        Result: MigrationIdRow,
        execute: () => sql`SELECT migration_id FROM ${sql(table)} ORDER BY migration_id`,
      })(),
      A.map((row) => row.migration_id)
    )
  );

const tableExists = (name: string) =>
  withSql((sql) =>
    Effect.map(
      SqlSchema.findOne({
        Request: S.Void,
        Result: S.Struct({ n: S.Finite }),
        execute: () => sql`SELECT count(*) AS n FROM duckdb_tables() WHERE table_name = ${name}`,
      })(),
      (row) => row.n === 1
    )
  );

describe("DuckDbMigrator, per-test migration and data tables isolate tests sharing one database", () => {
  it.layer(Layer.mergeAll(DuckDbTestLayer, FileSystem.layerNoop({}), Path.layer), { timeout: "30 seconds" })((it) => {
    it.effect("fromRecord runs migrations in order and records them", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const loader = DuckDbMigrator.fromRecord({
          "2_seed": withSql((sql) => sql`INSERT INTO migrator_test (id, value) VALUES (1, 'hello')`),
          "1_create": withSql((sql) => sql`CREATE TABLE migrator_test (id INTEGER PRIMARY KEY, value TEXT)`),
        });

        const completed = yield* DuckDbMigrator.run({ loader });

        assert.deepStrictEqual(completed, [
          [1, "create"],
          [2, "seed"],
        ]);
        const rows = yield* sql`SELECT value FROM migrator_test`;
        assert.deepStrictEqual(rows, [{ value: "hello" }]);
        const migrations = yield* SqlSchema.findAll({
          Request: S.Void,
          Result: MigrationRow,
          execute: () => sql`SELECT migration_id, name, created_at FROM effect_sql_migrations ORDER BY migration_id`,
        })();
        assert.deepStrictEqual(
          A.map(migrations, (row) => [row.migration_id, row.name]),
          [
            [1, "create"],
            [2, "seed"],
          ]
        );
        for (const row of migrations) {
          expect(row.created_at).toBeInstanceOf(Date);
        }
      })
    );

    it.effect("rerun returns []", () =>
      Effect.gen(function* () {
        const table = "rerun_migrations";
        const loader = DuckDbMigrator.fromRecord({
          "1_create": withSql((sql) => sql`CREATE TABLE rerun_test (id INTEGER)`),
        });

        const first = yield* DuckDbMigrator.run({ loader, table });
        const second = yield* DuckDbMigrator.run({ loader, table });

        assert.deepStrictEqual(first, [[1, "create"]]);
        assert.deepStrictEqual(second, []);
        const recordedIds1 = yield* recordedIds(table);
        assert.deepStrictEqual(recordedIds1, [1]);
      })
    );

    it.effect("a failing migration dies with MigrationError and rolls back its whole batch", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const table = "failing_migrations";
        const base = {
          "1_base": withSql((sql) => sql`CREATE TABLE failing_base (id INTEGER)`),
        };
        const result = yield* DuckDbMigrator.run({ loader: DuckDbMigrator.fromRecord(base), table });
        assert.deepStrictEqual(result, [[1, "base"]]);

        const exit = yield* DuckDbMigrator.run({
          loader: DuckDbMigrator.fromRecord({
            ...base,
            "2_insert": withSql((sql) => sql`INSERT INTO failing_base VALUES (1)`),
            "3_extra": withSql((sql) => sql`CREATE TABLE failing_extra (id INTEGER)`),
            "4_boom": Effect.fail("boom"),
          }),
          table,
        }).pipe(Effect.exit);

        const failure = Exit.findError(exit);
        if (Result.isFailure(failure)) {
          return assert.fail("expected the failing migration run to fail with a MigrationError");
        }
        const error = failure.success;
        assert(error instanceof DuckDbMigrator.MigrationError, "a failing migration is a typed failure, not a defect");
        assert.strictEqual(error.kind, "Failed");
        assert.strictEqual(error.cause, "boom");

        const recordedIds2 = yield* recordedIds(table);
        assert.deepStrictEqual(recordedIds2, [1]);
        const value3 = yield* sql`SELECT * FROM failing_base`;
        assert.deepStrictEqual(value3, []);
        const tableExists4 = yield* tableExists("failing_extra");
        assert.isFalse(tableExists4);
      })
    );

    it.effect("a migration that opens sql.withTransaction succeeds", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const table = "nested_tx_migrations";
        const loader = DuckDbMigrator.fromRecord({
          "1_create": withSql((sql) => sql`CREATE TABLE nested_tx_test (id INTEGER)`),
          "2_nested": withSql((sql) =>
            sql.withTransaction(
              Effect.andThen(sql`INSERT INTO nested_tx_test VALUES (1)`, sql`INSERT INTO nested_tx_test VALUES (2)`)
            )
          ),
        });

        const result5 = yield* DuckDbMigrator.run({ loader, table });
        assert.deepStrictEqual(result5, [
          [1, "create"],
          [2, "nested"],
        ]);
        const value6 = yield* sql`SELECT id FROM nested_tx_test ORDER BY id`;
        assert.deepStrictEqual(value6, [{ id: 1 }, { id: 2 }]);
        const recordedIds7 = yield* recordedIds(table);
        assert.deepStrictEqual(recordedIds7, [1, 2]);
      })
    );

    it.effect("reuses a custom migrations table whose name needs quoting", () =>
      Effect.gen(function* () {
        const table = "custom migrations";
        const loader = DuckDbMigrator.fromRecord({ "1_first": Effect.void });

        const result8 = yield* DuckDbMigrator.run({ loader, table });
        assert.deepStrictEqual(result8, [[1, "first"]]);
        const result9 = yield* DuckDbMigrator.run({ loader, table });
        assert.deepStrictEqual(result9, []);
        const recordedIds10 = yield* recordedIds(table);
        assert.deepStrictEqual(recordedIds10, [1]);
      })
    );
  });

  it.layer(
    DuckDbMigrator.layer({
      loader: DuckDbMigrator.fromRecord({
        "1_init": withSql((sql) => sql`CREATE TABLE layer_test (id INTEGER PRIMARY KEY, value TEXT)`),
        "2_insert": withSql((sql) => sql`INSERT INTO layer_test VALUES (1, 'hello')`),
      }),
    }).pipe(Layer.provideMerge(DuckDbTestLayer), Layer.provide(Layer.merge(FileSystem.layerNoop({}), Path.layer))),
    { timeout: "30 seconds" }
  )((it) => {
    it.effect("DuckDbMigrator.layer builds and migrates", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const value11 = yield* sql`SELECT value FROM layer_test`;
        assert.deepStrictEqual(value11, [{ value: "hello" }]);
        const recordedIds12 = yield* recordedIds("effect_sql_migrations");
        assert.deepStrictEqual(recordedIds12, [1, 2]);
      })
    );
  });
});
