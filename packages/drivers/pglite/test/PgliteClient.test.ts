import { describe, expect } from "@effect/vitest"
import { assertNone, assertSome } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as SqlError from "effect/sql/SqlError"
import * as SqlSchema from "effect/sql/SqlSchema"

import { PgliteClient, PgliteError, make, makeLayer } from "@beep/pglite"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

class PgliteClientTestOperationError extends S.TaggedError<
  PgliteClientTestOperationError,
  { readonly brand: unique symbol }
>()(
  "PgliteClientTestOperationError",
  { cause: S.Defect({ includeStack: true }) },
  { description: "A failed external operation in PgliteClient.test.ts." }
) {}

const PgliteErrorArbitrary = Arbitrary.schema(PgliteError).pipe(Arbitrary.filter((error) => O.isNone(error.cause)))
const PgliteErrorWithCauseArbitrary = Arbitrary.schema(PgliteError).pipe(
  Arbitrary.map((error) => {
    const cause = new Error(error.operation, { cause: "native database failure" })
    cause.name = "PgliteNativeError"
    cause.stack = "PGlite native stack"
    return PgliteError.make({ operation: error.operation, message: error.message, cause: O.some(cause) })
  })
)
const encodePgliteError = S.encodeUnknownResult(PgliteError)
const decodePgliteError = S.decodeUnknownResult(PgliteError)
const encodePgliteErrorEffect = S.encodeEffect(PgliteError)
const decodePgliteErrorEffect = S.decodeEffect(PgliteError)
const decodeErrorInstance = S.decodeUnknownEffect(S.ErrorInstance())

describe("PgliteError", () => {
  it("normalizes an unknown failure into the tagged driver error", () => {
    const error = PgliteError.fromUnknown("connect", new Error("boom"))

    expect(error).toBeInstanceOf(PgliteError)
    expect(error._tag).toBe("PgliteError")
    expect(error.operation).toBe("connect")
    expect(O.getOrNull(error.message)).toBe("boom")
  })

  it("keeps an Error cause instead of dropping it", () => {
    const cause = new Error("boom")
    const error = PgliteError.fromUnknown("connect", cause)

    assertSome(error.cause, cause)
    assertSome(error.message, "boom")
  })

  it("keeps a non-Error cause without inventing a message", () => {
    const error = PgliteError.fromUnknown("connect", "socket closed")

    assertSome(error.cause, "socket closed")
    assertNone(error.message)
  })

  it("leaves cause and message empty when no failure was supplied", () => {
    const error = PgliteError.fromUnknown("connect")

    assertNone(error.cause)
    assertNone(error.message)
  })

  it.prop(
    "round-trips schema-derived driver errors through their encoded shape",
    [PgliteErrorArbitrary],
    ([error]) => {
      const encoded = error.pipe(encodePgliteError, Result.getOrThrow)
      const decoded = Result.getOrThrow(decodePgliteError(encoded))

      expect(decoded).toEqual(error)
    },
    { arbitrary: fcRuns(50) }
  )

  it.effect.prop(
    "preserves cause-bearing driver error fields and encoded codec stability",
    [PgliteErrorWithCauseArbitrary],
    ([error]) =>
      Effect.gen(function* () {
        const encoded = yield* encodePgliteErrorEffect(error)
        const decoded = yield* decodePgliteErrorEffect(encoded)
        const encodedPgliteErrorEffect = yield* encodePgliteErrorEffect(decoded)
        expect(encodedPgliteErrorEffect).toEqual(encoded)
        expect(decoded.operation).toBe(error.operation)
        expect(decoded.message).toEqual(error.message)
        const fromOption1 = yield* Effect.fromOption(decoded.cause)
        const cause = yield* decodeErrorInstance(fromOption1)
        expect(cause.name).toBe("PgliteNativeError")
        expect(cause.message).toBe(error.operation)
        expect(cause.stack).toBe("PGlite native stack")
        expect(cause.cause).toBe("native database failure")
      }),
    { arbitrary: fcRuns(50) }
  )
})

describe("PgliteClient layer lifecycle", () => {
  it.layer(Reactivity.layer)((it) => {
    it.effect(
      "retains the SQL cause when the data directory cannot be read during connection",
      Effect.fnUntraced(function* () {
        const cause = new Error("data directory unavailable")
        const failure = yield* make({
          get dataDir(): string {
            throw cause
          }
        }).pipe(Effect.flip)
        expect(failure).toBeInstanceOf(PgliteError)
        expect(failure.operation).toBe("connect")
        const sql = O.getOrThrow(failure.cause)
        expect(SqlError.isSqlError(sql) && sql.reason.cause).toBe(cause)
      })
    )
  })

  it.effect(
    "closes the managed PGlite instance when the layer scope closes",
    Effect.fnUntraced(function* () {
      const scope = yield* Scope.make()
      yield* Effect.log("PGlite phase: acquire in-process database")
      const context = yield* Layer.buildWithScope(makeLayer(), scope)
      const client = Context.get(context, PgliteClient)

      yield* Effect.log("PGlite phase: explicitly close database scope")
      yield* Scope.close(scope, Exit.void)

      yield* Effect.log("PGlite phase: verify query failure after close")
      const queryAfterClose = yield* Effect.exit(
        Effect.tryPromise({
          try: () => client.pglite.query("SELECT 1"),
          catch: (cause) => PgliteClientTestOperationError.make({ cause })
        })
      )
      expect(queryAfterClose._tag).toBe("Failure")
    }),
    { timeout: 90_000 }
  )
})

it.layer(makeLayer(), { timeout: "30 seconds" })("PgliteClient (in-memory)", (it) => {
  it.effect(
    "executes PostgreSQL-dialect SQL through the generic SqlClient",
    Effect.fnUntraced(function* () {
      const sql = (yield* SqlClient.SqlClient).withoutTransforms()
      yield* sql`CREATE TABLE notes (id SERIAL PRIMARY KEY, body TEXT NOT NULL)`
      yield* sql`INSERT INTO notes (body) VALUES ('hello'), ('world')`
      const rows = yield* SqlSchema.findAll({
        Request: S.Void,
        Result: S.Struct({ body: S.String }),
        execute: () => sql`SELECT body FROM notes ORDER BY id`
      })()

      expect(A.map(rows, (row) => row.body)).toEqual(["hello", "world"])
    })
  )
})
