/**
 * Reads the TypeScript example fences of a Markdown text.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { MarkdownDocument } from "@beep/markdown/MarkdownDocument";
import { MarkdownFence } from "@beep/markdown/MarkdownFence";
import { LiteralKit } from "@beep/schema";
import { A, Str } from "@beep/utils";
import { pipe } from "effect/Function";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import type { CodeFence } from "@beep/markdown/MarkdownFence";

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

const isTypeCheckedFence = (fence: CodeFence): boolean => {
  const infoString = Str.toLowerCase(fence.infoString);
  const isTypeScript = A.some(["ts", "typescript"], (prefix) => Str.startsWith(prefix)(infoString));
  return isTypeScript && !Str.includes(SKIP_TYPE_CHECKING)(infoString);
};

const toExampleFence = (fence: CodeFence): ExampleFence =>
  ExampleFence.make({
    code: Str.trim(fence.body),
    extension: extensionOf(fence.infoString),
    infoString: fence.infoString,
    fenceStart: fence.fenceStart,
    fenceEnd: fence.fenceEnd,
    infoStart: fence.infoStart,
    infoEnd: fence.infoEnd,
    codeStart: fence.bodyStart,
    codeEnd: fence.bodyEnd,
    inPlace: !fence.unterminated && Str.replace(/\r\n?/gu, "\n")(fence.body) === fence.value,
  });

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
export const exampleFences = (content: string): Result.Result<ReadonlyArray<ExampleFence>, string> => {
  if (!fenceRunPattern.test(content)) return Result.succeed(A.empty());
  return pipe(
    MarkdownDocument.parseResult(content),
    Result.mapError((error) => error.message),
    Result.map(MarkdownFence.fences),
    Result.filterOrFail(
      (fences) => !A.some(fences, (fence) => fence.unterminated),
      () => "Code block does not have a matching closing fence"
    ),
    Result.map((fences) => A.map(A.filter(fences, isTypeCheckedFence), toExampleFence))
  );
};
