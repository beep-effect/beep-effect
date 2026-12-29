import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import type { CliFailureOptions } from "@beep/cli-kit/CliFailure"
import { CliFailure } from "@beep/cli-kit/CliFailure"

it.effect("CliFailure retains its runtime class identity", () =>
  Effect.sync(() => {
    assert.isTrue(Reflect.construct(CliFailure, []) instanceof CliFailure)
  })
)

import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { Render } from "@beep/cli-kit/Render"

const plain = (cause: Cause.Cause<unknown>, options?: CliFailureOptions.Encoded) =>
  Render.plain(CliFailure.toDoc(cause, options), Render.contextOf({ audience: "agent" }))

it.effect("plain object failures use a string message and otherwise describe the object", () =>
  Effect.sync(() => {
    assert.include(plain(Cause.fail({ message: "read failed" })), "read failed")
    assert.include(plain(Cause.fail({ message: 42 })), "[object Object]")
    assert.include(plain(Cause.fail({})), "[object Object]")
  })
)
it.effect("schema issues without a message use the invalid-value heading", () =>
  Effect.sync(() => {
    const result = S.decodeUnknownResult(S.Finite)("wrong")
    if (Result.isFailure(result)) {
      for (const error of [
        result.failure.issue,
        { issue: result.failure.issue },
        { issue: result.failure.issue, message: null }
      ]) {
        assert.include(plain(Cause.fail(error)), "invalid value (1 problem)")
      }
    }
  })
)
it.effect("malformed file URLs and positionless application frames remain reportable", () =>
  Effect.sync(() => {
    const defect = new Error("boom")
    defect.stack = "Error: boom\n at file:///%zz\n at /repo/no-position.ts\n at file:///C:/app/main.ts:1:2"
    const rendered = plain(Cause.die(defect), { stackFrames: "all" })
    assert.include(rendered, "file:///%zz")
    assert.include(rendered, "/repo/no-position.ts")
    assert.include(rendered, "C:/app/main.ts:1:2")
  })
)
it.effect("file URL frames follow fileURLToPath: encoded separators and remote hosts are not paths (#2152)", () =>
  Effect.sync(() => {
    const defect = new Error("boom")
    defect.stack =
      "Error: boom\n at file:///repo/src/esm%20x.ts:1:2\n at file://localhost/repo/local.ts:3:4" +
      "\n at file:///repo/a%2Fb.ts:5:6\n at file:///repo/c%5cd.ts:7:8\n at file://server/share/e.ts:9:1"
    const rendered = plain(Cause.die(defect), { stackFrames: "all" })
    assert.include(rendered, "/repo/src/esm x.ts:1:2")
    assert.include(rendered, "/repo/local.ts:3:4")
    for (const raw of ["file:///repo/a%2Fb.ts:5:6", "file:///repo/c%5cd.ts:7:8", "file://server/share/e.ts:9:1"]) {
      assert.include(rendered, raw)
    }
    assert.notInclude(rendered, "/repo/a/b.ts")
  })
)
it.effect("unknown span stacks fail open, and a non-stack location is accepted", () =>
  Effect.sync(() => {
    for (const stack of [undefined, "/repo/main.ts:1:2", "a non-location"]) {
      const frame = { name: "operation", parent: undefined, stack: () => stack }
      assert.include(
        plain(Cause.annotate(Cause.fail("failed"), Context.make(Cause.StackTrace, frame))),
        "in: operation"
      )
    }
  })
)
it.effect("a non-file app module leaves application spans visible", () =>
  Effect.sync(() => {
    const frame = { name: "operation", parent: undefined, stack: () => "/repo/main.ts:1:2" }
    const cause = Cause.annotate(Cause.fail("failed"), Context.make(Cause.StackTrace, frame))
    const rendered = plain(cause, { appModule: "node:internal" })
    assert.include(rendered, "failed")
    assert.include(rendered, "in: operation")
    assert.strictEqual(rendered, plain(cause))
  })
)

import { Cancelled } from "@beep/cli-kit/Cancelled"

it.effect("cancellation failures keep the fixed line and empty failures retain a status", () =>
  Effect.sync(() => {
    for (const reason of ["escape", "interrupt"] as const) {
      const cancelled = Cancelled.make({ reason })
      assert.strictEqual(cancelled.pipe(Cause.fail, plain), "cancelled; nothing written")
    }
    assert.isAbove(plain(Cause.fail("")).length, 0)
    const defect = new Error("")
    delete defect.stack
    defect.cause = ""
    assert.include(plain(Cause.die(defect)), "no stack")
  })
)
