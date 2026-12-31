/**
 * Test doubles for unexpected operations and noninteractive commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Terminal from "effect/Terminal"

class FixtureError extends S.TaggedError<FixtureError, { readonly brand: unique symbol }>()("FixtureError", {
  message: S.String
}) {}

/**
 * Stop a test with a tagged defect when a fixture receives an unexpected call.
 *
 * **Example** (Reject an unexpected write)
 *
 * ```ts
 * import { fixtureDefect } from "@beep/test-runner/Fixture"
 * import * as Effect from "effect/Effect"
 *
 * const write = () => fixtureDefect("unexpected write")
 * const exit = Effect.runSyncExit(write())
 * console.log(exit._tag)
 * ```
 *
 * @category testing
 */
export const fixtureDefect = (message: string): Effect.Effect<never> => Effect.die(FixtureError.make({ message }))

/**
 * Create a silent 80 by 24 terminal. Unscripted reads and subscriptions die
 * with an operation-specific message unless the caller supplies a common one.
 *
 * **Example** (Script one line of input)
 *
 * ```ts
 * import { fixtureTerminal } from "@beep/test-runner/Fixture"
 * import * as Effect from "effect/Effect"
 *
 * const terminal = fixtureTerminal({ readLine: Effect.succeed("yes") })
 * console.log(Effect.runSync(terminal.readLine))
 * ```
 *
 * @category testing
 */
export const fixtureTerminal = (
  options: {
    readonly columns?: Effect.Effect<number> | undefined
    readonly readLine?: Effect.Effect<string> | undefined
    readonly message?: string
  } = {}
) =>
  Terminal.make({
    columns: options.columns ?? Effect.succeed(80),
    rows: Effect.succeed(24),
    size: fixtureDefect(options.message ?? "unexpected terminal size subscription"),
    readInput: fixtureDefect(options.message ?? "unexpected terminal input subscription"),
    readLine: options.readLine ?? fixtureDefect(options.message ?? "unexpected terminal line read"),
    display: () => Effect.void
  })
