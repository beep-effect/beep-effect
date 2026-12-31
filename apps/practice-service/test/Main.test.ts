import { expect, it } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Logger from "effect/Logger"
import * as Runtime from "effect/Runtime"

import { reportCommandFailure } from "@/Main"

it.effect("reports a command failure once and skips suppressed failures and interruption", () =>
  Effect.gen(function* () {
    const levels: Array<string> = []
    const logger = Logger.make(({ logLevel }) => {
      levels.push(logLevel)
    })
    const report = (cause: Cause.Cause<unknown>) =>
      reportCommandFailure(cause).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])))
    yield* report(Cause.fail("failed"))
    expect(levels).toEqual(["Error"])
    yield* report(Cause.fail({ [Runtime.errorReported]: false }))
    expect(levels).toEqual(["Error"])
    yield* report(Cause.interrupt())
    const suppressed = { [Runtime.errorReported]: false }
    yield* report(Cause.die(suppressed))
    yield* report(Cause.combine(Cause.die(new Error("secondary")), Cause.fail(suppressed)))
    expect(levels).toEqual(["Error"])
    yield* report(Cause.combine(Cause.die(suppressed), Cause.fail("visible")))
    expect(levels).toEqual(["Error", "Error"])
  })
)
