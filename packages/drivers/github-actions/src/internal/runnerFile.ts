import * as A from "effect/Array"
import * as Str from "effect/String"

const BASE_DELIMITER = "EFFECTED_EOF"

const DELIMITER_RUN = /EFFECTED_EOF_*/g

/**
 * A delimiter guaranteed absent from `value`.
 *
 * **Details**
 *
 * A matching line in the value would end the block early and let later lines
 * become runner commands. Each match consumes the entire underscore run after
 * the base. Appending one more underscore than the longest run gives a stable
 * delimiter without requiring a random source.
 *
 * **Example** (Avoid an existing delimiter run)
 *
 * ```ts
 * import { delimiterFor } from "@beep/github-actions/internal/runnerFile";
 *
 * console.log(delimiterFor("EFFECTED_EOF__")) // EFFECTED_EOF___
 * ```
 *
 * @category formatting
 */
export const delimiterFor = (value: string): string => {
  const longestRun = A.reduce(A.fromIterable(Str.matchAll(DELIMITER_RUN)(value)), -1, (longest, match) =>
    Math.max(longest, match[0].length - BASE_DELIMITER.length)
  )
  return longestRun < 0 ? BASE_DELIMITER : `${BASE_DELIMITER}${Str.repeat(longestRun + 1)("_")}`
}

/**
 * Whether `name` can head a block without breaking the structure it lives
 * in: non-empty, free of the line breaks that would end it early, and free
 * of the separators the runner's file-command parser would re-split the
 * line on.
 *
 * **Details**
 *
 * The runner (`FileCommandManager`) locates the first `=` and the first
 * `<<` on each line and whichever comes first decides the shape: a
 * `key=value` property assignment, or a `name<<delimiter` heredoc block.
 * Because a block line is always `name<<DELIMITER`, an `=` anywhere in the
 * name precedes the marker and the line parses as a property assignment cut
 * at that `=`, leaving every line of the block to be read as stray entries;
 * a `<<` inside the name splits there instead and yields a delimiter the
 * terminating line can never match. Either way the entries after the
 * malformed block are corrupted, so both separators are refused. A name
 * ending in a single `<` corrupts the block the same way: the composed
 * header `name<<<DELIMITER` matches the runner's first `<<` one character
 * early, so the delimiter it waits for is `<DELIMITER` and the terminating
 * line never matches — the whole file is lost. An interior `<` is safe
 * (`a<b` still composes a header that splits exactly at the marker), so
 * only the trailing position is refused.
 *
 * **Example** (Reject runner-file separators)
 *
 * ```ts
 * import { isUsableName } from "@beep/github-actions/internal/runnerFile";
 *
 * console.log(isUsableName("a<b")) // true
 * console.log(isUsableName("a=")) // false
 * console.log(isUsableName("a<")) // false
 * ```
 *
 * @category predicates
 */
export const isUsableName = (name: string): boolean => name !== "" && /[\r\n=]|<<|<$/.test(name) === false

/**
 * One heredoc block, ready to append. The caller has checked the name with
 * {@link isUsableName}.
 *
 * **Details**
 *
 * Use CRLF framing for Windows runners and LF elsewhere. The framing newline
 * stays separate from a terminal CR in the payload, which the Windows runner
 * would otherwise consume as part of CRLF. Payload bytes are unchanged.
 *
 * **Example** (Frame a validated output name)
 *
 * ```ts
 * import { heredocBlock, isUsableName } from "@beep/github-actions/internal/runnerFile";
 *
 * const name = "answer";
 * if (isUsableName(name)) {
 *   const block = heredocBlock({ name, value: "42" });
 *   console.log(JSON.stringify(block)) // "answer<<EFFECTED_EOF\n42\nEFFECTED_EOF\n"
 * }
 * ```
 *
 * @category formatting
 */
export const heredocBlock = ({
  name,
  value,
  lineEnding = "\n"
}: {
  readonly name: string
  readonly value: string
  readonly lineEnding?: "\n" | "\r\n"
}): string => {
  const delimiter = delimiterFor(value)
  return `${name}<<${delimiter}${lineEnding}${value}${lineEnding}${delimiter}${lineEnding}`
}
