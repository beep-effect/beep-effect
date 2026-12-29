import {
  FrontmatterCodec,
  FrontmatterDecodeError,
  FrontmatterEncodeError,
  FrontmatterFormatMismatchError,
  FrontmatterKeyError,
} from "@beep/markdown/Frontmatter";
import { Markdown, MarkdownParseOptions } from "@beep/markdown/Markdown";
import { Frontmatter, Point, Position } from "@beep/markdown/MarkdownNode";
import { YamlFrontmatter } from "@beep/markdown/YamlFrontmatter";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { Yaml, YamlParseError } from "@beep/yaml/Yaml";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import type { FrontmatterFormat } from "@beep/markdown/MarkdownNode";

const withFrontmatter = MarkdownParseOptions.make({ frontmatter: true });

const syntheticCapture = (format: FrontmatterFormat, value: string): Frontmatter =>
  Frontmatter.make({
    format,
    value,
    position: Position.make({
      start: Point.make({ line: 1, column: 1, offset: 0 }),
      end: Point.make({ line: 1, column: 1, offset: 0 }),
    }),
  });

const parsedCapture = (source: string) =>
  Effect.map(Markdown.parse(source, withFrontmatter), (root) => {
    const head = root.children[0];
    assert.isDefined(head, "expected a head node");
    assert.strictEqual(head?.type, "frontmatter");
    if (head?.type !== "frontmatter") {
      throw new TypeError("unreachable: asserted the type above");
    }
    return head;
  });

const keyFailure = (codec: FrontmatterCodec, value: string): FrontmatterKeyError => {
  const failure = codec.decodeResult(syntheticCapture(codec.format, value)).pipe(Result.flip, Result.getOrThrow);
  assert.instanceOf(failure, FrontmatterDecodeError);
  assert.strictEqual(failure.format, codec.format);
  const cause = S.is(FrontmatterDecodeError)(failure) ? failure.cause : undefined;
  assert.instanceOf(cause, FrontmatterKeyError);
  if (!S.is(FrontmatterKeyError)(cause)) throw new TypeError("unreachable: asserted the cause above");
  return cause;
};

describe("frontmatter codecs", () => {
  describe("YamlFrontmatter", () => {
    it.effect("decodes a valid yaml capture to data", () =>
      Effect.gen(function* () {
        const data = yield* YamlFrontmatter.decode(syntheticCapture("yaml", "title: Hello\ntags:\n  - a\n  - b\n"));
        assert.deepStrictEqual(data, { title: "Hello", tags: ["a", "b"] });
      })
    );

    it.effect("decodes an empty capture to null, yaml's empty document", () =>
      Effect.gen(function* () {
        const data = yield* YamlFrontmatter.decode(syntheticCapture("yaml", ""));
        assert.isNull(data);
      })
    );

    it.effect("fails typed on unparseable yaml, carrying the YamlParseError structurally", () =>
      Effect.gen(function* () {
        const result = yield* Effect.result(YamlFrontmatter.decode(syntheticCapture("yaml", "a: [1\n")));
        if (Result.isSuccess(result)) assert.fail("expected frontmatter decoding to fail");
        const error = result.failure;
        assert.instanceOf(error, FrontmatterDecodeError);
        assert.strictEqual(error.format, "yaml");
        assert.instanceOf(error.cause, YamlParseError);
      })
    );

    it.effect("fails typed on a format mismatch, before any parsing", () =>
      Effect.gen(function* () {
        const result = yield* Effect.result(YamlFrontmatter.decode(syntheticCapture("toml", "a = 1\n")));
        if (Result.isSuccess(result)) assert.fail("expected frontmatter decoding to fail");
        const error = result.failure;
        assert.instanceOf(error, FrontmatterFormatMismatchError);
        assert.strictEqual(error.expected, "yaml");
        assert.strictEqual(error.actual, "toml");
      })
    );

    it("rejects a complex sequence key instead of rewriting it to the empty key", () => {
      const cause = keyFailure(YamlFrontmatter, "? [a, b]\n: c\n");
      assert.strictEqual(cause.reason, "ComplexKey");
      assert.strictEqual(cause.offset, 2);
      assert.strictEqual(cause.length, 6);
    });

    it("rejects a complex mapping key nested below the root", () => {
      const cause = keyFailure(YamlFrontmatter, "outer:\n  ? {x: 1}\n  : c\n");
      assert.strictEqual(cause.reason, "ComplexKey");
    });

    it("rejects an alias key whose anchor is a collection", () => {
      const cause = keyFailure(YamlFrontmatter, "base: &b [1]\n*b : x\n");
      assert.strictEqual(cause.reason, "ComplexKey");
    });

    it("rejects a !!set collection, flow or block, verbatim tag included", () => {
      for (const text of [
        "tags: !!set {a, b}\n",
        "tags: !!set\n  ? a\n  ? b\n",
        "tags: !<tag:yaml.org,2002:set> {a}\n",
      ]) {
        assert.strictEqual(keyFailure(YamlFrontmatter, text).reason, "SetCollection");
      }
    });

    it("still decodes scalar keys, scalar alias keys and merge keys", () => {
      assert.deepStrictEqual(
        Result.getOrThrow(YamlFrontmatter.decodeResult(syntheticCapture("yaml", "x: &k name\n*k : 2\n"))),
        {
          x: "name",
          name: 2,
        }
      );
      assert.deepStrictEqual(
        Result.getOrThrow(
          YamlFrontmatter.decodeResult(syntheticCapture("yaml", "base: &b {a: 1}\nown:\n  <<: *b\n  c: 2\n"))
        ),
        { base: { a: 1 }, own: { "<<": { a: 1 }, c: 2 } }
      );
      assert.deepStrictEqual(
        Result.getOrThrow(YamlFrontmatter.decodeResult(syntheticCapture("yaml", "1: one\ntrue: yes\n"))),
        {
          1: "one",
          true: "yes",
        }
      );
    });

    it("still decodes an explicit key with no value", () => {
      assert.deepStrictEqual(Result.getOrThrow(YamlFrontmatter.decodeResult(syntheticCapture("yaml", "? a\nb: 1\n"))), {
        a: null,
        b: 1,
      });
    });

    it("rejects keys that differ in type but project to the same string", () => {
      for (const [text, offset, length] of [
        ['1: a\n"1": b\n', 5, 3],
        ['true: a\n"true": b\n', 8, 6],
        ['~: a\n"": b\n', 5, 2],
        ['1.0: a\n"1": b\n', 7, 3],
        ['0x10: a\n"16": b\n', 8, 4],
        ['outer:\n  1: a\n  "1": b\n', 16, 3],
      ] as const) {
        const cause = keyFailure(YamlFrontmatter, text);
        assert.strictEqual(cause.reason, "DuplicateKey");
        assert.strictEqual(cause.offset, offset);
        assert.strictEqual(cause.length, length);
      }
    });

    it("rejects an alias key that projects onto an earlier key", () => {
      const cause = keyFailure(YamlFrontmatter, "x: &k a\na: 1\n*k : 2\n");
      assert.strictEqual(cause.reason, "DuplicateKey");
      assert.strictEqual(cause.offset, 13);
      assert.strictEqual(cause.length, 2);
    });

    it("still decodes keys whose projections differ, and the same key in sibling mappings", () => {
      assert.deepStrictEqual(
        Result.getOrThrow(YamlFrontmatter.decodeResult(syntheticCapture("yaml", 'null: a\n"null": b\n'))),
        {
          "": "a",
          null: "b",
        }
      );
      assert.deepStrictEqual(
        Result.getOrThrow(YamlFrontmatter.decodeResult(syntheticCapture("yaml", '1.0: a\n"1.0": b\n'))),
        {
          1: "a",
          "1.0": "b",
        }
      );
      assert.deepStrictEqual(
        Result.getOrThrow(YamlFrontmatter.decodeResult(syntheticCapture("yaml", "x:\n  1: a\ny:\n  1: b\n"))),
        {
          x: { 1: "a" },
          y: { 1: "b" },
        }
      );
    });

    it("keeps the engine's parse failure ahead of the key check", () => {
      const failure = YamlFrontmatter.decodeResult(syntheticCapture("yaml", "? [a]\n: 1\nb: [\n")).pipe(
        Result.flip,
        Result.getOrThrow
      );
      assert.isTrue(S.is(FrontmatterDecodeError)(failure) && S.is(YamlParseError)(failure.cause));
    });
  });

  describe("behaviour shift pins (#2138)", () => {
    it("Yaml.parseResult still projects complex keys and sets; the codec rejects them", () => {
      assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult("? [a, b]\n: c\n")), { "": "c" });
      assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult("tags: !!set\n  ? a\n")), { tags: { a: null } });
      assert.strictEqual(keyFailure(YamlFrontmatter, "? [a, b]\n: c\n").reason, "ComplexKey");
      assert.strictEqual(keyFailure(YamlFrontmatter, "tags: !!set\n  ? a\n").reason, "SetCollection");
    });

    it("Yaml.parseResult still merges keys that project to the same string; the codec rejects them", () => {
      assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult('1: a\n"1": b\n')), { 1: "b" });
      assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult("x: &k a\na: 1\n*k : 2\n")), { x: "a", a: 2 });
      assert.strictEqual(keyFailure(YamlFrontmatter, '1: a\n"1": b\n').reason, "DuplicateKey");
    });

    it("renders the key error message with its reason and offset", () => {
      assert.strictEqual(
        FrontmatterKeyError.make({ reason: "DuplicateKey", offset: 9, length: 3 }).message,
        "frontmatter key rejected: DuplicateKey at offset 9"
      );
    });
  });

  describe("end to end over Markdown.parse", () => {
    it.effect("yaml: parse with capture, decode the captured node", () =>
      Effect.gen(function* () {
        const node = yield* parsedCapture("---\ntitle: Hello\n---\n\n# Body\n");
        const data = yield* YamlFrontmatter.decode(node);
        assert.deepStrictEqual(data, { title: "Hello" });
      })
    );
  });

  describe("contract shape", () => {
    it("the yaml codec is a FrontmatterCodec with both Effect and Result directions", () => {
      const codec: FrontmatterCodec = YamlFrontmatter;
      assert.isTrue(codec instanceof FrontmatterCodec);
      assert.isFunction(codec.decode);
      assert.isFunction(codec.encode);
      assert.isFunction(codec.decodeResult);
      assert.isFunction(codec.encodeResult);
      assert.strictEqual(codec.format, "yaml");
    });
  });

  describe("decodeResult / encodeResult", () => {
    it("decodes a capture synchronously", () => {
      assert.deepStrictEqual(Result.getOrThrow(YamlFrontmatter.decodeResult(syntheticCapture("yaml", "title: Hi\n"))), {
        title: "Hi",
      });
    });

    it("fails a mismatched capture before parsing", () => {
      const failure = YamlFrontmatter.decodeResult(syntheticCapture("toml", "x: [")).pipe(
        Result.flip,
        Result.getOrThrow
      );
      assert.instanceOf(failure, FrontmatterFormatMismatchError);
      if (S.is(FrontmatterFormatMismatchError)(failure)) {
        assert.strictEqual(failure.expected, "yaml");
        assert.strictEqual(failure.actual, "toml");
      }
    });

    it("wraps the engine's parse failure structurally", () => {
      const yaml = YamlFrontmatter.decodeResult(syntheticCapture("yaml", "x: [")).pipe(Result.flip, Result.getOrThrow);
      assert.isTrue(S.is(FrontmatterDecodeError)(yaml) && yaml.format === "yaml" && S.is(YamlParseError)(yaml.cause));
    });

    it("encodes synchronously and fails typed on an unrepresentable value", () => {
      assert.strictEqual(Result.getOrThrow(YamlFrontmatter.encodeResult({})), "{}\n");
      assert.strictEqual(Result.getOrThrow(YamlFrontmatter.encodeResult({ title: "Hi" })), "title: Hi\n");
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      const failure = YamlFrontmatter.encodeResult(cyclic).pipe(Result.flip, Result.getOrThrow);
      assert.instanceOf(failure, FrontmatterEncodeError);
      assert.strictEqual(failure.format, "yaml");
    });

    it.effect("agrees with the Effect direction on success and failure", () =>
      Effect.gen(function* () {
        for (const node of [
          syntheticCapture("yaml", "a: 1\n"),
          syntheticCapture("yaml", "x: ["),
          syntheticCapture("json", "{}"),
        ]) {
          const viaEffect = yield* Effect.result(YamlFrontmatter.decode(node));
          assert.deepStrictEqual(viaEffect, YamlFrontmatter.decodeResult(node));
        }
      })
    );

    it.effect.prop(
      "the Result and Effect directions agree on every JSON value, both ways",
      [S.Json],
      ([value]) =>
        Effect.gen(function* () {
          const body = YamlFrontmatter.encodeResult(value);
          const result1 = yield* Effect.result(YamlFrontmatter.encode(value));
          assert.deepStrictEqual(result1, body);
          if (Result.isSuccess(body)) {
            const node = syntheticCapture("yaml", body.success);
            const result2 = yield* Effect.result(YamlFrontmatter.decode(node));
            assert.deepStrictEqual(result2, YamlFrontmatter.decodeResult(node));
          }
        }),
      { arbitrary: fcRuns(100) }
    );
  });
});
