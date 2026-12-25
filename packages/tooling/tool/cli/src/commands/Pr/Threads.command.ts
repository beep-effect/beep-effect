/**
 * The command that lists the review threads which wait for an answer.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import { numberArgument } from "./internal/PullRequest.ts";
import { readReviewThreads } from "./internal/ReviewThreads.ts";

const printThreads = Effect.fn("Pr.printThreads")(function* (cwd: string, number: number) {
  const threads = yield* readReviewThreads(cwd, number);
  const waiting = A.filter(threads, (thread) => thread.waiting);
  yield* Effect.forEach(
    waiting,
    ({ comments, id, line, path }) => {
      const spoken = A.map(comments, ({ author, body }) => {
        const login = pipe(
          author,
          O.map((actor) => actor.login),
          O.getOrElse(() => "ghost")
        );
        return `@${login}:\n${body}\n`;
      });
      return Console.log(A.join([`${id} ${P.isNull(line) ? path : `${path}:${line}`}`, ...spoken], "\n"));
    },
    { concurrency: 1, discard: true }
  );
  return yield* Console.log(`${waiting.length} review thread(s) of #${number} wait for an answer.`);
});

/**
 * Prints each review thread that waits for an answer, with its comments.
 *
 * **Details**
 *
 * A thread waits while it is unresolved. A thread that the pull request's
 * author resolved waits again when a person comments after that. The last line
 * counts them. It exits 0 with or without waiting threads, and fails when it
 * cannot read all of them.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { threadsCommand } from "@beep/repo-cli/commands/Pr/Threads.command"
 *
 * console.log(threadsCommand.name) // threads
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const threadsCommand = Command.make("threads", { number: numberArgument }, ({ number }) =>
  printThreads(process.cwd(), number)
).pipe(Command.withDescription("List the review threads of a pull request that wait for an answer."));
