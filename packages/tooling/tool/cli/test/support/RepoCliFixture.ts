import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Terminal from "effect/Terminal"

class RepoCliFixtureError extends S.TaggedError<RepoCliFixtureError, { readonly brand: unique symbol }>()(
  "RepoCliFixtureError",
  { message: S.String }
) {}

/** Simulate an unexpected operation or a deliberately defective CLI dependency. */
export const fixtureDefect = (message: string) => Effect.die(RepoCliFixtureError.make({ message }))

/** Provide a silent 80 by 24 terminal that rejects interactive operations. */
export const fixtureTerminal = (message: string) =>
  Terminal.make({
    columns: Effect.succeed(80),
    rows: Effect.succeed(24),
    size: fixtureDefect(message),
    readInput: fixtureDefect(message),
    readLine: fixtureDefect(message),
    display: () => Effect.void
  })
