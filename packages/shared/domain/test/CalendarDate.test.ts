import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { CalendarDate } from "@beep/shared-domain"

it.effect("round-trips days at calendar limits and rejects invalid leap and month boundaries", () =>
  Effect.gen(function* () {
    const decode = S.decodeUnknownEffect(CalendarDate)
    const encode = S.encodeEffect(CalendarDate)
    for (const day of ["0001-01-01", "2000-02-29", "2028-02-29", "9999-12-31"]) {
      const encoded = yield* Effect.flatMap(decode(day), encode)
      expect(encoded).toBe(day)
    }
    for (const day of ["1900-02-29", "2027-02-29", "2028-02-30", "2028-04-31", "2028-02-29T00:00Z"]) {
      yield* Effect.flip(decode(day))
    }
  })
)
