/**
 * The provenance footer at the end of a pull request's body.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Str from "effect/String";

const FOOTER = /(?:---\s+)?<!-- yeet-provenance:start -->[\s\S]*?<!-- yeet-provenance:end -->\s*/gu;

/**
 * The footer of a pull request that `beep pr open` opens.
 *
 * @internal
 * @category configuration
 * @since 0.0.0
 */
export const OPEN_FOOTER = `---

<!-- yeet-provenance:start -->
## Provenance

Opened with \`bun run beep pr open\`.
<!-- yeet-provenance:end -->`;

/**
 * Joins the parts of a body that hold text, with one empty line between them.
 *
 * @internal
 * @param blocks - The parts, in order. A part without text is left out.
 * @returns The joined text.
 * @category formatting
 * @since 0.0.0
 */
export const joinBlocks = (...blocks: ReadonlyArray<string>): string =>
  A.join(A.filter(A.map(blocks, Str.trimEnd), Str.isNonEmpty), "\n\n");

/**
 * Ends a text with the footer of the live body, in place of any footer of its own.
 *
 * @internal
 * @param live - The body that GitHub shows now.
 * @returns A function that takes the new text and answers with it and the footer.
 * @category formatting
 * @since 0.0.0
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
    );
