/**
 * One hosted job's log over REST, bounded while the body arrives.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo } from "@beep/github/Repo";
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import type { GitHubError } from "@beep/github/GitHubError";

const $I = $RepoCliId.create("internal/github/JobLog");

/**
 * The most characters of one job log a command reads.
 *
 * **Details**
 *
 * A unit shard log is one to three megabytes of reporter output, so a log past
 * this limit is not a real one.
 *
 * **Example** (Compare a log with the limit)
 *
 * ```ts
 * import { GITHUB_JOB_LOG_MAX_CHARS } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(3_000_000 < GITHUB_JOB_LOG_MAX_CHARS) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const GITHUB_JOB_LOG_MAX_CHARS = 64 * 1024 * 1024;

const GithubJobLogFailure = LiteralKit(["too-large", "interrupted"]).pipe(
  $I.annoteSchema("GithubJobLogFailure", {
    description: "Why a job log whose response had started was not returned.",
  })
);

/**
 * **Example** (Name an oversized log)
 *
 * ```ts
 * import { GithubJobLogError } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(GithubJobLogError.make({ jobId: 41, reason: "too-large" }).reason) // "too-large"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class GithubJobLogError extends S.TaggedError<GithubJobLogError, { readonly brand: unique symbol }>(
  $I`GithubJobLogError`
)(
  "GithubJobLogError",
  { jobId: S.Finite, reason: GithubJobLogFailure },
  $I.annoteError<GithubJobLogError>("GithubJobLogError", {
    description: "A hosted job log that passed its size limit or broke off while it was read.",
  })
) {}

const UnreadBody = S.NullOr(S.instanceOf(ReadableStream<Uint8Array>));

/**
 * Read one job's log, giving up as soon as it passes `maxChars`.
 *
 * **Details**
 *
 * Octokit reads a text response whole before it returns. This asks it for the
 * unread body instead and counts characters as they arrive, so an oversized
 * log is cancelled at the chunk that passes the limit.
 *
 * **Example** (Describe a bounded read)
 *
 * ```ts
 * import { readGithubJobLog } from "@beep/repo-cli/test/SharedInternals"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readGithubJobLog(41, 1024))) // true
 * ```
 *
 * @param jobId - The Actions job id.
 * @param maxChars - The most characters the log may have.
 * @returns The complete log text.
 * @category services
 * @since 0.0.0
 */
export const readGithubJobLog = Effect.fn("GithubJobLog.read")(function* (
  jobId: number,
  maxChars: number
): Effect.fn.Return<string, GitHubError | GithubJobLogError, GitHubClient | Repo> {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  const body = yield* client.requestDecoded(
    "GET /repos/{owner}/{repo}/actions/jobs/{job_id}/logs",
    { owner, repo, job_id: jobId, request: { parseSuccessResponseBody: false } },
    UnreadBody
  );
  if (body === null) return "";
  return yield* Stream.fromReadableStream({
    evaluate: () => body,
    onError: () => GithubJobLogError.make({ jobId, reason: "interrupted" }),
  }).pipe(
    Stream.decodeText,
    Stream.runFoldEffect(
      () => "",
      (text, chunk) =>
        text.length + chunk.length > maxChars
          ? Effect.fail(GithubJobLogError.make({ jobId, reason: "too-large" }))
          : Effect.succeed(text + chunk)
    )
  );
});
