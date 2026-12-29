/**
 * Git command group: repository-side Git integration commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import { pushGuardMain } from "./PushGuard.ts";

const guardCommand = Command.make("guard", {}, () => pushGuardMain).pipe(
  Command.withDescription(
    "Read a Claude Code PreToolUse payload for Bash on stdin and print the push guard's refusal for its command, if any (the hook .claude/hooks/push-guard.sh runs the same program)"
  )
);

/**
 * Git integration command group.
 *
 * **Example** (Inspect the git command)
 *
 * ```ts
 * import { gitCommand } from "@beep/repo-cli/commands/Git"
 *
 * console.log(gitCommand.name) // "git"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const gitCommand = Command.make("git", {}, () => Console.log("git commands: guard")).pipe(
  Command.withDescription("Repository Git integration commands"),
  Command.withSubcommands([guardCommand])
);
