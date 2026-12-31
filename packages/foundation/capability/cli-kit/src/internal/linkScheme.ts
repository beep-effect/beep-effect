import * as A from "effect/Array"
import { pipe } from "effect/Function"
import * as HashSet from "effect/HashSet"
import * as Str from "effect/String"

import { sanitize } from "../Fmt.ts"

const ALLOWED = HashSet.make("http", "https", "mailto", "file", "vscode", "vscode-insiders")

/**
 * Whether a link may point at this URL: its scheme is one of `http`, `https`, `mailto`, `file`, `vscode` and
 * `vscode-insiders`, or it has none (a relative URL or a fragment).
 *
 * **Details**
 *
 * The scheme is read from a normalised copy, with control characters and whitespace removed and the case folded,
 * because a browser ignores them inside a scheme (`java<tab>script:`). One list serves every renderer that writes a
 * link, so `javascript:`, `data:` and the like are refused the same way in markdown and in a terminal's OSC 8.
 *
 * **Example** (Accept HTTPS and refuse executable schemes)
 *
 * ```ts import.meta.vitest name="Accept HTTPS and refuse executable schemes"
 * import { isAllowedLinkUrl } from "./linkScheme.ts"
 *
 * isAllowedLinkUrl("https://example.com") // => true
 * isAllowedLinkUrl("javascript:alert(1)") // => false
 * ```
 *
 * @category predicates
 */
export const isAllowedLinkUrl = (url: string): boolean => {
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(pipe(sanitize(url), Str.replace(/\s/g, ""), Str.toLowerCase))
  return scheme === null || HashSet.has(ALLOWED, A.getUnsafe(scheme, 1))
}
