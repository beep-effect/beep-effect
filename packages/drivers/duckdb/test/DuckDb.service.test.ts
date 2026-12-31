import { NodeServices } from "@effect/platform-node"
import { describe, expect } from "@effect/vitest"
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Str from "effect/String"
import type { SqlError, SqlErrorReason } from "effect/sql/SqlError"
import * as TestClock from "effect/testing/TestClock"

import type { DuckDBConnection } from "@duckdb/node-api"
import { DuckDBInstance } from "@duckdb/node-api"

import {
  DuckDb,
  DuckDbConnectionOptions,
  DuckDbError,
  DuckDbErrorFromUnknownOptions,
  DuckDbOperation,
  DuckDbRow,
  DuckDbRows
} from "@beep/duckdb"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const provideScopedLayer =
  <ROut, E2, RIn>(layer: Layer.Layer<ROut, E2, RIn>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | E2, RIn | Exclude<R, ROut>> =>
    layer.pipe(
      Layer.build,
      Effect.flatMap((context) => effect.pipe(Effect.provide(context))),
      Effect.scoped
    )

class NativeTestDirectory extends Context.Service<NativeTestDirectory, string>()(
  "@beep/duckdb/test/DuckDb.service.test/NativeTestDirectory"
) {}

const nativeDirectoryLayer = Layer.effect(
  NativeTestDirectory,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.makeTempDirectoryScoped()
  })
).pipe(Layer.provideMerge(NodeServices.layer))

const patchDuckDbInstanceCreate = (create: typeof DuckDBInstance.create) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const original = DuckDBInstance.create
      DuckDBInstance.create = create
      return original
    }),
    (original) =>
      Effect.sync(() => {
        DuckDBInstance.create = original
      })
  )

type Latch = {
  readonly promise: Promise<void>
  readonly resolve: () => void
}

const makeLatch = (): Latch => {
  const latch = Promise.withResolvers<void>()
  return { promise: latch.promise, resolve: () => latch.resolve() }
}

const awaitLatch = (latch: Latch): Effect.Effect<void> => Effect.promise(() => latch.promise)

const liveSleep = (millis: number): Effect.Effect<void> =>
  Effect.sleep(Duration.millis(millis)).pipe(TestClock.withLive)

const latchResolvesWithin = (latch: Latch, millis: number): Effect.Effect<boolean> =>
  Effect.raceFirst(awaitLatch(latch).pipe(Effect.as(true)), liveSleep(millis).pipe(Effect.as(false)))

const fakeRowReader = (rows: DuckDbRows): Awaited<ReturnType<DuckDBConnection["runAndReadAll"]>> =>
  ({ getRowObjectsJson: () => rows }) as Awaited<ReturnType<DuckDBConnection["runAndReadAll"]>>

const fakeRunResult = {} as Awaited<ReturnType<DuckDBConnection["run"]>>

const encodeDuckDbErrorFromUnknownOptions = S.encodeEffect(DuckDbErrorFromUnknownOptions)
const decodeDuckDbErrorFromUnknownOptionsJson = S.decodeEffect(S.fromJsonString(DuckDbErrorFromUnknownOptions))
const encodeDuckDbError = S.encodeEffect(DuckDbError)
const decodeDuckDbErrorJson = S.decodeEffect(S.fromJsonString(DuckDbError))

const encodeJson = S.encodeEffect(S.fromJsonString(S.Unknown))

const encodeSchema = <Schema extends S.Codec<unknown>>(schema: Schema, value: Schema["Type"]) =>
  S.encodeEffect(schema)(value)

const DuckDbErrorFromUnknownOptionsArbitrary = Arbitrary.schema(DuckDbErrorFromUnknownOptions).pipe(
  Arbitrary.filter((options) => O.isNone(options.cause))
)
const DuckDbErrorArbitrary = Arbitrary.schema(DuckDbError).pipe(Arbitrary.filter((error) => O.isNone(error.cause)))

const assertSchemaRoundTrip = Effect.fn("assertSchemaRoundTrip")(function* <Schema extends S.Codec<unknown>>(
  schema: Schema,
  value: Schema["Type"]
) {
  const encoded = yield* S.encodeEffect(schema)(value)
  const decoded = yield* S.decodeUnknownEffect(schema)(encoded)
  return S.toEquivalence(schema)(decoded, value)
})

describe("@beep/duckdb", { concurrent: false }, () => {
  A.forEach(["Current transaction is aborted", 17], (probeCause) => {
    it.effect(
      `rolls back when the transaction probe rejects with ${probeCause}`,
      Effect.fnUntraced(function* () {
        const statements: Array<string> = []
        const connection = {
          closeSync: () => undefined,
          run: (statement: string) => {
            statements.push(statement)
            if (statement === "broken") return Promise.reject(new Error("statement failed"))
            if (statement === "SELECT 1 AS effect_sql_abort_probe") return Promise.reject(probeCause)
            return Promise.resolve(fakeRunResult)
          }
        }
        yield* patchDuckDbInstanceCreate(() =>
          Promise.resolve({
            closeSync: () => undefined,
            connect: () => Promise.resolve(connection)
          } as unknown as DuckDBInstance)
        )
        const error = yield* Effect.gen(function* () {
          const duckdb = yield* DuckDb
          return yield* duckdb.withTransaction((tx) => tx.run("broken").pipe(Effect.ignore))
        }).pipe(
          provideScopedLayer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" }))),
          Effect.flip
        )
        expect(error.operation).toBe("withTransaction")
        expect(Str.includes(error.message, "DuckDB aborted this transaction")).toBe(
          probeCause === "Current transaction is aborted"
        )
        expect(statements).toEqual(["BEGIN TRANSACTION", "broken", "SELECT 1 AS effect_sql_abort_probe", "ROLLBACK"])
      })
    )
  })

  it.effect("preserves encoded schema wire shapes", () =>
    Effect.gen(function* () {
      const encodedSchema = yield* encodeSchema(
        DuckDbConnectionOptions,
        DuckDbConnectionOptions.make({ databasePath: ":memory:" })
      )
      const encodedJson = yield* encodeJson(encodedSchema)
      const expectation = expect(encodedJson)
      const encodedJson7 = yield* encodeJson({ databasePath: ":memory:" })
      expectation.toBe(encodedJson7)
      const encodedSchema85 = yield* encodeSchema(
        DuckDbConnectionOptions,
        DuckDbConnectionOptions.make({
          databaseOptions: { access_mode: "READ_ONLY" },
          databasePath: "metrics.duckdb"
        })
      )
      const encodedJson1 = yield* encodeJson(encodedSchema85)
      const expectation1 = expect(encodedJson1)
      const encodedJson8 = yield* encodeJson({
        databaseOptions: { access_mode: "READ_ONLY" },
        databasePath: "metrics.duckdb"
      })
      expectation1.toBe(encodedJson8)
      const encodedSchema87 = yield* encodeSchema(
        DuckDbRow,
        Result.getOrThrow(S.decodeResult(DuckDbRow)({ empty: null, id: "run-1", ok: true, value: 42 }))
      )
      const encodedJson3 = yield* encodeJson(encodedSchema87)
      const expectation3 = expect(encodedJson3)
      const encodedJson10 = yield* encodeJson({ empty: null, id: "run-1", ok: true, value: 42 })
      expectation3.toBe(encodedJson10)
      const encodedSchema88 = yield* encodeSchema(
        DuckDbRows,
        Result.getOrThrow(S.decodeResult(DuckDbRows)([{ id: "run-1", value: 42 }]))
      )
      const encodedJson4 = yield* encodeJson(encodedSchema88)
      const expectation4 = expect(encodedJson4)
      const encodedJson11 = yield* encodeJson([{ id: "run-1", value: 42 }])
      expectation4.toBe(encodedJson11)
      const encodedSchema89 = yield* encodeSchema(
        DuckDbErrorFromUnknownOptions,
        DuckDbErrorFromUnknownOptions.make({
          databasePath: O.some("metrics.duckdb"),
          message: "Custom DuckDB failure.",
          statement: O.some("SELECT broken")
        })
      )
      const encodedJson5 = yield* encodeJson(encodedSchema89)
      const expectation5 = expect(encodedJson5)
      const encodedJson12 = yield* encodeJson({
        databasePath: "metrics.duckdb",
        message: "Custom DuckDB failure.",
        statement: "SELECT broken"
      })
      expectation5.toBe(encodedJson12)
      const encodedSchema90 = yield* encodeSchema(
        DuckDbError,
        DuckDbError.make({
          databasePath: O.some("metrics.duckdb"),
          message: "Custom DuckDB failure.",
          operation: "query",
          statement: O.some("SELECT broken")
        })
      )
      const encodedJson6 = yield* encodeJson(encodedSchema90)
      const expectation6 = expect(encodedJson6)
      const encodedJson13 = yield* encodeJson({
        _tag: "DuckDbError",
        databasePath: "metrics.duckdb",
        message: "Custom DuckDB failure.",
        operation: "query",
        statement: "SELECT broken"
      })
      expectation6.toBe(encodedJson13)
    })
  )

  it.effect.prop(
    "round-trips DuckDbConnectionOptions through encoded form",
    [DuckDbConnectionOptions],
    ([value]) => assertSchemaRoundTrip(DuckDbConnectionOptions, DuckDbConnectionOptions.make(value)),
    { arbitrary: fcRuns(20) }
  )

  it.effect.prop(
    "round-trips DuckDbOperation through encoded form",
    [DuckDbOperation],
    ([value]) => assertSchemaRoundTrip(DuckDbOperation, value),
    { arbitrary: fcRuns(20) }
  )

  it.effect.prop(
    "round-trips DuckDbRow through encoded form",
    [DuckDbRow],
    ([value]) => assertSchemaRoundTrip(DuckDbRow, value),
    { arbitrary: fcRuns(20) }
  )

  it.effect.prop(
    "round-trips DuckDbRows through encoded form",
    [DuckDbRows],
    ([value]) => assertSchemaRoundTrip(DuckDbRows, value),
    { arbitrary: fcRuns(20) }
  )

  it.effect.prop(
    "round-trips DuckDbErrorFromUnknownOptions through encoded form",
    [DuckDbErrorFromUnknownOptionsArbitrary],
    ([value]) => assertSchemaRoundTrip(DuckDbErrorFromUnknownOptions, value),
    { arbitrary: fcRuns(20) }
  )

  it.effect.prop(
    "round-trips DuckDbError through encoded form",
    [DuckDbErrorArbitrary],
    ([value]) => assertSchemaRoundTrip(DuckDbError, value),
    { arbitrary: fcRuns(20) }
  )

  it.effect.prop(
    "round-trips DuckDbErrorFromUnknownOptions with representable Some causes",
    [S.String, S.String, S.String, S.String, S.String, S.String],
    ([name, causeMessage, stack, databasePath, message, statement]) =>
      Effect.gen(function* () {
        const cause = { name, message: causeMessage, stack }
        const options = DuckDbErrorFromUnknownOptions.make({
          cause: O.some(cause),
          databasePath: O.some(databasePath),
          message,
          statement: O.some(statement)
        })
        const expectedWire = { cause: { name, message: causeMessage, stack }, databasePath, message, statement }
        const encoded = yield* encodeDuckDbErrorFromUnknownOptions(options)
        expect(encoded).toEqual(expectedWire)
        const json = yield* encodeJson(encoded)
        const expectation7 = expect(json)
        const encodedJson14 = yield* encodeJson(expectedWire)
        expectation7.toBe(encodedJson14)
        const decoded = yield* decodeDuckDbErrorFromUnknownOptionsJson(json)
        assertSome(decoded.cause, { name, message: causeMessage, stack })
        pipe(S.toEquivalence(DuckDbErrorFromUnknownOptions)(decoded, options), assertTrue)
      }),
    { arbitrary: fcRuns(20) }
  )

  it.effect.prop(
    "round-trips DuckDbError with representable Some causes and preserves raw normalization",
    [DuckDbOperation, S.String, S.String, S.String, S.String, S.String, S.String],
    ([operation, name, causeMessage, stack, databasePath, message, statement]) =>
      Effect.gen(function* () {
        const cause = { name, message: causeMessage, stack }
        const error = DuckDbError.fromUnknown(operation, cause, { databasePath, message, statement })
        expect(O.getOrThrow(error.cause)).toBe(cause)
        const made = DuckDbError.make({
          cause: O.some(cause),
          databasePath: O.some(databasePath),
          message,
          operation,
          statement: O.some(statement)
        })
        pipe(S.toEquivalence(DuckDbError)(error, made), assertTrue)
        const expectedWire = {
          _tag: "DuckDbError",
          cause: { name, message: causeMessage, stack },
          databasePath,
          message,
          operation,
          statement
        }
        const encoded = yield* encodeDuckDbError(error)
        expect(encoded).toEqual(expectedWire)
        const encodedDuckDbError = yield* encodeDuckDbError(made)
        expect(encodedDuckDbError).toEqual(expectedWire)
        const json = yield* encodeJson(encoded)
        const expectation8 = expect(json)
        const encodedJson15 = yield* encodeJson(expectedWire)
        expectation8.toBe(encodedJson15)
        const decoded = yield* decodeDuckDbErrorJson(json)
        assertSome(decoded.cause, { name, message: causeMessage, stack })
        pipe(S.toEquivalence(DuckDbError)(decoded, error), assertTrue)
      }),
    { arbitrary: fcRuns(20) }
  )

  it("normalizes unknown failures into typed DuckDB errors", () => {
    const cause = new Error("native failed")
    const error = DuckDbError.fromUnknown("query", cause, {
      databasePath: "metrics.duckdb",
      message: "Custom DuckDB failure.",
      statement: "SELECT broken"
    })

    expect(error).toBeInstanceOf(DuckDbError)
    expect(O.getOrThrow(error.cause)).toBe(cause)
    assertSome(error.databasePath, "metrics.duckdb")
    expect(error.message).toBe("Custom DuckDB failure.")
    expect(error.operation).toBe("query")
    assertSome(error.statement, "SELECT broken")
  })

  it("preserves existing DuckDB errors and supports the data-last normalizer form", () => {
    const existing = DuckDbError.make({
      message: "Already normalized.",
      operation: "run"
    })

    expect(DuckDbError.fromUnknown("query", existing)).toBe(existing)

    const normalizeRunFailure = DuckDbError.fromUnknown("plain failure")
    const normalized = normalizeRunFailure("run")

    expect(normalized).toBeInstanceOf(DuckDbError)
    expect(normalized.message).toBe("DuckDB operation failed.")
    expect(normalized.operation).toBe("run")
  })

  it.layer(
    Layer.unwrap(
      Effect.gen(function* () {
        const tmpDir = yield* NativeTestDirectory
        const path = yield* Path.Path
        const databasePath = path.join(tmpDir, "metrics.duckdb")
        return DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath }))
      })
    ).pipe(Layer.provideMerge(nativeDirectoryLayer)),
    { timeout: "30 seconds" }
  )((it) => {
    it.effect(
      "runs statements and queries rows",
      Effect.fnUntraced(function* () {
        const duckdb = yield* DuckDb
        yield* duckdb.withTransaction(
          Effect.fnUntraced(function* (transaction) {
            yield* transaction.run("CREATE TABLE events (id VARCHAR, value INTEGER)")
            yield* transaction.run("INSERT INTO events VALUES ($id, $value)", { id: "run-1", value: 42 })
          })
        )

        const rows = yield* duckdb.query("SELECT id, value FROM events ORDER BY id")
        expect(rows).toEqual([{ id: "run-1", value: 42 }])
      })
    )
  })

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "preserves in-memory state across client operations",
        Effect.fnUntraced(function* () {
          const duckdb = yield* DuckDb
          yield* duckdb.run("CREATE TABLE memory_events (id VARCHAR, value INTEGER)")
          yield* duckdb.run("INSERT INTO memory_events VALUES ($id, $value)", { id: "memory-1", value: 7 })

          const rows = yield* duckdb.query("SELECT id, value FROM memory_events ORDER BY id")
          expect(rows).toEqual([{ id: "memory-1", value: 7 }])
        })
      )
    }
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "keeps query permits held until interrupted native operations settle",
        Effect.fnUntraced(function* () {
          const firstStarted = makeLatch()
          const releaseFirst = makeLatch()
          const secondStarted = makeLatch()
          let firstRead = true
          const fakeConnection = {
            closeSync: () => undefined,
            run: () => Promise.resolve(fakeRunResult),
            runAndReadAll: () => {
              if (firstRead) {
                firstRead = false
                firstStarted.resolve()
                return releaseFirst.promise.then(() => fakeRowReader([{ value: 1 }] satisfies DuckDbRows))
              }
              secondStarted.resolve()
              return Promise.resolve(fakeRowReader([{ value: 2 }] satisfies DuckDbRows))
            }
          }
          const fakeInstance = {
            closeSync: () => undefined,
            connect: () => Promise.resolve(fakeConnection as unknown as DuckDBConnection)
          }
          const fakeCreate: typeof DuckDBInstance.create = () =>
            Promise.resolve(fakeInstance as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>)
          yield* patchDuckDbInstanceCreate(fakeCreate)

          const duckdb = yield* DuckDb
          yield* Effect.gen(function* () {
            const firstFiber = yield* duckdb
              .query("SELECT 1 AS value")
              .pipe(Effect.forkChild({ startImmediately: true }))
            yield* awaitLatch(firstStarted)
            const interruption = yield* Fiber.interrupt(firstFiber).pipe(Effect.forkChild({ startImmediately: true }))
            const secondFiber = yield* duckdb
              .query("SELECT 2 AS value")
              .pipe(Effect.forkChild({ startImmediately: true }))
            const latchResolvesWithin9 = yield* latchResolvesWithin(secondStarted, 50)
            expect(latchResolvesWithin9).toBe(false)
            releaseFirst.resolve()
            const latchResolvesWithin10 = yield* latchResolvesWithin(secondStarted, 1000)
            expect(latchResolvesWithin10).toBe(true)
            const join11 = yield* Fiber.join(secondFiber)
            expect(join11).toEqual([{ value: 2 }])
            yield* Fiber.join(interruption)
            const await12 = yield* Fiber.await(firstFiber)
            pipe(await12, Exit.hasInterrupts, assertTrue)
          }).pipe(Effect.ensuring(Effect.sync(() => releaseFirst.resolve())))
        })
      )
    }
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "keeps run permits held until interrupted native operations settle",
        Effect.fnUntraced(function* () {
          const runStarted = makeLatch()
          const releaseRun = makeLatch()
          const readStarted = makeLatch()
          let firstRun = true
          const fakeConnection = {
            closeSync: () => undefined,
            run: () => {
              if (firstRun) {
                firstRun = false
                runStarted.resolve()
                return releaseRun.promise.then(() => fakeRunResult)
              }
              return Promise.resolve(fakeRunResult)
            },
            runAndReadAll: () => {
              readStarted.resolve()
              return Promise.resolve(fakeRowReader([{ value: 2 }] satisfies DuckDbRows))
            }
          }
          const fakeInstance = {
            closeSync: () => undefined,
            connect: () => Promise.resolve(fakeConnection as unknown as DuckDBConnection)
          }
          const fakeCreate: typeof DuckDBInstance.create = () =>
            Promise.resolve(fakeInstance as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>)
          yield* patchDuckDbInstanceCreate(fakeCreate)

          const duckdb = yield* DuckDb
          yield* Effect.gen(function* () {
            const firstFiber = yield* duckdb
              .run("CREATE TABLE interrupted_run (value INTEGER)")
              .pipe(Effect.forkChild({ startImmediately: true }))
            yield* awaitLatch(runStarted)
            const interruption = yield* Fiber.interrupt(firstFiber).pipe(Effect.forkChild({ startImmediately: true }))
            const readFiber = yield* duckdb
              .query("SELECT 2 AS value")
              .pipe(Effect.forkChild({ startImmediately: true }))
            const latchResolvesWithin13 = yield* latchResolvesWithin(readStarted, 50)
            expect(latchResolvesWithin13).toBe(false)
            releaseRun.resolve()
            const latchResolvesWithin14 = yield* latchResolvesWithin(readStarted, 1000)
            expect(latchResolvesWithin14).toBe(true)
            const join15 = yield* Fiber.join(readFiber)
            expect(join15).toEqual([{ value: 2 }])
            yield* Fiber.join(interruption)
            const await16 = yield* Fiber.await(firstFiber)
            pipe(await16, Exit.hasInterrupts, assertTrue)
          }).pipe(Effect.ensuring(Effect.sync(() => releaseRun.resolve())))
        })
      )
    }
  )

  it.effect(
    "closes a scoped instance when connection acquisition fails",
    Effect.fnUntraced(function* () {
      const connectError = new Error("connect failed")
      let instanceCloseAttempts = 0
      const fakeInstance = {
        closeSync: () => {
          instanceCloseAttempts += 1
        },
        connect: () => Promise.reject(connectError)
      }
      const fakeCreate: typeof DuckDBInstance.create = () =>
        Promise.resolve(fakeInstance as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>)
      yield* patchDuckDbInstanceCreate(fakeCreate)

      const exit = yield* Effect.gen(function* () {
        const duckdb = yield* DuckDb
        yield* duckdb.query("SELECT 1 AS value")
      }).pipe(
        provideScopedLayer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" }))),
        Effect.exit
      )

      pipe(exit, Exit.isFailure, assertTrue)
      expect(instanceCloseAttempts, "the layer closed before this count is read, not at suite teardown").toBe(1)
    })
  )

  it.effect(
    "closes a scoped instance even when connection close fails",
    Effect.fnUntraced(function* () {
      let connectionCloseAttempts = 0
      let instanceCloseAttempts = 0
      const fakeConnection = {
        closeSync: () => {
          connectionCloseAttempts += 1
          throw new Error("connection close failed")
        },
        run: () => Promise.resolve(fakeRunResult),
        runAndReadAll: () => Promise.resolve(fakeRowReader([] satisfies DuckDbRows))
      }
      const fakeInstance = {
        closeSync: () => {
          instanceCloseAttempts += 1
        },
        connect: () => Promise.resolve(fakeConnection as unknown as DuckDBConnection)
      }
      const fakeCreate: typeof DuckDBInstance.create = () =>
        Promise.resolve(fakeInstance as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>)
      yield* patchDuckDbInstanceCreate(fakeCreate)

      yield* Effect.gen(function* () {
        const duckdb = yield* DuckDb
        yield* duckdb.run("SELECT 1 AS value")
      }).pipe(provideScopedLayer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" }))))

      expect(connectionCloseAttempts).toBe(1)
      expect(instanceCloseAttempts, "the layer closed before this count is read, not at suite teardown").toBe(1)
    })
  )

  it.effect(
    "registers scoped cleanup when first acquisition is interrupted",
    Effect.fnUntraced(function* () {
      const connectStarted = makeLatch()
      const connect = Promise.withResolvers<DuckDBConnection>()
      let connectionCloseAttempts = 0
      let instanceCloseAttempts = 0
      const fakeConnection = {
        closeSync: () => {
          connectionCloseAttempts += 1
        },
        run: () => Promise.resolve(fakeRunResult),
        runAndReadAll: () => Promise.resolve(fakeRowReader([{ value: 1 }] satisfies DuckDbRows))
      }
      const fakeInstance = {
        closeSync: () => {
          instanceCloseAttempts += 1
        },
        connect: () => {
          connectStarted.resolve()
          return connect.promise
        }
      }
      const fakeCreate: typeof DuckDBInstance.create = () =>
        Promise.resolve(fakeInstance as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>)
      yield* patchDuckDbInstanceCreate(fakeCreate)

      yield* Layer.build(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" }))).pipe(
        Effect.flatMap((context) =>
          Effect.gen(function* () {
            const queryFiber = yield* Effect.gen(function* () {
              const duckdb = yield* DuckDb
              yield* duckdb.query("SELECT 1 AS value")
            }).pipe(Effect.provide(context), Effect.forkChild({ startImmediately: true }))

            yield* awaitLatch(connectStarted)
            yield* Fiber.interrupt(queryFiber).pipe(Effect.forkChild({ startImmediately: true }))
            yield* liveSleep(25)
            expect(connectionCloseAttempts).toBe(0)
            expect(instanceCloseAttempts).toBe(0)
            connect.resolve(fakeConnection as unknown as DuckDBConnection)
            yield* Fiber.await(queryFiber)
          }).pipe(Effect.ensuring(Effect.sync(() => connect.resolve(fakeConnection as unknown as DuckDBConnection))))
        ),
        Effect.scoped
      )

      expect(connectionCloseAttempts).toBe(1)
      expect(instanceCloseAttempts).toBe(1)
    })
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "rolls back transactions interrupted after delayed begin",
        Effect.fnUntraced(function* () {
          const beginStarted = makeLatch()
          const releaseBegin = makeLatch()
          const rollbackStarted = makeLatch()
          const statements: Array<string> = []
          const fakeConnection = {
            closeSync: () => undefined,
            run: (statement: string) => {
              statements.push(statement)
              if (statement === "BEGIN TRANSACTION") {
                beginStarted.resolve()
                return releaseBegin.promise.then(() => fakeRunResult)
              }
              if (statement === "ROLLBACK") {
                rollbackStarted.resolve()
              }
              return Promise.resolve(fakeRunResult)
            },
            runAndReadAll: () => Promise.resolve(fakeRowReader([] satisfies DuckDbRows))
          }
          const fakeInstance = {
            closeSync: () => undefined,
            connect: () => Promise.resolve(fakeConnection as unknown as DuckDBConnection)
          }
          const fakeCreate: typeof DuckDBInstance.create = () =>
            Promise.resolve(fakeInstance as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>)
          yield* patchDuckDbInstanceCreate(fakeCreate)

          const result = yield* Effect.gen(function* () {
            const duckdb = yield* DuckDb
            const transactionFiber = yield* duckdb
              .withTransaction(() => Effect.sleep("1 hour"))
              .pipe(Effect.forkChild({ startImmediately: true }))

            yield* awaitLatch(beginStarted)
            yield* liveSleep(75)
            yield* Fiber.interrupt(transactionFiber).pipe(Effect.forkChild({ startImmediately: true }))
            expect(statements).toEqual(["BEGIN TRANSACTION"])
            releaseBegin.resolve()
            const latchResolvesWithin21 = yield* latchResolvesWithin(rollbackStarted, 1000)
            expect(latchResolvesWithin21).toBe(true)
            return yield* Fiber.await(transactionFiber)
          }).pipe(Effect.ensuring(Effect.sync(() => releaseBegin.resolve())))

          pipe(result, Exit.isFailure, assertTrue)
          expect(statements).toEqual(["BEGIN TRANSACTION", "ROLLBACK"])
        })
      )
    }
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "does not roll back transactions when begin fails",
        Effect.fnUntraced(function* () {
          const beginError = new Error("begin failed")
          const rollbackStarted = makeLatch()
          const statements: Array<string> = []
          const fakeConnection = {
            closeSync: () => undefined,
            run: (statement: string) => {
              statements.push(statement)
              if (statement === "BEGIN TRANSACTION") {
                return Promise.reject(beginError)
              }
              if (statement === "ROLLBACK") {
                rollbackStarted.resolve()
              }
              return Promise.resolve(fakeRunResult)
            },
            runAndReadAll: () => Promise.resolve(fakeRowReader([] satisfies DuckDbRows))
          }
          const fakeInstance = {
            closeSync: () => undefined,
            connect: () => Promise.resolve(fakeConnection as unknown as DuckDBConnection)
          }
          const fakeCreate: typeof DuckDBInstance.create = () =>
            Promise.resolve(fakeInstance as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>)
          yield* patchDuckDbInstanceCreate(fakeCreate)

          const exit = yield* Effect.gen(function* () {
            const duckdb = yield* DuckDb
            yield* duckdb.withTransaction(() => Effect.void)
          }).pipe(Effect.exit)

          pipe(exit, Exit.isFailure, assertTrue)
          const latchResolvesWithin22 = yield* latchResolvesWithin(rollbackStarted, 50)
          expect(latchResolvesWithin22).toBe(false)
          expect(statements).toEqual(["BEGIN TRANSACTION"])
        })
      )
    }
  )

  it.layer(
    Layer.unwrap(
      Effect.gen(function* () {
        const tmpDir = yield* NativeTestDirectory
        const path = yield* Path.Path
        const databasePath = path.join(tmpDir, "metrics.duckdb")
        return DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath }))
      })
    ).pipe(Layer.provideMerge(nativeDirectoryLayer)),
    { timeout: "30 seconds" }
  )((it) => {
    it.effect(
      "rolls back failed nested transactions on the same connection",
      Effect.fnUntraced(function* () {
        const duckdb = yield* DuckDb
        yield* duckdb.run("CREATE TABLE tx_events (id VARCHAR)")

        const failure = yield* Effect.flip(
          duckdb.withTransaction(
            Effect.fnUntraced(function* (transaction) {
              yield* transaction.run("INSERT INTO tx_events VALUES ('outer')")
              yield* transaction.withTransaction((nested) => {
                expect(nested).toBe(transaction)
                return nested.run("INSERT INTO tx_events VALUES ('inner')")
              })
              return yield* DuckDbError.make({
                message: "force rollback",
                operation: "withTransaction"
              })
            })
          )
        )

        expect(failure.message).toBe("force rollback")
        const rows = yield* duckdb.query("SELECT count(*) AS count FROM tx_events")
        expect(rows).toEqual([{ count: "0" }])
      })
    )
  })
})

const reasonTagOf = (error: { readonly reason: { readonly _tag: string } }): string => error.reason._tag

const DIFFERENT_CONFIGURATION = "Can't open a connection to same database file with a different configuration"

describe("DuckDb instance sharing", { concurrent: false }, () => {
  it.layer(nativeDirectoryLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "shares one database between two layers of the same file",
      Effect.fnUntraced(function* () {
        const tmpDir = yield* NativeTestDirectory
        const path = yield* Path.Path
        const databasePath = path.join(tmpDir, "shared.duckdb")
        const buildDuckDb = (options: DuckDbConnectionOptions) =>
          Layer.build(DuckDb.makeNodeLayer(options)).pipe(Effect.map((context) => Context.get(context, DuckDb)))

        const first = yield* buildDuckDb(DuckDbConnectionOptions.make({ databasePath }))
        const second = yield* buildDuckDb(DuckDbConnectionOptions.make({ databasePath }))
        yield* first.run("CREATE TABLE shared_events (id VARCHAR)")
        yield* first.run("INSERT INTO shared_events VALUES ('first')")
        yield* second.run("INSERT INTO shared_events VALUES ('second')")
        const rows = yield* first.query("SELECT id FROM shared_events ORDER BY id")
        expect(rows).toEqual([{ id: "first" }, { id: "second" }])

        const mismatched = yield* buildDuckDb(
          DuckDbConnectionOptions.make({ databasePath, databaseOptions: { threads: "2" } })
        )
        const mismatch = yield* mismatched.query("SELECT 1").pipe(Effect.flip)
        expect(mismatch.message).toBe("Failed to open DuckDB connection.")
      })
    )
  })

  it.layer(nativeDirectoryLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "refuses READ_ONLY beside a writer and supports standalone cached readers",
      Effect.fnUntraced(function* () {
        const tmpDir = yield* NativeTestDirectory
        const path = yield* Path.Path
        const databasePath = path.join(tmpDir, "read-only.duckdb")
        const writerScope = yield* Scope.make()
        const writerContext = yield* Layer.build(
          DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath }))
        ).pipe(Scope.provide(writerScope))
        const writer = Context.get(writerContext, DuckDb)
        yield* writer.run("CREATE TABLE ro_events (id INTEGER)")
        yield* writer.run("INSERT INTO ro_events VALUES (7)")
        yield* writer.run("CHECKPOINT")
        const readOnlyLayer = DuckDb.makeNodeLayer(
          DuckDbConnectionOptions.make({ databasePath, databaseOptions: { access_mode: "READ_ONLY" } })
        )
        const refusedContext = yield* Layer.build(readOnlyLayer)
        const refused = yield* Context.get(refusedContext, DuckDb).query("SELECT 1").pipe(Effect.flip)
        expect(refused._tag).toBe("DuckDbError")
        expect(refused.message).toBe("Failed to open DuckDB connection.")
        expect(String(O.getOrUndefined(refused.cause))).toContain(DIFFERENT_CONFIGURATION)
        yield* writer.run("INSERT INTO ro_events VALUES (8)")
        yield* writer.run("CHECKPOINT")
        yield* Scope.close(writerScope, Exit.void)

        const readerScope = yield* Scope.make()
        const readerContext = yield* Layer.build(readOnlyLayer).pipe(Scope.provide(readerScope))
        const reader = Context.get(readerContext, DuckDb)
        const query72 = yield* reader.query("SELECT id FROM ro_events ORDER BY id")
        expect(query72, "the refused reader left the writer usable through CHECKPOINT").toEqual([{ id: 7 }, { id: 8 }])
        const secondScope = yield* Scope.make()
        const secondContext = yield* Layer.build(readOnlyLayer).pipe(Scope.provide(secondScope))
        const second = Context.get(secondContext, DuckDb)
        const query73 = yield* second.query("SELECT id FROM ro_events ORDER BY id")
        expect(query73).toEqual([{ id: 7 }, { id: 8 }])
        const writeError = yield* reader.run("INSERT INTO ro_events VALUES (9)").pipe(Effect.flip)
        expect(writeError._tag).toBe("DuckDbError")
        const refusedWriterContext = yield* Layer.build(
          DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath }))
        )
        const refusedWriter = yield* Context.get(refusedWriterContext, DuckDb).query("SELECT 1").pipe(Effect.flip)
        expect(refusedWriter.message).toBe("Failed to open DuckDB connection.")
        expect(String(O.getOrUndefined(refusedWriter.cause))).toContain(DIFFERENT_CONFIGURATION)
        yield* Scope.close(readerScope, Exit.void)
        const query74 = yield* second.query("SELECT id FROM ro_events ORDER BY id")
        expect(query74).toEqual([{ id: 7 }, { id: 8 }])
        yield* Scope.close(secondScope, Exit.void)
        const reopenedContext = yield* Layer.build(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath })))
        const reopened = Context.get(reopenedContext, DuckDb)
        yield* reopened.run("INSERT INTO ro_events VALUES (9)")
        const query76 = yield* reopened.query("SELECT id FROM ro_events ORDER BY id")
        expect(query76).toEqual([{ id: 7 }, { id: 8 }, { id: 9 }])
      })
    )
  })
})

type ClassifiedCause = {
  readonly _tag: string
  readonly reason: { readonly _tag: string }
}

describe("DuckDb statements and transactions", { concurrent: false }, () => {
  it.effect(
    "waits for a running statement before closing the native connection",
    Effect.fnUntraced(function* () {
      const scope = yield* Scope.make()
      const context = yield* Layer.buildWithScope(
        DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })),
        scope
      )
      const duckdb = Context.get(context, DuckDb)
      const fiber = yield* duckdb
        .query("SELECT count(*)::INTEGER AS n FROM range(200000000)")
        .pipe(Effect.forkDetach({ startImmediately: true }))
      yield* liveSleep(50)
      yield* Scope.close(scope, Exit.void)
      const exit = yield* Fiber.await(fiber).pipe(Effect.timeoutOption(Duration.seconds(20)), TestClock.withLive)
      pipe(exit, O.isSome, assertTrue)
    }),
    { timeout: 30_000 }
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "executes the batch in order and commits both statements",
        Effect.fnUntraced(function* () {
          const duckdb = yield* DuckDb
          yield* duckdb.withTransaction(
            Effect.fnUntraced(function* (transaction) {
              yield* transaction.runMany([
                "CREATE TABLE batch_events (id INTEGER)",
                "INSERT INTO batch_events VALUES (7)"
              ])
            })
          )
          const rows = yield* duckdb.query("SELECT id FROM batch_events")
          expect(rows).toEqual([{ id: 7 }])
        })
      )

      it.effect(
        "refuses to commit a transaction DuckDB aborted after a swallowed failure",
        Effect.fnUntraced(function* () {
          const duckdb = yield* DuckDb
          yield* duckdb.run("CREATE TABLE aborted_events (id INTEGER PRIMARY KEY)")
          yield* duckdb.run("INSERT INTO aborted_events VALUES (1)")

          const error = yield* duckdb
            .withTransaction(
              Effect.fnUntraced(function* (transaction) {
                yield* transaction.run("INSERT INTO aborted_events VALUES (2)")
                yield* transaction.run("INSERT INTO aborted_events VALUES (1)").pipe(Effect.ignore)
                return "swallowed"
              })
            )
            .pipe(Effect.flip)

          expect(error._tag).toBe("DuckDbError")
          expect(error.operation).toBe("withTransaction")
          expect(error.message).toContain("DuckDB aborted this transaction")
          pipe(error.cause, O.isSome, assertTrue)
          const query80 = yield* duckdb.query("SELECT id FROM aborted_events ORDER BY id")
          expect(query80).toEqual([{ id: 1 }])
        })
      )

      it.effect(
        "refuses to commit a transaction after a swallowed interrupted statement",
        Effect.fnUntraced(function* () {
          const duckdb = yield* DuckDb
          yield* duckdb.run("CREATE TABLE interrupted_events (id INTEGER PRIMARY KEY)")

          const error = yield* duckdb
            .withTransaction(
              Effect.fnUntraced(function* (transaction) {
                yield* transaction.run("INSERT INTO interrupted_events VALUES (1)")
                const slow = yield* transaction
                  .query("SELECT sum(a.range * b.range) AS total FROM range(1000000) a, range(1000000) b")
                  .pipe(Effect.timeoutOption(Duration.millis(100)), TestClock.withLive)
                assertNone(slow)
                return "swallowed"
              })
            )
            .pipe(Effect.flip)

          expect(error._tag).toBe("DuckDbError")
          expect(error.operation).toBe("withTransaction")
          expect(error.message).toContain("DuckDB aborted this transaction")
          const query81 = yield* duckdb.query("SELECT count(*)::INTEGER AS n FROM interrupted_events")
          expect(query81).toEqual([{ n: 0 }])
        })
      )
    }
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "cancels a long native query on interruption and stays usable",
        Effect.fnUntraced(function* () {
          const duckdb = yield* DuckDb
          const exit = yield* duckdb
            .query("SELECT sum(a.range * b.range) AS total FROM range(1000000) a, range(1000000) b")
            .pipe(Effect.timeout(Duration.millis(200)), TestClock.withLive, Effect.exit)

          pipe(exit, Exit.isFailure, assertTrue)
          const query82 = yield* duckdb.query("SELECT 42 AS answer")
          expect(query82).toEqual([{ answer: 42 }])
        })
      )
    }
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "keeps the classified SqlError as the DuckDbError cause",
        Effect.fnUntraced(function* () {
          const duckdb = yield* DuckDb
          yield* duckdb.run("CREATE TABLE unique_events (id INTEGER PRIMARY KEY)")
          yield* duckdb.run("INSERT INTO unique_events VALUES ($id)", { id: 1 })

          const error = yield* duckdb.run("INSERT INTO unique_events VALUES ($id)", { id: 1 }).pipe(Effect.flip)

          expect(error.operation).toBe("run")
          expect(O.getOrUndefined(error.statement)).toBe("INSERT INTO unique_events VALUES ($id)")
          const cause = O.getOrThrow(error.cause) as ClassifiedCause
          expect(cause._tag).toBe("SqlError")
          expect(reasonTagOf(cause)).toBe("UniqueViolation")
          expect(error.message).toContain("Constraint Error: Duplicate key")
        })
      )
    }
  )
})

type NativeFailure = {
  readonly name: string
  readonly cause: unknown
  readonly tag: SqlErrorReason["_tag"]
  readonly retryable: boolean
  readonly constraint?: string
}

const NATIVE_FAILURES: ReadonlyArray<NativeFailure> = [
  {
    name: "plain native message",
    cause: { message: "Parser Error: invalid syntax" },
    tag: "SqlSyntaxError",
    retryable: false
  },
  { name: "unprintable native object", cause: { toString: null }, tag: "UnknownError", retryable: false },
  {
    name: "unreadable native message",
    cause: {
      get message() {
        throw new Error("unavailable")
      }
    },
    tag: "UnknownError",
    retryable: false
  },
  {
    name: "rule 1: INTERRUPT Error",
    cause: new Error("INTERRUPT Error: Interrupted!"),
    tag: "StatementTimeoutError",
    retryable: true
  },
  {
    name: "rule 2: duplicate primary key",
    cause: new Error('Constraint Error: Duplicate key "id: 1" violates primary key constraint.'),
    tag: "UniqueViolation",
    retryable: false,
    constraint: "id: 1"
  },
  {
    name: "rule 2: duplicate unique key",
    cause: new Error('Constraint Error: Duplicate key "u: a" violates unique constraint.'),
    tag: "UniqueViolation",
    retryable: false,
    constraint: "u: a"
  },
  {
    name: "rule 3: in-statement duplicate key",
    cause: new Error('Constraint Error: PRIMARY KEY or UNIQUE constraint violation: duplicate key "5"'),
    tag: "UniqueViolation",
    retryable: false,
    constraint: "5"
  },
  {
    name: "rule 4: NOT NULL",
    cause: new Error("Constraint Error: NOT NULL constraint failed: p.nn"),
    tag: "ConstraintError",
    retryable: false
  },
  {
    name: "rule 4: foreign key",
    cause: new Error(
      'Constraint Error: Violates foreign key constraint because key "id: 999" does not exist in the referenced table'
    ),
    tag: "ConstraintError",
    retryable: false
  },
  {
    name: "rule 5: conflict on update",
    cause: new Error("TransactionContext Error: Conflict on update!"),
    tag: "SerializationError",
    retryable: true
  },
  {
    name: "rule 5: failed to commit",
    cause: new Error(
      'TransactionContext Error: Failed to commit: PRIMARY KEY or UNIQUE constraint violation: duplicate key "10"'
    ),
    tag: "SerializationError",
    retryable: true
  },
  {
    name: "rule 5: catalog write-write conflict",
    cause: new Error(
      'TransactionContext Error: Catalog write-write conflict on create with "Schema\0main\0main\0Table\0main\0cc"'
    ),
    tag: "SerializationError",
    retryable: true
  },
  {
    name: "rule 5: statement-time transaction conflict on insert",
    cause: new Error(
      'TransactionContext Error: Transaction conflict: attempting to insert into table "t" but it has been altered by a different transaction'
    ),
    tag: "SerializationError",
    retryable: true
  },
  {
    name: "rule 5: statement-time transaction conflict on index",
    cause: new Error(
      "TransactionContext Error: Transaction conflict: cannot add an index to a table that has been altered or dropped"
    ),
    tag: "SerializationError",
    retryable: true
  },
  {
    name: "rule 5: commit-time transaction conflict",
    cause: new Error(
      'TransactionContext Error: Failed to commit: Transaction conflict: attempting to insert into table "t" but it has been dropped by a different transaction'
    ),
    tag: "SerializationError",
    retryable: true
  },
  {
    name: "rule 5b: read-only transaction write",
    cause: new Error(
      'TransactionContext Error: Cannot write to database "memory" - transaction is launched in read-only mode'
    ),
    tag: "AuthorizationError",
    retryable: false
  },
  {
    name: "rule 6: aborted transaction",
    cause: new Error("TransactionContext Error: Current transaction is aborted (please ROLLBACK)"),
    tag: "UnknownError",
    retryable: false
  },
  {
    name: "rule 7: file lock",
    cause: new Error('IO Error: Could not set lock on file "/x": Conflicting lock is held in ...'),
    tag: "LockTimeoutError",
    retryable: true
  },
  {
    name: "rule 8: permission denied",
    cause: new Error('IO Error: Cannot open file "/x": Permission denied'),
    tag: "AuthorizationError",
    retryable: false
  },
  {
    name: "rule 9: read-only attached database",
    cause: new Error(
      'Invalid Input Error: Cannot execute statement of type "INSERT" on database "f" which is attached in read-only mode!'
    ),
    tag: "AuthorizationError",
    retryable: false
  },
  {
    name: "rule 10: connection configuration mismatch",
    cause: new Error(
      "Connection Error: Can't open a connection to same database file with a different configuration than existing connections"
    ),
    tag: "ConnectionError",
    retryable: true
  },
  {
    name: "rule 11: query on a disconnected connection",
    cause: new Error("Failed to query: connection disconnected"),
    tag: "ConnectionError",
    retryable: true
  },
  {
    name: "rule 11: prepare on a disconnected connection",
    cause: new Error("Failed to prepare: connection disconnected"),
    tag: "ConnectionError",
    retryable: true
  },
  {
    name: "rule 11: failed prepared execution",
    cause: new Error("Failed to execute prepared statement"),
    tag: "ConnectionError",
    retryable: true
  },
  {
    name: "rule 13: other IO Error",
    cause: new Error('IO Error: Cannot open file "/x": No such file or directory'),
    tag: "UnknownError",
    retryable: false
  },
  {
    name: "rule 12: Parser Error",
    cause: new Error('Parser Error: syntax error at or near "frobnicate"'),
    tag: "SqlSyntaxError",
    retryable: false
  },
  {
    name: "rule 12: Catalog Error",
    cause: new Error("Catalog Error: Table with name nope does not exist!"),
    tag: "SqlSyntaxError",
    retryable: false
  },
  {
    name: "rule 12: Binder Error",
    cause: new Error('Binder Error: Referenced column "nocol" not found in FROM clause!'),
    tag: "SqlSyntaxError",
    retryable: false
  },
  {
    name: "rule 13: Conversion Error",
    cause: new Error("Conversion Error: Could not convert string 'abc' to INT32"),
    tag: "UnknownError",
    retryable: false
  },
  {
    name: "rule 13: non-Error string cause",
    cause: "boom",
    tag: "UnknownError",
    retryable: false
  },
  {
    name: "prefixed: Failed to extract statements + Parser Error",
    cause: new Error('Failed to extract statements: Parser Error: syntax error at or near "frobnicate"'),
    tag: "SqlSyntaxError",
    retryable: false
  },
  {
    name: "prefixed: Failed to bind value + Invalid Input Error",
    cause: new Error(
      "Failed to bind value: Invalid Input Error: Can not bind to parameter number 2, statement only has 1 parameter(s)"
    ),
    tag: "UnknownError",
    retryable: false
  }
]

const patchNativeRun = (run: () => Promise<never>) =>
  patchDuckDbInstanceCreate(() =>
    Promise.resolve({
      closeSync: () => undefined,
      connect: () => Promise.resolve({ closeSync: () => undefined, run } as unknown as DuckDBConnection)
    } as unknown as DuckDBInstance)
  )

const classifiedRunFailure = Effect.gen(function* () {
  const duckdb = yield* DuckDb
  const error = yield* duckdb.run("SELECT 1").pipe(Effect.flip)
  return (O.getOrThrow(error.cause) as SqlError).reason
}).pipe(provideScopedLayer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" }))))

describe("DuckDb native failure classification", { concurrent: false }, () => {
  A.forEach(NATIVE_FAILURES, (expected) => {
    it.effect(`classifies ${expected.name}`, () =>
      Effect.gen(function* () {
        yield* patchNativeRun(() => Promise.reject(expected.cause))
        const reason = yield* classifiedRunFailure

        expect(reason._tag).toBe(expected.tag)
        expect(reason.isRetryable).toBe(expected.retryable)
        expect(reason.cause, "the native error stays unstripped").toBe(expected.cause)
        expect(reason.operation).toBe("run")
        expect(reason.message).toBe("Failed to execute statement")
        expect(reason._tag === "UniqueViolation" ? reason.constraint : undefined).toBe(expected.constraint)
      })
    )
  })

  it.effect("classifies a native call that throws before it returns a promise", () =>
    Effect.gen(function* () {
      const cause = new Error("Failed to query: connection disconnected")
      yield* patchNativeRun(() => {
        throw cause
      })
      const reason = yield* classifiedRunFailure

      expect(reason._tag).toBe("ConnectionError")
      expect(reason.cause).toBe(cause)
    })
  )

  it.effect(
    "fails a statement after the layer scope closes with ConnectionError",
    Effect.fnUntraced(function* () {
      const scope = yield* Scope.make()
      const context = yield* Layer.buildWithScope(
        DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })),
        scope
      )
      const duckdb = Context.get(context, DuckDb)
      yield* duckdb.run("SELECT 1")
      yield* Scope.close(scope, Exit.void)

      const error = yield* duckdb.query("SELECT 1").pipe(Effect.flip)
      expect(reasonTagOf(O.getOrThrow(error.cause) as ClassifiedCause)).toBe("ConnectionError")
      expect(error.operation).toBe("query")
    })
  )

  it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })), { timeout: "30 seconds" })(
    (it) => {
      it.effect(
        "classifies bad SQL from the native engine as SqlSyntaxError",
        Effect.fnUntraced(function* () {
          const duckdb = yield* DuckDb
          const error = yield* duckdb.query("frobnicate 1").pipe(Effect.flip)
          expect(reasonTagOf(O.getOrThrow(error.cause) as ClassifiedCause)).toBe("SqlSyntaxError")
        })
      )
    }
  )
})
