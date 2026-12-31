import type { TestContext, Vitest } from "@effect/vitest"
import { TestRunner, afterAll, beforeEach, expect, expectTypeOf, it as upstreamIt } from "@effect/vitest"
import { assertFalse, assertNone, assertSome, assertTrue } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as TestClock from "effect/testing/TestClock"

import { TestContextUnavailable, TestHang, it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"
import { fixtureDefect } from "@beep/test-runner/Fixture"
import { makeIt } from "@beep/test-runner/test/Vitest"

class Probe extends Context.Service<Probe, { readonly value: number }>()("@beep/test-runner/test/Vitest.test/Probe") {}

let propertyRuns = 0
let layerAcquisitions = 0
let layerReleases = 0
let perTestReleases = 0

const SharedProbeLayer = Layer.effect(
  Probe,
  Effect.acquireRelease(
    Effect.sync(() => {
      layerAcquisitions += 1
      return { value: 1 }
    }),
    () =>
      Effect.sync(() => {
        layerReleases += 1
      })
  )
)

const callableSuite = TestRunner.getCurrentSuite()
const functionTitleStart = callableSuite.tasks.length
const functionTitleResult = it(function instrumentedFunctionTitle() {})
const functionTitleTasks = callableSuite.tasks.slice(functionTitleStart)

it("preserves a Function title with an omitted handler", () => {
  expectTypeOf(functionTitleResult).toEqualTypeOf<void>()
  expect(functionTitleTasks).toHaveLength(1)
  expect(A.map(functionTitleTasks, ({ mode, name }) => ({ mode, name }))).toEqual([
    { mode: "todo", name: "instrumentedFunctionTitle" }
  ])
})

it("preserves callable plain Vitest tests", () => {
  expect(TestHang.is(TestHang.make({ testName: "probe", timeoutMillis: 1 }))).toBe(true)
  expectTypeOf(it.effect.only).toEqualTypeOf<Vitest.Methods["effect"]["only"]>()
})

it(() => {
  expect(true).toBe(true)
}, 100)("supports the callback-first pipeable plain-test form")

it({ timeout: 100 }, () => {
  expect(true).toBe(true)
})("supports the options-first pipeable plain-test form")

const omittedArgumentStart = callableSuite.tasks.length
it(undefined, 100)("registers a timed todo with an omitted callback")
it(undefined)("registers a todo with omitted curry arguments")
it()("registers a todo with an empty curry call")
const omittedArgumentTasks = callableSuite.tasks.slice(omittedArgumentStart)

it("preserves registration for the declared omitted-argument forms", () => {
  expect(omittedArgumentTasks).toHaveLength(3)
  expect(omittedArgumentTasks).toMatchObject([
    { mode: "todo", name: "registers a timed todo with an omitted callback", timeout: 100 },
    { mode: "todo", name: "registers a todo with omitted curry arguments" },
    { mode: "todo", name: "registers a todo with an empty curry call" }
  ])
})

it(undefined, () => {
  expect(true).toBe(true)
})("runs the handler with omitted pipeable options")

it.effect("runs Effect tests with their TestContext", (ctx) =>
  Effect.gen(function* () {
    assertTrue(Str.endsWith("runs Effect tests with their TestContext")(ctx.task.fullTestName))
    yield* Effect.log("effect body")
    yield* TestClock.adjust("1 millis")
  })
)

it.effect.each([1, 2])("passes each callback only its concrete case: %s", (value) =>
  Effect.sync(() => {
    assertTrue(value === 1 || value === 2)
  })
)

it.effect.prop(
  "preserves generated property values and TestContext",
  [S.Int.check(S.isBetween({ minimum: 1, maximum: 2 }))],
  ([value], ctx) =>
    Effect.sync(() => {
      propertyRuns += 1
      assertTrue(value === 1 || value === 2)
      assertTrue(Str.includes("preserves generated property values")(ctx.task.fullTestName))
    }),
  { arbitrary: { ...fcRuns(2), seed: 42 } }
)

it.effect.skip("preserves skipped registration", () => fixtureDefect("must not run"))
it.effect.skipIf(true)("preserves conditional skip registration", () => fixtureDefect("must not run"))
it.effect.runIf(true)("preserves conditional run registration", () => Effect.void)
it.effect.fails("preserves expected-failure registration", () => Effect.fail("expected failure"))

it.live("runs live effects without requiring TestClock", () =>
  Effect.gen(function* () {
    yield* Effect.sleep("1 millis")
    assertTrue((yield* Clock.currentTimeMillis) > 0)
  })
)

it.layer(SharedProbeLayer, { timeout: "30 seconds" })("instrumented layer", (layerIt) => {
  layerIt.effect("provides the block layer", () =>
    Effect.gen(function* () {
      const probe = yield* Probe
      expect(probe.value).toBe(1)
      expect(layerAcquisitions).toBe(1)
      yield* Effect.acquireRelease(Effect.void, () =>
        Effect.sync(() => {
          perTestReleases += 1
        })
      )
    })
  )

  layerIt.layer(Layer.effectDiscard(Ref.make(0)), { timeout: "30 seconds" })(
    "nested instrumented layer",
    (nestedIt) => {
      nestedIt.effect("preserves MethodsNonLive", () =>
        Effect.gen(function* () {
          const probe = yield* Probe
          expect(probe.value).toBe(1)
          expect(layerAcquisitions).toBe(1)
          expect(perTestReleases).toBe(1)
          assertFalse("live" in nestedIt)
        })
      )
    }
  )
})

it.layer(Layer.empty)((unnamedIt) => {
  unnamedIt.effect("preserves unnamed layer registration", () => Effect.void)
})

it.layer(Layer.empty, { excludeTestServices: true })("excluded test services", (layerIt) => {
  layerIt.effect("does not require TestClock for its watchdog", () =>
    Effect.sync(() => {
      assertSome(O.some("ok"), "ok")
      assertNone(O.none())
    })
  )
})

afterAll(() => {
  expect(propertyRuns).toBeGreaterThanOrEqual(2)
  expect(layerAcquisitions).toBe(1)
  expect(layerReleases).toBe(1)
  expect(perTestReleases).toBe(1)
})

const encodeTestHang = S.encodeEffect(TestHang)
const encodeMissingContext = S.encodeEffect(TestContextUnavailable)

it.effect("preserves typed runner error messages and encoded diagnostic fields", () =>
  Effect.gen(function* () {
    const missing = TestContextUnavailable.make({ method: "each" })
    expect(missing.message).toBe("Instrumented each callback ran without its Vitest execution context")
    const encodedMissingContext = yield* encodeMissingContext(missing)
    expect(encodedMissingContext).toEqual({
      _tag: "TestContextUnavailable",
      method: "each"
    })
    const withoutLog = TestHang.make({ testName: "no output", timeoutMillis: 25 })
    expect(withoutLog.message).toBe('Instrumented test "no output" exceeded its 25ms watchdog. Last log: <none>')
    const withLog = TestHang.make({ testName: "queue worker", timeoutMillis: 175, lastLogLine: O.some("waiting") })
    expect(withLog.message).toBe('Instrumented test "queue worker" exceeded its 175ms watchdog. Last log: waiting')
    const encodedTestHang = yield* encodeTestHang(withLog)
    expect(encodedTestHang).toEqual({
      _tag: "TestHang",
      testName: "queue worker",
      timeoutMillis: 175,
      lastLogLine: "waiting"
    })
    const encodedTestHang1 = yield* encodeTestHang(withoutLog)
    expect(encodedTestHang1).toEqual({
      _tag: "TestHang",
      testName: "no output",
      timeoutMillis: 25
    })
  })
)

const watchdogSeamClock = Context.get(Context.empty(), Clock.Clock)
let watchdogMillis = 0
const controlledIt = makeIt({
  ...watchdogSeamClock,
  monotonicTimeNanos: Effect.sync(() => BigInt(watchdogMillis) * 1_000_000n),
  monotonicTimeNanosUnsafe: () => BigInt(watchdogMillis) * 1_000_000n,
  sleep: (duration) =>
    Effect.sync(() => {
      watchdogMillis += Duration.toMillis(duration)
    })
})
let observedHang = O.none<TestHang>()
let propertyReleases = 0
let deadlineTrials = 0
let lifecycleStarts = 0
let lifecycleEnds = 0
const diagnosticLayer = Layer.merge(
  ConfigProvider.layer(ConfigProvider.fromUnknown({ BEEP_TEST_TRACE: "1", CI: false })),
  Logger.layer(
    [
      Logger.make(({ message }) => {
        const messages = A.ensure(message)
        observedHang = O.orElse(A.findFirst(messages, TestHang.is), () => observedHang)
        if (A.contains(messages, "effect-vitest test start")) lifecycleStarts += 1
        if (A.some(messages, (part) => part === "effect-vitest test end outcome=failure durationMillis=155"))
          lifecycleEnds += 1
      })
    ],
    { mergeWithExisting: true }
  )
)

controlledIt.layer(diagnosticLayer)("in-process property watchdog", (deadlineIt) => {
  deadlineIt.effect.prop(
    "charges one budget across real failing trials and shrinking",
    [S.Int.check(S.isBetween({ minimum: 1, maximum: 100 }))],
    ([value]) =>
      Effect.gen(function* () {
        deadlineTrials += 1
        yield* Effect.acquireRelease(Effect.void, () =>
          Effect.sync(() => {
            propertyReleases += 1
          })
        )
        yield* Effect.log(`in-process trial ${value}`)
        return yield* Effect.never
      }),
    { timeout: 180, fails: true, arbitrary: { ...fcRuns(4), seed: 4242 } }
  )
})

it.effect("retains the real watchdog failure and releases its property trial scope", () =>
  Effect.sync(() => {
    expect(deadlineTrials).toBe(1)
    expect(propertyReleases).toBe(1)
    expect(lifecycleStarts).toBe(1)
    expect(lifecycleEnds).toBe(1)
    const hang = O.getOrThrow(observedHang)
    expect(hang.timeoutMillis).toBe(155)
    expect(hang.testName).toContain("charges one budget across real failing trials and shrinking")
    expect(hang.message).toContain("in-process trial")
  })
)

controlledIt.effect(
  "keeps the body TestClock independent with a disabled watchdog",
  () =>
    Effect.gen(function* () {
      yield* TestClock.adjust("2 seconds")
      const currentTimeMillis2 = yield* Clock.currentTimeMillis
      expect(currentTimeMillis2).toBe(2_000)
    }),
  0
)
controlledIt.effect(
  "accepts an infinite watchdog timeout without scheduling a sleep",
  () =>
    Effect.sync(() => {
      expect(watchdogMillis).toBe(155)
    }),
  Number.POSITIVE_INFINITY
)
controlledIt.effect(
  "allows synchronous completion with a tiny positive watchdog budget",
  (context) => {
    const outerTimeout = context.task.timeout
    // hazard: Vitest has armed the outer timer, and the watchdog reads the task timeout after this factory returns.
    expect(Reflect.set(context.task, "timeout", 20)).toBe(true)
    return Effect.sync(() => {
      expect(context.task.timeout).toBe(20)
      expect(watchdogMillis).toBe(155)
    }).pipe(Effect.ensuring(Effect.sync(() => Reflect.set(context.task, "timeout", outerTimeout))))
  },
  { timeout: 5_000 }
)

it.layer(ConfigProvider.layer(ConfigProvider.fromUnknown({ CI: "invalid", component: "runner" })), {
  timeout: "30 seconds"
})("invalid trace configuration", (quietIt) => {
  quietIt.effect("keeps configuration failure from failing the test body", () =>
    Effect.gen(function* () {
      const String3 = yield* Config.String("component")
      expect(String3).toBe("runner")
    })
  )
})

it.layer(ConfigProvider.layer(ConfigProvider.fromUnknown({ BEEP_TEST_TRACE: "1", CI: false })), {
  timeout: "30 seconds"
})("traced ordinary execution", (tracedIt) => {
  tracedIt.effect("preserves configuration and body services while emitting an ordinary lifecycle", () =>
    Effect.gen(function* () {
      const Boolean4 = yield* Config.Boolean("CI")
      expect(Boolean4).toBe(false)
      const currentTimeMillis5 = yield* Clock.currentTimeMillis
      expect(currentTimeMillis5).toBe(0)
    })
  )
})
let interruptedScopeReleased = false
it.effect.fails("preserves intentional interruption and releases the acquired scope", () =>
  Effect.gen(function* () {
    yield* Effect.acquireRelease(Effect.void, () =>
      Effect.sync(() => {
        interruptedScopeReleased = true
      })
    )
    return yield* Effect.interrupt
  })
)
it.effect("observes interruption cleanup after the expected failure", () =>
  Effect.sync(() => {
    expect(interruptedScopeReleased).toBe(true)
  })
)
let quietScopeReleases = 0
controlledIt.layer(ConfigProvider.layer(ConfigProvider.fromUnknown({ BEEP_TEST_TRACE: "0", CI: false })))(
  "quiet synchronous setup",
  (quietIt) => {
    quietIt.effect.prop(
      "charges body setup before the watchdog branch sleeps",
      [S.Int.check(S.isBetween({ minimum: 1, maximum: 100 }))],
      () =>
        Effect.gen(function* () {
          yield* Effect.acquireRelease(Effect.void, () =>
            Effect.sync(() => {
              quietScopeReleases += 1
            })
          )
          watchdogMillis += 155
          return yield* Effect.never
        }),
      { timeout: 180, fails: true, arbitrary: { ...fcRuns(4), seed: 4242 } }
    )
  }
)
it.effect("observes expired setup without resetting the budget during shrinking", () =>
  Effect.sync(() => {
    expect(quietScopeReleases).toBe(1)
    expect(watchdogMillis).toBe(310)
  })
)

it.effect("preserves callable tester metadata for tooling that inspects registration functions", () =>
  Effect.sync(() => {
    expect(controlledIt.name).toBe(upstreamIt.name)
    expect(controlledIt.length).toBe(upstreamIt.length)
    expect(Reflect.ownKeys({ ...controlledIt })).toEqual(Reflect.ownKeys({ ...upstreamIt }))
    const localKey = Symbol("registration")
    expect(Reflect.defineProperty(controlledIt, localKey, { configurable: true, value: true })).toBe(true)
    expect(Reflect.has(upstreamIt, localKey)).toBe(false)
    expect(Reflect.deleteProperty(controlledIt, localKey)).toBe(true)
    expect(controlledIt.effect.name).toBe(upstreamIt.effect.name)
    expect(controlledIt.effect.length).toBe(upstreamIt.effect.length)
  })
)
it.layer(Layer.empty)("plain property passthrough", (layerIt) => {
  layerIt.prop(
    "preserves the public non-Effect property method in a layer block",
    [S.Int.check(S.isBetween({ minimum: 1, maximum: 100 }))],
    ([value], ctx) => {
      expect(value).toBeGreaterThanOrEqual(1)
      expect(value).toBeLessThanOrEqual(100)
      expect(ctx.task.fullTestName).toContain("plain property passthrough")
    },
    { arbitrary: { ...fcRuns(4), seed: 4242 } }
  )
})

const duplicateCasesReady = Deferred.makeUnsafe<void>()
const duplicateTuplesReady = Deferred.makeUnsafe<void>()
let duplicateCaseStarts = 0
let duplicateTupleStarts = 0
let duplicateCaseReleases = 0
let caseLayerReleases = 0
let caseRetryAttempts = 0
const caseContexts: Array<TestContext> = []
const caseLifecycleStarts: Array<string> = []
const caseLifecycleEnds: Array<string> = []

const CaseProbeLayer = Layer.mergeAll(
  Layer.effect(
    Probe,
    Effect.acquireRelease(Effect.succeed({ value: 7 }), () =>
      Effect.sync(() => {
        caseLayerReleases += 1
      })
    )
  ),
  ConfigProvider.layer(ConfigProvider.fromUnknown({ BEEP_TEST_TRACE: "1", CI: false })),
  Logger.layer(
    [
      Logger.make((options) => {
        const { annotations } = Logger.formatStructured.log(options)
        if (P.isString(annotations.testName)) {
          if (annotations.event === "start") caseLifecycleStarts.push(annotations.testName)
          if (annotations.event === "end") caseLifecycleEnds.push(annotations.testName)
        }
      })
    ],
    { mergeWithExisting: true }
  )
)

it.layer(CaseProbeLayer, { concurrent: true })("concurrent duplicate cases", (caseIt) => {
  beforeEach((context) => {
    caseContexts.push(context)
  })
  caseIt.effect.each([7, 7, 7])(
    "keeps scalar row %# (%$): %s",
    (...values) =>
      Effect.gen(function* () {
        expect(values).toEqual([7])
        expect((yield* Probe).value).toBe(7)
        yield* Effect.acquireRelease(Effect.void, () =>
          Effect.sync(() => {
            duplicateCaseReleases += 1
          })
        )
        duplicateCaseStarts += 1
        if (duplicateCaseStarts === 3) yield* Deferred.succeed(duplicateCasesReady, undefined)
        yield* Deferred.await(duplicateCasesReady)
        yield* Effect.yieldNow
      }),
    { timeout: 1_000 }
  )
})

it.live.each([
  [2, 3],
  [2, 3]
])(
  "keeps duplicate live tuple %i + %i",
  (...values) =>
    Effect.gen(function* () {
      expect(values).toEqual([[2, 3]])
      duplicateTupleStarts += 1
      if (duplicateTupleStarts === 2) yield* Deferred.succeed(duplicateTuplesReady, undefined)
      yield* Deferred.await(duplicateTuplesReady)
      yield* Effect.yieldNow
    }),
  { concurrent: true, timeout: 1_000 }
)

it.effect.each([1])(
  "retries a parameterized Effect with its original options",
  () =>
    Effect.sync(() => {
      caseRetryAttempts += 1
      expect(caseRetryAttempts).toBe(2)
    }),
  { retry: 1, timeout: 1_000 }
)

it.effect.each([1])("preserves each skip options", () => fixtureDefect("must not run"), { skip: true })
it.effect.each([1])("preserves each expected failures", () => Effect.fail("expected case failure"), { fails: true })

afterAll(() => {
  expect(duplicateCaseStarts).toBe(3)
  expect(duplicateTupleStarts).toBe(2)
  expect(duplicateCaseReleases).toBe(3)
  expect(caseLayerReleases).toBe(1)
  expect(caseRetryAttempts).toBe(2)
  expect(caseContexts).toHaveLength(3)
  expect(caseContexts[0]).not.toBe(caseContexts[1])
  expect(caseContexts[1]).not.toBe(caseContexts[2])
  expect(A.map(caseContexts, (context) => context.task.name)).toEqual([
    "keeps scalar row 0 (1): 7",
    "keeps scalar row 1 (2): 7",
    "keeps scalar row 2 (3): 7"
  ])
  const names = A.map(caseContexts, (context) => context.task.fullTestName)
  expect(caseLifecycleStarts).toHaveLength(3)
  expect(caseLifecycleEnds).toHaveLength(3)
  expect(caseLifecycleStarts).toEqual(expect.arrayContaining(names))
  expect(caseLifecycleEnds).toEqual(expect.arrayContaining(names))
})
