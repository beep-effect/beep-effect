/**
 * The command that answers and resolves review threads from a file of drafts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { gh } from "./Gh.ts";
import { readReviewThreads } from "./internal/ReviewThreads.ts";
import { PrError } from "./Pr.errors.ts";

const $I = $RepoCliId.create("commands/Pr/Reply.command");

const REPLY_MUTATION = `mutation ($threadId: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) { comment { id } }
}`;

const RESOLVE_MUTATION = `mutation ($threadId: ID!) {
  resolveReviewThread(input: { threadId: $threadId }) { thread { id } }
}`;

class ReplyDraft extends S.Opaque<ReplyDraft, { readonly brand: unique symbol }>()(
  S.Struct({
    body: S.NonEmptyString,
    resolve: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(true))),
    threadId: S.NonEmptyString,
  }).pipe($I.annoteSchema("ReplyDraft", { description: "The answer to one review thread." }))
) {}

class ReplyFile extends S.Opaque<ReplyFile, { readonly brand: unique symbol }>()(
  S.Struct({
    drafts: S.Array(ReplyDraft),
    prNumber: S.Int.check(S.isGreaterThan(0)),
    schemaVersion: S.Literal("yeet-reply-drafts/v1"),
  }).pipe($I.annoteSchema("ReplyFile", { description: "The answers to the review threads of one pull request." }))
) {}

class Mutation extends S.Opaque<Mutation, { readonly brand: unique symbol }>()(
  S.Struct({
    query: S.String,
    variables: S.Record(S.String, S.String),
  }).pipe($I.annoteSchema("Mutation", { description: "The request that GitHub's GraphQL endpoint takes." }))
) {}

type ReviewThread = Effect.Success<ReturnType<typeof readReviewThreads>>[number];

const encodeMutation = S.encodeEffect(S.fromJsonString(Mutation));

const mutate = Effect.fnUntraced(function* (cwd: string, mutation: Mutation) {
  const request = yield* encodeMutation(mutation);
  return yield* gh(cwd, ["api", "graphql", "--input", "-"], request);
});

const comparable = flow(Str.replace(/\r\n/gu, "\n"), Str.trim);

const answerThread = Effect.fnUntraced(function* (cwd: string, thread: ReviewThread, draft: ReplyDraft) {
  const { body, resolve, threadId } = draft;
  if (!thread.waiting) return ["stale", "The thread does not wait for an answer."] as const;
  const newest = A.findLast(
    thread.comments,
    ({ author, viewerDidAuthor }) => viewerDidAuthor || !O.exists(author, ({ __typename }) => __typename === "Bot")
  );
  if (O.isNone(newest) && thread.hasOlderComments) {
    return yield* PrError.make({
      message: "Its newest 100 comments are all from bots, so an earlier reply cannot be seen. Answer it on GitHub.",
    });
  }
  const posted = O.exists(
    newest,
    (comment) => comment.viewerDidAuthor && comparable(comment.body) === comparable(body)
  );
  if (!posted) yield* mutate(cwd, Mutation.make({ query: REPLY_MUTATION, variables: { body, threadId } }));
  const reason = posted ? "The reply was on the thread already." : "The reply is posted.";
  if (thread.isResolved || !resolve) return ["replied", reason] as const;
  yield* mutate(cwd, Mutation.make({ query: RESOLVE_MUTATION, variables: { threadId } }));
  return ["resolved", reason] as const;
});

const answerThreads = Effect.fn("Pr.answerThreads")(function* (cwd: string, { drafts, prNumber }: ReplyFile) {
  const threads = yield* readReviewThreads(cwd, prNumber);
  const answerDraft = Effect.fnUntraced(function* (draft: ReplyDraft, index: number) {
    const { threadId } = draft;
    const thread = yield* Effect.fromOption(
      A.findFirst(threads, ({ id }) => id === threadId),
      () => PrError.make({ message: `failed ${threadId}: #${prNumber} has no such review thread.` })
    );
    const place = `${threadId} ${thread.place}`;
    if (A.some(A.take(drafts, index), (earlier) => earlier.threadId === threadId)) {
      return yield* PrError.make({ message: `failed ${place}: An earlier draft names this thread.` });
    }
    const [result, reason] = yield* answerThread(cwd, thread, draft).pipe(
      Effect.mapError(({ message }) => PrError.make({ message: `failed ${place}: ${message}` }))
    );
    return yield* Console.log(`${result} ${place}: ${reason}`);
  });
  const [, failures] = yield* Effect.partition(
    drafts,
    flow(
      answerDraft,
      Effect.tapError(({ message }) => Console.log(message))
    ),
    { concurrency: 1 }
  );
  if (A.isReadonlyArrayNonEmpty(failures)) {
    return yield* PrError.make({
      message: `${failures.length} of ${drafts.length} drafts failed. Running the file again posts no reply twice.`,
    });
  }
});

/**
 * Posts the drafted answers to the review threads of a pull request and resolves the threads.
 *
 * **Details**
 *
 * The JSON file has a `schemaVersion` of `yeet-reply-drafts/v1`, a `prNumber`
 * and `drafts`. Each draft has a `threadId`, a `body` and an optional `resolve`,
 * which is true when it is left out. One line says what became of each draft:
 * `resolved`, `replied`, `stale` or `failed`. Nothing is posted when the threads
 * cannot all be read. A failed draft does not stop the next one, and the command
 * then exits 1.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { replyCommand } from "@beep/repo-cli/commands/Pr/Reply.command"
 *
 * replyCommand.name // => "reply"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const replyCommand = Command.make(
  "reply",
  {
    from: Flag.FileSchema("from", ReplyFile, { format: "json" }).pipe(
      Flag.withDescription("The JSON file with the drafts")
    ),
  },
  ({ from }) => answerThreads(process.cwd(), from)
).pipe(Command.withDescription("Answer and resolve review threads from a file of drafts."));
