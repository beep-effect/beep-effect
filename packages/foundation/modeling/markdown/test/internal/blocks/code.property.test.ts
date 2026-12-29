import { Markdown, MarkdownParseOptions } from "@beep/markdown/Markdown";
import { Root } from "@beep/markdown/MarkdownNode";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const runs = { arbitrary: fcRuns(100) };
const Sample = S.Struct({
  letters: S.Array(S.Literals(["a", "b", "é", "中", " ", "&", "_"])).check(S.isMaxLength(24)),
  depth: S.Int.check(S.isBetween({ minimum: 1, maximum: 6 })),
  fence: S.Literals(["`", "~"]),
  length: S.Int.check(S.isBetween({ minimum: 3, maximum: 8 })),
});
const withoutPositionsOrMarkers = (value: unknown): unknown => {
  if (A.isArray(value)) {
    return A.map(value, withoutPositionsOrMarkers);
  }
  if (P.isObject(value)) {
    return R.fromEntries(
      A.map(
        A.filter(R.toEntries(value), ([key]) => key !== "position" && key !== "markerChar"),
        ([key, field]): readonly [string, unknown] => [key, withoutPositionsOrMarkers(field)]
      )
    );
  }
  return value;
};
const options = MarkdownParseOptions.make({ frontmatter: true });
describe("code parser property floor", () => {
  const sourceOf = (sample: typeof Sample.Type): string =>
    `${Str.repeat(sample.length)(sample.fence)}ts meta\ncode ${A.join(sample.letters, "")} end\n${Str.repeat(sample.length)(sample.fence)}\n`;
  it.effect.prop(
    "parse/stringify/reparse preserves content and syntax fidelity",
    [Arbitrary.schema(Sample)],
    ([sample]) =>
      Effect.gen(function* () {
        const first = yield* Markdown.parse(sourceOf(sample), options);
        const emitted = yield* Markdown.stringify(first);
        const second = yield* Markdown.parse(emitted, options);
        const value1 = yield* S.encodeEffect(Root)(second);
        const argument = withoutPositionsOrMarkers(value1);
        const value2 = yield* S.encodeEffect(Root)(first);
        assert.deepStrictEqual(
          argument,
          withoutPositionsOrMarkers(value2),
          "positions and inline marker choices may normalize for representability; content, structure and owned block fidelity fields must survive"
        );
        const stringify2 = yield* Markdown.stringify(second);
        assert.strictEqual(stringify2, emitted);
      }),
    runs
  );
  it.effect.prop(
    "fidelity fields retain the author's block spelling",
    [Arbitrary.schema(Sample)],
    ([sample]) =>
      Effect.gen(function* () {
        const source = sourceOf(sample);
        const tree = yield* Markdown.parse(source, options);
        const emitted = yield* Markdown.stringify(tree);
        const again = yield* Markdown.parse(emitted, options);
        const value3 = yield* S.encodeEffect(Root)(again);
        const argument1 = withoutPositionsOrMarkers(value3);
        const value4 = yield* S.encodeEffect(Root)(tree);
        assert.deepStrictEqual(
          argument1,
          withoutPositionsOrMarkers(value4),
          "positions and inline marker choices may normalize for representability; content, structure and owned block fidelity fields must survive"
        );
        assert.strictEqual(Str.startsWith(`${Str.repeat(sample.length)(sample.fence)}ts meta\n`)(emitted), true);
        const code = again.children[0];
        if (code?.type !== "code") {
          assert.fail("expected fenced code");
        }
        assert.strictEqual(code.fenceChar, sample.fence);
        assert.strictEqual(code.fenceLength, sample.length);
        assert.strictEqual(code.lang, "ts");
        assert.strictEqual(code.meta, "meta");
      }),
    runs
  );
});
