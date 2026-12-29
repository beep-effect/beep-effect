import { Markdown, MarkdownDialect, MarkdownParseOptions } from "@beep/markdown/Markdown";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { MarkdownParseError } from "@beep/markdown/Markdown";
import type { Root } from "@beep/markdown/MarkdownNode";

/**
 * How a floor parses one source under one dialect.
 *
 * @category testing
 * @since 0.0.0
 */
export type FloorParse = (source: string, dialect: MarkdownDialect) => Effect.Effect<Root, MarkdownParseError>;

/**
 * The run count every floor property uses.
 *
 * @category testing
 * @since 0.0.0
 */
export const floorRuns = { arbitrary: fcRuns(100) };

const floorWord = S.Literals(["a", "b", "é", "😀", "9"]).pipe(
  S.Array,
  Arbitrary.schema,
  Arbitrary.map((letters) => `x${A.join(letters, "")}`)
);

/**
 * A generated word of `prefix` plus the hex code points of an arbitrary
 * string: arbitrary input spelled in characters no construct claims.
 *
 * @category testing
 * @since 0.0.0
 */
export const codePointWord = (prefix: string) =>
  Arbitrary.schema(S.String).pipe(
    Arbitrary.map(
      (value) =>
        `${prefix}${A.join(
          A.map(A.fromIterable(value), (char) => O.getOrThrow(Str.codePointAt(char, 0)).toString(16)),
          ""
        )}`
    )
  );

const RESPELLED_FIELDS: ReadonlyArray<string> = [
  "position",
  "headingStyle",
  "markerChar",
  "fenceChar",
  "fenceLength",
  "bulletChar",
  "delimiter",
  "breakStyle",
  "unterminated",
];

const inlineMeaning = (root: unknown): string =>
  Result.getOrThrowWith(
    S.encodeUnknownResult(
      S.fromJsonString(S.Unknown, {
        replacer: (key, value: unknown) => (A.contains(RESPELLED_FIELDS, key) ? undefined : value),
      })
    )(root),
    identity
  );

const parseDocument: FloorParse = (source, dialect) => Markdown.parse(source, MarkdownParseOptions.make({ dialect }));

/**
 * Declare the floor for one construct: `templates` spell its sources, with
 * `{w}` standing for the generated word, and `parse` defaults to a full
 * document parse.
 *
 * @category testing
 * @since 0.0.0
 */
export const describePropertyFloor = ({
  name,
  templates,
  parse = parseDocument,
}: {
  readonly name: string;
  readonly templates: ReadonlyArray<string>;
  readonly parse?: FloorParse;
}): void => {
  const sources = (word: string): ReadonlyArray<string> => A.map(templates, Str.replaceAll("{w}", word));
  const dialects = Arbitrary.schema(MarkdownDialect);

  describe(`${name} parser property floor`, () => {
    it.effect.prop(
      "canonical formatting is idempotent",
      [floorWord, dialects],
      ([word, dialect]) =>
        Effect.gen(function* () {
          for (const source of sources(word)) {
            const parsed1 = yield* parse(source, dialect);
            const formatted = yield* Markdown.stringify(parsed1);
            const parsed6 = yield* parse(formatted, dialect);
            const stringify2 = yield* Markdown.stringify(parsed6);
            assert.strictEqual(stringify2, formatted);
          }
        }),
      floorRuns
    );
    it.effect.prop(
      "parse(stringify(parse(x))) preserves every field but the marker spelling",
      [floorWord, dialects],
      ([word, dialect]) =>
        Effect.gen(function* () {
          for (const source of sources(word)) {
            const parsed = yield* parse(source, dialect);
            const rendered = yield* Markdown.stringify(parsed);
            const reparsed = yield* parse(rendered, dialect);
            assert.deepStrictEqual(
              inlineMeaning(reparsed),
              inlineMeaning(parsed),
              "positions and marker choices belong to one source spelling, so the round trip compares every other field"
            );
          }
        }),
      floorRuns
    );
  });
};

/**
 * Declare the meaning-preservation floor for one construct over `sources`.
 *
 * @category testing
 * @since 0.0.0
 */
export const describeConstructFloor = ({
  name,
  sources,
}: {
  readonly name: string;
  readonly sources: Arbitrary.Arbitrary<string>;
}): void => {
  describe(`${name} parser property floor`, () => {
    it.effect.prop(
      "parse(stringify(parse(x))) preserves inline meaning",
      [sources],
      ([source]) =>
        Effect.gen(function* () {
          const parsed = yield* Markdown.parse(source);
          const canonical = yield* Markdown.stringify(parsed);
          const reparsed = yield* Markdown.parse(canonical);
          assert.deepStrictEqual(inlineMeaning(reparsed), inlineMeaning(parsed));
        }),
      floorRuns
    );

    it.effect.prop(
      "canonical inline formatting is idempotent",
      [sources],
      ([source]) =>
        Effect.gen(function* () {
          const parsed3 = yield* Markdown.parse(source);
          const once = yield* Markdown.stringify(parsed3);
          const parsed4 = yield* Markdown.parse(once);
          const twice = yield* Markdown.stringify(parsed4);
          assert.strictEqual(twice, once);
        }),
      floorRuns
    );
  });
};
