import { parseInlines } from "@beep/markdown/internal/inlineParser";
import { InlineSource } from "@beep/markdown/internal/inlineTypes";
import { Markdown } from "@beep/markdown/Markdown";
import { Paragraph, Position, Root } from "@beep/markdown/MarkdownNode";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };
const fragment = S.Array(
  S.Literals([
    "plain",
    "*emphasis*",
    "**strong**",
    "_under_",
    "~~deleted~~",
    "`code`",
    "[label](/url)",
    "![alt](/image)",
    "<b>html</b>",
    "&amp;",
    "\\*literal\\*",
    "😀",
  ])
);
const position: {
  (start: number, end: number): Position;
  (end: number): (start: number) => Position;
} = dual(
  2,
  (start: number, end: number): Position =>
    Position.make({
      start: { line: 1, column: start + 1, offset: start },
      end: { line: 1, column: end + 1, offset: end },
    })
);
const parse = (text: string) =>
  parseInlines(
    { text, startOffset: 0, segments: [{ textOffset: 0, sourceOffset: 0, length: text.length }] },
    HashMap.empty(),
    position,
    "gfm"
  );
const root = (text: string) => Root.make({ children: text === "" ? [] : [Paragraph.make({ children: parse(text) })] });
const RESPELLED_FIELDS: ReadonlyArray<string> = [
  "position",
  "headingStyle",
  "markerChar",
  "fenceChar",
  "fenceLength",
  "bulletChar",
  "delimiter",
  "breakStyle",
];
const semantic = (value: unknown): unknown => {
  if (A.isArray(value)) return A.map(value, semantic);
  if (P.isObject(value))
    return R.fromEntries(
      A.map(
        A.filter(R.toEntries(value), ([key]) => !A.contains(RESPELLED_FIELDS, key)),
        ([key, child]) => [key, semantic(child)]
      )
    );
  return value;
};

it.effect.prop(
  "inline parse/stringify preserves semantic content and canonical serialization is idempotent",
  [Arbitrary.schema(fragment)],
  ([parts]) =>
    Effect.gen(function* () {
      const source = A.join(parts, " ");
      const first = root(source);
      const serialized = yield* Markdown.stringify(first);
      const reparsed = yield* Markdown.parse(serialized);
      const reserialized = yield* Markdown.stringify(reparsed);
      assert.deepStrictEqual(semantic(reparsed), semantic(first));
      assert.strictEqual(reserialized, serialized);
    }),
  runs
);

it.effect.prop(
  "InlineSource decodes plain text with shared source provenance",
  [Arbitrary.schema(InlineSource)],
  ([source]) =>
    Effect.gen(function* () {
      const decoded = yield* S.decodeEffect(InlineSource)(source);
      assert.deepStrictEqual(decoded, source);
      assert.isFalse("_tag" in decoded);
    }),
  runs
);

it("InlineSource validates finite offsets and every shared source run", () => {
  const segment = { textOffset: 0, sourceOffset: 12, length: 4 };
  const source = { text: "text", startOffset: 12, segments: [segment] };
  assert.isTrue(S.is(InlineSource)(source));
  assert.isTrue(S.is(InlineSource)({ text: "", startOffset: 0, segments: [] }));
  assert.isFalse(S.is(InlineSource)({ ...source, text: 42 }));
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "12", undefined]) {
    assert.isFalse(S.is(InlineSource)({ ...source, startOffset: value }));
  }
  for (const field of ["textOffset", "sourceOffset", "length"] as const) {
    assert.isFalse(S.is(InlineSource)({ ...source, segments: [{ ...segment, [field]: Number.POSITIVE_INFINITY }] }));
  }
  assert.isFalse(S.is(InlineSource)({ ...source, segments: segment }));
});
