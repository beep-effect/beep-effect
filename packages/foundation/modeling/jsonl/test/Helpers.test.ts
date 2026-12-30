import { assert, describe, it } from "@effect/vitest"
import * as S from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"

import { ParsedLine } from "@beep/jsonl/Line"
import { ByteCount, LineSlice } from "@beep/jsonl/LineSlice"
import { utf8Length } from "@beep/jsonl/internal/utf8"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const Utf16Text = S.String
describe("JSONL helper boundaries", () => {
  it("preserves the stored schema identifiers when deriving the package identity locally", () => {
    assert.strictEqual(SchemaAST.resolveIdentifier(ParsedLine.ast), "@beep/jsonl/Line/ParsedLine")
    assert.strictEqual(SchemaAST.resolveIdentifier(LineSlice.ast), "@beep/jsonl/LineSlice/LineSlice")
    assert.strictEqual(SchemaAST.resolveIdentifier(ByteCount.ast), "@beep/jsonl/LineSlice/ByteCount")
  })

  it.prop(
    "matches TextEncoder for arbitrary UTF-16 strings",
    [Utf16Text],
    ([text]) => {
      assert.strictEqual(utf8Length(text), new TextEncoder().encode(text).length)
    },
    { arbitrary: fcRuns(100) }
  )
  it.each(["\ud800", "\udc00", "\ud800a", "\ud800\ud800", "\ud800\udfff", "é", "€"])(
    "counts isolated and paired code units %s",
    (text) => {
      assert.strictEqual(utf8Length(text), new TextEncoder().encode(text).length)
    }
  )
})

it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid byte positions and lengths %s", (size) => {
  assert.isFalse(S.is(ByteCount)(size))
  assert.isFalse(S.is(LineSlice.fields.offset)(size))
  assert.isFalse(S.is(LineSlice.fields.end)(size))
  assert.isFalse(S.is(LineSlice.fields.length)(size))
})
