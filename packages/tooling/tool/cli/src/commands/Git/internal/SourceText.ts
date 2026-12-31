/**
 * Positions in a source text, for the push guard's readers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as O from "effect/Option"
import * as Str from "effect/String"

/**
 * The character at a position, or the empty string past the end.
 *
 * - `at` — The position.
 * - Result — A function from the text to its character there.
 *
 * @category getters
 */
export const characterAt =
  (at: number) =>
  (source: string): string =>
    Str.slice(at, at + 1)(source)

/**
 * Where a token next occurs, counted from the start of the text.
 *
 * - `token` — The text to find.
 * - Result — A function from where to start looking, then the text, to the token's position.
 *
 * @category getters
 */
export const indexFrom =
  (token: string) =>
  (from: number) =>
  (source: string): O.Option<number> =>
    O.map(Str.indexOf(token)(Str.slice(from)(source)), (index) => from + index)

/**
 * Where the line that holds a position ends: its line break, or the text's end.
 *
 * - `from` — A position in the line.
 * - Result — A function from the text to the end of that line.
 *
 * @category getters
 */
export const lineEnd =
  (from: number) =>
  (source: string): number =>
    O.getOrElse(indexFrom("\n")(from)(source), () => Str.length(source))
