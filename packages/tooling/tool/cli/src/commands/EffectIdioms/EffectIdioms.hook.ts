/**
 * The effect idiom scanner of the idiom hook: name-tell hints of a declaration
 * that hand-rolls what an installed Effect module ships.
 *
 * **Details**
 *
 * The scanner reads the paths `isIdiomHintPath` accepts and remembers each
 * hint by `("effect-idiom", name, tell)` within the session and file, so a
 * declined hint is not repeated on the next edit.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { isIdiomHintPath } from "../IdiomHook/IdiomSource.ts";
import { effectIdiomHintsOfParse } from "./EffectIdiomHints.ts";
import { renderEffectIdiomHintMessage } from "./EffectIdioms.render.ts";
import type { IdiomScanner } from "../IdiomHook/IdiomHook.ts";
import type { EffectIdiomHint } from "./EffectIdiomHints.model.ts";

/**
 * **Example** (Key a hint)
 *
 * ```ts import.meta.vitest name="Key an effect idiom hint"
 * import { EffectIdiomHint, effectIdiomScanner } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const hint = EffectIdiomHint.make({
 *   line: 4,
 *   name: "escapeRegExp",
 *   tell: "escape-regexp",
 *   module: "effect/RegExp",
 *   exports: ["escape"],
 * })
 * effectIdiomScanner.keyParts(hint) // => ["effect-idiom", "escapeRegExp", "escape-regexp"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const effectIdiomScanner: IdiomScanner<EffectIdiomHint> = {
  id: "effect-idiom",
  accepts: isIdiomHintPath,
  hints: effectIdiomHintsOfParse,
  keyParts: (hint) => ["effect-idiom", hint.name, hint.tell],
  render: renderEffectIdiomHintMessage,
};
