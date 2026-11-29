/**
 * The combined idiom hint `PostToolUse` hook: the schema idiom and effect
 * idiom scanners run over one parse of the edited file, and shown hints are
 * remembered in the file {@link IDIOM_HINTS_STATE_ENV} names.
 *
 * **Details**
 *
 * `.claude/hooks/idiom-hints.sh` runs this program through
 * `IdiomHints.hook.entry.ts`. Each scanner with a new hint contributes one
 * message, schema idioms first.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect";
import { effectIdiomScanner } from "../EffectIdioms/EffectIdioms.hook.ts";
import { idiomHookMain, idiomHookOutput } from "../IdiomHook/IdiomHook.ts";
import { schemaIdiomScanner } from "../SchemaIdioms/SchemaIdioms.hook.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as FileSystem from "effect/FileSystem";
import type * as O from "effect/Option";
import type * as Stdio from "effect/Stdio";
import type { IdiomScanner } from "../IdiomHook/IdiomHook.ts";

/**
 * Environment variable naming the file that remembers which hints a session
 * has already seen; `.claude/hooks/idiom-hints.sh` sets it.
 *
 * **Example** (Read the variable name)
 *
 * ```ts import.meta.vitest name="Read the idiom hints state variable"
 * import { IDIOM_HINTS_STATE_ENV } from "@beep/repo-cli/commands/IdiomHints"
 *
 * IDIOM_HINTS_STATE_ENV // => "BEEP_IDIOM_HINTS_STATE"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const IDIOM_HINTS_STATE_ENV = "BEEP_IDIOM_HINTS_STATE";

/**
 * The scanners the combined hook runs, in message order.
 *
 * **Example** (List the scanner ids)
 *
 * ```ts import.meta.vitest name="List the idiom hint scanners"
 * import { IDIOM_HINT_SCANNERS } from "@beep/repo-cli/commands/IdiomHints"
 * import * as A from "effect/Array"
 *
 * A.map(IDIOM_HINT_SCANNERS, (scanner) => scanner.id) // => ["schema-idiom", "effect-idiom"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const IDIOM_HINT_SCANNERS: ReadonlyArray<IdiomScanner> = [schemaIdiomScanner, effectIdiomScanner];

/**
 * Compute the combined hook's stdout for one `PostToolUse` payload.
 *
 * **Details**
 *
 * The behaviour is {@link idiomHookOutput}'s over {@link IDIOM_HINT_SCANNERS}.
 *
 * **Example** (Ignore a payload that does not decode)
 *
 * ```ts import.meta.vitest name="Ignore a payload the idiom hints hook cannot decode"
 * import { idiomHintsHookOutput } from "@beep/repo-cli/commands/IdiomHints"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * Effect.isEffect(idiomHintsHookOutput("not json", O.none())) // => true
 * ```
 *
 * @param stdin - The raw hook payload.
 * @param statePath - The file that remembers hints already shown, if any.
 * @returns The JSON line to print, or none.
 * @category use-cases
 * @since 0.0.0
 */
export const idiomHintsHookOutput = Effect.fn("IdiomHints.idiomHintsHookOutput")(function* (
  stdin: string,
  statePath: O.Option<string>
) {
  return yield* idiomHookOutput(IDIOM_HINT_SCANNERS, stdin, statePath);
});

/**
 * The combined hook program: read the payload from stdin and the state file
 * path from {@link IDIOM_HINTS_STATE_ENV}, then print the output line when
 * there is one.
 *
 * **Example** (Inspect the program)
 *
 * ```ts import.meta.vitest name="Inspect the idiom hints hook program"
 * import { idiomHintsHookMain } from "@beep/repo-cli/commands/IdiomHints"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(idiomHintsHookMain) // => true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const idiomHintsHookMain: Effect.Effect<void, never, FileSystem.FileSystem | Stdio.Stdio | Digest.Digest> =
  idiomHookMain(IDIOM_HINT_SCANNERS, IDIOM_HINTS_STATE_ENV);
