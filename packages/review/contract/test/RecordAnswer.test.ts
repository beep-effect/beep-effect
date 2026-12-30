import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { RecordAnswer } from "@beep/review-contract"

const decode = S.decodeUnknownEffect(RecordAnswer)
const encode = S.encodeEffect(RecordAnswer)

it.effect("preserves every question answer without trusting client revision or timestamp", () =>
  Effect.gen(function* () {
    for (const fields of [
      { state: "decided", optionId: "keep-date-2" },
      { state: "pending-on-client", resurfaceOn: "2028-02-29" },
      { state: "keep-reminding", note: "café\nnext" },
      { state: "withdrawn" }
    ]) {
      const row = { itemId: "question:1", ...fields }
      const result = yield* Effect.flatMap(decode({ ...row, revision: 90, recordedAt: 5 }), encode)
      expect(result).toStrictEqual(row)
    }
  })
)

it.effect("refuses malformed choices, nonexistent dates and missing answer details", () =>
  Effect.gen(function* () {
    for (const fields of [
      { state: "decided" },
      { state: "decided", optionId: "Keep Date" },
      { state: "decided", optionId: "keep--date" },
      { state: "pending-on-client", resurfaceOn: "2027-02-29" },
      { state: "pending-on-client" },
      { state: "withdrawn", note: "" },
      { state: "keep-reminding", note: null },
      { state: "unknown" }
    ]) {
      yield* Effect.flip(decode({ itemId: "question:1", ...fields }))
    }
  })
)
