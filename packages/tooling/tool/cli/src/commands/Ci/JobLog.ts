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
import { repoRunOutputBound } from "@beep/repo-cli-kit/process/StepExec";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { runRepoCommandCaptureSplit } from "../../internal/repo-run/index.ts";
import { isolateYeetMonitorJobLogFailure, stripYeetMonitorLogDecoration } from "./FlakeClass.ts";
import type { GitHubError } from "@beep/github/GitHubError";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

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

const GH_UNSLICED_LOG_STEP = "\tUNKNOWN STEP\t";
const GITHUB_STEP_EXIT_MARKER = "##[error]Process completed with exit code";

const GH_STEP_LINE_PATTERN = /^[^\t]*\t([^\t]*)\t/u;
const GITHUB_ERROR_MARKER = "##[error]";

const ghStepOf = (line: string): O.Option<string> =>
  O.flatMap(Str.match(GH_STEP_LINE_PATTERN)(line), (match) => O.fromNullishOr(match[1]));

const lacksStepError = (output: string): boolean => {
  const lines = Str.split(output, "\n");
  const errored = A.dedupe(A.getSomes(A.map(A.filter(lines, Str.includes(GITHUB_ERROR_MARKER)), ghStepOf)));
  return A.some(lines, (line) => O.exists(ghStepOf(line), (step) => !A.contains(errored, step)));
};

/**
 * How a failed job's failing-step log was read.
 *
 * **Details**
 *
 * `LogFailed` is `gh run view --job <id> --log-failed`'s answer: `output` is
 * its text with the GitHub decoration stripped and `raw` the text as served.
 * `EndpointRegion` is the per-job logs endpoint's whole-job log (`raw`) with
 * its last failing step cut out (`region`); `truncated` says the region
 * overruns the repo-run capture bound, and `severalStepsFailed` that another
 * step of the job exited with an error too, so the region alone proves no flake. `EndpointUnbounded` is an endpoint log whose
 * failing step could not be bounded. `Unreadable` is a refused `gh` read whose
 * endpoint read failed or overran 64 MiB.
 *
 * **Example** (Read an unbounded log)
 *
 * ```ts
 * import { CiJobLogRead } from "@beep/repo-cli/test/SharedInternals"
 *
 * const read = CiJobLogRead.cases.EndpointUnbounded.make({ raw: "no error marker" })
 * console.log(read._tag) // "EndpointUnbounded"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiJobLogRead = S.TaggedUnion({
  LogFailed: { exitCode: S.Int, output: S.String, truncated: S.Boolean, raw: S.String },
  EndpointRegion: { region: S.String, truncated: S.Boolean, severalStepsFailed: S.Boolean, raw: S.String },
  EndpointUnbounded: { raw: S.String },
  Unreadable: {},
}).pipe(
  $I.annoteSchema("CiJobLogRead", {
    description:
      "A failed job's log as gh --log-failed or the per-job logs endpoint served it, or why it was not read.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CiJobLogRead = typeof CiJobLogRead.Type;

/**
 * Read a failed job's failing-step log: `gh --log-failed` first, then the
 * per-job logs endpoint.
 *
 * **Details**
 *
 * `gh run view --job <id> --log-failed` is asked first and keeps its existing
 * reading (KEEP: gh slices the failing steps out of the run's log archive, a
 * reading no kit member has). It refuses (non-zero exit) while the parent run
 * is still in progress ("run … is still in progress; logs will be available
 * when it is complete") — a `gh` restriction, not a GitHub one — and some `gh`
 * versions exit 0 without printing a line. Others cannot match the log to its
 * steps and print the whole job under `UNKNOWN STEP`, which overruns the
 * capture bound and loses its middle. `gh` 2.46 also stops a step at its
 * first line over 64 KiB, such as Turbo's dry-run JSON, and still exits 0; that
 * step then lacks its `##[error]` line. A failure, or a blank, unsliced, cut
 * or truncated answer, falls back to the per-job endpoint
 * (`GET /repos/{owner}/{repo}/actions/jobs/{job_id}/logs`) through
 * `GitHubClient`, which serves a completed job's log mid-run. The endpoint's
 * failing step is cut out by {@link isolateYeetMonitorJobLogFailure} and held
 * to the primary read's bound, so a job reads the same mid-run as it will
 * after. A container action fails without an error line, so `gh`'s answer
 * stands when the endpoint names no failing step either. The merge loop and `beep ci failures` both read logs through this
 * route.
 *
 * **Example** (Build the read)
 *
 * ```ts
 * import { readFailedJobLog } from "@beep/repo-cli/test/SharedInternals"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readFailedJobLog(".", 991))) // true
 * ```
 *
 * @param repoRoot - The checkout `gh` runs in.
 * @param jobDatabaseId - GitHub's numeric id for the failed job, as the jobs listing gives it.
 * @returns How the log was read.
 * @category use-cases
 * @since 0.0.0
 */
export const readFailedJobLog = Effect.fn("Ci.readFailedJobLog")(function* (
  repoRoot: string,
  jobDatabaseId: number
): Effect.fn.Return<
  CiJobLogRead,
  never,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Repo | GitHubClient
> {
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: gh selects the failed steps from the run archive
  const primary = yield* runRepoCommandCaptureSplit(
    "gh",
    ["run", "view", "--job", `${jobDatabaseId}`, "--log-failed"],
    repoRoot
  ).pipe(Effect.orElseSucceed(() => ({ exitCode: 1, output: Str.empty, truncated: false })));
  const answered = primary.truncated || (primary.exitCode === 0 && Str.isNonEmpty(Str.trim(primary.output)));
  const logFailed = () =>
    CiJobLogRead.cases.LogFailed.make({
      exitCode: primary.exitCode,
      output: stripYeetMonitorLogDecoration(primary.output),
      truncated: primary.truncated,
      raw: primary.output,
    });
  const sliced = answered && !primary.truncated && !Str.includes(GH_UNSLICED_LOG_STEP)(primary.output);
  if (sliced && !lacksStepError(primary.output)) {
    return logFailed();
  }
  const fallback = yield* readGithubJobLog(jobDatabaseId, GITHUB_JOB_LOG_MAX_CHARS).pipe(Effect.option);
  if (O.isNone(fallback)) {
    return answered ? logFailed() : CiJobLogRead.cases.Unreadable.make({});
  }
  const raw = fallback.value;
  return O.match(isolateYeetMonitorJobLogFailure(raw), {
    onNone: () => (sliced ? logFailed() : CiJobLogRead.cases.EndpointUnbounded.make({ raw })),
    onSome: (region) =>
      CiJobLogRead.cases.EndpointRegion.make({
        region,
        truncated: region.length > repoRunOutputBound.maxChars,
        severalStepsFailed: Str.split(raw, GITHUB_STEP_EXIT_MARKER).length > 2,
        raw,
      }),
  });
});
