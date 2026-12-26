/**
 * The parent of the pull request commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Command from "effect/cli/Command";
import { bodyCommand } from "./Body.command.ts";
import { listCommand } from "./List.command.ts";
import { mergeCommand } from "./Merge.command.ts";
import { openCommand } from "./Open.command.ts";
import { readyCommand } from "./Ready.command.ts";
import { replyCommand } from "./Reply.command.ts";
import { threadsCommand } from "./Threads.command.ts";

/**
 * Carries one pull request from its opening to its merge.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { prCommand } from "@beep/repo-cli/commands/Pr/Pr.command"
 *
 * prCommand.name // => "pr"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const prCommand = Command.make("pr").pipe(
  Command.withDescription("Open a pull request, answer its review and merge it."),
  Command.withSubcommands([
    openCommand,
    bodyCommand,
    readyCommand,
    threadsCommand,
    replyCommand,
    listCommand,
    mergeCommand,
  ])
);
