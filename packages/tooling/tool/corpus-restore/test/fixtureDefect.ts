import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

class RestorationFixtureError extends S.TaggedError<RestorationFixtureError, { readonly brand: unique symbol }>()(
  "RestorationFixtureError",
  { message: S.String }
) {}

/** Stop a synthetic restoration scenario when its required evidence is absent. */
export const fixtureDefect = (message: string) => Effect.die(RestorationFixtureError.make({ message }))
