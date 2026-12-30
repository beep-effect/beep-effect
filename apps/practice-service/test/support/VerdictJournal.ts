import * as Effect from "effect/Effect"
import * as P from "effect/Predicate"
import * as SqlClient from "effect/sql/SqlClient"

/** Provide a SQLite journal from the driver supported by the test runtime. */
export const journal = (filename: string) =>
  Effect.provideServiceEffect(
    SqlClient.SqlClient,
    Effect.gen(function* () {
      const driver = yield* P.isUndefined(process.versions.bun)
        ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
        : Effect.promise(() => import("@beep/sqlite"))
      return yield* driver.make({ filename })
    })
  )
