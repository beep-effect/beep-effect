/**
 * The command that replaces the body of a pull request.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { gh } from "./Gh.ts";
import { withFooterOf } from "./internal/BodyFooter.ts";
import { numberArgument, readPullRequest } from "./internal/PullRequest.ts";

const changeBody = Effect.fn("Pr.changeBody")(function* (cwd: string, number: number, text: string) {
  const live = yield* readPullRequest(cwd, number);
  yield* gh(cwd, ["pr", "edit", `${number}`, "--body-file", "-"], withFooterOf(live.body)(text));
  return yield* Console.log(`Changed the body of #${number}.`);
});

/**
 * Replaces the body of a pull request and keeps its provenance footer.
 *
 * **Details**
 *
 * A footer in the file is dropped, and the footer of the live body goes to the
 * end. A pull request without a footer gets none.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { bodyCommand } from "@beep/repo-cli/commands/Pr/Body.command"
 *
 * bodyCommand.name // => "body"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const bodyCommand = Command.make(
  "body",
  {
    number: numberArgument,
    text: Flag.FileText("body-file").pipe(Flag.withDescription("The Markdown file with the new body")),
  },
  ({ number, text }) => changeBody(process.cwd(), number, text)
).pipe(Command.withDescription("Replace the body of a pull request and keep its provenance footer."));
