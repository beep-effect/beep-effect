// Ported from minimatch@11.0.8 (https://github.com/isaacs/minimatch)
// Copyright: Isaac Z. Schlueter and Contributors
// License: BlueOak-1.0.0 (https://blueoakcouncil.org/license/1.0.0)
// Port notes: the options type comes from the extracted types leaf, and the
// nested mode ternaries are a per-mode table (backslash or bracket) holding
// the magic-character regexes, replacement and leading #/! escapes; output is
// identical to upstream.

import { dual } from "effect/Function";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import type { EngineOptions } from "./types.ts";

const backslashMode = {
  withBraces: /[?*()[\]\\{}]/g,
  withoutBraces: /[?*()[\]\\]/g,
  replacement: "\\$&",
  comment: "\\#",
  negation: "\\!",
};

const bracketMode = {
  withBraces: /[?*()[\]{}]/g,
  withoutBraces: /[?*()[\]]/g,
  replacement: "[$&]",
  comment: "[#]",
  negation: "@(!)",
};

/**
 * Escape all magic characters in a glob pattern.
 *
 * **Details**
 *
 * If the `windowsPathsNoEscape` option is used, then characters are escaped
 * by wrapping in `[]`, because a magic character wrapped in a character class
 * can only be satisfied by that exact character. In this mode, `\` is _not_
 * escaped, because it is not interpreted as a magic character, but instead as
 * a path separator.
 *
 * If the `magicalBraces` option is used, then braces (`{` and `}`) will be
 * escaped.
 *
 * A leading `#` or `!` is escaped as well, so that the result is never a
 * comment or a negated pattern. In `windowsPathsNoEscape` mode, a leading `!`
 * is written as `@(!)`, because `[!` starts a negated class.
 *
 * **Example** (Escape wildcard characters in both path modes)
 *
 * ```ts
 * import { escape } from "@beep/glob/internal/escape"
 *
 * console.log(escape("*.ts")) // \*.ts
 * console.log(escape("*.ts", { windowsPathsNoEscape: true })) // [*].ts
 * console.log(escape("{a,b}", { magicalBraces: true, windowsPathsNoEscape: true })) // [{]a,b[}]
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
const escapeWithoutShadowingGlobalEscape: {
  (options?: Pick<EngineOptions, "windowsPathsNoEscape" | "magicalBraces">): (s: string) => string;
  (s: string, options?: Pick<EngineOptions, "windowsPathsNoEscape" | "magicalBraces">): string;
} = dual(
  (args) => P.isString(args[0]),
  (
    s: string,
    {
      windowsPathsNoEscape = false,
      magicalBraces = false,
    }: Pick<EngineOptions, "windowsPathsNoEscape" | "magicalBraces"> = {}
  ): string => {
    const mode = windowsPathsNoEscape ? bracketMode : backslashMode;
    const escaped = Str.replace(magicalBraces ? mode.withBraces : mode.withoutBraces, mode.replacement)(s);
    const leading = Str.startsWith("#")(escaped) ? mode.comment : Str.startsWith("!")(escaped) ? mode.negation : "";
    return leading === "" ? escaped : `${leading}${Str.slice(1)(escaped)}`;
  }
);

export { escapeWithoutShadowingGlobalEscape as escape };
