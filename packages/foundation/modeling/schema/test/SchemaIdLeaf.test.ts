import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Str from "effect/String"

import { $BeepId } from "@beep/identity/Root"
import { LiteralKitKeyCollisionError } from "@beep/schema/LiteralKit"
import { MappedLiteralDuplicateError } from "@beep/schema/MappedLiteralKit"

const $SchemaId = $BeepId.create("schema")

describe("@beep/schema identity leaf", () => {
  it("mints identifiers under the schema root", () => {
    const minted = [LiteralKitKeyCollisionError.identifier, MappedLiteralDuplicateError.identifier]

    expect(
      {
        root: $SchemaId.identifier,
        outside: A.filter(minted, (identifier) => !Str.startsWith(`${$SchemaId.identifier}/`)(identifier))
      },
      "the package exports no internal/* path, so the src/internal/SchemaId.ts leaf is read through identifiers its modules mint"
    ).toStrictEqual({ root: "@beep/schema", outside: [] })
  })

  it("derives the same identifier as the standalone root for a module segment", () => {
    expect(
      MappedLiteralDuplicateError.identifier,
      "a leaf whose slug or root drifted from the published namespace fails here"
    ).toBe($SchemaId.create("MappedLiteralKit").make("MappedLiteralDuplicateError"))
  })
})
