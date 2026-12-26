import { MarkdownParseOptions } from "@beep/markdown/Markdown";
import { MarkdownDocument } from "@beep/markdown/MarkdownDocument";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

const withFrontmatter = MarkdownParseOptions.make({ frontmatter: true });

const parseDoc = MarkdownDocument.parse(withFrontmatter);

describe("MarkdownDocument.frontmatter", () => {
  it.effect("returns the captured node when frontmatter was parsed", () =>
    Effect.gen(function* () {
      const document = yield* parseDoc("---\ntitle: Hello\n---\n\nbody\n");
      const node = document.frontmatter;
      assert.isDefined(node);
      assert.strictEqual(node?.type, "frontmatter");
      assert.strictEqual(node?.format, "yaml");
      assert.strictEqual(
        node?.value,
        "title: Hello",
        "the value is the raw text between the fences without the final line terminator"
      );
      assert.strictEqual(node, document.root.children[0]);
    })
  );

  it.effect("is undefined when the document has no frontmatter", () =>
    Effect.gen(function* () {
      const document = yield* parseDoc("# Heading\n");
      assert.isUndefined(document.frontmatter);
    })
  );

  it.effect("is undefined for a fenced document parsed with capture off", () =>
    Effect.gen(function* () {
      const document = yield* MarkdownDocument.parse("---\ntitle: Hello\n---\n");
      assert.isUndefined(document.frontmatter);
    })
  );
});

describe("MarkdownDocument.hasFrontmatterBlock", () => {
  it.effect("is true for a fenced document parsed with capture off — the disambiguating signal", () =>
    Effect.gen(function* () {
      const document = yield* MarkdownDocument.parse("---\ntitle: Hello\n---\n\nbody\n");
      assert.isUndefined(document.frontmatter);
      assert.isTrue(
        document.hasFrontmatterBlock,
        "the pair the accessor alone cannot tell apart: no capture node, yet the source opens with a block"
      );
    })
  );

  it.effect("is true when the block was captured too — it reads the source, not the parse options", () =>
    Effect.gen(function* () {
      const document = yield* parseDoc("---\ntitle: Hello\n---\n\nbody\n");
      assert.isDefined(document.frontmatter);
      assert.isTrue(document.hasFrontmatterBlock);
    })
  );

  it.effect("recognizes the whole closed fence grammar: toml and json fences", () =>
    Effect.gen(function* () {
      const toml = yield* MarkdownDocument.parse('+++\ntitle = "Hello"\n+++\n');
      assert.isTrue(toml.hasFrontmatterBlock);
      const json = yield* MarkdownDocument.parse('---json\n{ "title": "Hello" }\n---\n');
      assert.isTrue(json.hasFrontmatterBlock);
    })
  );

  it.effect("is false when the source has no block", () =>
    Effect.gen(function* () {
      const document = yield* MarkdownDocument.parse("# Heading\n");
      assert.isFalse(document.hasFrontmatterBlock);
    })
  );

  it.effect("is false for an unclosed fence — an opening fence with no close is not frontmatter", () =>
    Effect.gen(function* () {
      const document = yield* MarkdownDocument.parse("---\ntitle: Hello\n\n# Body\n");
      assert.isFalse(document.hasFrontmatterBlock);
    })
  );

  it.effect("is false for a fence below the head of the document", () =>
    Effect.gen(function* () {
      const document = yield* MarkdownDocument.parse("intro\n\n---\ntitle: Hello\n---\n");
      assert.isFalse(document.hasFrontmatterBlock);
    })
  );
});
