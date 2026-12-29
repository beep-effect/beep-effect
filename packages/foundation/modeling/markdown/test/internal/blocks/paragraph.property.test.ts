import { Markdown } from "@beep/markdown";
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
const withoutPositions = (value: unknown): unknown => {
  if (A.isArray(value)) return A.map(value, withoutPositions);
  if (P.isObject(value))
    return R.map(
      R.filter(value, (_, key) => key !== "position"),
      withoutPositions
    );
  return value;
};
const words = S.Array(S.Literals(["alpha", "beta", "gamma", "delta", "é", "世界"])).pipe(
  Arbitrary.schema,
  Arbitrary.map((items) => `word ${A.join(items, " ")}`)
);

const styles = Arbitrary.schema(S.Literals(["plain", "*emphasis*", "**strong**"]));
const sourceOf = (text: string, style: string) => `${text} ${style}\nnext line\n`;

describe("paragraph parser properties", () => {
  it.effect.prop(
    "parse/stringify preserves all semantic fields and stabilizes",
    [words, styles],
    ([text, style]) =>
      Effect.gen(function* () {
        const source = sourceOf(text, style);
        const parsed = yield* Markdown.parse(source);
        const serialized = yield* Markdown.stringify(parsed);
        const reparsed = yield* Markdown.parse(serialized);
        assert.deepStrictEqual(
          withoutPositions(reparsed),
          withoutPositions(parsed),
          "positions refer to different byte strings after canonical serialization; every other mdast field must survive"
        );
        const stringify1 = yield* Markdown.stringify(reparsed);
        assert.strictEqual(stringify1, serialized);
      }),
    runs
  );
  it.effect.prop(
    "a block between comments keeps its source span",
    [words, styles],
    ([text, style]) =>
      Effect.gen(function* () {
        const prefix = "<!-- before  keep spacing -->\n\n";
        const suffix = "\n<!-- after\tkeep tabs -->\n";
        const block = sourceOf(text, style);
        const source = `${prefix}${block}${suffix}`;
        const parsed = yield* Markdown.parse(source);
        const first = parsed.children[1];
        assert.ok(first !== undefined);
        if (first !== undefined) {
          assert.strictEqual(first.position.start.offset, prefix.length);
          assert.ok(Str.slice(first.position.start.offset, first.position.end.offset)(source).length > 0);
        }
      }),
    runs
  );
});
