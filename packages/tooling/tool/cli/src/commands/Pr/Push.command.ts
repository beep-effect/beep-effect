/**
 * The command that sends one feature branch to origin and reads it back.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git, GitOptions } from "@beep/git/Git";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Str from "effect/String";
import { checkedOutBranch, originUrl } from "./Checkout.ts";
import { PrError } from "./Pr.errors.ts";

const gitFalseSpellings = ["false", "no", "off", "0"];

const pushBranch = Effect.fn("Pr.pushBranch")(function* (cwd: string) {
  const git = yield* Git;
  const branch = yield* checkedOutBranch(cwd);
  const url = yield* originUrl(cwd);
  const followTags = yield* git.configGet(cwd, "push.followTags");
  if (O.isSome(followTags) && !A.contains(gitFalseSpellings, Str.toLowerCase(followTags.value))) {
    return yield* PrError.make({
      message: "push.followTags would send tags as well. Set it to false, then push again.",
    });
  }
  const ref = `refs/heads/${branch}`;
  const head = yield* git.revParse(cwd, "HEAD");
  yield* git.push(cwd, { refspec: `${ref}:${ref}`, setUpstream: true }).pipe(
    Effect.catchTags({
      NonFastForwardError: () =>
        Effect.fail(
          PrError.make({
            message: `origin has commits on ${branch} that this checkout does not have. Fetch and merge them, then push again.`,
          })
        ),
      GitCommandError: (error) =>
        Effect.fail(
          PrError.make({
            message: `${error.message}\nIf the pre-push hook refused it, run \`bunx lefthook run pre-push\` to read why.`,
          })
        ),
    })
  );
  const entries = yield* git.lsRemote(cwd, url, { patterns: [ref] });
  if (!A.some(entries, (entry) => entry.ref === ref && entry.sha === head)) {
    return yield* PrError.make({
      message: `The push ran, but origin does not show ${head} on ${branch}. Read the remote branch before you push again.`,
    });
  }
  return yield* Console.log(`${head}\t${ref}`);
});

/**
 * Sends the checked-out feature branch, and nothing else, to origin.
 *
 * **Details**
 *
 * It prints the commit and the ref that origin shows after the push. It refuses
 * `main`, a detached HEAD, another repository's URL, a `push.followTags` that
 * would add tags, and a remote branch with commits this checkout does not have.
 * It takes no flags, so there is no way to force. Each git call may take 15
 * minutes, because the pre-push hook runs inside the push.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { pushCommand } from "@beep/repo-cli/commands/Pr/Push.command"
 *
 * console.log(pushCommand.name) // push
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const pushCommand = Command.make("push", {}, () =>
  pushBranch(process.cwd()).pipe(
    Effect.provideServiceEffect(Git, Git.makeWith(GitOptions.make({ timeout: Duration.minutes(15) })))
  )
).pipe(
  Command.withDescription(
    "Push the current feature branch to origin under the same name, set upstream, and verify its remote commit."
  )
);
