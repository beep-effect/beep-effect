import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

class UnexpectedCacheAccess extends S.TaggedError<UnexpectedCacheAccess, { readonly brand: unique symbol }>()(
  "UnexpectedCacheAccess",
  { message: S.String }
) {}

/** Fail a cache fixture if a refused request reaches storage or the network. */
export const unexpectedAccess = (message: string) => Effect.die(UnexpectedCacheAccess.make({ message }))
