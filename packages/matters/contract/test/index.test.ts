import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import {
  PracticeKgMatterLookup,
  PracticeKgMatterLookupError,
  PracticeKgMatterLookupRequest,
  PracticeKgMatterLookupResult
} from "@beep/matters-contract"

describe("Matter lookup", () => {
  it.effect(
    "retains the system lookup service key and the typed bundle failure",
    Effect.fnUntraced(function* () {
      expectTypeOf(
        PracticeKgMatterLookup.key
      ).toEqualTypeOf<"@beep/law-practice-use-cases/PracticeKg.matter-lookup/PracticeKgMatterLookup">()
      expect(PracticeKgMatterLookup.key).toBe(
        "@beep/law-practice-use-cases/PracticeKg.matter-lookup/PracticeKgMatterLookup"
      )
      const failure = PracticeKgMatterLookupError.make({ message: "Unreadable bundle" })
      const encoded = yield* S.encodeEffect(PracticeKgMatterLookupError)(failure)
      expect(encoded).toEqual({
        _tag: "PracticeKgMatterLookupError",
        message: "Unreadable bundle"
      })
    })
  )

  it.effect(
    "preserves both clients and their evidence when a bare family is ambiguous",
    Effect.fnUntraced(function* () {
      const matter = (client: string) => ({
        client,
        clientName: null,
        attributionSource: "text-reference",
        docketCount: 0,
        dockets: [],
        documentCount: 1,
        epistemicStatus: "candidate-unreviewed",
        family: "20001",
        familyKey: `${client}.20001`,
        matchedOn: ["family"]
      })
      const request = PracticeKgMatterLookupRequest.make({ reference: "20001" })
      const wire = {
        reference: request.reference,
        resolution: "ambiguous",
        bundleVersion: "synthetic",
        matters: [matter("11111"), matter("22222")]
      }
      const result = yield* S.decodeUnknownEffect(PracticeKgMatterLookupResult)(wire)
      const encoded = yield* S.encodeEffect(PracticeKgMatterLookupResult)(result)
      expect(encoded).toStrictEqual(wire)
      const accepts = S.is(PracticeKgMatterLookupResult)
      expect(accepts({ ...wire, resolution: "granted" })).toBe(false)
      expect(accepts({ ...wire, matters: [{ ...matter("11111"), epistemicStatus: "trusted" }] })).toBe(false)
      expect(accepts({ ...wire, matters: [{ ...matter("11111"), attributionSource: "unknown" }] })).toBe(false)
      expect(S.is(PracticeKgMatterLookupRequest)({ reference: "" })).toBe(false)
    })
  )
})
