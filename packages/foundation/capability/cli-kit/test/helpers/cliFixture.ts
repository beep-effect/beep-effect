import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Terminal from "effect/Terminal"

class CliFixtureError extends S.TaggedError<CliFixtureError, { readonly brand: unique symbol }>()("CliFixtureError", {
  message: S.String
}) {}

/** Stop a fixture when a stub is called unexpectedly or an assertion cannot narrow a value. */
export const fixtureDefect = (message: string) => Effect.die(CliFixtureError.make({ message }))

/** A silent 24-row terminal with optional width and scripted line input. */
export const fixtureTerminal = (
  options: { readonly columns?: Effect.Effect<number> | undefined; readonly readLine?: Effect.Effect<string> } = {}
) =>
  Terminal.make({
    columns: options.columns ?? Effect.succeed(80),
    rows: Effect.succeed(24),
    size: fixtureDefect("unexpected terminal size subscription"),
    readInput: fixtureDefect("unexpected terminal input subscription"),
    readLine: options.readLine ?? fixtureDefect("unexpected terminal line read"),
    display: () => Effect.void
  })
