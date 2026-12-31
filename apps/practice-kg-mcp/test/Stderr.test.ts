import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Str from "effect/String"
import * as Tracer from "effect/Tracer"
import * as TestConsole from "effect/testing/TestConsole"

import { it } from "@beep/test-runner"

import { layerShapeOnlyStderr, shapeOnlyLogLine } from "../src/runtime/Stderr.ts"

describe("practice KG shape-only stderr", () => {
  it.effect("writes one shape-only stderr line per log, naming the tool and never the message", () =>
    Effect.gen(function* () {
      const message = A.join(["Message", "Qz", "Canary", "8301"], "")
      const events: Array<string> = []
      const tracer = Tracer.make({
        span(options) {
          const span = new Tracer.NativeSpan(options)
          span.event = (name) => {
            events.push(name)
          }
          return span
        }
      })
      yield* Effect.gen(function* () {
        const span = yield* Effect.currentSpan
        span.event("safe-checkpoint", 1n)
        yield* Effect.logError(message, Cause.fail("private failure")).pipe(
          Effect.annotateLogs("input", "private annotation")
        )
      }).pipe(Effect.withSpan("PracticeKgTools.kg_find"), Effect.withTracer(tracer))
      expect(events).toEqual(["safe-checkpoint"])
      yield* Effect.logWarning(message)
      const lines = yield* TestConsole.errorLines
      expect(
        lines,
        "Provide the shape-only logger inside the test effect: the runner wraps each test with its own pretty trace logger, so only the innermost logger replaces it as production does."
      ).toEqual([shapeOnlyLogLine("Error", O.some("kg_find")), shapeOnlyLogLine("Warn", O.none())])
      expect(A.some(A.filter(lines, P.isString), Str.includes(message))).toBe(false)
      const logLines1 = yield* TestConsole.logLines
      expect(logLines1).toEqual([])
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), (self) =>
      Layer.build(layerShapeOnlyStderr).pipe(Effect.flatMap((context) => Effect.provideContext(self, context)))
    )
  )
})
