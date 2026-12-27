/**
 * The place of `beep yeet gh`, which has ended.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import { GH_ENDED, refuseEnded } from "./internal/HandOver.ts";

/**
 * Says which commands took the place of `beep yeet gh`, and fails.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { yeetGhCommand } from "@beep/repo-cli/test/Yeet"
 *
 * yeetGhCommand.name // => "gh"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const yeetGhCommand = Command.make("gh", { words: Argument.String("words").pipe(Argument.variadic()) }, () =>
  refuseEnded(GH_ENDED)
).pipe(Command.withDescription(GH_ENDED));
