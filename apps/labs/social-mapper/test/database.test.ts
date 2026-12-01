import { describe, it } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import { decodeRows, LibraryDatabase } from "@/core/database";
import { SqliteMemory } from "./store.layer.ts";

const Migration = S.Struct({ migration_id: S.Int, name: S.String });

const Table = S.Struct({ name: S.String });

const Sync = S.Struct({ synchronous: S.Finite });

const database = LibraryDatabase.layer.pipe(Layer.provideMerge(SqliteMemory));

describe("LibraryDatabase", () => {
  it.layer(database, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("syncs the file at checkpoints, not at every commit", () =>
      Effect.gen(function* () {
        const { sql } = yield* LibraryDatabase;
        const mode = yield* decodeRows(Sync)(sql.unsafe("PRAGMA synchronous"));
        deepStrictEqual(mode, [{ synchronous: 1 }]);
      })
    );

    it.effect("creates every table once and records the migration, however often it is opened", () =>
      Effect.gen(function* () {
        yield* LibraryDatabase.layer.pipe(Layer.build, Effect.scoped);
        const { sql } = yield* LibraryDatabase;
        const migrations = yield* decodeRows(Migration)(
          sql`SELECT migration_id, name FROM social_mapper_migrations ORDER BY migration_id`
        );
        deepStrictEqual(migrations, [{ migration_id: 1, name: "party_model" }]);
        const tables = yield* decodeRows(Table)(
          sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
        );
        deepStrictEqual(
          A.map(tables, ({ name }) => name),
          [
            "account_aliases",
            "account_handles",
            "accounts",
            "assets",
            "depictions",
            "displaced_links",
            "links",
            "parties",
            "party_references",
            "post_accounts",
            "post_surfaces",
            "posts",
            "slot_tags",
            "slots",
            "social_mapper_migrations",
            "surfaces",
          ]
        );
      })
    );

    it.effect("rolls a transaction back and reports a failed statement as a storage failure", () =>
      Effect.gen(function* () {
        const { sql, transaction } = yield* LibraryDatabase;
        const failed = yield* Effect.flip(
          transaction(
            Effect.gen(function* () {
              yield* sql`INSERT INTO parties (id, body) VALUES (1, '{}')`;
              yield* sql`INSERT INTO missing_table VALUES (1)`;
            })
          )
        );
        strictEqual(failed._tag, "StorageFailed");
        const rows = yield* decodeRows(S.Struct({ id: S.Int }))(sql`SELECT id FROM parties`);
        deepStrictEqual(rows, []);
      })
    );

    it.effect("reports rows that do not decode as a storage failure", () =>
      Effect.gen(function* () {
        const { sql } = yield* LibraryDatabase;
        const failed = yield* Effect.flip(sql`SELECT 1 AS id`.pipe(decodeRows(S.Struct({ id: S.String }))));
        strictEqual(failed._tag, "StorageFailed");
      })
    );
  });
});
