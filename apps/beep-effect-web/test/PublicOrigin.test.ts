import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as S from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"

import { IdentityAuthority } from "@beep/identity/Authority"
import { $BeepId } from "@beep/identity/Root"

import { PublicOrigin } from "../src/PublicOrigin.schema.ts"

describe("PublicOrigin", () => {
  it("is the apex literal", () => {
    expect(PublicOrigin.literal).toBe("https://beep-effect.com")
    expect(SchemaAST.resolveIdentifier(PublicOrigin.ast)).toBe("@beep/beep-effect-web/PublicOrigin/PublicOrigin")
    expectTypeOf<PublicOrigin>().toEqualTypeOf<"https://beep-effect.com">()
    expect(S.is(PublicOrigin)("https://beep-effect.com")).toBe(true)
    expect(S.is(PublicOrigin)("https://www.beep-effect.com")).toBe(false)
  })
})

describe("identity drift", () => {
  it("keeps the public origin followed by '/ns/' equal to the identity authority", () => {
    const authority = `${PublicOrigin.literal}/ns/` as const
    expect(authority).toBe($BeepId.iri)
    expect(authority).toBe(IdentityAuthority)
    expectTypeOf(authority).toEqualTypeOf<typeof IdentityAuthority>()
    expectTypeOf(authority).toEqualTypeOf<typeof $BeepId.iri>()
    expectTypeOf(authority).toEqualTypeOf<"https://beep-effect.com/ns/">()
  })
})
