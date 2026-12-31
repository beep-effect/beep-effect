import { expect } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

import { fixtureDefect, fixtureTerminal, it } from "@beep/test-runner"

const expectDefect = Effect.fnUntraced(function* <A, E, R>(operation: Effect.Effect<A, E, R>, message: string) {
  const result = yield* Effect.exit(operation)
  expect(Exit.isFailure(result)).toBe(true)
  if (Exit.isFailure(result)) {
    expect(Cause.hasDies(result.cause)).toBe(true)
    expect(Cause.squash(result.cause)).toMatchObject({ _tag: "FixtureError", message })
  }
})

it.effect("retains the operation in a tagged defect", () => expectDefect(fixtureDefect("write"), "write"))

it.effect("discards output and identifies each unexpected terminal operation", () =>
  Effect.gen(function* () {
    const terminal = fixtureTerminal()
    const columns = yield* terminal.columns
    expect(columns).toBe(80)
    const rows = yield* terminal.rows
    expect(rows).toBe(24)
    yield* terminal.display("silent")
    yield* expectDefect(terminal.size, "unexpected terminal size subscription")
    yield* expectDefect(terminal.readInput, "unexpected terminal input subscription")
    yield* expectDefect(terminal.readLine, "unexpected terminal line read")
  })
)

it.effect("uses scripted input and width before falling back to the supplied failure message", () =>
  Effect.gen(function* () {
    const terminal = fixtureTerminal({
      columns: Effect.succeed(100),
      readLine: Effect.succeed("yes"),
      message: "prompt"
    })
    const columns = yield* terminal.columns
    expect(columns).toBe(100)
    const readLine = yield* terminal.readLine
    expect(readLine).toBe("yes")
    yield* expectDefect(terminal.size, "prompt")
    yield* expectDefect(terminal.readInput, "prompt")
    yield* expectDefect(fixtureTerminal({ message: "prompt" }).readLine, "prompt")
  })
)
