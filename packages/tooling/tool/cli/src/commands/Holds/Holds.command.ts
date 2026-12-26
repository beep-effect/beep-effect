/**
 * `beep holds` command group: `lint` refuses a held version without a decision file.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import { checkHolds } from "./Holds.lint.ts";

const holdsLintCommand = Command.make(
  "lint",
  {},
  Effect.fn(function* () {
    const { holds, undecided } = yield* checkHolds(process.cwd());
    if (A.isReadonlyArrayEmpty(undecided)) {
      return yield* printLines([`[holds] ok: ${A.length(holds)} holds, each with a decision file`]);
    }
    yield* printLines([
      ...A.map(undecided, (hold) => `[holds] ${hold} has no decision file`),
      "Add decisions/<YYYY-MM-DD>-<slug>.md that lists the name under governs. Say why it is held and what ends it.",
    ]);
    return yield* failWithReportedExit("beep holds lint: failed.");
  })
).pipe(Command.withDescription("Refuse a held package, override, patch or accepted advisory without a decision file"));

/**
 * `beep holds` command group.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the holds command name"
 * import { holdsCommand } from "@beep/repo-cli/commands/Holds"
 *
 * holdsCommand.name // => "holds"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const holdsCommand = Command.make("holds", {}, () =>
  printLines(["Hold commands:", "- bun run beep holds lint", "- bun run beep decisions for <file>#<name>"])
).pipe(
  Command.withDescription("Package versions held back or forced, each with a decision file"),
  Command.withSubcommands([holdsLintCommand])
);
