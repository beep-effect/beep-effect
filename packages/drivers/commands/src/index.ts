/**
 * Structured command running over Effect core's `ChildProcessSpawner` contract.
 *
 * **Details**
 *
 * This package owns no subprocess vocabulary and no spawner backend. Commands
 * are core `ChildProcess.Command` values, built with core's own constructors
 * and combinators; the spawner arrives through the `R` channel and the
 * application provides a platform layer once at the edge. What this package
 * adds is the *outcome* (collected output, typed failure) and the *policy*
 * (timeout, redaction).
 *
 * **Example** (Read the current commit)
 *
 * ```ts
 * import { Run } from "@beep/commands/Run";
 * import { NodeServices } from "@effect/platform-node";
 * import * as Effect from "effect/Effect";
 * import * as ChildProcess from "effect/process/ChildProcess";
 *
 * const program = Run.text(ChildProcess.make("git", ["rev-parse", "HEAD"]));
 *
 * const runnable = program.pipe(Effect.provide(NodeServices.layer));
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { REDACTED, Redaction, SECRET_FLAGS } from "./Redaction.ts";
export {
  CommandFailedError,
  CommandOutput,
  CommandOutputError,
  DEFAULT_MAX_OUTPUT_BYTES,
  Run,
  RunOptions,
} from "./Run.ts";
export { ScriptedSpawner } from "./ScriptedSpawner.ts";
export type { ScriptResult, SpawnRecord, SpawnScript } from "./ScriptedSpawner.ts";
