/**
 * The provenance footer at the end of a pull request's body.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { pipe } from "effect/Function"
import * as O from "effect/Option"
import * as Str from "effect/String"

const FOOTER = /(?:---\s+)?<!-- yeet-provenance:start -->[\s\S]*?<!-- yeet-provenance:end -->\s*/gu

/**
 * The footer of a pull request that `beep pr open` opens.
 *
 * @category configuration
 */
export const OPEN_FOOTER = `---

<!-- yeet-provenance:start -->
## Provenance

Opened with \`bun run beep pr open\`.
<!-- yeet-provenance:end -->`

/**
 * Joins the parts of a body that hold text, with one empty line between them.
 *
 * - `blocks` — The parts, in order. A part without text is left out.
 * - Result — The joined text.
 *
 * @category formatting
 */
export const joinBlocks = (...blocks: ReadonlyArray<string>): string =>
  A.join(A.filter(A.map(blocks, Str.trimEnd), Str.isNonEmpty), "\n\n")

/**
 * Ends a text with the footer of the live body, in place of any footer of its own.
 *
 * - `live` — The body that GitHub shows now.
 * - Result — A function that takes the new text and answers with it and the footer.
 *
 * @category formatting
 */
export const withFooterOf =
  (live: string) =>
  (text: string): string =>
    joinBlocks(
      Str.replace(text, FOOTER, ""),
      pipe(
        Str.match(live, FOOTER),
        O.map((match) => match[0]),
        O.getOrElse(() => "")
      )
    )
