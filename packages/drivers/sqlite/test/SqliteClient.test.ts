/**
 * The client half of this suite is Bun-only: `@effect/sql-sqlite-bun` imports
 * `bun:sqlite`, so the driver module is loaded with a dynamic import inside a
 * block that is skipped under Node. The error schema half runs on both
 * runtimes because `@beep/sqlite/Sqlite.errors` has no Bun dependency.
 */
import { SqliteError } from "@beep/sqlite/Sqlite.errors";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Reactivity from "effect/reactivity/Reactivity";
import * as S from "effect/Schema";
import * as SqlSchema from "effect/sql/SqlSchema";

class SqliteClientTestLoadError extends S.TaggedError<SqliteClientTestLoadError, { readonly brand: unique symbol }>()(
  "SqliteClientTestLoadError",
  { cause: S.Defect({ includeStack: true }) },
  { description: "Failed to load the Bun-only @beep/sqlite driver module in SqliteClient.test.ts." }
) {}

const isBunRuntime = P.isNotUndefined(process.versions.bun);

const loadDriver = Effect.tryPromise({
  try: () => import("@beep/sqlite"),
  catch: (cause) => SqliteClientTestLoadError.make({ cause }),
});

describe("SqliteError", () => {
  it("normalizes an unknown failure into the tagged driver error", () => {
    const error = SqliteError.fromUnknown("connect", new Error("boom"));

    expect(error).toBeInstanceOf(SqliteError);
    expect(error._tag).toBe("SqliteError");
    expect(error.operation).toBe("connect");
    expect(O.getOrNull(error.message)).toBe("boom");
  });
});

describe.skipIf(!isBunRuntime)("SqliteClient (Bun runtime)", () => {
  it.layer(Reactivity.layer, { timeout: "30 seconds" })("make", (it) => {
    it.effect(
      "executes select 1 through an in-memory client",
      Effect.fnUntraced(function* () {
        const driver = yield* loadDriver;
        const sql = (yield* driver.make({ filename: ":memory:" })).withoutTransforms();
        const rows = yield* SqlSchema.findAll({
          Request: S.Void,
          Result: S.Struct({ one: S.Finite }),
          execute: () => sql`SELECT 1 AS one`,
        })();

        expect(A.map(rows, (row) => row.one)).toEqual([1]);
      })
    );

    it.effect(
      "fails a database it cannot open with a connect-scoped SqliteError",
      Effect.fnUntraced(function* () {
        const driver = yield* loadDriver;
        const error = yield* Effect.flip(driver.make({ filename: "/nonexistent/store.sqlite" }));

        expect(error).toBeInstanceOf(SqliteError);
        expect(error.operation).toBe("connect");
      })
    );
  });
});
