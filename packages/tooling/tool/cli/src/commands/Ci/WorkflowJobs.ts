/**
 * The GitHub Actions reads the Ci commands share: the job records of a run, the client they are read
 * through with its retry rules, and the time a job took.
 *
 * **Gotchas**
 *
 * GitHub rewrites a run's `run_started_at` when the run starts again, so a time taken from a run
 * measures the person who pressed the button. Take it from the job records, which carry `run_attempt`.
 * During an incident a job's `created_at` has been later than its own `completed_at`, so a negative
 * span reads as missing and never as a fast job.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo } from "@beep/github/Repo";
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { A, O, Str } from "@beep/utils";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as Random from "effect/Random";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import {
  GithubClientRequest,
  layerGithubClientFor,
  layerGithubRepoFor,
  selectGithubIdentity,
} from "../../internal/github/GithubIdentity.ts";
import { CiCommandError } from "./Ci.errors.ts";
import { GithubJobRecord, GithubJobStepRecord } from "./JobShape.ts";
import type { GitHubError } from "@beep/github/GitHubError";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const $I = $RepoCliId.create("commands/Ci/WorkflowJobs");

const ciWorkflowJobLabelsDefault = A.empty();
const ciWorkflowJobStepsDefault = A.empty();
/**
 * **Details**
 *
 * Field names are the wire names on purpose: this is the decode boundary, and
 * a payload without `run_attempt` fails to decode.
 *
 * **Example** (Describe one collected job)
 *
 * ```ts
 * import { CiWorkflowJob } from "@beep/repo-cli/commands/Ci"
 *
 * const job = CiWorkflowJob.make({
 *   completed_at: "2026-08-06T12:10:00Z",
 *   conclusion: "success",
 *   created_at: "2026-08-06T12:00:00Z",
 *   id: 991,
 *   name: "Test Unit",
 *   run_attempt: 1,
 *   run_id: 42,
 *   started_at: "2026-08-06T12:00:30Z",
 *   status: "completed",
 * })
 * console.log(job.run_attempt)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiWorkflowJob extends S.Opaque<CiWorkflowJob, { readonly brand: unique symbol }>()(
  S.Struct({
    completed_at: S.NullOr(S.String),
    conclusion: S.NullOr(S.String),
    created_at: S.String,
    id: S.Finite,
    labels: S.Array(S.String).pipe(
      S.withConstructorDefault(Effect.succeed(ciWorkflowJobLabelsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(ciWorkflowJobLabelsDefault))
    ),
    name: S.String,
    run_attempt: S.Finite,
    run_id: S.Finite,
    runner_name: S.NullOr(S.String).pipe(
      S.withConstructorDefault(Effect.succeed(null)),
      S.withDecodingDefaultTypeKey(Effect.succeed(null))
    ),
    started_at: S.NullOr(S.String),
    status: S.String,
    steps: S.Array(
      S.Struct({
        completed_at: S.NullOr(S.String).pipe(
          S.withConstructorDefault(Effect.succeed(null)),
          S.withDecodingDefaultTypeKey(Effect.succeed(null))
        ),
        conclusion: S.NullOr(S.String),
        name: S.String,
        started_at: S.NullOr(S.String).pipe(
          S.withConstructorDefault(Effect.succeed(null)),
          S.withDecodingDefaultTypeKey(Effect.succeed(null))
        ),
      })
    ).pipe(
      S.withConstructorDefault(Effect.succeed(ciWorkflowJobStepsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(ciWorkflowJobStepsDefault))
    ),
  }).pipe(
    $I.annoteSchema("CiWorkflowJob", {
      description: "One hosted job as returned by the GitHub Actions jobs REST endpoint.",
    })
  )
) {}

/**
 * **Details**
 *
 * The per-attempt jobs read records the failure instead of dropping the run,
 * so a reader can name the incomplete run and refuse to judge it.
 *
 * **Example** (Describe a failed attempt read)
 *
 * ```ts
 * import { CiWorkflowPartialRead } from "@beep/repo-cli/commands/Ci"
 *
 * const read = CiWorkflowPartialRead.make({ attempt: 2, message: "HTTP 502", runId: 42646019844 })
 * console.log(read.attempt)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiWorkflowPartialRead extends S.Opaque<CiWorkflowPartialRead, { readonly brand: unique symbol }>()(
  S.Struct({
    attempt: S.Int.check(S.isGreaterThanOrEqualTo(0)),
    message: S.String,
    runId: S.Finite,
  }).pipe(
    $I.annoteSchema("CiWorkflowPartialRead", {
      description: "One per-attempt jobs read that failed after every transient retry.",
    })
  )
) {}

const partialReadsDefault: ReadonlyArray<CiWorkflowPartialRead> = [];

/**
 * **Details**
 *
 * `jobs` is the union of every attempt's listing, de-duplicated by
 * `(id, run_attempt)`; it equals the `filter=all` listing whenever that one
 * succeeds. Rerun attempts list the jobs they did not re-execute again with
 * the original timestamps, so runner-minute sums must de-duplicate those
 * copies. `partialReads` names every attempt
 * whose read failed.
 *
 * **Example** (Describe a fully read run)
 *
 * ```ts
 * import { CiWorkflowRunAttemptJobs } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiWorkflowRunAttemptJobs.make({ jobs: [], partialReads: [] }).jobs.length)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiWorkflowRunAttemptJobs extends S.Opaque<CiWorkflowRunAttemptJobs, { readonly brand: unique symbol }>()(
  S.Struct({
    jobs: S.Array(CiWorkflowJob),
    partialReads: S.Array(CiWorkflowPartialRead).pipe(
      S.withConstructorDefault(Effect.succeed(partialReadsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(partialReadsDefault))
    ),
  }).pipe(
    $I.annoteSchema("CiWorkflowRunAttemptJobs", {
      description: "Union of a workflow run's per-attempt job listings with every failed attempt read named.",
    })
  )
) {}

/**
 * **Example** (Describe an empty page)
 *
 * ```ts
 * import { CiWorkflowJobsPage } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiWorkflowJobsPage.make({ jobs: [], total_count: 0 }).total_count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiWorkflowJobsPage extends S.Opaque<CiWorkflowJobsPage, { readonly brand: unique symbol }>()(
  S.Struct({
    jobs: S.Array(CiWorkflowJob),
    total_count: S.Finite.pipe(
      S.withConstructorDefault(Effect.succeed(0)),
      S.withDecodingDefaultTypeKey(Effect.succeed(0))
    ),
  }).pipe(
    $I.annoteSchema("CiWorkflowJobsPage", {
      description: "One page of jobs returned by the GitHub Actions jobs REST endpoint.",
    })
  )
) {}

const epochMillis = (value: string | null): O.Option<number> =>
  pipe(O.fromNullishOr(value), O.filter(Str.isNonEmpty), O.flatMap(DateTime.make), O.map(DateTime.toEpochMillis));

/**
 * Seconds between two Actions timestamps, refusing garbled records.
 *
 * **Details**
 *
 * A negative span is not a fast job, it is a corrupt record — job payloads with
 * a `created_at` postdating their own `completed_at` were observed during a
 * live incident. Returning `None` keeps that fact distinguishable from zero.
 *
 * **Example** (Measure a thirty-second span)
 *
 * ```ts
 * import { ciTimestampSpanSeconds } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciTimestampSpanSeconds("2026-08-06T12:00:00Z", "2026-08-06T12:00:30Z"))
 * ```
 *
 * @param from - Earlier ISO timestamp, or null when absent.
 * @param to - Later ISO timestamp, or null when absent.
 * @returns Whole seconds between them, or `None` when absent or inverted.
 * @category mapping
 * @since 0.0.0
 */
export const ciTimestampSpanSeconds: {
  (to: string | null): (from: string | null) => O.Option<number>;
  (from: string | null, to: string | null): O.Option<number>;
} = dual(
  2,
  (from: string | null, to: string | null): O.Option<number> =>
    pipe(
      O.zipWith(epochMillis(from), epochMillis(to), (start, end) => (end - start) / 1_000),
      O.filter((seconds) => seconds >= 0)
    )
);

/**
 * The shortest kill limit the readers of cancelled jobs recognize, in seconds.
 *
 * **Example** (Read the limit in minutes)
 *
 * ```ts import.meta.vitest name="Read the limit in minutes"
 * import { CI_RECOGNIZED_KILL_LIMIT_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * CI_RECOGNIZED_KILL_LIMIT_SECONDS / 60 // => 5
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
// decision: every-job-but-a-deploy-is-killed-at-seven-minutes
export const CI_RECOGNIZED_KILL_LIMIT_SECONDS = 300;

/**
 * Whether a cancelled job or run lasted long enough for a kill limit to have ended it.
 *
 * **Details**
 *
 * GitHub calls a job `cancelled` when its `timeout-minutes` ends it and also
 * when a person or a newer run stops it. Only the time it ran tells the two
 * apart, and no job but a few very short ones has a limit under five minutes.
 *
 * **Example** (Tell a killed job from a stopped one)
 *
 * ```ts import.meta.vitest name="Tell a killed job from a stopped one"
 * import { ciRanToAKillLimit } from "@beep/repo-cli/commands/Ci"
 *
 * ciRanToAKillLimit("2026-12-24T12:00:00Z", "2026-12-24T12:07:01Z") // => true
 * ciRanToAKillLimit("2026-12-24T12:00:00Z", "2026-12-24T12:02:22Z") // => false
 * ```
 *
 * @param startedAt - When it started, or null when it never did.
 * @param completedAt - When it ended, or null when it has not.
 * @returns Whether it ran for five minutes or more.
 * @category predicates
 * @since 0.0.0
 */
export const ciRanToAKillLimit: {
  (completedAt: string | null): (startedAt: string | null) => boolean;
  (startedAt: string | null, completedAt: string | null): boolean;
} = dual(2, (startedAt: string | null, completedAt: string | null): boolean =>
  O.exists(ciTimestampSpanSeconds(startedAt, completedAt), (seconds) => seconds >= CI_RECOGNIZED_KILL_LIMIT_SECONDS)
);

/**
 * Project an Actions REST job row onto the record the job-shape classes read.
 *
 * **Example** (Classify a REST job row)
 *
 * ```ts
 * import { CiWorkflowJob, ciWorkflowJobShapeRecord } from "@beep/repo-cli/commands/Ci"
 *
 * const job = CiWorkflowJob.make({
 *   completed_at: null,
 *   conclusion: "failure",
 *   created_at: "2026-09-30T20:00:00Z",
 *   id: 1,
 *   name: "Heavy / Doctest",
 *   run_attempt: 1,
 *   run_id: 2,
 *   started_at: null,
 *   status: "completed",
 * })
 * console.log(ciWorkflowJobShapeRecord(job).databaseId) // 1
 * ```
 *
 * @param job - One job row from the Actions jobs REST endpoint.
 * @returns The same job as a {@link GithubJobRecord}.
 * @category mapping
 * @since 0.0.0
 */
export const ciWorkflowJobShapeRecord = (job: CiWorkflowJob): GithubJobRecord =>
  GithubJobRecord.make({
    conclusion: job.conclusion,
    databaseId: job.id,
    name: job.name,
    status: job.status,
    steps: A.map(job.steps, (step) => GithubJobStepRecord.make({ conclusion: step.conclusion, name: step.name })),
  });

const numberOrder = Order.Number;

/**
 * The median of a sample: the mean of the two middle values when their number is even.
 *
 * **Example** (Read an even sample)
 *
 * ```ts
 * import { ciMedianOf } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciMedianOf([400, 200, 300, 239])) // Some(269.5)
 * ```
 *
 * @param values - The sample, in any order.
 * @returns The median, or `None` for an empty sample.
 * @category utilities
 * @since 0.0.0
 */
export const ciMedianOf = (values: ReadonlyArray<number>): O.Option<number> =>
  pipe(A.sort(values, numberOrder), (sorted) => {
    const length = A.length(sorted);
    if (length === 0) {
      return O.none();
    }
    const middle = Math.floor(length / 2);
    return length % 2 === 0
      ? O.zipWith(
          O.fromNullishOr(sorted[middle - 1]),
          O.fromNullishOr(sorted[middle]),
          (left, right) => (left + right) / 2
        )
      : O.fromNullishOr(sorted[middle]);
  });

const decodeCiWorkflowJobsValue = S.decodeUnknownEffect(CiWorkflowJobsPage);

const GH_API_TRANSIENT_RETRY_COUNT = 4;

const GhApiTransientKind = LiteralKit(["transport", "secondary-rate-limit"]).pipe(
  $I.annoteSchema("GhApiTransientKind", {
    description: "Which transient class a failed GitHub API read belongs to; each class has its own backoff base.",
  })
);
type GhApiTransientKind = typeof GhApiTransientKind.Type;

const GH_API_TRANSIENT_BASE_DELAY: Record<GhApiTransientKind, Duration.Duration> = {
  transport: Duration.millis(250),
  "secondary-rate-limit": Duration.minutes(1),
};

const GH_API_TRANSPORT_STATUSES: ReadonlyArray<number> = [502, 503, 504];
const GH_API_TRANSPORT_REASON_PATTERNS: ReadonlyArray<RegExp> = [
  /bad record MAC/iu,
  /connection reset/iu,
  /unexpected EOF/iu,
  /\btimed out\b|\btimeout\b/iu,
];

const GH_API_SECONDARY_RATE_LIMIT_PATTERN = /secondary rate limit/iu;
const GH_API_RATE_LIMIT_STATUSES: ReadonlyArray<number> = [403, 429];

const hasStatusIn = (error: GitHubError, statuses: ReadonlyArray<number>): boolean =>
  O.exists(O.fromUndefinedOr(error.status), (status) => A.contains(statuses, status));

const isTransportFailure = (error: GitHubError): boolean =>
  error.status === undefined ||
  hasStatusIn(error, GH_API_TRANSPORT_STATUSES) ||
  A.some(GH_API_TRANSPORT_REASON_PATTERNS, (pattern) => pattern.test(error.reason));

const classifyGithubApiTransient = (error: GitHubError): O.Option<GhApiTransientKind> =>
  hasStatusIn(error, GH_API_RATE_LIMIT_STATUSES) && GH_API_SECONDARY_RATE_LIMIT_PATTERN.test(error.reason)
    ? O.some("secondary-rate-limit")
    : isTransportFailure(error)
      ? O.some("transport")
      : O.none();

/**
 * The ` (HTTP <status>)` a failed GitHub API call reports, or nothing when the call never got a status.
 *
 * **Example** (Name the status of a refused read)
 *
 * ```ts
 * import { githubStatusSuffix } from "@beep/repo-cli/commands/Ci"
 * import { GitHubError } from "@beep/github/GitHubError"
 *
 * console.log(githubStatusSuffix(GitHubError.notFound("GET /repos/{owner}/{repo}", "repository"))) // " (HTTP 404)"
 * ```
 *
 * @param error - The failed call.
 * @returns The status suffix the Ci failure messages carry.
 * @category formatting
 * @since 0.0.0
 */
export const githubStatusSuffix = (error: GitHubError): string =>
  O.match(O.fromUndefinedOr(error.status), {
    onNone: () => "",
    onSome: (status) => ` (HTTP ${status})`,
  });

const githubApiFailure = (endpoint: string, error: GitHubError): string =>
  `GitHub API ${endpoint} failed${githubStatusSuffix(error)}: ${error.reason}`;

class CiGhApiTransientExit extends S.TaggedError<CiGhApiTransientExit, { readonly brand: unique symbol }>(
  $I`CiGhApiTransientExit`
)(
  "CiGhApiTransientExit",
  { endpoint: S.String, kind: GhApiTransientKind, failure: S.String },
  $I.annoteError<CiGhApiTransientExit>("CiGhApiTransientExit", {
    description: "A failed GitHub API read classified as a transient transport or secondary-rate-limit failure.",
  })
) {}

const isCiGhApiTransientExit = P.isTagged("CiGhApiTransientExit");

const ghApiTransientBaseDelay = (error: CiCommandError | CiGhApiTransientExit): Duration.Duration =>
  isCiGhApiTransientExit(error) ? GH_API_TRANSIENT_BASE_DELAY[error.kind] : GH_API_TRANSIENT_BASE_DELAY.transport;

const ghApiTransientRetrySchedule: Schedule.Schedule<Duration.Duration, CiCommandError | CiGhApiTransientExit> =
  Schedule.fromStepWithMetadata(
    Effect.succeed((meta: Schedule.InputMetadata<CiCommandError | CiGhApiTransientExit>) => {
      const delay = Duration.millis(
        meta.input.pipe(ghApiTransientBaseDelay, Duration.toMillis) * 2 ** (meta.attempt - 1)
      );
      return Effect.succeed<[Duration.Duration, Duration.Duration]>([delay, delay]);
    })
  ).pipe(
    Schedule.modifyDelay(({ duration }) =>
      Effect.map(Random.next, (random) => Duration.millis(Duration.toMillis(duration) * (1 + 0.2 * random)))
    )
  );

const ghApiJsonAttempt = Effect.fn("Ci.ghApiAttempt")(function* (
  endpoint: string
): Effect.fn.Return<unknown, CiCommandError | CiGhApiTransientExit, GitHubClient | Repo> {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  return yield* client.requestDecoded(`GET /${endpoint}`, { owner, repo }, S.Unknown).pipe(
    Effect.mapError((error) =>
      O.match(classifyGithubApiTransient(error), {
        onNone: () => CiCommandError.make({ message: githubApiFailure(endpoint, error) }),
        onSome: (kind) => CiGhApiTransientExit.make({ endpoint, kind, failure: githubApiFailure(endpoint, error) }),
      })
    )
  );
});

/**
 * Read one GitHub REST endpoint as JSON, retrying transient transport and
 * secondary-rate-limit failures.
 *
 * **Details**
 *
 * `{owner}` and `{repo}` in the endpoint resolve from the `Repo` service; a
 * query string stays part of the endpoint. The read goes through the
 * `@beep/github` `GitHubClient` with the kit's own retry turned off, so the
 * decision table here is the only one: a 502/503/504, a failure with no status,
 * or a broken-connection reason retries from 250ms; a 403/429 carrying GitHub's
 * secondary rate limit message retries from one minute; both double with
 * upward jitter, five attempts in total. Any other failure fails at once as a
 * {@link CiCommandError}.
 *
 * **Example** (Build a run lookup)
 *
 * ```ts
 * import { ghApiJson } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect";
 *
 * const program = ghApiJson("repos/{owner}/{repo}/actions/runs/1")
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param endpoint - REST endpoint path, without the leading slash.
 * @returns The decoded JSON body.
 * @category use-cases
 * @since 0.0.0
 */
export const ghApiJson = Effect.fn("Ci.ghApi")(function* (
  endpoint: string
): Effect.fn.Return<unknown, CiCommandError, GitHubClient | Repo> {
  return yield* ghApiJsonAttempt(endpoint).pipe(
    Effect.retry({
      schedule: ghApiTransientRetrySchedule,
      times: GH_API_TRANSIENT_RETRY_COUNT,
      while: isCiGhApiTransientExit,
    }),
    Effect.catchTag("CiGhApiTransientExit", (exit) =>
      CiCommandError.make({
        message: `${exit.failure} on every one of ${GH_API_TRANSIENT_RETRY_COUNT + 1} attempts (${exit.kind})`,
      })
    )
  );
});

/**
 * The GitHub client and repository the Ci commands read through, resolved from `cwd`.
 *
 * **Details**
 *
 * The client speaks as the identity `selectGithubIdentity` picks
 * (`BEEP_GH_TOKEN_REF`, the App triple, else `gh auth token`, which under
 * Actions reads the workflow's `GH_TOKEN`), with the kit's retry off because
 * {@link ghApiJson} owns the transient decision table. The repository is
 * `GH_REPO` or the checkout's `origin`, the two places `gh` resolved
 * `{owner}/{repo}` from. Identity failures become {@link CiCommandError}.
 *
 * **Example** (Build the Ci GitHub layer)
 *
 * ```ts
 * import { layerCiGithub } from "@beep/repo-cli/commands/Ci"
 * import * as Layer from "effect/Layer";
 *
 * console.log(Layer.isLayer(layerCiGithub(".")))
 * ```
 *
 * @param cwd - The checkout whose identity and remote are used.
 * @returns A layer providing `GitHubClient` and `Repo`.
 * @category layers
 * @since 0.0.0
 */
export const layerCiGithub = (
  cwd: string
): Layer.Layer<GitHubClient | Repo, CiCommandError, ChildProcessSpawner.ChildProcessSpawner> =>
  O.none<string>().pipe(
    selectGithubIdentity,
    Effect.map((identity) =>
      Layer.mergeAll(
        layerGithubClientFor(GithubClientRequest.make({ identity, cwd }), { retry: "off" }),
        layerGithubRepoFor(cwd)
      )
    ),
    Layer.unwrap,
    Layer.catchTag("GithubIdentityError", (error) =>
      Layer.effectContext<GitHubClient | Repo, CiCommandError, never>(
        CiCommandError.make({ message: error.message }).pipe(Effect.fail)
      )
    )
  );

/**
 * Run a program with {@link layerCiGithub} built for its own scope.
 *
 * **Example** (Provide the client to a read)
 *
 * ```ts
 * import { ghApiJson, withCiGithub } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect";
 *
 * console.log(Effect.isEffect(ghApiJson("repos/{owner}/{repo}").pipe(withCiGithub("."))))
 * ```
 *
 * @param cwd - The checkout whose identity and remote are used.
 * @returns A function providing `GitHubClient` and `Repo` to a program.
 * @category layers
 * @since 0.0.0
 */
export const withCiGithub =
  (cwd: string) =>
  <A, E, R>(
    program: Effect.Effect<A, E, R>
  ): Effect.Effect<A, E | CiCommandError, Exclude<R, GitHubClient | Repo> | ChildProcessSpawner.ChildProcessSpawner> =>
    Effect.flatMap(Layer.build(layerCiGithub(cwd)), (context) => Effect.provideContext(program, context)).pipe(
      Effect.scoped
    );

/**
 * The GitHub reads the workflow job collector makes.
 *
 * **Example** (Name the client operation)
 *
 * ```ts
 * import type { CiWorkflowJobsClientShape } from "@beep/repo-cli/commands/Ci"
 *
 * const operation = <K extends keyof CiWorkflowJobsClientShape>(name: K): K => name
 * console.log(operation("getJson"))
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export interface CiWorkflowJobsClientShape {
  readonly getJson: (endpoint: string) => Effect.Effect<unknown, CiCommandError>;
}

/**
 * Service tag for paginated workflow job reads.
 *
 * **Example** (Access the client service)
 *
 * ```ts
 * import { CiWorkflowJobsClient } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(Effect.service(CiWorkflowJobsClient)))
 * ```
 *
 * @category clients
 * @since 0.0.0
 */
export class CiWorkflowJobsClient extends Context.Service<CiWorkflowJobsClient, CiWorkflowJobsClientShape>()(
  $I`CiWorkflowJobsClient`
) {}

/**
 * Build a {@link CiWorkflowJobsClient} over the provided GitHub client and repo.
 *
 * **Example** (Reference the constructor)
 *
 * ```ts
 * import { makeCiWorkflowJobsClient } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof makeCiWorkflowJobsClient)
 * ```
 *
 * @returns A client whose reads use the ambient `GitHubClient` and `Repo`.
 * @category clients
 * @since 0.0.0
 */
export const makeCiWorkflowJobsClient = Effect.fn("CiWorkflowJobsClient.make")(function* () {
  const context = yield* Effect.context<GitHubClient | Repo>();
  return CiWorkflowJobsClient.of({
    getJson: Effect.fn("CiWorkflowJobsClient.getJson")((endpoint) =>
      ghApiJson(endpoint).pipe(Effect.provideContext(context))
    ),
  });
});

const CI_WORKFLOW_JOBS_PAGE_SIZE = 100;
const CI_WORKFLOW_JOBS_FALLBACK_PAGE_SIZE = 30;

const collectCiWorkflowJobPages = Effect.fn("Ci.collectCiWorkflowJobPages")(function* (
  runId: number,
  attempt: number,
  perPage: number,
  pageNumber = 1,
  collected: ReadonlyArray<CiWorkflowJob> = A.empty()
): Effect.fn.Return<ReadonlyArray<CiWorkflowJob>, CiCommandError, CiWorkflowJobsClient> {
  const github = yield* CiWorkflowJobsClient;
  const json = yield* github.getJson(
    `repos/{owner}/{repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=${perPage}&page=${pageNumber}`
  );
  const page = yield* decodeCiWorkflowJobsValue(json).pipe(
    CiCommandError.mapError(`Failed to decode jobs page ${pageNumber} for run ${runId}.`)
  );
  const jobs = A.appendAll(collected, page.jobs);
  if (A.length(jobs) >= page.total_count) {
    return jobs;
  }
  return yield* A.match(page.jobs, {
    onEmpty: () =>
      CiCommandError.make({
        message: `Jobs pagination for run ${runId} ended after ${A.length(jobs)} of ${page.total_count} jobs.`,
      }),
    onNonEmpty: () => collectCiWorkflowJobPages(runId, attempt, perPage, pageNumber + 1, jobs),
  });
});

const workflowJobAttemptKey = (job: CiWorkflowJob): string => `${job.id}:${job.run_attempt}`;

/**
 * Read one workflow run's jobs attempt by attempt and union them.
 *
 * **Details**
 *
 * The `filter=all` listing of a large rerun pages through every attempt at
 * once, and on runs such as 42646019844 (three attempts, 180 jobs) its pages
 * fail with HTTP 502 often enough that the transient retries run out. The
 * per-attempt endpoint lists at most one attempt's jobs per read, and the union
 * de-duplicated by `(id, run_attempt)` equals the `filter=all` set whenever
 * that one succeeds (22 of 22 tuples on run 42655574858). An attempt whose
 * 100-job pages fail after every transient retry is read again in pages of 30,
 * which GitHub serves when the larger payload keeps returning 502 (run
 * 42669948388, attempts 2 and 3). An attempt that still fails is returned in
 * `partialReads` instead of
 * failing the run, so a reader can refuse the incomplete run rather than drop
 * it.
 *
 * **Example** (Prepare a per-attempt read)
 *
 * ```ts
 * import { collectCiWorkflowRunAttemptJobs } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(collectCiWorkflowRunAttemptJobs(42646019844, 3)))
 * ```
 *
 * @param runId - Run whose attempts are read and named in any partial read.
 * @param runAttempt - The run's latest attempt number; attempts 1 through it are read.
 * @returns The de-duplicated union of every readable attempt plus each failed attempt read.
 * @category use-cases
 * @since 0.0.0
 */
export const collectCiWorkflowRunAttemptJobs = Effect.fn("Ci.collectCiWorkflowRunAttemptJobs")(function* (
  runId: number,
  runAttempt: number
): Effect.fn.Return<CiWorkflowRunAttemptJobs, never, CiWorkflowJobsClient> {
  const attempts = A.makeBy(Math.max(1, Math.trunc(runAttempt)), (index) => index + 1);
  const reads = yield* Effect.forEach(
    attempts,
    (attempt) =>
      collectCiWorkflowJobPages(runId, attempt, CI_WORKFLOW_JOBS_PAGE_SIZE).pipe(
        Effect.catch(() => collectCiWorkflowJobPages(runId, attempt, CI_WORKFLOW_JOBS_FALLBACK_PAGE_SIZE)),
        Effect.map((jobs) => ({ attempt, jobs, failure: O.none<string>() })),
        Effect.catch((error: CiCommandError) =>
          Effect.succeed({ attempt, jobs: A.empty<CiWorkflowJob>(), failure: O.some(error.message) })
        )
      ),
    { concurrency: 1 }
  );
  const union = A.reduce(
    A.flatMap(reads, (read) => read.jobs),
    { jobs: A.empty<CiWorkflowJob>(), seen: HashSet.empty<string>() },
    (collected, job) =>
      HashSet.has(collected.seen, workflowJobAttemptKey(job))
        ? collected
        : {
            jobs: A.append(collected.jobs, job),
            seen: HashSet.add(collected.seen, workflowJobAttemptKey(job)),
          }
  );
  return CiWorkflowRunAttemptJobs.make({
    jobs: union.jobs,
    partialReads: A.getSomes(
      A.map(reads, (read) =>
        O.map(read.failure, (message) => CiWorkflowPartialRead.make({ attempt: read.attempt, message, runId }))
      )
    ),
  });
});
