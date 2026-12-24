/**
 * Positions in a source text, for the push guard's readers.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as O from "effect/Option";
import * as Str from "effect/String";

/**
 * The character at a position, or the empty string past the end.
 *
 * @internal
 * @param at - The position.
 * @returns A function from the text to its character there.
 * @category getters
 * @since 0.0.0
 */
export const characterAt =
  (at: number) =>
  (source: string): string =>
    Str.slice(at, at + 1)(source);

/**
 * Where a token next occurs, counted from the start of the text.
 *
 * @internal
 * @param token - The text to find.
 * @returns A function from where to start looking, then the text, to the token's position.
 * @category getters
 * @since 0.0.0
 */
export const indexFrom =
  (token: string) =>
  (from: number) =>
  (source: string): O.Option<number> =>
    O.map(Str.indexOf(token)(Str.slice(from)(source)), (index) => from + index);

/**
 * Where the line that holds a position ends: its line break, or the text's end.
 *
 * @internal
 * @param from - A position in the line.
 * @returns A function from the text to the end of that line.
 * @category getters
 * @since 0.0.0
 */
export const lineEnd =
  (from: number) =>
  (source: string): number =>
    O.getOrElse(indexFrom("\n")(from)(source), () => Str.length(source));
