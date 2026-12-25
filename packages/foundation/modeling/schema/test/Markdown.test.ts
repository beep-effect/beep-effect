import { fcRuns } from "@beep/fc-runs";
import { decodeMarkdownTextAs, Markdown, MarkdownTextToHtml } from "@beep/schema/Markdown";
import { loadMarkdownGfmModule, loadMarkdownModule, makeParseMarkdownForSchema } from "@beep/schema/test/Markdown";
import { it } from "@beep/test-runner";
import { throwInTest } from "@beep/test-throw";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const decodeMarkdown2 = S.decodeEffect(Markdown);
const decodeUnknownMarkdown = S.decodeUnknownEffect(Markdown);
const decodeUnknownMarkdownEffect = S.decodeUnknownEffect(Markdown);
const encodeMarkdown = S.encodeEffect(Markdown);

const replaceGlobalBunMarkdownHtml = (html: unknown) =>
  Effect.sync(() => {
    const bunRuntime = Reflect.get(globalThis, "Bun");
    const markdown = P.isObject(bunRuntime) ? Reflect.get(bunRuntime, "markdown") : undefined;
    const original = P.isObject(markdown) ? Object.getOwnPropertyDescriptor(markdown, "html") : undefined;

    if (P.isObject(markdown)) {
      Reflect.set(markdown, "html", html);
    }

    return { markdown, original };
  });

const restoreGlobalBunMarkdownHtml = ({
  markdown,
  original,
}: {
  readonly markdown: unknown;
  readonly original: PropertyDescriptor | undefined;
}) =>
  Effect.sync(() => {
    if (P.isObject(markdown)) {
      if (original === undefined) {
        Reflect.deleteProperty(markdown, "html");
      } else {
        Object.defineProperty(markdown, "html", original);
      }
    }
  });

describe("Markdown", { concurrent: false }, () => {
  const markdownArbitrary = Arbitrary.schema(Markdown);

  it.effect(
    "brands Markdown text accepted by the active parser",
    Effect.fnUntraced(function* () {
      const decodedUnknownMarkdown = yield* decodeUnknownMarkdown("# Hello");
      expect(decodedUnknownMarkdown).toBe("# Hello");
      const decodedUnknownMarkdown1 = yield* decodeUnknownMarkdown("plain text");
      expect(decodedUnknownMarkdown1).toBe("plain text");
      const decodedUnknownMarkdown2 = yield* decodeUnknownMarkdown("");
      expect(decodedUnknownMarkdown2).toBe("");
    })
  );

  it.effect.prop(
    "derives accepted Markdown examples from the source schema",
    [markdownArbitrary],
    Effect.fnUntraced(function* ([document]) {
      const decodedUnknownMarkdownEffect = yield* decodeUnknownMarkdownEffect(document);
      expect(decodedUnknownMarkdownEffect).toBe(document);
      const encodedMarkdown = yield* encodeMarkdown(document);
      expect(encodedMarkdown).toBe(document);

      return true;
    }),
    { arbitrary: fcRuns(25) }
  );

  it("falls back to micromark with GFM extensions when Bun is unavailable", () => {
    const parseWithoutBun = makeParseMarkdownForSchema({}, loadMarkdownModule, {
      loadMarkdownGfm: loadMarkdownGfmModule,
    });
    const result = parseWithoutBun("| a | b |\n| - | - |\n| 1 | 2 |");

    pipe(result, Result.isSuccess, assertTrue);
    if (Result.isSuccess(result)) {
      expect(result.success).toContain("<table>");
    }
  });

  it.effect(
    "maps parser output failures into SchemaIssue.InvalidValue",
    Effect.fnUntraced(function* () {
      const result = yield* Effect.acquireUseRelease(
        replaceGlobalBunMarkdownHtml(() => 1),
        () => Effect.exit(decodeMarkdown2("# Hello")),
        restoreGlobalBunMarkdownHtml
      );

      pipe(result, Exit.isFailure, assertTrue);
      if (Exit.isFailure(result)) {
        const rendered = Cause.pretty(result.cause);

        expect(rendered).toContain("Invalid Markdown input (Expected HTML string output).");
      }
    })
  );

  it.effect(
    "fails Markdown-to-HTML decoding when the Bun renderer is unavailable",
    Effect.fnUntraced(function* () {
      const result = yield* Effect.acquireUseRelease(
        replaceGlobalBunMarkdownHtml(undefined),
        () => Effect.exit(S.decodeEffect(MarkdownTextToHtml())("# Hello")),
        restoreGlobalBunMarkdownHtml
      );

      pipe(result, Exit.isFailure, assertTrue);
      if (Exit.isFailure(result)) {
        const rendered = Cause.pretty(result.cause);

        expect(rendered).toContain("Bun.markdown.html is unavailable in the current runtime.");
      }
    })
  );

  it.effect(
    "maps renderer exceptions into markdown parse failures",
    Effect.fnUntraced(function* () {
      const errorResult = yield* Effect.acquireUseRelease(
        replaceGlobalBunMarkdownHtml(() => throwInTest(new Error("renderer failed"))),
        () => Effect.exit(S.decodeEffect(MarkdownTextToHtml())("# Hello")),
        restoreGlobalBunMarkdownHtml
      );
      const unknownResult = yield* Effect.acquireUseRelease(
        replaceGlobalBunMarkdownHtml(() => throwInTest("renderer failed")),
        () => Effect.exit(S.decodeEffect(MarkdownTextToHtml())("# Hello")),
        restoreGlobalBunMarkdownHtml
      );

      pipe(errorResult, Exit.isFailure, assertTrue);
      if (Exit.isFailure(errorResult)) {
        const rendered = Cause.pretty(errorResult.cause);

        expect(rendered).toContain("Invalid Markdown input (renderer failed).");
      }

      pipe(unknownResult, Exit.isFailure, assertTrue);
      if (Exit.isFailure(unknownResult)) {
        const rendered = Cause.pretty(unknownResult.cause);

        expect(rendered).toContain("Invalid Markdown input.");
      }
    })
  );

  it.effect(
    "renders Markdown text to HTML with raw HTML filtering by default",
    Effect.fnUntraced(function* () {
      const html = yield* decodeMarkdownTextAs(S.String)("<script>x</script>");

      expect(html).toBe("&lt;script>x&lt;/script>\n");
    })
  );

  it.effect(
    "forwards Bun Markdown options through the schema factory",
    Effect.fnUntraced(function* () {
      const html = yield* decodeMarkdownTextAs(S.String, { tagFilter: false })("<script>x</script>");

      expect(html).toBe("<script>x</script>\n");
    })
  );

  it.effect(
    "decodes rendered HTML into a target string schema",
    Effect.fnUntraced(function* () {
      const rendered = yield* decodeMarkdownTextAs(S.NonEmptyString)("# Hello");

      expect(rendered).toBe("<h1>Hello</h1>\n");
    })
  );

  it.effect(
    "fails to encode HTML output back into Markdown text",
    Effect.fnUntraced(function* () {
      const result = yield* Effect.exit(S.encodeEffect(MarkdownTextToHtml())("<h1>Hello</h1>\n"));

      pipe(result, Exit.isFailure, assertTrue);
      if (Exit.isFailure(result)) {
        const rendered = Cause.pretty(result.cause);

        expect(rendered).toContain("Encoding HTML output back into Markdown text is not supported");
      }
    })
  );
});
