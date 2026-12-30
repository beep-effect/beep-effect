import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { IntakeStatus, IntakeStatusRequest } from "@beep/intake-contract"

const decodeStatus = S.decodeUnknownEffect(IntakeStatus)
const encodeStatus = S.encodeEffect(IntakeStatus)
const decodeRequest = S.decodeUnknownEffect(IntakeStatusRequest)
const encodeRequest = S.encodeEffect(IntakeStatusRequest)

it.effect(
  "round-trips all five assessment outcomes and rejects an unknown outcome",
  Effect.fnUntraced(function* () {
    for (const label of ["unseen", "retry", "entered", "not-docket", "review-requested"]) {
      const status = yield* decodeStatus(label)
      const encoded = yield* encodeStatus(status)
      expect(encoded).toBe(label)
    }
    yield* Effect.flip(decodeStatus("settled"))
  })
)

it.effect(
  "preserves provider keys verbatim and refuses missing, empty or null keys",
  Effect.fnUntraced(function* () {
    const request = { messageId: "Provider/A:001" }
    const decoded = yield* decodeRequest(request)
    const encoded = yield* encodeRequest(decoded)
    expect(encoded).toEqual(request)
    yield* Effect.flip(decodeRequest({}))
    yield* Effect.flip(decodeRequest({ messageId: "" }))
    yield* Effect.flip(decodeRequest({ messageId: null }))
  })
)
