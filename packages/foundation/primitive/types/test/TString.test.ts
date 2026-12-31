import { describe, expect, expectTypeOf, it } from "@effect/vitest"

import type { TString } from "@beep/types"

import manifest from "../package.json" with { type: "json" }

describe("TString", () => {
  it("exposes only the package manifest, index and string types in both maps", () => {
    const expected = (root: string, extension: string) => ({
      "./package.json": "./package.json",
      ".": `./${root}/index.${extension}`,
      "./index": `./${root}/index.${extension}`,
      "./TString.types": `./${root}/TString.types.${extension}`,
      "./internal/*": null
    })
    expect(manifest.exports).toStrictEqual(expected("src", "ts"))
    expect(manifest.publishConfig.exports).toStrictEqual(expected("dist", "js"))
  })

  it("preserves non-empty literal strings", () => {
    expectTypeOf<TString.NonEmpty<"beep">>().toEqualTypeOf<"beep">()
  })

  it("rejects empty literal strings", () => {
    expectTypeOf<TString.NonEmpty<"">>().toEqualTypeOf<never>()
  })
})
