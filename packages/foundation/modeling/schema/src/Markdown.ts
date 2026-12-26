/**
 * Branded schema for Markdown text that the active parser accepts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as SchemaIssue from "effect/SchemaIssue";
import {
  getGlobalMarkdownRuntime,
  loadMarkdownGfmModule,
  loadMarkdownModule,
  makeParseMarkdownForSchema,
} from "./internal/markdown.ts";
import { $SchemaId } from "./internal/SchemaId.ts";
import type { MarkdownParseResult } from "./internal/markdown.ts";

const $I = $SchemaId.create("Markdown");

const MarkdownBrand = S.String.pipe(S.brand("Markdown"));

const invalidMarkdownInput = (message: string): SchemaIssue.InvalidValue => new SchemaIssue.InvalidValue({ message });

const parseMarkdownText = (content: string): MarkdownParseResult =>
  makeParseMarkdownForSchema(getGlobalMarkdownRuntime(), loadMarkdownModule, {
    loadMarkdownGfm: loadMarkdownGfmModule,
  })(content);

const decodeMarkdownParseResult = (
  content: string
): ((result: MarkdownParseResult) => Effect.Effect<string, SchemaIssue.InvalidValue>) =>
  Result.match({
    onSuccess: () => Effect.succeed(content),
    onFailure: (message) => Effect.fail(invalidMarkdownInput(message)),
  });

const decodeMarkdownText = Effect.fn("Markdown.decodeMarkdownText")(function* (content: string) {
  yield* decodeMarkdownParseResult(content)(parseMarkdownText(content));

  return content;
});

/**
 * Branded schema for Markdown document strings accepted by the active parser.
 *
 * **Details**
 *
 * Validation uses `Bun.markdown.html` when Bun is available. In runtimes without
 * Bun, it falls back to the platform-agnostic `micromark` parser with GFM
 * extensions. Markdown is intentionally permissive, so plain text and empty
 * strings are valid when the active parser accepts them.
 *
 * **Example** (Decode Markdown document)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { Markdown } from "@beep/schema/Markdown"
 *
 * const document = S.decodeUnknownSync(Markdown)("# Hello")
 * console.log(document)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const Markdown = S.String.pipe(
  S.decodeTo(MarkdownBrand, {
    decode: SchemaGetter.transformEffect(decodeMarkdownText),
    encode: SchemaGetter.transform((content: string): string => content),
  }),
  $I.annoteSchema("Markdown", {
    description:
      "A Markdown document string accepted by Bun Markdown or the platform-agnostic micromark GFM fallback parser.",
  })
);

/**
 * Branded Markdown document string type extracted from {@link Markdown}.
 *
 * **Example** (Annotate Markdown document)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { Markdown } from "@beep/schema/Markdown"
 *
 * const document: Markdown = S.decodeUnknownSync(Markdown)("# Hello")
 * console.log(document)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type Markdown = typeof Markdown.Type;
