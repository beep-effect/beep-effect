/**
 * The schema idiom scanner and its Claude Code `PostToolUse` hook program: the
 * shared idiom hook core runs {@link schemaIdiomScanner} and remembers shown
 * hints in the file {@link SCHEMA_IDIOM_STATE_ENV} names.
 *
 * **Details**
 *
 * The scanner reads the paths {@link isSchemaIdiomHintPath} accepts and
 * remembers each hint by its `(field, kind)` within the session and file, so a
 * declined hint is not repeated on the next edit.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect";
import { idiomHookMain, idiomHookOutput } from "../IdiomHook/IdiomHook.ts";
import { SchemaIdiomHintInput } from "./SchemaIdiomHints.model.ts";
import { isSchemaIdiomHintPath, schemaIdiomHintsOfParse } from "./SchemaIdiomHints.ts";
import { renderSchemaIdiomHintMessage } from "./SchemaIdioms.render.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as FileSystem from "effect/FileSystem";
import type * as O from "effect/Option";
import type * as Stdio from "effect/Stdio";
import type { IdiomScanner } from "../IdiomHook/IdiomHook.ts";
import type { SchemaIdiomHint } from "./SchemaIdiomHints.model.ts";

/**
 * Environment variable naming the file that remembers which hints a session
 * has already seen; `.claude/hooks/schema-idiom.sh` sets it.
 *
 * **Example** (Read the variable name)
 *
 * ```ts import.meta.vitest name="Read the variable name"
 * import { SCHEMA_IDIOM_STATE_ENV } from "@beep/repo-cli/commands/SchemaIdioms"
 *
 * SCHEMA_IDIOM_STATE_ENV // => "BEEP_SCHEMA_IDIOM_STATE"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const SCHEMA_IDIOM_STATE_ENV = "BEEP_SCHEMA_IDIOM_STATE";

/**
 * The schema idiom scanner of the idiom hook: name-tell hints of a schema
 * field, keyed by `(field, kind)` and rendered as one advisory message.
 *
 * **Example** (Key a hint)
 *
 * ```ts import.meta.vitest name="Key a hint"
 * import { SchemaIdiomHint, schemaIdiomScanner } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as O from "effect/Option"
 *
 * const hint = SchemaIdiomHint.make({
 *   line: 3,
 *   field: "listenPort",
 *   schemaIdentifier: O.none(),
 *   kind: "port",
 *   readsAs: "a port",
 *   wire: "number",
 *   shipped: ["Port"],
 * })
 * schemaIdiomScanner.keyParts(hint) // => ["listenPort", "port"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const schemaIdiomScanner: IdiomScanner<SchemaIdiomHint> = {
  id: "schema-idiom",
  accepts: isSchemaIdiomHintPath,
  hints: (source, parsed) =>
    schemaIdiomHintsOfParse(
      SchemaIdiomHintInput.make({ file: source.file, text: source.text, written: source.written }),
      parsed
    ),
  keyParts: (hint) => [hint.field, hint.kind],
  render: renderSchemaIdiomHintMessage,
};

/**
 * Compute the hook's stdout for one `PostToolUse` payload with the schema
 * idiom scanner alone.
 *
 * **Details**
 *
 * A `Write` hints the whole file; an `Edit` hints only fields lying inside its
 * new string when that string occurs exactly once in the edited file. With a
 * state file, each hint is shown once per `(session, file, field, kind)` key.
 * The rest of the behaviour is {@link idiomHookOutput}'s.
 *
 * **Example** (Ignore a payload that does not decode)
 *
 * ```ts import.meta.vitest name="Ignore a payload that does not decode"
 * import { schemaIdiomHookOutput } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const program = schemaIdiomHookOutput("not json", O.none())
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param stdin - The raw hook payload.
 * @param statePath - The file that remembers hints already shown, if any.
 * @returns The JSON line to print, or none.
 * @category use-cases
 * @since 0.0.0
 */
export const schemaIdiomHookOutput = Effect.fn("SchemaIdioms.schemaIdiomHookOutput")(function* (
  stdin: string,
  statePath: O.Option<string>
) {
  return yield* idiomHookOutput([schemaIdiomScanner], stdin, statePath);
});

/**
 * The hook program: read the payload from stdin and the state file path from
 * {@link SCHEMA_IDIOM_STATE_ENV}, then print the output line when there is one.
 *
 * **Example** (Run with an empty stdin)
 *
 * ```ts import.meta.vitest name="Run with an empty stdin"
 * import { schemaIdiomHookMain } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(schemaIdiomHookMain) // => true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const schemaIdiomHookMain: Effect.Effect<void, never, FileSystem.FileSystem | Stdio.Stdio | Digest.Digest> =
  idiomHookMain([schemaIdiomScanner], SCHEMA_IDIOM_STATE_ENV);
