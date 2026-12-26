/**
 * The command that lists the open pull requests with the first reason that holds each.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as O from "effect/Option";
import { GithubRest } from "../../internal/github/GithubRest.ts";
import { judgePull, layerPrGithub, orRefuse, readPull } from "./internal/MergeRead.ts";
import type { GithubPullRequestRecord } from "../../internal/github/GithubRest.ts";

const answerOf = Effect.fn("Pr.answerOf")(function* (prNumber: number) {
  const pull = yield* readPull(prNumber);
  const { holds } = yield* judgePull(process.cwd(), pull, pull.headSha, []);
  return O.getOrElse(
    O.map(A.head(holds), ({ detail, reason }) => `${reason}: ${detail}`),
    () => "ready"
  );
});

const lineOf = Effect.fn("Pr.lineOf")(function* (pull: GithubPullRequestRecord) {
  const now = yield* DateTime.now;
  const minutes = Math.floor(Duration.toMinutes(DateTime.distance(pull.createdAt, now)));
  const age = Duration.format(Duration.minutes(minutes));
  const answer = yield* answerOf(pull.number).pipe(
    Effect.match({ onFailure: (error) => `unknown: ${error.message}`, onSuccess: identity })
  );
  return A.join([`#${pull.number}`, pull.title, pull.author, pull.headRef, age, answer], "\t");
});

/**
 * Lists the open pull requests of the repository.
 *
 * **Details**
 *
 * One line for each, with tabs between number, title, author, branch, age and the
 * first reason that holds it. The reason comes from the same decision as
 * `beep pr merge`. It is `ready` if nothing holds it, and `unknown` if a read failed.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { listCommand } from "@beep/repo-cli/commands/Pr/List.command"
 *
 * listCommand.name // => "list"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const listCommand = Command.make(
  "list",
  {},
  Effect.fn("Pr.list")(function* () {
    const rest = yield* GithubRest;
    const pulls = yield* rest.openPullRequests.pipe(orRefuse("The open pull requests could not be read:"));
    const lines = yield* Effect.forEach(pulls, lineOf, { concurrency: 4 });
    return yield* Console.log(A.join(lines, "\n"));
  })
).pipe(
  Command.withDescription("List the open pull requests with the first reason that holds each."),
  Command.provide(() => layerPrGithub(process.cwd()))
);
