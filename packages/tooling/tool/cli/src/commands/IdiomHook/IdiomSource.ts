/**
 * What every idiom scanner asks of the edited file before it hints: whether
 * the path is hinted at all, the 1-based line of an offset, and which spans an
 * `Edit` wrote.
 *
 * **Details**
 *
 * A `Write` hints the whole file. An `Edit` hints only nodes that lie wholly
 * inside a written fragment that occurs exactly once in the edited file; a
 * fragment that occurs twice or not at all scopes nothing, because the hook
 * cannot tell which occurrence the edit wrote.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import { constTrue, dual, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { IdiomScanSource } from "./IdiomHook.model.ts";

const $I = $RepoCliId.create("commands/IdiomHook/IdiomSource");

const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/g;

const SOURCE_EXTENSION = /\.(?:ts|tsx|mts|cts)$/;

const EXCLUDED_PATH =
  /(?:^|\/)(?:test|tests|__tests__|_generated)\/|\.(?:test|spec)\.[cm]?tsx?$|\.gen\.[cm]?tsx?$|\.d\.[cm]?ts$/;

/**
 * **Example** (Describe a written span)
 *
 * ```ts import.meta.vitest name="Describe a written span"
 * import { IdiomTextSpan } from "@beep/repo-cli/commands/IdiomHook"
 *
 * const span = IdiomTextSpan.make({ start: 4, end: 20 })
 * span.end - span.start // => 16
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomTextSpan extends S.Opaque<IdiomTextSpan, { readonly brand: unique symbol }>()(
  S.Struct({
    start: S.Int,
    end: S.Int,
  }).pipe(
    $I.annoteSchema("IdiomTextSpan", {
      description: "A half-open [start, end) character range of the edited file that one Edit fragment wrote.",
    })
  )
) {}

/**
 * Whether an idiom scanner reads the file at this path: TypeScript source
 * that is not a test, a declaration file or generated output.
 *
 * **Example** (Accept source and refuse tests)
 *
 * ```ts import.meta.vitest name="Accept source and refuse tests"
 * import { isIdiomHintPath } from "@beep/repo-cli/commands/IdiomHook"
 *
 * isIdiomHintPath("packages/demo/src/Fleet.ts") // => true
 * isIdiomHintPath("packages/demo/test/Fleet.test.ts") // => false
 * isIdiomHintPath("packages/demo/src/Fleet.gen.ts") // => false
 * ```
 *
 * @param file - The edited file's path.
 * @returns `true` for hinted TypeScript source.
 * @category predicates
 * @since 0.0.0
 */
export const isIdiomHintPath = (file: string): boolean => SOURCE_EXTENSION.test(file) && !EXCLUDED_PATH.test(file);

/**
 * The offset of the first character of every line of a text, in order,
 * breaking lines where TypeScript does: at CRLF, CR, LF, U+2028 and U+2029.
 *
 * **Example** (Find line starts)
 *
 * ```ts import.meta.vitest name="Find line starts"
 * import { idiomLineStarts } from "@beep/repo-cli/commands/IdiomHook"
 *
 * idiomLineStarts("ab\ncd\n") // => [0, 3, 6]
 * idiomLineStarts("ab\r\ncd\rx") // => [0, 4, 7]
 * ```
 *
 * @param text - The file's full text.
 * @returns One offset per line.
 * @category parsing
 * @since 0.0.0
 */
export const idiomLineStarts = (text: string): ReadonlyArray<number> => [
  0,
  ...A.map(A.fromIterable(Str.matchAll(LINE_BREAK)(text)), (match) => (match.index ?? 0) + Str.length(match[0])),
];

/**
 * The 1-based line holding a character offset, given the
 * {@link idiomLineStarts} of its text.
 *
 * **Example** (Find the line of an offset)
 *
 * ```ts import.meta.vitest name="Find the line of an offset"
 * import { idiomLineAt, idiomLineStarts } from "@beep/repo-cli/commands/IdiomHook"
 *
 * idiomLineAt(idiomLineStarts("ab\ncd\n"), 4) // => 2
 * ```
 *
 * @param starts - The line starts of the text.
 * @param offset - A character offset into the text.
 * @returns The 1-based line number.
 * @category parsing
 * @since 0.0.0
 */
export const idiomLineAt: {
  (offset: number): (starts: ReadonlyArray<number>) => number;
  (starts: ReadonlyArray<number>, offset: number): number;
} = dual(2, (starts: ReadonlyArray<number>, offset: number): number =>
  A.length(A.takeWhile(starts, (start) => start <= offset))
);

const uniqueSpanOf =
  (text: string) =>
  (fragment: string): ReadonlyArray<IdiomTextSpan> =>
    pipe(
      O.all([Str.indexOf(fragment)(text), Str.lastIndexOf(fragment)(text)]),
      O.filter(([first, last]) => first === last),
      O.map(([start]) => IdiomTextSpan.make({ start, end: start + Str.length(fragment) })),
      A.fromOption
    );

/**
 * The predicate {@link idiomWrote} applies, built once per edited file: it
 * locates each written fragment a single time, so a scanner testing many
 * nodes does not search the file again for each one.
 *
 * **Example** (Test many nodes against one Edit)
 *
 * ```ts import.meta.vitest name="Test many nodes against one Edit"
 * import { IdiomScanSource, idiomWrittenCover } from "@beep/repo-cli/commands/IdiomHook"
 * import * as O from "effect/Option"
 *
 * const wrote = idiomWrittenCover(
 *   IdiomScanSource.make({ file: "a.ts", text: "const a = 1\nconst b = 2\n", written: O.some(["const b = 2"]) })
 * )
 * wrote({ start: 12, end: 23 }) // => true
 * wrote({ start: 0, end: 11 }) // => false
 * ```
 *
 * @param source - The edited file and its written fragments.
 * @returns Whether a node's `[start, end)` range may be hinted.
 * @category predicates
 * @since 0.0.0
 */
export const idiomWrittenCover = (
  source: Pick<IdiomScanSource, "text" | "written">
): ((node: { readonly start: number; readonly end: number }) => boolean) =>
  O.match(source.written, {
    onNone: () => constTrue,
    onSome: (fragments) => {
      const spans = A.flatMap(fragments, uniqueSpanOf(source.text));
      return (node) => A.some(spans, (span) => span.start <= node.start && node.end <= span.end);
    },
  });

/**
 * Whether a scanner may hint a node of the edited file: always for a `Write`,
 * and for an `Edit` only when the node's `[start, end)` range lies inside a
 * written fragment that occurs exactly once in the file.
 *
 * **Example** (Scope an Edit to its fragment)
 *
 * ```ts import.meta.vitest name="Scope an Edit to its fragment"
 * import { IdiomScanSource, idiomWrote } from "@beep/repo-cli/commands/IdiomHook"
 * import * as O from "effect/Option"
 *
 * const source = IdiomScanSource.make({ file: "a.ts", text: "const a = 1\nconst b = 2\n", written: O.some(["const b = 2"]) })
 * idiomWrote(source, { start: 12, end: 23 }) // => true
 * idiomWrote(source, { start: 0, end: 11 }) // => false
 * ```
 *
 * @param source - The edited file and its written fragments.
 * @param node - The `[start, end)` range of the node to hint.
 * @returns `true` when the node may be hinted.
 * @category predicates
 * @since 0.0.0
 */
export const idiomWrote: {
  (node: {
    readonly start: number;
    readonly end: number;
  }): (source: Pick<IdiomScanSource, "text" | "written">) => boolean;
  (source: Pick<IdiomScanSource, "text" | "written">, node: { readonly start: number; readonly end: number }): boolean;
} = dual(
  2,
  (
    source: Pick<IdiomScanSource, "text" | "written">,
    node: { readonly start: number; readonly end: number }
  ): boolean => idiomWrittenCover(source)(node)
);
