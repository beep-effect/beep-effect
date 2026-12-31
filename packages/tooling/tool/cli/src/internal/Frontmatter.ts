/**
 * Extracts the YAML header from a Markdown document.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { pipe } from "effect/Function"
import * as O from "effect/Option"
import * as Str from "effect/String"

/**
 * Cut a leading YAML block, keeping the newline before its closing fence.
 *
 * **Example** (Read a title)
 *
 * ```ts
 * import { cutFrontmatter } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(cutFrontmatter("---\ntitle: Demo\n---"))
 * ```
 *
 * @category parsing
 */
export const cutFrontmatter = (text: string): O.Option<string> =>
  pipe(
    text,
    Str.match(/^---[ \t]*\r?\n((?:[^\n]*\n)*?)---[ \t]*(?:\r?\n|$)/u),
    O.flatMapNullishOr((match) => match[1])
  )
