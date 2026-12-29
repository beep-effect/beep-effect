import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { Judgment } from "@beep/review-contract"

const input = { itemId: "item", batchId: "sitting", verdict: "right", recordedAt: 0 }
const decode = S.decodeUnknownEffect(Judgment)
const encode = S.encodeEffect(Judgment)

describe("Review judgments", () => {
  it.effect("preserves omitted notes and the original timestamp", () =>
    Effect.gen(function* () {
      const decoded = yield* decode(input)
      expect(decoded.note).toEqual(O.none())
      const encoded = yield* encode(decoded)
      expect(encoded).toStrictEqual(input)
    })
  )

  it.effect("round-trips every verdict and both UTC limits", () =>
    Effect.gen(function* () {
      for (const verdict of ["right", "wrong", "partly", "withdrawn"]) {
        for (const recordedAt of [-8640000000000000, 8640000000000000]) {
          const row = { ...input, verdict, recordedAt, note: "café\nnext" }
          const encoded = yield* Effect.flatMap(decode(row), encode)
          expect(encoded).toStrictEqual(row)
        }
      }
    })
  )

  it.effect("rejects empty identifiers, untrimmed sittings, unknown verdicts and invalid notes or times", () =>
    Effect.gen(function* () {
      for (const change of [
        { itemId: "" },
        { batchId: "" },
        { batchId: " sitting" },
        { verdict: "unknown" },
        { note: "" },
        { note: null },
        { recordedAt: 0.5 },
        { recordedAt: 8640000000000001 },
        { recordedAt: -8640000000000001 }
      ]) {
        yield* Effect.flip(decode({ ...input, ...change }))
      }
    })
  )
})
