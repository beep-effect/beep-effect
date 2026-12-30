import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { QuestionFact, SourceRef } from "@beep/review-contract"

const quote = { _tag: "Quote", exact: "café", prefix: "", suffix: "\n" }
const ref = { boxFileId: "0009007199254740993", quote }
const crop = { page: 3, width: 40, height: 12, mimeType: "image/png", data: "AQ==" }
const decode = S.decodeUnknownEffect(QuestionFact)
const encode = S.encodeEffect(QuestionFact)

it.effect("retains repeated sources, optional context, and page and crop presence independently", () =>
  Effect.gen(function* () {
    const image = { ...ref, page: 3, crop }
    const page = { ...ref, page: 1, quote: { _tag: "Quote", exact: "due" } }
    const fact = { text: "Checked", sourceRefs: [image, ref, page, image, { ...ref, crop }] }
    for (const input of [fact, { text: "No citation", sourceRefs: [] }]) {
      const result = yield* Effect.flatMap(decode(input), encode)
      expect(result).toStrictEqual(input)
    }
  })
)

it.effect("refuses invalid current evidence without converting unresolved quotes to facts", () =>
  Effect.gen(function* () {
    for (const fields of [
      { boxFileId: "" },
      { boxFileId: "12a" },
      { page: 0 },
      { page: 2, crop },
      { quote: { ...quote, exact: "" } },
      { quote: { exact: "missing tag" } },
      { crop: { ...crop, page: -1 } },
      { crop: { ...crop, height: 1.5 } },
      { crop: { ...crop, width: 0 } },
      { crop: { ...crop, mimeType: "image/svg+xml" } },
      { crop: { ...crop, data: "" } },
      { crop: { ...crop, data: "!!!!" } }
    ]) {
      yield* Effect.flip(decode({ text: "Checked", sourceRefs: [{ ...ref, ...fields }] }))
    }
    yield* Effect.flip(decode({ text: "", sourceRefs: [] }))
  })
)

it.effect("checks page agreement at construction and bounds the encoded JPEG size inclusively", () =>
  Effect.gen(function* () {
    const data = Str.repeat("AAAA", 30_000)
    const jpeg = { ...crop, data, mimeType: "image/jpeg" }
    const read = S.decodeUnknownEffect(SourceRef)
    const source = yield* read({ ...ref, crop: jpeg })
    expect(source.page).toEqual(O.none())
    expect(() => SourceRef.make({ ...source, page: O.some(2) })).toThrow()
    yield* Effect.flip(read({ ...ref, crop: { ...jpeg, data: `${data}AAAA` } }))
  })
)
