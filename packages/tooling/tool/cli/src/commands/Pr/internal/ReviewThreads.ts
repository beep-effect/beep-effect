/**
 * The reader of a pull request's review threads.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { GhActor, GhPageInfo } from "../../../internal/github/GhSchema.ts";
import { gh } from "../Gh.ts";
import { PrError } from "../Pr.errors.ts";
import {
  deriveYeetReviewThreadState,
  YeetReviewThreadNewestComment,
  YeetReviewThreadStateSource,
  yeetReviewCommentAuthorKind,
  yeetReviewThreadStateInput,
  yeetReviewThreadStateOutstanding,
} from "./ReviewThreadState.ts";

const $I = $RepoCliId.create("commands/Pr/internal/ReviewThreads");

const THREADS_QUERY = `query ($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      author { login }
      reviewThreads(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id isResolved isOutdated path line
          resolvedBy { login }
          comments(last: 100) {
            pageInfo { hasPreviousPage }
            nodes { author { __typename login } body viewerDidAuthor }
          }
        }
      }
    }
  }
}`;

class ThreadComment extends S.Opaque<ThreadComment, { readonly brand: unique symbol }>()(
  S.Struct({
    author: S.OptionFromNullOr(GhActor),
    body: S.String,
    viewerDidAuthor: S.Boolean,
  }).pipe($I.annoteSchema("ThreadComment", { description: "One comment of a review thread." }))
) {}

class ThreadNode extends S.Opaque<ThreadNode, { readonly brand: unique symbol }>()(
  S.Struct({
    ...YeetReviewThreadStateSource.fields,
    comments: S.Struct({
      nodes: S.Array(ThreadComment),
      pageInfo: S.Struct({ hasPreviousPage: S.Boolean }),
    }),
  }).pipe($I.annoteSchema("ThreadNode", { description: "One review thread with its newest hundred comments." }))
) {}

class ThreadsPage extends S.Opaque<ThreadsPage, { readonly brand: unique symbol }>()(
  S.Struct({
    data: S.Struct({
      repository: S.Struct({
        pullRequest: S.Struct({
          author: S.OptionFromNullOr(GhActor),
          reviewThreads: S.Struct({ nodes: S.Array(ThreadNode), pageInfo: GhPageInfo }),
        }),
      }),
    }),
  }).pipe($I.annoteSchema("ThreadsPage", { description: "One page of a pull request's review threads." }))
) {}

const decodePages = S.decodeEffect(S.fromJsonString(S.NonEmptyArray(ThreadsPage)));

const newestComment = (thread: ThreadNode): O.Option<YeetReviewThreadNewestComment> =>
  pipe(
    A.last(thread.comments.nodes),
    O.flatMap((comment) => comment.author),
    O.map((author) =>
      YeetReviewThreadNewestComment.make({
        authorKind: yeetReviewCommentAuthorKind(O.fromUndefinedOr(author.__typename)),
        authorLogin: author.login,
      })
    )
  );

/**
 * Reads every review thread of a pull request and says which ones wait for an answer.
 *
 * **Details**
 *
 * `gh` follows the pages. A failed or partial read fails, so no caller takes it
 * for a pull request without threads.
 *
 * @internal
 * @category queries
 * @since 0.0.0
 */
export const readReviewThreads = Effect.fn("Pr.readReviewThreads")(function* (cwd: string, number: number) {
  const answer = yield* gh(
    cwd,
    [
      ...["api", "graphql", "--paginate", "--slurp"],
      ...["-F", "owner={owner}", "-F", "name={repo}", "-F", `number=${number}`, "-F", "query=@-"],
    ],
    THREADS_QUERY
  );
  const pages = yield* decodePages(answer);
  if (A.lastNonEmpty(pages).data.repository.pullRequest.reviewThreads.pageInfo.hasNextPage) {
    return yield* PrError.make({
      message: `GitHub gave only a part of the review threads of #${number}. Run the command again.`,
    });
  }
  return A.flatMap(pages, ({ data }) => {
    const { author, reviewThreads } = data.repository.pullRequest;
    const pullRequestAuthor = O.map(author, ({ login }) => login);
    return A.map(reviewThreads.nodes, (thread) => ({
      comments: thread.comments.nodes,
      hasOlderComments: thread.comments.pageInfo.hasPreviousPage,
      id: thread.id,
      isResolved: thread.isResolved,
      place: P.isNull(thread.line) ? thread.path : `${thread.path}:${thread.line}`,
      waiting: yeetReviewThreadStateOutstanding(
        deriveYeetReviewThreadState(
          yeetReviewThreadStateInput(YeetReviewThreadStateSource.make(thread), pullRequestAuthor, newestComment(thread))
        )
      ),
    }));
  });
});
