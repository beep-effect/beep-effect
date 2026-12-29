/**
 * `beep ci failures --run <id> | --pr <n>`: each failed job's verdict and
 * failures, one command away (decision `agent-surface`).
 *
 * **Details**
 *
 * The run's jobs are read as a gate report by the CI-job adapter. A failed job
 * whose task-outcome artifact carries readable gate reports, at least one of
 * them red and each red one naming what failed, prints those reports' agent
 * consoles, and no log is fetched. Any other failed job's log, that of a job
 * whose reports all passed or whose lane only recorded that it errored
 * included, is read through the merge loop's log route
 * (`readYeetFailedJobLog`): the causes its failing region names
 * ({@link ciFailureCauses}) and the region's last lines, or else the region
 * itself, print within core's agent budget, verdict first and last, and the
 * log is saved under `.beep/gates/run/` with the run's record, named
 * by path and size and labelled with what it holds: the failing steps
 * `--log-failed` returned, or the whole job log. Logs past the run's
 * {@link CiRunLogCharsMax} are not saved; their jobs still print. A log whose failing step
 * cannot be bounded prints one line with the saved path. Every GitHub request
 * is REST through `GitHubClient`, so the budget ledger records it; none is
 * GraphQL. For a pull request, each workflow's newest failed or unfinished run
 * on the head is read, even past a newer green one: a later label's run passes
 * by skipping the lanes an earlier run reported red.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RecordPaths } from "@beep/gate-report/ConsoleDocument";
import { GateRecord } from "@beep/gate-report/GateRecord";
import { ItemKey } from "@beep/gate-report/ItemKey";
import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo } from "@beep/github/Repo";
import { $RepoCliId } from "@beep/identity/packages";
import { RecordTarget, recordLocation } from "@beep/repo-gate-record/GatePaths";
import { GateRecordStore } from "@beep/repo-gate-record/GateRecordStore";
import { agentBudget, ConsoleRequest, ConsoleSettings, makeGateConsole } from "@beep/repo-gate-run/GateConsole";
import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { constant, dual, flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { GithubClientRequest, layerGithubClientFor, layerGithubRepoFor } from "../../internal/github/GithubIdentity.ts";
import { YEET_GH_LOGIN_IDENTITY } from "../Yeet/internal/GhOps.ts";
import { readYeetFailedJobLog, YeetJobLogRead } from "../Yeet/internal/MonitorLoop.ts";
import { CiCommandError, reportCiCommandError } from "./Ci.errors.ts";
import { CiFailureCause, ciFailureCauses, ciLastStepOutput, outsideTestRuns } from "./CiFailureCause.ts";
import { downloadFeedArtifact, FeedArtifact, FeedArtifactRef } from "./CiFeedArtifact.ts";
import {
  CI_RUN_GATE,
  CiRunGateInput,
  CiRunJob,
  CiRunView,
  CiWorkflowRun,
  CiWorkflowRunsPage,
  ciJobIsRed,
  ciRunGateReport,
} from "./CiJobAdapter.ts";
import { taskOutcomeArtifactPrefix } from "./CiTaskOutcomes.ts";
import { stripGithubLogEscapes } from "./FlakeClass.ts";
import { GITHUB_JOB_LOG_MAX_CHARS } from "./JobLog.ts";
import { ciRanToAKillLimit } from "./WorkflowJobs.ts";
import type { Item } from "@beep/gate-report/Item";
import type { RunOutcome } from "@beep/gate-report/Vocabulary";
import type { CliReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { FeedReport } from "./CiFeedArtifact.ts";

const $I = $RepoCliId.create("commands/Ci/CiFailures");

/**
 * The most task-outcome artifacts one run's failed jobs download to find
 * their gate reports.
 *
 * **Example** (Cap the downloads)
 *
 * ```ts
 * import { FAILED_JOB_ARTIFACT_DOWNLOADS_MAX } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(FAILED_JOB_ARTIFACT_DOWNLOADS_MAX) // 8
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const FAILED_JOB_ARTIFACT_DOWNLOADS_MAX = 8;

/**
 * The most log characters one run's failed jobs keep in memory and save.
 *
 * **Details**
 *
 * From the job whose log passes the total on, each job still prints its
 * verdict and failing region; only its log is left out of the saved file.
 *
 * **Example** (Read the default)
 *
 * ```ts
 * import { CiRunLogCharsMax } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.runSync(CiRunLogCharsMax)) // 67108864
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const CiRunLogCharsMax: Context.Reference<number> = Context.Reference<number>($I`CiRunLogCharsMax`, {
  defaultValue: () => GITHUB_JOB_LOG_MAX_CHARS,
});

/**
 * **Example** (Target a run)
 *
 * ```ts
 * import { CiFailuresTarget } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiFailuresTarget.cases.RunTarget.make({ runId: 9 })._tag) // "RunTarget"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiFailuresTarget = S.TaggedUnion({
  RunTarget: { runId: S.Int },
  PullTarget: { number: S.Int },
}).pipe(
  $I.annoteSchema("CiFailuresTarget", {
    description: "One workflow run, or a pull request whose head's newest runs are read.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CiFailuresTarget = typeof CiFailuresTarget.Type;

const PullHead = S.Struct({ head: S.Struct({ sha: S.String }) });
const decodeRunJobs = S.decodeUnknownEffect(S.Array(CiRunJob));
const decodeRunArtifacts = S.decodeUnknownEffect(S.Array(FeedArtifactRef));

type Github = GitHubClient | Repo;

const FAILED_RUN_CONCLUSIONS = ["failure", "timed_out"];

const newestFirst = Order.flip(Order.mapInput(Order.Number, (run: CiWorkflowRun) => run.id));

const newestOfEachWorkflow = A.dedupeWith(
  (left: CiWorkflowRun, right: CiWorkflowRun) => left.workflow_id === right.workflow_id
);

const wasCancelled = ({ conclusion }: Pick<CiRunJob, "conclusion">): boolean => O.contains(conclusion, "cancelled");

const headRunsWorthReading = (runs: ReadonlyArray<CiWorkflowRun>): ReadonlyArray<CiWorkflowRun> => {
  const sorted = A.sort(runs, newestFirst);
  const failedOrRunning = A.filter(
    sorted,
    (run) =>
      O.exists(run.conclusion, (conclusion) => A.contains(FAILED_RUN_CONCLUSIONS, conclusion)) ||
      run.status !== "completed"
  );
  const cancelledAndNotReplaced = A.filter(newestOfEachWorkflow(sorted), wasCancelled);
  return A.sort(A.appendAll(newestOfEachWorkflow(failedOrRunning), cancelledAndNotReplaced), newestFirst);
};

const targetRuns = Effect.fn("CiFailures.targetRuns")(function* (target: CiFailuresTarget) {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  return yield* CiFailuresTarget.match(target, {
    RunTarget: ({ runId }) =>
      client
        .requestDecoded(
          "GET /repos/{owner}/{repo}/actions/runs/{run_id}",
          { owner, repo, run_id: runId },
          CiWorkflowRun
        )
        .pipe(Effect.map(flow(CiWorkflowRun.make, A.of))),
    PullTarget: ({ number }) =>
      client
        .requestDecoded("GET /repos/{owner}/{repo}/pulls/{pull_number}", { owner, repo, pull_number: number }, PullHead)
        .pipe(
          Effect.flatMap((pull) =>
            client.requestDecoded(
              "GET /repos/{owner}/{repo}/actions/runs",
              { owner, repo, head_sha: pull.head.sha, per_page: 100 },
              CiWorkflowRunsPage
            )
          ),
          Effect.map((page) => headRunsWorthReading(A.map(page.workflow_runs, (run) => CiWorkflowRun.make(run))))
        ),
  }).pipe(CiCommandError.mapError("Failed to read the target's workflow runs."));
});

const runView = (run: CiWorkflowRun): CiRunView =>
  CiRunView.make({
    id: run.id,
    attempt: run.run_attempt ?? 1,
    workflow: run.name ?? `workflow ${run.workflow_id}`,
    headSha: run.head_sha,
    branch: O.flatMap(O.fromNullishOr(run.head_branch), O.liftPredicate(Str.isNonEmpty)),
    createdAt: run.created_at,
  });

const runJobs = Effect.fn("CiFailures.runJobs")(function* (runId: number) {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  return yield* client
    .paginate("GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs", { owner, repo, run_id: runId })
    .pipe(Effect.flatMap(decodeRunJobs), CiCommandError.mapError(`Failed to read run ${runId}'s jobs.`));
});

const runArtifacts = Effect.fn("CiFailures.runArtifacts")(function* (runId: number) {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  return yield* client
    .paginate("GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts", { owner, repo, run_id: runId })
    .pipe(Effect.flatMap(decodeRunArtifacts), CiCommandError.mapError(`Failed to list run ${runId}'s artifacts.`));
});

const tokens = (text: string): HashSet.HashSet<string> =>
  HashSet.fromIterable(A.filter(Str.split(Str.toLowerCase(text), /[^a-z0-9]+/u), Str.isNonEmpty));

const overlap = (left: HashSet.HashSet<string>, right: HashSet.HashSet<string>): number =>
  HashSet.size(HashSet.intersection(left, right));

const recordJoins = (feed: FeedArtifact, job: CiRunJob): boolean =>
  feed.record.job === job.name || Str.startsWith(`${feed.record.job} / `)(job.name);

/**
 * **Example** (Nothing to rank)
 *
 * ```ts
 * import { FeedArtifactRanking } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(FeedArtifactRanking.make({ prefix: "task-outcomes-9-1-", artifacts: [], jobs: [] }).prefix)
 * // "task-outcomes-9-1-"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FeedArtifactRanking extends S.Opaque<FeedArtifactRanking, { readonly brand: unique symbol }>()(
  S.Struct({ prefix: S.String, artifacts: S.Array(FeedArtifactRef), jobs: S.Array(CiRunJob) }).pipe(
    $I.annoteSchema("FeedArtifactRanking", {
      description: "A run attempt's artifact prefix, its artifacts and its failed jobs, to rank for download.",
    })
  )
) {}

/**
 * Rank a run's task-outcome artifacts for its failed jobs: those sharing a
 * word with a failed job's name, most shared first, at most
 * {@link FAILED_JOB_ARTIFACT_DOWNLOADS_MAX}.
 *
 * **Details**
 *
 * An artifact's `<job>-<partition>` key is the workflow's job id, not the
 * name GitHub lists, so the key only orders the downloads: a job is joined to
 * an artifact by the job its record names.
 *
 * **Example** (Rank one artifact)
 *
 * ```ts
 * import { CiRunJob, FeedArtifactRanking, FeedArtifactRef, rankFeedArtifacts } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const job = CiRunJob.make({ id: 7, name: "Test Unit (unit-a)", status: "completed", conclusion: O.some("failure"), steps: O.none() })
 * const artifact = FeedArtifactRef.make({ id: 1, name: "task-outcomes-9-1-test-unit-shard-unit-a", expired: false, size_in_bytes: 9 })
 * console.log(rankFeedArtifacts(FeedArtifactRanking.make({ prefix: "task-outcomes-9-1-", artifacts: [artifact], jobs: [job] })).length) // 1
 * ```
 *
 * @param input - The run attempt's artifact prefix, its artifacts and its failed jobs.
 * @returns The artifacts to download, in order.
 * @category utilities
 * @since 0.0.0
 */
export const rankFeedArtifacts = ({ prefix, artifacts, jobs }: FeedArtifactRanking): ReadonlyArray<FeedArtifactRef> => {
  const jobTokens = A.map(jobs, (job) => tokens(job.name));
  const scored = A.map(
    A.filter(artifacts, (artifact) => Str.startsWith(prefix)(artifact.name) && !artifact.expired),
    (artifact) => {
      const key = tokens(Str.slice(prefix.length)(artifact.name));
      return { artifact, score: A.reduce(jobTokens, 0, (best, words) => Math.max(best, overlap(key, words))) };
    }
  );
  return pipe(
    A.filter(scored, ({ score }) => score > 0),
    A.sort(Order.flip(Order.mapInput(Order.Number, ({ score }: { readonly score: number }) => score))),
    A.map(({ artifact }) => artifact),
    A.take(FAILED_JOB_ARTIFACT_DOWNLOADS_MAX)
  );
};

const feedsForJobs = Effect.fn("CiFailures.feedsForJobs")(function* (run: CiRunView, jobs: ReadonlyArray<CiRunJob>) {
  const artifacts = yield* runArtifacts(run.id).pipe(Effect.orElseSucceed(A.empty<FeedArtifactRef>));
  const ranked = rankFeedArtifacts(
    FeedArtifactRanking.make({ prefix: taskOutcomeArtifactPrefix(run.id, run.attempt), artifacts, jobs })
  );
  return yield* Effect.reduce(ranked, A.empty<FeedArtifact>, (feeds, artifact) =>
    A.every(jobs, (job) => A.some(feeds, (feed) => recordJoins(feed, job)))
      ? Effect.succeed(feeds)
      : downloadFeedArtifact(artifact, () => true).pipe(
          Effect.map((feed) => A.append(feeds, feed)),
          Effect.orElseSucceed(() => feeds)
        )
  );
});

/**
 * How one failed job was read: through its uploaded gate reports, or through
 * its log.
 *
 * **Details**
 *
 * A job whose artifact indexes a report that could not be read is read
 * through its log, with that artifact kept as `partial` so its readable
 * reports and the unreadable paths are still shown. So is a job whose reports
 * all passed, or whose lane recorded only that it errored, since none of them
 * says why it failed. `causes` are the ones the log names. `kept` is false when
 * the run's logs passed {@link CiRunLogCharsMax}: only an excerpt of the
 * failing region is left, and the raw log is not saved.
 *
 * **Example** (A job read through its log)
 *
 * ```ts
 * import { CiJobReading, CiRunJob } from "@beep/repo-cli/commands/Ci"
 * import { YeetJobLogRead } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const job = CiRunJob.make({ id: 7, name: "Lint", status: "completed", conclusion: O.some("failure"), steps: O.none() })
 * const reading = CiJobReading.cases.Logged.make({ job, log: YeetJobLogRead.cases.Unreadable.make({}), partial: O.none() })
 * console.log(reading._tag) // "Logged"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiJobReading = S.TaggedUnion({
  Reported: { job: CiRunJob, feed: FeedArtifact },
  Logged: {
    job: CiRunJob,
    log: YeetJobLogRead,
    partial: S.OptionFromOptionalKey(FeedArtifact),
    causes: S.Array(CiFailureCause).pipe(S.withConstructorDefault(Effect.succeed(A.empty<CiFailureCause>()))),
    kept: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(true))),
  },
}).pipe(
  $I.annoteSchema("CiJobReading", {
    description: "A failed job read through its uploaded gate reports, or through its log.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CiJobReading = typeof CiJobReading.Type;

type JobReading = CiJobReading;

const joinedFeed = (feeds: ReadonlyArray<FeedArtifact>, job: CiRunJob): O.Option<FeedArtifact> =>
  A.findFirst(feeds, (feed) => recordJoins(feed, job));

const GREEN_OUTCOMES: ReadonlyArray<RunOutcome> = ["all-pass", "warnings-only"];

const isRed = (found: FeedReport): boolean => !A.contains(GREEN_OUTCOMES, found.record.report.outcome);

const isErroredFault = ({ key }: Item): boolean => ItemKey.guards.FaultKey(key) && key.name === "errored";

const onlyErrored = (found: FeedReport): boolean => A.some(found.record.report.items, isErroredFault);

const hasRed = (feed: FeedArtifact): boolean => A.isReadonlyArrayEmpty(feed.unreadable) && A.some(feed.reports, isRed);

const explainsTheRed = (feed: FeedArtifact): boolean => hasRed(feed) && !A.some(feed.reports, onlyErrored);

const carriesReports = (feed: FeedArtifact): boolean =>
  A.isReadonlyArrayNonEmpty(feed.reports) || A.isReadonlyArrayNonEmpty(feed.unreadable);

const agentConsole = makeGateConsole(ConsoleSettings.make({ audience: "agent" }));

const consoleLines = (request: ConsoleRequest): A.NonEmptyReadonlyArray<string> =>
  Str.split(agentConsole.render(request).text, "\n");

const rawLogOf: (log: YeetJobLogRead) => O.Option<string> = YeetJobLogRead.match({
  LogFailed: ({ raw }) => O.some(raw),
  EndpointRegion: ({ raw }) => O.some(raw),
  EndpointUnbounded: ({ raw }) => O.some(raw),
  Unreadable: () => O.none(),
});

const regionOf: (log: YeetJobLogRead) => O.Option<string> = YeetJobLogRead.match({
  LogFailed: ({ output }) => O.some(output),
  EndpointRegion: ({ region }) => O.some(region),
  EndpointUnbounded: () => O.none(),
  Unreadable: () => O.none(),
});

const verdictLines = (feed: FeedArtifact): ReadonlyArray<string> =>
  A.map(feed.reports, (found) => A.headNonEmpty(consoleLines(ConsoleRequest.make({ report: found.record.report }))));

const reportVerdicts = (feed: FeedArtifact): string => A.join(verdictLines(feed), "\n");

const detailOf: (reading: JobReading) => O.Option<string> = CiJobReading.match({
  Reported: ({ feed }) => O.some(reportVerdicts(feed)),
  Logged: ({ log, causes }) =>
    A.isReadonlyArrayNonEmpty(causes)
      ? O.some(A.join(causeLines(causes, agentBudget.maxChars / 2), "\n"))
      : regionOf(log),
});

const cutLine = (line: string): string =>
  line.length <= agentBudget.maxLineChars ? line : `${Str.takeLeft(line, agentBudget.maxLineChars - 3)}...`;

/**
 * Keep the error lines and the tail of a failing region within core's agent
 * budget, every line cut to its line limit, around a frame of `frameChars`
 * characters.
 *
 * **Details**
 *
 * The lines left out are counted on one leading line that names the saved log.
 * A lane that keeps going after its first red (Doctest over every package)
 * prints the cause far above its exit, so the first error lines among those
 * left out follow that count, in at most half of the room; the tail takes the
 * rest. When even the count does not fit beside the frame, no line is returned,
 * so the frame and region together never pass `agentBudget.maxChars`.
 *
 * **Example** (A region that fits)
 *
 * ```ts
 * import { boundFailingRegion } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(boundFailingRegion("boom", 100)) // ["boom"]
 * console.log(boundFailingRegion(100)("boom")) // ["boom"]
 * ```
 *
 * @param region - The failing lines isolated from a job log, oldest first.
 * @param frameChars - Characters the surrounding lines take.
 * @returns The region's lines that fit.
 * @category utilities
 * @since 0.0.0
 */
export const boundFailingRegion: {
  (frameChars: number): (region: string) => ReadonlyArray<string>;
  (region: string, frameChars: number): ReadonlyArray<string>;
} = dual(2, (region: string, frameChars: number): ReadonlyArray<string> => {
  const lines = A.map(Str.split(stripGithubLogEscapes(region), "\n"), cutLine);
  const room = agentBudget.maxChars - frameChars;
  const all = tailWithin(lines, room);
  if (all.length === lines.length) {
    return all;
  }
  return O.getOrElse(errorsAndTail(lines, room), () => countedTail(lines, room));
});

const CAUSE_TAIL_CHARS_MAX = agentBudget.maxChars / 16;

const FAILED_STEP_PATTERN = /^\[beep-cli\] {3}(\S+: exit [1-9]\d*)$/u;

const CAUSE_INDENT = "  ";

const MORE_CAUSES_CHARS_MAX = 40;

const UNATTRIBUTED_ERRORS_CHARS_MAX = agentBudget.maxChars / 4;

const UNATTRIBUTED_ERRORS_LINE = "... first error lines outside those causes:";

const causeLines = (causes: ReadonlyArray<CiFailureCause>, room: number): ReadonlyArray<string> => {
  const start = { lines: A.empty<string>(), room: room - MORE_CAUSES_CHARS_MAX, left: causes.length, skipped: 0 };
  const { lines, skipped } = A.reduce(causes, start, (state, cause) => {
    const printed = oneCauseLines(cause, state.room / state.left);
    return {
      lines: A.appendAll(state.lines, printed),
      room: state.room - linesChars(printed),
      left: state.left - 1,
      skipped: state.skipped + (A.isReadonlyArrayEmpty(printed) ? 1 : 0),
    };
  });
  return skipped > 0 ? A.append(lines, `... ${skipped} more causes in the log`) : lines;
};

const oneCauseLines = (cause: CiFailureCause, room: number): ReadonlyArray<string> => {
  const heading = cutLine(`cause ${cause.source}:`);
  const indented = A.map((line: string) => cutLine(`${CAUSE_INDENT}${line}`));
  const lines = indented(cause.lines);
  const whole = [heading, ...lines, ...(cause.omitted > 0 ? [leftOutLine(cause.omitted)] : [])];
  if (linesChars(whole) <= room) return whole;
  const beside = room - heading.length - leftOutLine(lines.length + cause.omitted).length - 2;
  const kept = A.isReadonlyArrayNonEmpty(cause.findings)
    ? headWithin(indented(cause.findings), beside)
    : tailWithin(lines, beside);
  return beside < 0 ? A.empty<string>() : [heading, ...kept, leftOutLine(lines.length - kept.length + cause.omitted)];
};

const leftOutLine = (dropped: number): string => `${CAUSE_INDENT}... ${dropped} more lines of it in the log`;

const failedStep = (line: string) =>
  O.flatMap(Str.match(FAILED_STEP_PATTERN)(line), (match) => O.fromNullishOr(match[1]));

const causesAndTail = (causes: ReadonlyArray<CiFailureCause>, region: string, room: number): ReadonlyArray<string> => {
  const lines = A.map(Str.split(stripGithubLogEscapes(region), "\n"), cutLine);
  const outside = errorsOutside(causes, lines);
  const named = causeLines(causes, room - CAUSE_TAIL_CHARS_MAX - linesChars(outside));
  const steps = A.dedupe(A.getSomes(A.map(lines, failedStep)));
  if (A.isReadonlyArrayNonEmpty(steps)) {
    return [...named, ...outside, cutLine(`failed steps: ${A.join(steps, ", ")}`)];
  }
  const tail = tailWithin(lines, CAUSE_TAIL_CHARS_MAX - lastLinesLine(lines.length).length - 1);
  return [...named, ...outside, lastLinesLine(tail.length), ...tail];
};

const errorsOutside = (causes: ReadonlyArray<CiFailureCause>, lines: ReadonlyArray<string>): ReadonlyArray<string> => {
  if (A.some(causes, (cause) => cause.attributed)) return A.empty<string>();
  const shown = HashSet.fromIterable(
    A.map(
      A.flatMap(causes, (cause) => cause.lines),
      cutLine
    )
  );
  const errors = headWithin(
    A.filter(errorLines(lines), (line) => !HashSet.has(shown, line) && O.isNone(failedStep(line))),
    UNATTRIBUTED_ERRORS_CHARS_MAX
  );
  return A.isReadonlyArrayNonEmpty(errors) ? [UNATTRIBUTED_ERRORS_LINE, ...errors] : errors;
};

const countedTail = (lines: ReadonlyArray<string>, room: number): ReadonlyArray<string> => {
  const kept = tailWithin(lines, room - omissionLine(lines.length).length - 1);
  const omission = omissionLine(lines.length - kept.length);
  return omission.length + 1 <= room ? A.prepend(kept, omission) : A.empty<string>();
};

const ERROR_LINE_PATTERN =
  /\berror TS\d+\b|\bERROR\b|\b[A-Za-z]*(?:Error|error): |^\s*(?:\S+:\s+)?(?:[✗×]|FAIL\b)|: failed in |: exit [1-9]\d*$/u;

const errorsAndTail = (lines: ReadonlyArray<string>, room: number): O.Option<ReadonlyArray<string>> => {
  const captions = linesChars([errorsOmissionLine(lines.length), lastLinesLine(lines.length)]);
  const free = room - captions;
  const shared = tailWithin(lines, free / 2);
  const errors = headWithin(errorLines(A.dropRight(lines, shared.length)), free / 2);
  const tail = tailWithin(lines, free - linesChars(errors));
  const dropped = A.dropRight(lines, tail.length);
  const beyondTail = A.filter(errors, (line) => A.contains(dropped, line));
  return A.isReadonlyArrayEmpty(beyondTail)
    ? O.none()
    : O.some([errorsOmissionLine(dropped.length), ...beyondTail, lastLinesLine(tail.length), ...tail]);
};

const errorLines = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.dedupe(A.filter(lines, (line) => ERROR_LINE_PATTERN.test(line)));

const errorsOmissionLine = (dropped: number): string => `${omissionLine(dropped)}; first error lines among them:`;

const lastLinesLine = (kept: number): string => `... last ${kept} lines:`;

const omissionLine = (dropped: number): string => `... ${dropped} earlier lines not shown`;

const tailWithin = (lines: ReadonlyArray<string>, room: number): ReadonlyArray<string> =>
  A.reduceRight(lines, { lines: A.empty<string>(), chars: 0, full: false }, (state, line) =>
    state.full || state.chars + line.length + 1 > room
      ? { ...state, full: true }
      : { lines: A.prepend(state.lines, line), chars: state.chars + line.length + 1, full: false }
  ).lines;

const headWithin = (lines: ReadonlyArray<string>, room: number): ReadonlyArray<string> =>
  A.reverse(tailWithin(A.reverse(lines), room));

const savedLogLabel: (log: YeetJobLogRead) => string = YeetJobLogRead.match({
  LogFailed: ({ truncated }) =>
    truncated
      ? "failing steps only (gh run view --log-failed), truncated"
      : "failing steps only (gh run view --log-failed)",
  EndpointRegion: () => "whole job log",
  EndpointUnbounded: () => "whole job log",
  Unreadable: () => "no log",
});

type LogSection = { readonly label: string; readonly raw: string };

const logSectionOf: (reading: JobReading) => O.Option<LogSection> = CiJobReading.match({
  Reported: () => O.none(),
  Logged: ({ job, log, kept }) =>
    O.map(rawLogOf(log), (raw) => ({
      label: `==> job ${job.name} (${job.id}): ${kept ? savedLogLabel(log) : LOG_LEFT_OUT}`,
      raw,
    })),
});

const LOG_LEFT_OUT = "log not saved, the run's logs passed the size limit";

const encodedSections = (sections: ReadonlyArray<LogSection>): Stream.Stream<Uint8Array> =>
  Stream.fromIterable(sections, { chunkSize: 1 }).pipe(
    Stream.map(({ label, raw }) => `${label}\n${raw}\n`),
    Stream.encodeText
  );

type Saved = { readonly record: string; readonly log: O.Option<{ readonly path: string; readonly bytes: number }> };

const jobVerdict = (run: CiRunView, job: CiRunJob, region: string, saved: Saved): string =>
  A.headNonEmpty(
    consoleLines(
      ConsoleRequest.make({
        report: ciRunGateReport(CiRunGateInput.make({ run, jobs: [job], details: HashMap.make([job.id, region]) })),
        paths: O.map(saved.log, (log) =>
          RecordPaths.make({ record: saved.record, log: log.path, logBytes: log.bytes })
        ),
      })
    )
  );

const reportLines = (feed: FeedArtifact): ReadonlyArray<string> =>
  A.flatMap(feed.reports, (found) => consoleLines(ConsoleRequest.make({ report: found.record.report })));

const partialLines = (partial: O.Option<FeedArtifact>): ReadonlyArray<string> =>
  O.match(partial, {
    onNone: A.empty<string>,
    onSome: (feed) =>
      hasRed(feed)
        ? [
            cutLine(
              `reports: artifact ${feed.name}: ${A.join(erroredSubjects(feed), ", ")} errored without naming a failure; log read`
            ),
            ...readableVerdicts(feed),
            ...namedFailures(feed),
          ]
        : A.isReadonlyArrayEmpty(feed.unreadable)
          ? [
              `reports: artifact ${feed.name}: no red among ${feed.reports.length}, so the job failed outside them; log read`,
            ]
          : [
              cutLine(
                `reports: artifact ${feed.name} has ${feed.unreadable.length} unreadable: ${A.join(feed.unreadable, ", ")}; log read`
              ),
              ...readableVerdicts(feed),
            ],
  });

const erroredSubjects = (feed: FeedArtifact): ReadonlyArray<string> =>
  A.map(A.filter(feed.reports, onlyErrored), ({ record: { report } }) => `${report.gate} ${report.subject}`);

const readableVerdicts = (feed: FeedArtifact): ReadonlyArray<string> => {
  const verdicts = A.map(verdictLines(feed), cutLine);
  const all = tailWithin(verdicts, PARTIAL_VERDICT_CHARS_MAX);
  if (all.length === verdicts.length) return all;
  const kept = tailWithin(verdicts, PARTIAL_VERDICT_CHARS_MAX - agentBudget.maxLineChars - 1);
  return A.prepend(kept, `... ${verdicts.length - kept.length} more readable reports in the artifact`);
};

const PARTIAL_VERDICT_CHARS_MAX = agentBudget.maxChars / 4;

const namesFailures = (found: FeedReport): boolean => isRed(found) && !onlyErrored(found);

const namedFailures = (feed: FeedArtifact): ReadonlyArray<string> => {
  const lines = A.map(
    A.flatMap(A.filter(feed.reports, namesFailures), (found: FeedReport) =>
      consoleLines(ConsoleRequest.make({ report: found.record.report }))
    ),
    cutLine
  );
  const shown = headWithin(lines, PARTIAL_VERDICT_CHARS_MAX);
  return shown.length === lines.length
    ? shown
    : A.append(shown, `... ${lines.length - shown.length} more lines of the red reports in the artifact`);
};

const listedFailedStep = (job: CiRunJob): string =>
  pipe(
    job.steps,
    O.flatMap(A.findFirst((step) => O.contains(step.conclusion, "failure"))),
    O.match({ onNone: () => "", onSome: (step) => ` (GitHub lists "${step.name}" as failed)` })
  );

const jobSection =
  (run: CiRunView, saved: Saved) =>
  (reading: JobReading): ReadonlyArray<string> => {
    const framedRegion = framedRegionFor(run, saved);
    const header = `== job ${reading.job.name} (${reading.job.id}): ${O.getOrElse(reading.job.conclusion, constant(reading.job.status))}`;
    if (reading._tag === "Reported") {
      return [header, `reports: artifact ${reading.feed.name} (no log fetched)`, ...reportLines(reading.feed)];
    }
    const head = [header, ...partialLines(reading.partial)];
    const logLine = reading.kept
      ? O.match(saved.log, {
          onNone: () => "no log saved",
          onSome: (log) => `saved log (${savedLogLabel(reading.log)}): ${log.path} (${log.bytes} bytes)`,
        })
      : LOG_LEFT_OUT;
    return YeetJobLogRead.match(reading.log, {
      Unreadable: () => [...head, `${reading.job.name}: no log yet (gh refused and the job log endpoint failed)`],
      EndpointUnbounded: ({ raw }) =>
        O.match(ciLastStepOutput(raw), {
          onNone: () => [...head, `${reading.job.name}: the failing step could not be bounded; ${logLine}`],
          onSome: (output) =>
            framedRegion(
              [
                ...head,
                `${reading.job.name}: the failing step could not be bounded${listedFailedStep(reading.job)}; the last step before cleanup is likely it:`,
              ],
              reading,
              output,
              logLine
            ),
        }),
      LogFailed: ({ output }) => framedRegion(head, reading, output, logLine),
      EndpointRegion: ({ region, severalStepsFailed }) =>
        framedRegion(severalStepsFailed ? [...head, EARLIER_STEP_FAILED] : head, reading, region, logLine),
    });
  };

const EARLIER_STEP_FAILED = "an earlier step of this job exited with an error too; only the last one is read here";

const linesChars = (lines: ReadonlyArray<string>): number => A.reduce(lines, 0, (sum, line) => sum + line.length + 1);

type LoggedReading = Extract<JobReading, { readonly _tag: "Logged" }>;

const framedRegionFor =
  (run: CiRunView, saved: Saved) =>
  (
    head: ReadonlyArray<string>,
    { job, causes }: LoggedReading,
    region: string,
    logLine: string
  ): ReadonlyArray<string> => {
    const [cutHead, cutLogLine] = [A.map(head, cutLine), cutLine(logLine)];
    const cutVerdict = cutLine(jobVerdict(run, job, region, saved));
    const frame = linesChars([...cutHead, cutVerdict, cutLogLine, cutVerdict]);
    const outside = outsideTestRuns(region);
    return [
      ...cutHead,
      cutVerdict,
      ...(A.isReadonlyArrayNonEmpty(causes)
        ? causesAndTail(causes, outside, agentBudget.maxChars - frame)
        : boundFailingRegion(outside, frame)),
      cutLogLine,
      cutVerdict,
    ];
  };

const causesOf = (log: YeetJobLogRead): ReadonlyArray<CiFailureCause> =>
  O.match(regionOf(log), { onNone: A.empty<CiFailureCause>, onSome: ciFailureCauses });

const readJob = (repoRoot: string, feeds: ReadonlyArray<FeedArtifact>) => (job: CiRunJob) => {
  const joined = joinedFeed(feeds, job);
  return O.match(O.filter(joined, explainsTheRed), {
    onSome: (
      feed
    ): Effect.Effect<JobReading, never, Github | SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner> =>
      Effect.succeed(CiJobReading.cases.Reported.make({ job, feed })),
    onNone: () =>
      Effect.map(readYeetFailedJobLog(repoRoot, job.id), (log): JobReading => {
        const partial = O.filter(joined, carriesReports);
        return O.match(
          O.filter(partial, (feed) => log._tag === "Unreadable" && hasRed(feed)),
          {
            onNone: () => CiJobReading.cases.Logged.make({ job, log, partial, causes: causesOf(log) }),
            onSome: (feed) => CiJobReading.cases.Reported.make({ job, feed }),
          }
        );
      }),
  });
};

const excerptOf = (region: string): string =>
  A.join(boundFailingRegion(outsideTestRuns(region), agentBudget.maxChars / 2), "\n");

const causeExcerpt = (cause: CiFailureCause): O.Option<CiFailureCause> => {
  const findings = headWithin(A.map(cause.findings, cutLine), agentBudget.maxChars);
  const shown = A.isReadonlyArrayNonEmpty(findings)
    ? findings
    : tailWithin(A.map(cause.lines, cutLine), agentBudget.maxChars);
  return O.flatMap(O.liftPredicate(shown, A.isReadonlyArrayNonEmpty<string>), (lines) =>
    CiFailureCause.makeOption({
      source: cause.source,
      lines,
      findings,
      omitted: cause.lines.length - lines.length,
      attributed: cause.attributed,
    })
  );
};

const withoutRawLog: (log: YeetJobLogRead) => YeetJobLogRead = YeetJobLogRead.match({
  LogFailed: (read) => YeetJobLogRead.cases.LogFailed.make({ ...read, output: excerptOf(read.output), raw: "" }),
  EndpointRegion: (read) =>
    YeetJobLogRead.cases.EndpointRegion.make({ ...read, region: excerptOf(read.region), raw: "" }),
  EndpointUnbounded: () => YeetJobLogRead.cases.EndpointUnbounded.make({ raw: "" }),
  Unreadable: (read) => read,
});

const rawCharsOf: (reading: JobReading) => number = CiJobReading.match({
  Reported: () => 0,
  Logged: ({ log }) => O.match(rawLogOf(log), { onNone: () => 0, onSome: Str.length }),
});

const leaveLogOut = (reading: JobReading): JobReading =>
  reading._tag === "Logged"
    ? CiJobReading.cases.Logged.make({
        ...reading,
        log: withoutRawLog(reading.log),
        causes: A.getSomes(A.map(reading.causes, causeExcerpt)),
        kept: false,
      })
    : reading;

const readJobs = Effect.fn("CiFailures.readJobs")(function* (
  repoRoot: string,
  feeds: ReadonlyArray<FeedArtifact>,
  jobs: ReadonlyArray<CiRunJob>
) {
  const charsMax = yield* CiRunLogCharsMax;
  const read = yield* Effect.reduce(
    jobs,
    () => ({ chars: 0, readings: A.empty<JobReading>() }),
    (state, job) =>
      Effect.map(readJob(repoRoot, feeds)(job), (reading) => {
        const chars = state.chars + rawCharsOf(reading);
        return { chars, readings: A.append(state.readings, chars > charsMax ? leaveLogOut(reading) : reading) };
      })
  );
  return read.readings;
});

const recordRun = Effect.fn("CiFailures.recordRun")(function* (
  repoRoot: string,
  run: CiRunView,
  jobs: ReadonlyArray<CiRunJob>,
  readings: ReadonlyArray<JobReading>
) {
  const target = RecordTarget.cases.RootTarget.make({ gate: CI_RUN_GATE, runId: `${run.id}-${run.attempt}` });
  const store = yield* GateRecordStore.make(repoRoot);
  const details = A.reduce(readings, HashMap.empty<number, string>(), (map, reading) =>
    O.match(detailOf(reading), { onNone: () => map, onSome: (detail) => HashMap.set(map, reading.job.id, detail) })
  );
  const report = ciRunGateReport(CiRunGateInput.make({ run, jobs, details }));
  const sections = A.getSomes(A.map(readings, logSectionOf));
  const log = A.isReadonlyArrayEmpty(sections)
    ? O.none()
    : yield* Effect.asSome(store.writeLog(target, encodedSections(sections)));
  const generatedAt = yield* DateTime.now;
  const record = yield* store.writeRecord(target, GateRecord.make({ generatedAt, report }));
  const saved: Saved = {
    record: record.path,
    log: O.map(log, (written) => ({ path: written.path, bytes: written.bytes })),
  };
  return saved;
});

const stoppedBeforeAKillLimit = (job: CiRunJob): boolean =>
  wasCancelled(job) &&
  !(O.exists(job.steps, A.isReadonlyArrayNonEmpty) && ciRanToAKillLimit(job.started_at, job.completed_at));

const asSkipped = (job: CiRunJob): CiRunJob =>
  CiRunJob.make({ ...job, conclusion: O.some("skipped"), steps: O.none() });

const failuresOfRun = Effect.fn("CiFailures.failuresOfRun")(function* (repoRoot: string, wire: CiWorkflowRun) {
  const run = runView(wire);
  const isCancelled = wasCancelled(wire);
  const mayHoldStoppedJobs = isCancelled || wire.status !== "completed";
  const listed = yield* runJobs(run.id);
  const jobs = A.map(listed, (job) => (mayHoldStoppedJobs && stoppedBeforeAKillLimit(job) ? asSkipped(job) : job));
  const red = A.filter(jobs, ciJobIsRed);
  const heading = `run ${run.id} attempt ${run.attempt} (${run.workflow}) at ${run.headSha}`;
  if (A.isReadonlyArrayEmpty(red)) {
    return [
      `${heading}: ${isCancelled ? "cancelled, and no job in it failed or ran to a kill limit" : "no failed job"}`,
    ];
  }
  const feeds = yield* feedsForJobs(run, red);
  const readings = yield* readJobs(repoRoot, feeds, red);
  const saved = yield* recordRun(repoRoot, run, jobs, readings).pipe(
    CiCommandError.mapError(
      `Failed to record run ${run.id} under ${recordLocation(RecordTarget.cases.RootTarget.make({ gate: CI_RUN_GATE, runId: `${run.id}-${run.attempt}` })).record}.`
    )
  );
  return [
    `${heading}: ${red.length} failed ${red.length === 1 ? "job" : "jobs"}; record ${saved.record}`,
    ...A.flatMap(readings, jobSection(run, saved)),
  ];
});

/**
 * Print each failed job's verdict and failures for a run or a pull request.
 *
 * **Details**
 *
 * GitHub concludes a run as `cancelled` when a job reached its kill limit and
 * no other job failed. So a pull request's cancelled run is read too, unless a
 * newer run of its workflow replaced it. Its jobs that were cancelled before
 * they started or ran for less than five minutes were stopped with the run,
 * not by a limit. They are left out here and count as skipped in the record,
 * whatever their steps say. The same holds for a run that has not finished,
 * because it may be in the middle of being cancelled.
 *
 * **Example** (Build the use case)
 *
 * ```ts
 * import { CiFailuresTarget, printCiFailures } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(printCiFailures(".", CiFailuresTarget.cases.RunTarget.make({ runId: 9 })))) // true
 * ```
 *
 * @param repoRoot - The checkout the run's record and logs are saved in.
 * @param target - The run, or the pull request.
 * @returns The printed lines.
 * @category use-cases
 * @since 0.0.0
 */
export const printCiFailures = Effect.fn("CiFailures.print")(function* (
  repoRoot: string,
  target: CiFailuresTarget
): Effect.fn.Return<
  ReadonlyArray<string>,
  CiCommandError,
  Github | SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> {
  const runs = yield* targetRuns(target);
  const sections = yield* Effect.forEach(runs, (run) => failuresOfRun(repoRoot, run), { concurrency: 1 });
  const lines = A.isReadonlyArrayEmpty(sections)
    ? ["no failed or running workflow run at the pull request's head"]
    : A.flatten(sections);
  yield* Console.log(A.join(lines, "\n"));
  return lines;
});

const exactlyOne = CiCommandError.make({ message: "Pass exactly one of --run <id> and --pr <number>." });

const targetOf = (run: O.Option<number>, pr: O.Option<number>): Effect.Effect<CiFailuresTarget, CiCommandError> =>
  O.match(run, {
    onSome: (runId) =>
      O.isSome(pr) ? Effect.fail(exactlyOne) : Effect.succeed(CiFailuresTarget.cases.RunTarget.make({ runId })),
    onNone: () =>
      O.match(pr, {
        onNone: () => Effect.fail(exactlyOne),
        onSome: (number) => Effect.succeed(CiFailuresTarget.cases.PullTarget.make({ number })),
      }),
  });

/**
 * Run `beep ci failures` for parsed flags: exactly one of `run` and `pr`, and
 * the repository root where the run's record and log are saved.
 *
 * **Example** (Print a run's failures)
 *
 * ```ts
 * import { runCiFailures } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const program = runCiFailures({ run: O.some(45042229032), pr: O.none(), repoRoot: Effect.succeed(".") })
 * console.log(typeof program) // "object"
 * ```
 *
 * @param flags - The parsed `--run` and `--pr` flags and the repository root.
 * @returns An effect that prints the failures, reporting a refusal as a `[ci]` error line and a failed exit.
 * @category cli-commands
 * @since 0.0.0
 */
export const runCiFailures = <RR>({
  run,
  pr,
  repoRoot,
}: {
  readonly run: O.Option<number>;
  readonly pr: O.Option<number>;
  readonly repoRoot: Effect.Effect<string, CiCommandError, RR>;
}): Effect.Effect<
  void,
  CliReportedExit,
  RR | Github | SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> =>
  Effect.all([targetOf(run, pr), repoRoot], { concurrency: 1 }).pipe(
    Effect.flatMap(([target, root]) => printCiFailures(root, target)),
    Effect.asVoid,
    Effect.catchTag("CiCommandError", reportCiCommandError)
  );

/**
 * `beep ci failures --run <id> | --pr <number>`, speaking as the operator's
 * `gh` login.
 *
 * **Example** (Register the command)
 *
 * ```ts
 * import { ciFailuresCommand } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof ciFailuresCommand) // "object"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const ciFailuresCommand = Command.make(
  "failures",
  {
    run: Flag.Int("run").pipe(Flag.optional, Flag.withDescription("The workflow run id")),
    pr: Flag.Int("pr").pipe(Flag.optional, Flag.withDescription("The pull request whose head's newest runs to read")),
  },
  ({ run, pr }) =>
    runCiFailures({
      run,
      pr,
      repoRoot: findRepoRoot().pipe(CiCommandError.mapError("Failed to locate repository root.")),
    })
).pipe(
  Command.withDescription(
    "Print each failed job's verdict and failures for a run or a PR: its gate reports, else its failing log region"
  ),
  Command.provide(
    Layer.mergeAll(
      layerGithubClientFor(GithubClientRequest.make({ identity: YEET_GH_LOGIN_IDENTITY, cwd: "." })),
      layerGithubRepoFor(".")
    )
  )
);
