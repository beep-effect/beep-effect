import { utf8Length } from "@beep/jsonl/internal/utf8";
import { ByteCount, LineSlice } from "@beep/jsonl/LineSlice";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import * as S from "effect/Schema";

const Utf16Text = S.String;
describe("JSONL helper boundaries", () => {
  it.prop(
    "matches TextEncoder for arbitrary UTF-16 strings",
    [Utf16Text],
    ([text]) => {
      assert.strictEqual(utf8Length(text), new TextEncoder().encode(text).length);
    },
    { arbitrary: fcRuns(100) }
  );
  it.each(["\ud800", "\udc00", "\ud800a", "\ud800\ud800", "\ud800\udfff", "é", "€"])(
    "counts isolated and paired code units %s",
    (text) => {
      assert.strictEqual(utf8Length(text), new TextEncoder().encode(text).length);
    }
  );
});

it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid byte positions and lengths %s", (size) => {
  assert.isFalse(S.is(ByteCount)(size));
  assert.isFalse(S.is(LineSlice.fields.offset)(size));
  assert.isFalse(S.is(LineSlice.fields.end)(size));
  assert.isFalse(S.is(LineSlice.fields.length)(size));
});
