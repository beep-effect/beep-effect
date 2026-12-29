import { extractFencedCodeBlockDetails } from "@beep/repo-docgen/Core";
import { rawJSDocSpans } from "@beep/repo-utils/JSDoc/JSDocSections";
import { A, O, Str, thunk0 } from "@beep/utils";
import { dual, flow } from "effect/Function";
import * as Result from "effect/Result";
import { DoctestAnalysisError } from "../Doctest.errors.ts";
import type { FencedCodeBlockDetail } from "@beep/repo-docgen/Core";
import type { RawJSDocSpan } from "@beep/repo-utils/JSDoc/JSDocSections";

const lineAtOffset = (source: string, offset: number): number =>
  Str.split(/\r?\n/)(Str.slice(0, offset)(source)).length;

const unwrapJSDocStars: (comment: string) => string = Str.replace(/^[ \t]*\*(?!\/) ?/gm, "");

const warningHeadline: (warning: string) => string = flow(Str.split("\n"), A.headNonEmpty, Str.replace(/:$/, ""));

const unreadableJSDoc = (file: string, line: number, warning: string): DoctestAnalysisError =>
  DoctestAnalysisError.make({
    message: `JSDoc Markdown could not be read, so its fences were not checked: ${warningHeadline(warning)}.`,
    file,
    line,
  });

type JsDocFence = {
  readonly detail: FencedCodeBlockDetail;
  readonly codeStartLine: number;
  readonly startLine: number;
  readonly endLine: number;
};

type JsDocFences = {
  readonly span: RawJSDocSpan;
  readonly fences: ReadonlyArray<JsDocFence>;
};

const spanFences = (
  file: string,
  source: string,
  span: RawJSDocSpan
): Result.Result<JsDocFences, DoctestAnalysisError> => {
  const unwrapped = unwrapJSDocStars(span.text);
  const [details, warnings] = extractFencedCodeBlockDetails(unwrapped);
  const firstLine = lineAtOffset(source, span.start);
  const lineAt = (offset: number): number => firstLine + lineAtOffset(unwrapped, offset) - 1;
  return A.match(warnings, {
    onEmpty: () =>
      Result.succeed({
        span,
        fences: A.map(details, (detail) => {
          const rawCode = Str.slice(detail.codeStart, detail.codeEnd)(unwrapped);
          const trimmedCodeOffset = O.getOrElse(Str.indexOf(detail.code)(rawCode), thunk0);
          return {
            detail,
            codeStartLine: lineAt(detail.codeStart + trimmedCodeOffset),
            startLine: lineAt(detail.fenceStart),
            endLine: lineAt(detail.fenceEnd),
          };
        }),
      }),
    onNonEmpty: ([warning]) => Result.fail(unreadableJSDoc(file, firstLine, warning)),
  });
};

/**
 * Reads the TypeScript fences of every JSDoc comment of a source file, with their source lines.
 *
 * **Details**
 *
 * Fails with a {@link DoctestAnalysisError} when a comment's Markdown cannot be read, because its
 * fences would otherwise be left out without a word.
 *
 * @internal
 * @category parsing
 * @since 0.0.0
 */
export const jsDocFences: {
  (source: string): (file: string) => Result.Result<ReadonlyArray<JsDocFences>, DoctestAnalysisError>;
  (file: string, source: string): Result.Result<ReadonlyArray<JsDocFences>, DoctestAnalysisError>;
} = dual(2, (file: string, source: string) =>
  Result.all(A.map(rawJSDocSpans(source), (span) => spanFences(file, source, span)))
);
