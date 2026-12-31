import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { expect } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"

import { reviewGatePassed } from "@beep/intake-domain/Docket/Assessment.rules"
import { StoredDeterministicCheck } from "@beep/intake-domain/Docket/values/DocketReview.value"
import { it } from "@beep/test-runner"

const docketChecksV1Json = S.fromJsonString(S.Array(StoredDeterministicCheck), { space: 2 })

it.layer(Layer.merge(NodeFileSystem.layer, Digest.layerWebCrypto), {
  timeout: "10 seconds",
  excludeTestServices: true
})("P4 frozen formats", (it) => {
  it.effect("P4 format freeze: docket-checks-v1.json keeps its raw digest and reads only as history", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const fixtureRoot = yield* fs.realPath(".")
      const fixturePath = yield* fs.realPath("test/fixtures/docket-checks-v1.json")
      expect(fixturePath).toBe(`${fixtureRoot}/test/fixtures/docket-checks-v1.json`)
      const text = yield* fs.readFileString(fixturePath)
      const digest = yield* Digest.Digest
      const rawDigest = yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(text))
      expect(rawDigest).toBe("55f1f403e941d40e483327be62b5eb33180e32d369ab12ba18e5f4373a3bd01e")
      const rows = yield* S.decodeEffect(docketChecksV1Json)(text)
      expect(A.map(rows, (row) => [row.check, row.provenance, row.result._tag, row.side])).toStrictEqual([
        ["cited-span-exists", "docket-check/v1", "Passed", "extractor"],
        ["cited-span-exists", "docket-check/v1", "Failed", "extractor"]
      ])
      assertTrue(!reviewGatePassed(A.take(rows, 1)))
      const reencoded = yield* S.encodeEffect(docketChecksV1Json)(rows)
      expect(Str.includes('"passed"')(reencoded)).toBe(false)
      expect(Str.includes('"provenance": "docket-check/v1"')(reencoded)).toBe(true)
    })
  )
})
