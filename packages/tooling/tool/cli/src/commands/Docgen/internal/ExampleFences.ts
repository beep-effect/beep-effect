/**
 * Reads the TypeScript example fences of a Markdown text.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { A, Str } from "@beep/utils";
import { pipe } from "effect/Function";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { flattenNodes, markdownBlocks } from "../../../internal/markdown/MarkdownNodes.ts";
import type { MarkdownNode } from "../../../internal/markdown/MarkdownNodes.ts";

const $I = $RepoCliId.create("commands/Docgen/internal/ExampleFences");

const ExampleFenceExtension = LiteralKit([".ts", ".tsx"]).pipe(
  $I.annoteSchema("ExampleFenceExtension", {
    description: "File extension of the module written for an example block.",
  })
);

/**
 * TypeScript example fence with its raw metadata, half-open source offsets and whether its written
 * body can be spliced in place.
 *
 * **Details**
 *
 * `inPlace` is `true` when the written body is the code CommonMark reads (a closed, unindented fence
 * outside any blockquote or list item, CRLF read as LF), so new code can be spliced over
 * `codeStart`..`codeEnd`. A fence inside a container keeps a prefix or indentation on every line
 * that a splice would drop.
 *
 * **Example** (Inspect the info string of a fence)
 *
 * ```ts
 * import { ExampleFence } from "@beep/repo-cli/test/Docgen"
 *
 * const fence = ExampleFence.make({
 *   code: "const value = 1",
 *   extension: ".ts",
 *   infoString: "ts name=sample",
 *   fenceStart: 0,
 *   fenceEnd: 37,
 *   infoStart: 3,
 *   infoEnd: 17,
 *   codeStart: 18,
 *   codeEnd: 34,
 *   inPlace: true
 * })
 * console.log(fence.infoString) // "ts name=sample"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ExampleFence extends S.Opaque<ExampleFence, { readonly brand: unique symbol }>()(
  S.Struct({
    code: S.String,
    extension: ExampleFenceExtension,
    infoString: S.String,
    fenceStart: S.Natural,
    fenceEnd: S.Natural,
    infoStart: S.Natural,
    infoEnd: S.Natural,
    codeStart: S.Natural,
    codeEnd: S.Natural,
    inPlace: S.Boolean,
  }).pipe(
    $I.annoteSchema("ExampleFence", {
      description:
        "TypeScript example fence with its raw metadata, half-open source offsets and whether its written body can be spliced in place.",
    })
  )
) {}

const SKIP_TYPE_CHECKING = "skip-type-checking";
const fenceRunPattern = /`{3}|~{3}/u;

const extensionOf = (infoString: string): ExampleFence["extension"] => {
  const normalized = pipe(infoString, Str.toLowerCase, Str.trim);
  return Str.startsWith("tsx")(normalized) || Str.startsWith("typescript jsx")(normalized) ? ".tsx" : ".ts";
};

const openingFence = /^(`{3,}|~{3,})([^\r\n]*)(\r\n?|\n|$)/u;
const closingFence = /(?:\r\n?|\n)([\t >]*(`{3,}|~{3,})[\t ]*)$/u;
const unmatched = "Code block does not have a matching closing fence";

const isChecked = (infoString: string): boolean => {
  const info = Str.toLowerCase(infoString);
  return /^(?:ts|typescript)/u.test(info) && !Str.includes(SKIP_TYPE_CHECKING)(info);
};

const readFence = (content: string, node: MarkdownNode): Result.Result<ReadonlyArray<ExampleFence>, string> => {
  const fenceStart = node.position?.start.offset;
  const fenceEnd = node.position?.end.offset;
  if (node.type !== "code" || fenceStart === undefined || fenceEnd === undefined) return Result.succeed([]);
  const source = Str.slice(fenceStart, fenceEnd)(content);
  const opening = openingFence.exec(source);
  if (opening === null) return Result.succeed([]);
  const marker = A.getUnsafe(opening, 1);
  const infoString = A.getUnsafe(opening, 2);
  const newline = A.getUnsafe(opening, 3);
  const codeStart = fenceStart + opening[0].length;
  const closing = closingFence.exec(source);
  if (closing === null || !Str.startsWith(marker)(A.getUnsafe(closing, 2))) return Result.fail(unmatched);
  const codeEnd = fenceEnd - A.getUnsafe(closing, 1).length;
  if (!isChecked(infoString)) return Result.succeed([]);
  const body = Str.slice(codeStart, codeEnd)(content);
  const inPlace =
    Str.replace(/\r\n?/gu, "\n")(body) === Str.replace(/\r\n?/gu, "\n")(node.value) + (body.length > 0 ? "\n" : "");
  return Result.succeed([
    ExampleFence.make({
      code: Str.trim(node.value),
      extension: extensionOf(infoString),
      infoString,
      fenceStart,
      fenceEnd,
      infoStart: fenceStart + marker.length,
      infoEnd: codeStart - newline.length,
      codeStart,
      codeEnd,
      inPlace,
    }),
  ]);
};

/**
 * Reads the TypeScript fences of a Markdown text that must type-check.
 *
 * **Details**
 *
 * A fence marked `skip-type-checking` is left out. The result fails with one line of text when the
 * Markdown cannot be parsed or a fence is never closed.
 *
 * **Example** (Count the examples of a text)
 *
 * ```ts
 * import { exampleFences } from "@beep/repo-cli/test/Docgen"
 * import * as Result from "effect/Result"
 *
 * const text = ["~~" + "~ts", "const value = 1", "~~" + "~"].join("\n")
 * console.log(Result.getOrThrow(exampleFences(text)).length) // 1
 * ```
 *
 * @param content - Markdown source text.
 * @returns The type-checked fences in document order, or the parse error as text.
 * @category parsing
 * @since 0.0.0
 */
// decision: markdown-example-fences
export const exampleFences = (content: string): Result.Result<ReadonlyArray<ExampleFence>, string> => {
  if (!fenceRunPattern.test(content)) return Result.succeed(A.empty());
  return Result.map(
    Result.all(A.map(flattenNodes(markdownBlocks(content)), (node) => readFence(content, node))),
    A.flatten
  );
};
