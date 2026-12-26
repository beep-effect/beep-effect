/**
 * Local-first Yeet operator status snapshots.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { ReviewThread } from "@beep/github/ReviewThread";
import { $RepoCliId } from "@beep/identity/packages";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, flow, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GhActor, GithubRest, ghOutput } from "../../../internal/github/index.ts";
import { runRepoCommandCaptureSplit } from "../../../internal/repo-run/index.ts";
import { CI_RECOGNIZED_KILL_LIMIT_SECONDS } from "../../Ci/WorkflowJobs.ts";
import { YeetCommandError } from "../Yeet.errors.ts";
import { runArtifactPathForContext, runIdForContext } from "./ArtifactPaths.ts";
import { draftRequiredRows, skipDraftGate } from "./CheckOutcome.ts";
import { closeoutIssueFromReviewThread, PrCloseoutReportJson } from "./Closeout.ts";
import {
  collectYeetGateStaleness,
  GateStale,
  GateUnproven,
  renderYeetGateStalenessBlock,
  staleGateVerdicts,
  unprovenGateVerdicts,
} from "./GateStaleness.ts";
import { collectStagedPublishPaths, collectUnstagedTrackedPaths, collectUntrackedPaths } from "./GitExec.ts";
import { deriveYeetMergeReady, mergeStateIsAcceptable, outstandingThreadCount } from "./MergeReadiness.policy.ts";
import type { Git } from "@beep/git/Git";

export { deriveYeetMergeReady } from "./MergeReadiness.policy.ts";

import {
  deriveYeetReviewThreadState,
  ghActorFromReviewThread,
  isAuthorOnlyReviewThread,
  summarizeYeetReviewThreadStates,
  YeetReviewThreadNewestComment,
  YeetReviewThreadStateCounts,
  YeetReviewThreadStateSource,
  yeetReviewCommentAuthorKind,
  yeetReviewThreadStateInput,
} from "../../Pr/internal/ReviewThreadState.ts";
import { provideYeetGhLogin, readYeetReviewWindowAsGhLogin } from "./GhOps.ts";
import { renderYeetReviewWindowHold, yeetReviewWindowDue } from "./MergeReadiness.policy.ts";
import { NO_CHECKS_REPORTED } from "./MonitorChecks.ts";
import { yeetCommentExcerpt } from "./MonitorComments.schemas.ts";
import { YeetHeadTimeline } from "./MonitorPolicy.ts";
import { YEET_STATUS_CHECK_FIELDS } from "./Planner.ts";
import { findOpenPullRequestViaRest } from "./PullRequest.ts";
import {
  YeetStatusArtifact,
  YeetStatusLaneDigest,
  YeetStatusRemote,
  YeetStatusReviewThread,
} from "./Status.schemas.ts";
import {
  mergeReadyCriterionHolds,
  YeetMergeReadyCriterion,
  YeetMergeReadyFromEncoded,
  YeetVerdict,
} from "./Verdict.ts";
import {
  classifyYeetCheckOutcome,
  YeetCheckSignal,
  YeetWatchCheck,
  yeetCheckRecordInstant,
  yeetCheckRecordText,
} from "./WatchStream.ts";
import type { ReviewThreadComment, ReviewThreadNode, ReviewThreads } from "@beep/github/ReviewThread";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { RepoRunContext } from "../../../internal/repo-run/index.ts";
import type {
  YeetReviewThreadState,
  YeetReviewThreadStateInput,
  YeetReviewThreadStateTag,
} from "../../Pr/internal/ReviewThreadState.ts";
import type { YeetReviewWindow } from "../../Pr/internal/ReviewWindow.ts";
import type { PrCloseoutReport } from "./Closeout.ts";
import type { GateStalenessVerdict } from "./GateStaleness.ts";
import type { YeetMergeReady } from "./Verdict.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/Status");
const threadExcerptLength = 140;

/**
 * **Example** (Construct a yeet status worktree)
 *
 * ```ts
 * import { YeetStatusWorktree } from "@beep/repo-cli/test/Yeet"
 *
 * const worktree = YeetStatusWorktree.make({ clean: true, staged: 0, unstaged: 0, untracked: 0 })
 * console.log(worktree.clean)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetStatusWorktree extends S.Opaque<YeetStatusWorktree, { readonly brand: unique symbol }>()(
  S.Struct({
    clean: S.Boolean,
    staged: S.Finite,
    unstaged: S.Finite,
    untracked: S.Finite,
  }).pipe(
    $I.annoteSchema("YeetStatusWorktree", {
      description: "Local Git worktree counts used by yeet status.",
    })
  )
) {}

const yeetStatusSnapshotStaleGatesDefault = A.empty();
const yeetStatusSnapshotUnprovenGatesDefault = A.empty();
/**
 * **Example** (Construct a yeet status snapshot)
 *
 * ```ts
 * import { YeetStatusSnapshot, YeetStatusWorktree, YeetStatusArtifact, YeetStatusRemote } from "@beep/repo-cli/test/Yeet"
 *
 * const snapshot = YeetStatusSnapshot.make({
 *   base: "origin/main",
 *   branch: "feature",
 *   closeout: YeetStatusArtifact.make({ detail: "missing", path: "pr-closeout.json", state: "missing" }),
 *   createdAt: "2026-06-11T00:00:00.000Z",
 *   head: "HEAD",
 *   nextCommand: "bun run beep yeet verify",
 *   remote: YeetStatusRemote.make({ available: false, checked: false, detail: "pass --remote" }),
 *   runId: "feature",
 *   schemaVersion: "yeet-status/v1",
 *   statusPath: ".beep/yeet/runs/feature/status.json",
 *   verdict: YeetStatusArtifact.make({ detail: "missing", path: "verdict.json", state: "missing" }),
 *   worktree: YeetStatusWorktree.make({ clean: true, staged: 0, unstaged: 0, untracked: 0 }),
 * })
 * console.log(snapshot.schemaVersion)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetStatusSnapshot extends S.Opaque<YeetStatusSnapshot, { readonly brand: unique symbol }>()(
  S.Struct({
    base: S.String,
    branch: S.String,
    closeout: YeetStatusArtifact,
    createdAt: S.String,
    head: S.String,
    nextCommand: S.String,
    remote: YeetStatusRemote,
    runId: S.String,
    schemaVersion: S.tag("yeet-status/v1"),
    statusPath: S.String,
    verdict: YeetStatusArtifact,
    worktree: YeetStatusWorktree,
    mergeReady: YeetMergeReadyFromEncoded.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    staleGates: S.Array(GateStale).pipe(
      S.withConstructorDefault(Effect.succeed(yeetStatusSnapshotStaleGatesDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(yeetStatusSnapshotStaleGatesDefault))
    ),
    unprovenGates: S.Array(GateUnproven).pipe(
      S.withConstructorDefault(Effect.succeed(yeetStatusSnapshotUnprovenGatesDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(yeetStatusSnapshotUnprovenGatesDefault))
    ),
    // Stamped by the merge loop (B7): push, settle, closeout, and ready
    // instants for the head this snapshot describes. A one-shot `yeet status`
    // read leaves it absent.
    timeline: YeetHeadTimeline.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("YeetStatusSnapshot", {
      description: "Machine-readable status snapshot emitted by yeet status.",
    })
  )
) {}

/**
 * JSON-string codec for the `status.json` artifact.
 *
 * **Gotchas**
 *
 * The status writer must go through this codec. Rendering the decoded snapshot
 * with a generic JSON encoder serializes `Option` fields as their runtime shape
 * (`{"_id":"Option","_tag":"Some","value":…}`), producing an artifact that no
 * longer decodes — the same trap the verdict artifact already fell into.
 *
 * **Example** (Encode a snapshot)
 *
 * ```ts
 * import { YeetStatusSnapshotJson } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof YeetStatusSnapshotJson.encode)
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const YeetStatusSnapshotJson = JsonStringCodec(YeetStatusSnapshot);

class GhStatusLabel extends S.Opaque<GhStatusLabel, { readonly brand: unique symbol }>()(
  S.Struct({ name: S.String }).pipe(
    $I.annoteSchema("GhStatusLabel", { description: "One label on the pull request as gh pr view reports it." })
  )
) {}

const ghStatusPullRequestLabelsDefault = A.empty<GhStatusLabel>();
class GhStatusPullRequest extends S.Opaque<GhStatusPullRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    // Absent only in a payload read before the field was asked for.
    baseRefName: S.NullOr(S.String).pipe(S.withDecodingDefaultTypeKey(Effect.succeed(null))),
    headRefOid: S.String,
    title: S.optionalKey(S.String),
    body: S.String.pipe(S.NullOr, S.optionalKey),
    isDraft: S.Boolean,
    isCrossRepository: S.Boolean.pipe(S.withDecodingDefaultTypeKey(Effect.succeed(false))),
    labels: S.Array(GhStatusLabel).pipe(
      S.withConstructorDefault(Effect.succeed(ghStatusPullRequestLabelsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(ghStatusPullRequestLabelsDefault))
    ),
    mergeStateStatus: S.NullOr(S.String),
    mergeable: S.NullOr(S.String),
    number: S.Finite,
    reviewDecision: S.NullOr(S.String),
    state: S.String,
    url: S.String,
  }).pipe(
    $I.annoteSchema("GhStatusPullRequest", {
      description: "GitHub pull request payload used by yeet status remote summaries.",
    })
  )
) {}

class GhStatusThreadComment extends S.Opaque<GhStatusThreadComment, { readonly brand: unique symbol }>()(
  S.Struct({
    author: S.NullOr(GhActor),
    body: S.NullOr(S.String),
    databaseId: S.NullOr(S.Finite),
  }).pipe(
    $I.annoteSchema("GhStatusThreadComment", {
      description: "The opening comment of a review thread, used for status thread triage.",
    })
  )
) {}

class GhStatusThreadCommentConnection extends S.Opaque<
  GhStatusThreadCommentConnection,
  { readonly brand: unique symbol }
>()(
  S.Struct({ nodes: S.Array(GhStatusThreadComment) }).pipe(
    $I.annoteSchema("GhStatusThreadCommentConnection", {
      description: "First-comment connection of a review thread returned by Yeet remote status.",
    })
  )
) {}

class GhStatusReviewThread extends S.Opaque<GhStatusReviewThread, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    isResolved: S.Boolean,
    isOutdated: S.Boolean,
    path: S.NullOr(S.String),
    line: S.NullOr(S.Finite),
    // Who closed the thread. A reviewer closing their own thread owes nothing;
    // only the pull request author closing it can leave a follow-up behind.
    resolvedBy: GhActor.pipe(S.NullOr, S.optionalKey),
    comments: GhStatusThreadCommentConnection,
    // The thread's newest comment; a resolved thread whose last word is not the
    // PR author's is a follow-up the author has not read or answered.
    latest: S.optionalKey(GhStatusThreadCommentConnection),
    authorOnly: S.Boolean,
  }).pipe(
    $I.annoteSchema("GhStatusReviewThread", {
      description:
        "Review-thread identity plus opening-comment and latest-comment triage context used by Yeet remote status.",
    })
  )
) {}

/**
 * A branch workflow run as returned by `gh run list`.
 *
 * **Example** (Construct a workflow run row)
 *
 * ```ts
 * import { GhStatusWorkflowRun } from "@beep/repo-cli/test/Yeet"
 *
 * const run = GhStatusWorkflowRun.make({
 *   conclusion: "failure",
 *   databaseId: 42,
 *   headSha: "abc123",
 *   name: "check",
 *   status: "completed",
 * })
 * console.log(run.conclusion)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GhStatusWorkflowRun extends S.Opaque<GhStatusWorkflowRun, { readonly brand: unique symbol }>()(
  S.Struct({
    conclusion: S.NullOr(S.String),
    databaseId: S.Finite,
    headSha: S.String,
    name: S.String,
    event: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("unknown")),
      S.withDecodingDefaultTypeKey(Effect.succeed("unknown"))
    ),
    status: S.String,
  }).pipe(
    $I.annoteSchema("GhStatusWorkflowRun", { description: "GitHub workflow run used for rerun-failed guidance." })
  )
) {}

/**
 * GitHub check row used to derive required and optional status counts.
 *
 * **Details**
 *
 * `link`, `workflow`, `startedAt`, and `completedAt` are optional keys that may
 * also arrive `null`: external status contexts carry no workflow and may carry
 * no instants, and gh reports a missing instant as Go's zero time, which
 * {@link yeetCheckRecordInstant} reads as absent.
 *
 * @category models
 * @since 0.0.0
 */
export class GhStatusCheck extends S.Opaque<GhStatusCheck, { readonly brand: unique symbol }>()(
  S.Struct({
    bucket: S.String,
    description: S.String.pipe(S.optionalKey),
    completedAt: S.NullOr(S.String).pipe(S.optionalKey),
    link: S.NullOr(S.String).pipe(S.optionalKey),
    name: S.String,
    startedAt: S.NullOr(S.String).pipe(S.optionalKey),
    state: S.String,
    workflow: S.NullOr(S.String).pipe(S.optionalKey),
  }).pipe(
    $I.annoteSchema("GhStatusCheck", {
      description: "GitHub PR check payload used by yeet status remote summaries.",
    })
  )
) {}

const decodeYeetVerdict = S.decodeUnknownEffect(S.fromJsonString(YeetVerdict));
const decodePrCloseoutReport = PrCloseoutReportJson.decode;
const decodeGhStatusPullRequest = S.decodeUnknownEffect(S.fromJsonString(GhStatusPullRequest));
const decodeGhStatusWorkflowRuns = S.decodeUnknownEffect(S.fromJsonString(S.Array(GhStatusWorkflowRun)));
const decodeGhStatusChecks = S.decodeUnknownEffect(S.fromJsonString(S.Array(GhStatusCheck)));

// The same record the --watch collector builds (WatchMode), plus GitHub's
// instants: one classifier and one normalization for both loops' capsules.
const statusWatchCheck = (row: GhStatusCheck, required: boolean): YeetWatchCheck => {
  const signal = YeetCheckSignal.make({ bucket: row.bucket, state: row.state });
  return YeetWatchCheck.make({
    name: row.name,
    description: yeetCheckRecordText(row.description),
    outcome: classifyYeetCheckOutcome(signal),
    required,
    link: O.getOrNull(yeetCheckRecordText(row.link)),
    signal,
    workflow: O.getOrNull(yeetCheckRecordText(row.workflow)),
    startedAt: yeetCheckRecordInstant(row.startedAt),
    completedAt: yeetCheckRecordInstant(row.completedAt),
  });
};

/**
 * Return the status artifact path for a Yeet run context.
 *
 * **Example** (Derive the status path for a context)
 *
 * ```ts
 * import { yeetStatusPathForTesting } from "@beep/repo-cli/test/Yeet"
 * import { RepoRunContext } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * const context = RepoRunContext.make({
 *   base: "origin/main",
 *   branch: "feature/status-work",
 *   cwd: "/repo",
 *   head: "HEAD",
 *   originalArgv: [],
 *   packetDir: ".beep/yeet",
 *   repoRoot: "/repo",
 *   turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }
 * })
 * console.log(Effect.isEffect(yeetStatusPathForTesting(context))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
const statusPathForContext = Effect.fn("YeetStatus.statusPathForContext")(function* (
  context: RepoRunContext
): Effect.fn.Return<string, YeetCommandError, SecureRandom.SecureRandom | Path.Path | Digest.Digest> {
  return yield* runArtifactPathForContext(context, "status.json");
});

const collectWorktreeStatus = Effect.fn("YeetStatus.collectWorktreeStatus")(function* (
  context: RepoRunContext
): Effect.fn.Return<
  YeetStatusWorktree,
  YeetCommandError,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  // The three reads are independent, so they run at once; their outcomes are
  // then surfaced in the old sequential order, so the first failing read still
  // names the error.
  const [stagedResult, unstagedResult, untrackedResult] = yield* Effect.all(
    [
      collectStagedPublishPaths(context.repoRoot),
      collectUnstagedTrackedPaths(context.repoRoot),
      collectUntrackedPaths(context.repoRoot),
    ],
    { concurrency: "unbounded", mode: "result" }
  );
  const staged = yield* Effect.fromResult(stagedResult);
  const unstaged = yield* Effect.fromResult(unstagedResult);
  const untracked = yield* Effect.fromResult(untrackedResult);
  const stagedCount = A.length(staged);
  const unstagedCount = A.length(unstaged);
  const untrackedCount = A.length(untracked);
  return YeetStatusWorktree.make({
    clean: stagedCount === 0 && unstagedCount === 0 && untrackedCount === 0,
    staged: stagedCount,
    unstaged: unstagedCount,
    untracked: untrackedCount,
  });
});

const missingArtifact = (path: string, detail: string): YeetStatusArtifact =>
  YeetStatusArtifact.make({ detail, path, state: "missing" });

const unreadableArtifact = (path: string, detail: string): YeetStatusArtifact =>
  YeetStatusArtifact.make({ detail, path, state: "unreadable" });

const firstFailedRepairCommand = (verdict: YeetVerdict): O.Option<string> =>
  pipe(
    verdict.lanes,
    A.findFirst((lane) => lane.status === "failed"),
    O.flatMap((lane) => O.fromUndefinedOr(lane.repairCommand))
  );

const verdictLaneDigests = (verdict: YeetVerdict): ReadonlyArray<YeetStatusLaneDigest> =>
  pipe(
    verdict.lanes,
    A.map((lane) => O.map(lane.inputDigest, (inputDigest) => YeetStatusLaneDigest.make({ id: lane.id, inputDigest }))),
    A.getSomes
  );

/**
 * Render the `lane digests:` line plus one indented line per lane that recorded a Turbo digest.
 *
 * **Example** (Render two digests)
 *
 * ```ts
 * import { renderYeetLaneDigestBlock, YeetStatusArtifact } from "@beep/repo-cli/test/Yeet"
 *
 * const verdict = YeetStatusArtifact.make({
 *   detail: "verify success",
 *   path: "verdict.json",
 *   state: "present",
 *   laneDigests: [{ id: "quality:fallow", inputDigest: "abc" }],
 * })
 * console.log(renderYeetLaneDigestBlock(verdict).split("\n").length) // 2
 * ```
 *
 * @param verdict - The verdict artifact summary carried by the status snapshot.
 * @returns The header line and one indented `id: digest` line per recorded lane.
 * @category formatting
 * @since 0.0.0
 */
export const renderYeetLaneDigestBlock = (verdict: YeetStatusArtifact): string => {
  const digests = verdict.laneDigests ?? A.empty<YeetStatusLaneDigest>();
  if (A.isReadonlyArrayEmpty(digests)) {
    return "lane digests: none recorded";
  }
  return A.join(
    [`lane digests: ${A.length(digests)} lane(s)`, ...A.map(digests, (lane) => `  ${lane.id}: ${lane.inputDigest}`)],
    "\n"
  );
};

const artifactFromVerdict = (path: string, verdict: YeetVerdict): YeetStatusArtifact =>
  YeetStatusArtifact.make({
    detail: `${verdict.mode} ${verdict.outcome}: ${verdict.message}`,
    path,
    state: "present",
    schemaVersion: verdict.schemaVersion,
    mode: verdict.mode,
    outcome: verdict.outcome,
    laneDigests: verdictLaneDigests(verdict),
    ...O.getSomesStruct({ repairCommand: firstFailedRepairCommand(verdict) }),
  });

const artifactFromCloseout = (path: string, report: PrCloseoutReport): YeetStatusArtifact => {
  const gateIssues = pipe(
    report.issues,
    A.filter(P.not(closeoutIssueFromReviewThread)),
    A.map((issue) => issue.message)
  );
  return YeetStatusArtifact.make({
    detail: `PR #${report.prNumber}: ${report.issueCount} closeout issue(s), ${report.actionableReviewThreadCount} actionable thread(s), ${A.length(gateIssues)} advisory bot gate(s)`,
    issueCount: report.issueCount,
    gateIssues,
    path,
    reviewedHeadSha: report.reviewedHeadSha,
    schemaVersion: report.schemaVersion,
    state: "present",
    greptileScore: O.fromUndefinedOr(report.greptile.score),
  });
};

const readJsonArtifact = Effect.fn("YeetStatus.readJsonArtifact")(function* <Value>(
  path: string,
  missingDetail: string,
  unreadableDetail: string,
  undecodableDetail: string,
  decode: (text: string) => Effect.Effect<Value, S.SchemaError>,
  render: (value: Value) => YeetStatusArtifact
): Effect.fn.Return<YeetStatusArtifact, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs.exists(path).pipe(Effect.option);
  if (O.isNone(exists)) {
    return unreadableArtifact(path, unreadableDetail);
  }
  if (!exists.value) {
    return missingArtifact(path, missingDetail);
  }
  const text = yield* fs.readFileString(path).pipe(Effect.option);
  if (O.isNone(text)) {
    return unreadableArtifact(path, unreadableDetail);
  }
  return yield* decode(text.value).pipe(
    Effect.map(render),
    Effect.orElseSucceed(() => unreadableArtifact(path, undecodableDetail))
  );
});

const readVerdictArtifact = (path: string): Effect.Effect<YeetStatusArtifact, never, FileSystem.FileSystem> =>
  readJsonArtifact(
    path,
    "no verdict artifact found for this branch",
    "verdict artifact could not be read",
    "verdict artifact could not be decoded",
    decodeYeetVerdict,
    (verdict) => artifactFromVerdict(path, verdict)
  );

const readCloseoutArtifact = (path: string): Effect.Effect<YeetStatusArtifact, never, FileSystem.FileSystem> =>
  readJsonArtifact(
    path,
    "no closeout artifact found for this branch",
    "closeout artifact could not be read",
    "closeout artifact could not be decoded",
    decodePrCloseoutReport,
    (report) => artifactFromCloseout(path, report)
  );

const checkIsFailing = (check: GhStatusCheck): boolean => {
  const bucket = Str.toLowerCase(check.bucket);
  const state = Str.toLowerCase(check.state);
  return (
    A.contains(["fail", "failing", "cancel", "cancelled", "error", "timed_out"], bucket) ||
    A.contains(["failure", "cancelled", "error", "timed_out"], state)
  );
};

const checkIsPending = (check: GhStatusCheck): boolean => {
  const bucket = Str.toLowerCase(check.bucket);
  const state = Str.toLowerCase(check.state);
  return (
    A.contains(["pending", "running", "queued", "waiting"], bucket) ||
    A.contains(["pending", "in_progress", "queued", "waiting"], state)
  );
};

type RemoteCheckSummary = {
  readonly checkCount: O.Option<number>;
  readonly failingCheckCount: O.Option<number>;
  readonly pendingCheckCount: O.Option<number>;
  readonly requiredCheckCount: O.Option<number>;
  readonly failingRequiredCheckCount: O.Option<number>;
  readonly pendingRequiredCheckCount: O.Option<number>;
  readonly optionalCheckCount: O.Option<number>;
  readonly failingOptionalCheckCount: O.Option<number>;
  readonly pendingOptionalCheckCount: O.Option<number>;
};

/**
 * Summarize all, required, and optional pull-request checks for status output.
 *
 * **Details**
 *
 * GitHub returns required checks as a second filtered view of the complete
 * check list. Optional checks are therefore the complete rows whose names do
 * not appear in that required view. When either capture is unavailable the
 * optional split remains unknown rather than being reported as empty.
 *
 * @param checks - Complete check-list capture, when available.
 * @param requiredChecks - Required-only check-list capture, when available.
 * @returns Optional counts for each observed check partition.
 * @category diagnostics
 * @since 0.0.0
 */
export const summarizeRemoteChecksForTesting: {
  (
    requiredChecks: O.Option<ReadonlyArray<GhStatusCheck>>
  ): (checks: O.Option<ReadonlyArray<GhStatusCheck>>) => RemoteCheckSummary;
  (
    checks: O.Option<ReadonlyArray<GhStatusCheck>>,
    requiredChecks: O.Option<ReadonlyArray<GhStatusCheck>>
  ): RemoteCheckSummary;
} = dual(
  2,
  (
    checks: O.Option<ReadonlyArray<GhStatusCheck>>,
    requiredChecks: O.Option<ReadonlyArray<GhStatusCheck>>
  ): RemoteCheckSummary => {
    const checkCount = pipe(checks, O.map(A.length));
    const failingCheckCount = pipe(
      checks,
      O.map((values) => A.length(A.filter(values, checkIsFailing)))
    );
    const pendingCheckCount = pipe(
      checks,
      O.map((values) => A.length(A.filter(values, checkIsPending)))
    );
    const requiredCheckCount = pipe(requiredChecks, O.map(A.length));
    const failingRequiredCheckCount = pipe(
      requiredChecks,
      O.map((values) => A.length(A.filter(values, checkIsFailing)))
    );
    const pendingRequiredCheckCount = pipe(
      requiredChecks,
      O.map((values) => A.length(A.filter(values, checkIsPending)))
    );
    const optionalChecks = O.all({ checks, requiredChecks }).pipe(
      O.map(({ checks: all, requiredChecks: requiredRows }) =>
        A.filter(all, (check) => !A.some(requiredRows, (requiredCheck) => requiredCheck.name === check.name))
      )
    );
    const optionalCheckCount = pipe(optionalChecks, O.map(A.length));
    const failingOptionalCheckCount = pipe(
      optionalChecks,
      O.map((values) => A.length(A.filter(values, checkIsFailing)))
    );
    const pendingOptionalCheckCount = pipe(
      optionalChecks,
      O.map((values) => A.length(A.filter(values, checkIsPending)))
    );
    return {
      checkCount,
      failingCheckCount,
      pendingCheckCount,
      requiredCheckCount,
      failingRequiredCheckCount,
      pendingRequiredCheckCount,
      optionalCheckCount,
      failingOptionalCheckCount,
      pendingOptionalCheckCount,
    };
  }
);

// gh's answer to `gh pr checks --json` before that flag existed (2.46.0 prints
// it with exit 1, followed by the usage text). Anchored: the captured output is
// trimmed, an old gh's starts with this line, and a census starts with `[`.
const GH_PR_CHECKS_JSON_UNSUPPORTED = /^unknown flag: --json/iu;

/**
 * Read either check census, retaining an unreadable response as None.
 *
 * **Example** (Prepare a required census read)
 *
 * ```ts
 * import { collectRemoteChecksForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * const readRequired = collectRemoteChecksForTesting(true)
 * ```
 *
 * @param context - Repository context whose current branch identifies the pull request.
 * @param required - Restrict the read to required checks when true; otherwise read all checks.
 * @returns Decoded rows (empty when gh reports no checks), or None when the response is unreadable or truncated.
 * @throws YeetCommandError when gh cannot run, or when it rejects `--json` on `gh pr checks` (a gh too old for yeet).
 * @category getters
 * @since 0.0.0
 */
export const collectRemoteChecks: {
  (
    required: boolean
  ): (
    context: RepoRunContext
  ) => Effect.Effect<
    O.Option<ReadonlyArray<GhStatusCheck>>,
    YeetCommandError,
    SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
  >;
  (
    context: RepoRunContext,
    required: boolean
  ): Effect.Effect<
    O.Option<ReadonlyArray<GhStatusCheck>>,
    YeetCommandError,
    SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
  >;
} = dual(
  2,
  Effect.fn("YeetStatus.collectRemoteChecks")(function* (
    context: RepoRunContext,
    required: boolean
  ): Effect.fn.Return<
    O.Option<ReadonlyArray<GhStatusCheck>>,
    YeetCommandError,
    SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
  > {
    const args = ["pr", "checks", ...(required ? ["--required"] : []), "--json", YEET_STATUS_CHECK_FIELDS];
    // KEEP (D-13): `gh pr checks` gives the checks rollup with `bucket`, which no kit member does.
    // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
    const result = yield* runRepoCommandCaptureSplit("gh", args, context.repoRoot).pipe(
      Effect.mapError(YeetCommandError.new("Failed to inspect PR checks for yeet status."))
    );
    if (result.truncated) {
      return O.none();
    }
    // gh answers a head with no (required) checks yet in text with exit 1; that
    // is a complete, empty census, not an unreadable one. JSON decodes first: a
    // failing check also exits non-zero and its text may carry either phrase.
    // An older gh has no `gh pr checks --json`: its output starts with the flag
    // error and decodes as neither, so name the cause instead of returning an
    // unreadable census the caller can only report as incomplete. The census
    // decodes from stdout alone; the phrases are matched in both streams.
    return yield* decodeGhStatusChecks(result.stdout).pipe(
      Effect.asSome,
      Effect.catch(() =>
        result.exitCode !== 0 && GH_PR_CHECKS_JSON_UNSUPPORTED.test(result.output)
          ? Effect.fail(
              YeetCommandError.make({
                message:
                  "This gh rejects `gh pr checks --json` (unknown flag), so yeet cannot read the pull request check census. Update gh; `gh --version` shows the one on PATH.",
              })
            )
          : Effect.succeed(
              result.exitCode !== 0 && NO_CHECKS_REPORTED.test(result.output)
                ? O.some(A.empty<GhStatusCheck>())
                : O.none()
            )
      )
    );
  })
);

// One pull request's review threads, read to the end of the connection: the
// pull request author (the login `resolvedBy` is compared against) plus every
// thread node across every page.
interface GhStatusReviewThreadPages {
  readonly pullRequestAuthor: O.Option<string>;
  readonly threads: ReadonlyArray<GhStatusReviewThread>;
}

const statusThreadComment = (comment: ReviewThreadComment): GhStatusThreadComment =>
  GhStatusThreadComment.make({
    author: O.getOrNull(O.map(comment.author, ghActorFromReviewThread)),
    body: comment.body,
    databaseId: O.getOrNull(comment.databaseId),
  });

// The kit thread in the shape the triage reads: the opening comment (the
// objection) and the newest comment (who spoke last).
const statusThread = (thread: ReviewThreadNode, pullRequestAuthor: O.Option<string>): GhStatusReviewThread =>
  GhStatusReviewThread.make({
    id: thread.id,
    authorOnly: isAuthorOnlyReviewThread(thread, pullRequestAuthor),
    isResolved: thread.isResolved,
    isOutdated: thread.isOutdated,
    path: thread.path,
    line: O.getOrNull(thread.line),
    resolvedBy: O.getOrNull(O.map(thread.resolvedBy, (login) => GhActor.make({ login }))),
    comments: GhStatusThreadCommentConnection.make({ nodes: A.map(A.take(thread.comments, 1), statusThreadComment) }),
    latest: GhStatusThreadCommentConnection.make({
      nodes: A.map(O.toArray(thread.newestComment), statusThreadComment),
    }),
  });

const statusThreadPages = (read: ReviewThreads): GhStatusReviewThreadPages => ({
  pullRequestAuthor: read.pullRequestAuthor,
  threads: A.map(read.threads, (thread) => statusThread(thread, read.pullRequestAuthor)),
});

// Every page of the pull request's threads through the kit (which refuses a
// page that claims a successor without a cursor, or names its own cursor).
// REST may recover a failed read, but never a malformed answer: an empty
// comments response cannot excuse a cursor cycle.
const collectRemoteReviewThreads = Effect.fn("YeetStatus.collectRemoteReviewThreads")(function* (
  pullRequestId: string,
  pullRequestNumber: number
): Effect.fn.Return<GhStatusReviewThreadPages, YeetCommandError, ReviewThread | GithubRest> {
  const threads = yield* ReviewThread;
  const read = yield* threads.listByNodeId(pullRequestId).pipe(Effect.result);
  if (Result.isSuccess(read)) return statusThreadPages(read.success);
  if (read.failure.kind === "decode") {
    return yield* YeetCommandError.make({
      message: `Failed to decode PR review threads for yeet status: ${read.failure.reason}.`,
      command: "gh api graphql",
      exitCode: 1,
      cause: read.failure,
    });
  }
  yield* confirmNoReviewComments(pullRequestNumber).pipe(
    Effect.mapError((fallback) =>
      YeetCommandError.make({
        message: `Failed to collect the paginated PR review-thread closeout gate.; REST fallback: ${fallback.message}`,
      })
    )
  );
  return { pullRequestAuthor: O.none<string>(), threads: A.empty<GhStatusReviewThread>() };
});

/**
 * Fetch the branch's recent workflow runs, tolerating any `gh` failure.
 *
 * **Details**
 *
 * Shared with the `--until-merged` merge loop, which needs the same run list to
 * find the failed runs at the current head SHA before drilling into their jobs.
 *
 * **Example** (Reference the workflow-run collector)
 *
 * ```ts
 * import { collectRemoteWorkflowRuns } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(Effect.succeed(collectRemoteWorkflowRuns))) // true
 * ```
 *
 * @param context - Yeet run context naming the branch and repo root.
 * @returns The branch's most recent workflow runs, or an empty list.
 * @category diagnostics
 * @since 0.0.0
 */
export const collectRemoteWorkflowRuns = Effect.fn("YeetStatus.collectRemoteWorkflowRuns")(function* (
  context: RepoRunContext
): Effect.fn.Return<
  ReadonlyArray<GhStatusWorkflowRun>,
  never,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
> {
  // KEEP (D-13): `gh run list --branch` feeds the failed-job collection beside the checks rollup, which no
  // kit member reads.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  const result = yield* runRepoCommandCaptureSplit(
    "gh",
    [
      "run",
      "list",
      "--branch",
      context.branch,
      "--limit",
      "20",
      "--json",
      "databaseId,headSha,status,conclusion,name,event",
    ],
    context.repoRoot
  ).pipe(Effect.orElseSucceed(() => ({ exitCode: 1, output: "", truncated: false })));
  if (result.exitCode !== 0 || result.truncated) {
    return A.empty();
  }
  return yield* decodeGhStatusWorkflowRuns(result.output).pipe(Effect.orElseSucceed(A.empty<GhStatusWorkflowRun>));
});

const RED_RUN_CONCLUSIONS = ["failure", "timed_out"];

/**
 * Whether a finished workflow run left red jobs at its head.
 *
 * **Details**
 *
 * GitHub concludes a run as `cancelled` when a job reached its kill limit and
 * no other job failed. A run that a newer one replaced reads `cancelled` too.
 * So a cancelled run is red only while no newer run of the same workflow and
 * event exists at the same head.
 *
 * **Example** (Read a cancelled run that nothing replaced)
 *
 * ```ts import.meta.vitest name="Read a cancelled run that nothing replaced"
 * import { GhStatusWorkflowRun, isRedYeetWorkflowRun } from "@beep/repo-cli/test/Yeet"
 *
 * const run = GhStatusWorkflowRun.make({
 *   conclusion: "cancelled",
 *   databaseId: 42,
 *   headSha: "abc123",
 *   name: "Check",
 *   status: "completed",
 * })
 * isRedYeetWorkflowRun(run, [run]) // => true
 * ```
 *
 * @param run - The run to judge.
 * @param runs - The branch's runs, to look for a newer one.
 * @returns Whether the run's jobs are worth reading.
 * @category predicates
 * @since 0.0.0
 */
export const isRedYeetWorkflowRun: {
  (runs: ReadonlyArray<GhStatusWorkflowRun>): (run: GhStatusWorkflowRun) => boolean;
  (run: GhStatusWorkflowRun, runs: ReadonlyArray<GhStatusWorkflowRun>): boolean;
} = dual(
  2,
  (run: GhStatusWorkflowRun, runs: ReadonlyArray<GhStatusWorkflowRun>): boolean =>
    O.exists(O.fromNullOr(run.conclusion), (conclusion) => A.contains(RED_RUN_CONCLUSIONS, conclusion)) ||
    (run.conclusion === "cancelled" &&
      !A.some(
        runs,
        (other) =>
          other.databaseId > run.databaseId &&
          other.headSha === run.headSha &&
          other.name === run.name &&
          other.event === run.event
      ))
);

/**
 * The red workflow run whose failed jobs a rerun should start with.
 *
 * **Details**
 *
 * A failed or timed-out run comes before a cancelled one, because a cancelled
 * run may have been stopped by hand and have nothing to repeat.
 *
 * **Example** (Prefer the failed run)
 *
 * ```ts import.meta.vitest name="Prefer the failed run"
 * import { GhStatusWorkflowRun, redYeetWorkflowRunToRerun } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const head = { headSha: "abc123", status: "completed" }
 * const stopped = GhStatusWorkflowRun.make({ ...head, conclusion: "cancelled", databaseId: 43, name: "Heavy Admit" })
 * const failed = GhStatusWorkflowRun.make({ ...head, conclusion: "failure", databaseId: 42, name: "Check" })
 * O.map(redYeetWorkflowRunToRerun([stopped, failed], "abc123"), (run) => run.name) // => O.some("Check")
 * ```
 *
 * @param runs - The branch's runs, newest first.
 * @param headSha - The head commit whose runs count.
 * @returns The run to repeat, or `None` when no run at the head is red.
 * @category getters
 * @since 0.0.0
 */
export const redYeetWorkflowRunToRerun: {
  (headSha: string): (runs: ReadonlyArray<GhStatusWorkflowRun>) => O.Option<GhStatusWorkflowRun>;
  (runs: ReadonlyArray<GhStatusWorkflowRun>, headSha: string): O.Option<GhStatusWorkflowRun>;
} = dual(2, (runs: ReadonlyArray<GhStatusWorkflowRun>, headSha: string): O.Option<GhStatusWorkflowRun> => {
  const red = A.filter(runs, (run) => run.headSha === headSha && isRedYeetWorkflowRun(run, runs));
  return O.orElse(
    A.findFirst(red, (run) => run.conclusion !== "cancelled"),
    () => A.head(red)
  );
});

const HTML_COMMENT_PATTERN = /<!--[\s\S]*?-->/gu;
const MARKDOWN_IMAGE_PATTERN = /!\[[^\]]*\]\([^)]*\)/gu;
const HTML_TAG_PATTERN = /<[^>]*>/gu;
const MARKDOWN_LINK_PATTERN = /\[([^\]]*)\]\([^)]*\)/gu;
const MARKDOWN_LINE_PREFIX_PATTERN = /^[\s>#*\-+]+/u;
const MARKDOWN_EMPHASIS_PATTERN = /[*_`]/gu;

/**
 * Reduce a review-comment body to one plain first line.
 *
 * **Details**
 *
 * Bot review bodies open with machine markers rather than prose — an HTML
 * comment, a shields.io severity badge image, then bolded category text — so a
 * naive first line is empty or a URL. Stripping comments, images, tags, and
 * link syntax first makes the first non-empty line the sentence a human would
 * read.
 *
 * **Example** (Strip a badge-prefixed bot comment)
 *
 * ```ts
 * import { yeetReviewThreadExcerpt } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(yeetReviewThreadExcerpt("<!-- greptile -->\n![](https://img/badge.svg) **logic**: off by one"))
 * ```
 *
 * @param body - Raw review-comment markdown.
 * @returns A single-line, badge-free excerpt bounded for operator output.
 * @category formatting
 * @since 0.0.0
 */
export const yeetReviewThreadExcerpt: (body: string) => string = flow(
  Str.replace(HTML_COMMENT_PATTERN, " "),
  Str.replace(MARKDOWN_IMAGE_PATTERN, " "),
  Str.replace(HTML_TAG_PATTERN, " "),
  Str.replace(MARKDOWN_LINK_PATTERN, "$1"),
  Str.split(/\r?\n/u),
  A.map(flow(Str.replace(MARKDOWN_LINE_PREFIX_PATTERN, ""), Str.replace(MARKDOWN_EMPHASIS_PATTERN, ""), Str.trim)),
  A.findFirst(Str.isNonEmpty),
  O.map((line) => yeetCommentExcerpt(line, threadExcerptLength)),
  O.getOrElse(() => "(no comment body)")
);

const reviewThreadTriage = (
  thread: GhStatusReviewThread,
  comment: O.Option<GhStatusThreadComment> = A.head(thread.comments.nodes)
): YeetStatusReviewThread => {
  const opening = comment;
  return YeetStatusReviewThread.make({
    threadId: thread.id,
    author: pipe(
      opening,
      O.flatMap((comment) => O.fromNullishOr(comment.author)),
      O.map((author) => author.login),
      O.getOrElse(() => "unknown")
    ),
    excerpt: pipe(
      opening,
      O.flatMap((comment) => O.fromNullishOr(comment.body)),
      O.map(yeetReviewThreadExcerpt),
      O.getOrElse(() => "(no comment body)")
    ),
    path: O.fromNullishOr(thread.path),
    line: O.fromNullishOr(thread.line),
    commentDatabaseId: pipe(
      opening,
      O.flatMap((comment) => O.fromNullishOr(comment.databaseId))
    ),
    ...(thread.authorOnly ? { authorOnly: true } : {}),
  });
};

const latestThreadComment = (thread: GhStatusReviewThread): O.Option<GhStatusThreadComment> =>
  pipe(
    O.fromUndefinedOr(thread.latest),
    O.flatMap((latest) => A.last(latest.nodes))
  );

// The newest comment reduced to the two structural facts the rule reads. A
// comment whose author GitHub no longer names (a deleted account) yields None:
// an unidentifiable last speaker is unknown, and unknown never gates.
const newestThreadComment = (thread: GhStatusReviewThread): O.Option<YeetReviewThreadNewestComment> =>
  pipe(
    latestThreadComment(thread),
    O.flatMap((comment) => O.fromNullishOr(comment.author)),
    O.map((author) =>
      YeetReviewThreadNewestComment.make({
        authorLogin: author.login,
        authorKind: yeetReviewCommentAuthorKind(O.fromUndefinedOr(author.__typename)),
      })
    )
  );

const reviewThreadStateInput = (
  thread: GhStatusReviewThread,
  pullRequestAuthor: O.Option<string>
): YeetReviewThreadStateInput =>
  yeetReviewThreadStateInput(YeetReviewThreadStateSource.make(thread), pullRequestAuthor, newestThreadComment(thread));

/**
 * One pull request's review threads, partitioned by what each still owes.
 *
 * **Details**
 *
 * The unresolved rows are triaged from each thread's *opening* comment, which
 * is the objection being raised; the follow-up and acknowledgement rows are
 * triaged from the *newest* one, which is the sentence that made the thread
 * outstanding again. `counts` tallies every thread including the answered
 * ones, so the partition can be audited against the pull request's own total.
 *
 * **Example** (An empty pull request owes nothing)
 *
 * ```ts
 * import { YeetReviewThreadStateCounts, YeetStatusThreadTriage } from "@beep/repo-cli/test/Yeet"
 *
 * const triage = YeetStatusThreadTriage.make({
 *   counts: YeetReviewThreadStateCounts.make({ unresolved: 0, followUp: 0, acknowledged: 0, answered: 0 }),
 *   unresolvedThreads: [],
 *   followUpThreads: [],
 *   acknowledgedThreads: [],
 * })
 * console.log(triage.counts.followUp) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetStatusThreadTriage extends S.Opaque<YeetStatusThreadTriage, { readonly brand: unique symbol }>()(
  S.Struct({
    counts: YeetReviewThreadStateCounts,
    unresolvedThreads: S.Array(YeetStatusReviewThread),
    followUpThreads: S.Array(YeetStatusReviewThread),
    acknowledgedThreads: S.Array(YeetStatusReviewThread),
  }).pipe(
    $I.annoteSchema("YeetStatusThreadTriage", {
      description: "A pull request's review threads partitioned by classified state, with per-state tallies.",
    })
  )
) {}

const triageThreadsInState = (
  classified: ReadonlyArray<readonly [GhStatusReviewThread, YeetReviewThreadState]>,
  tag: YeetReviewThreadStateTag,
  comment: (thread: GhStatusReviewThread) => O.Option<GhStatusThreadComment>
): ReadonlyArray<YeetStatusReviewThread> =>
  pipe(
    classified,
    A.filter(([, state]) => Str.Equivalence(state.state, tag)),
    A.map(([thread]) => reviewThreadTriage(thread, comment(thread)))
  );

const classifyReviewThreads = (
  threads: ReadonlyArray<GhStatusReviewThread>,
  pullRequestAuthor: O.Option<string>
): YeetStatusThreadTriage => {
  const classified = A.map(
    threads,
    (thread) => [thread, deriveYeetReviewThreadState(reviewThreadStateInput(thread, pullRequestAuthor))] as const
  );
  return YeetStatusThreadTriage.make({
    counts: summarizeYeetReviewThreadStates(A.map(classified, ([, state]) => state)),
    unresolvedThreads: triageThreadsInState(classified, "unresolved", (thread) => A.head(thread.comments.nodes)),
    followUpThreads: triageThreadsInState(classified, "resolved-follow-up", latestThreadComment),
    acknowledgedThreads: triageThreadsInState(classified, "resolved-acknowledged", latestThreadComment),
  });
};

/**
 * Classify a `ReviewThread` read the way `yeet status` does.
 *
 * **Details**
 *
 * The seam the thread gate is tested through: it takes what
 * `ReviewThread.listByNodeId` returns and builds the same partition
 * `collectYeetStatus` builds the remote summary from, so a test can exercise
 * the rule against a real payload without a client.
 *
 * **Example** (Classify a pull request with no threads)
 *
 * ```ts
 * import { ReviewThreads } from "@beep/github/ReviewThread"
 * import { yeetStatusThreadTriageForTesting } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const read = ReviewThreads.make({ pullRequestAuthor: O.some("octocat"), threads: [] })
 * console.log(yeetStatusThreadTriageForTesting(read).counts.unresolved) // 0
 * ```
 *
 * @param read - Every review thread of one pull request, with its author.
 * @returns The classified partition of those threads.
 * @category diagnostics
 * @since 0.0.0
 */
export const yeetStatusThreadTriageForTesting = (read: ReviewThreads): YeetStatusThreadTriage => {
  const pages = statusThreadPages(read);
  return classifyReviewThreads(pages.threads, pages.pullRequestAuthor);
};

const skippedRemote = YeetStatusRemote.make({
  available: false,
  checked: false,
  detail: "pass --remote to include live GitHub PR data",
});

const RED_IN_A_FAILED_RUN = '.conclusion | IN("failure", "timed_out", "cancelled")';
const RED_IN_A_CANCELLED_RUN = `(.conclusion | IN("failure", "timed_out")) or (.conclusion == "cancelled" and (.steps | length) > 0 and (.completedAt | fromdate) - (.startedAt | fromdate) >= ${CI_RECOGNIZED_KILL_LIMIT_SECONDS})`;

/**
 * Build the read-only failed-job listing suggested when a same-SHA red run is
 * rerunnable.
 *
 * **Details**
 *
 * Job-scoped on purpose, matching the merge loop's rerun command. A run-level
 * `--failed` rerun re-executes every failed job in the run, so a genuine red
 * sharing the run with a flake gets re-run as a side effect of the flake —
 * the exact behaviour the merge loop bans. Status has only the run-level
 * record at this seam, so it suggests the listing that surfaces
 * each failed job's `databaseId` and lets the decision text name the
 * job-scoped rerun form.
 *
 * GitHub calls a job `cancelled` when its kill limit ended it and also when it
 * was stopped with its run. So the listing of a cancelled run names a cancelled
 * job only when it had started and ran for five minutes or more.
 *
 * **Example** (Suggest the failed-job listing for a run)
 *
 * ```ts import.meta.vitest name="Suggest the failed-job listing for a run"
 * import { yeetRerunJobListingCommand } from "@beep/repo-cli/test/Yeet"
 *
 * const listing = yeetRerunJobListingCommand({ conclusion: "failure", databaseId: 123 })
 * listing.startsWith("gh run view 123 --json jobs") // => true
 * ```
 *
 * @param run - The conclusion and database id of the workflow run.
 * @returns The read-only `gh run view` job listing command.
 * @category formatting
 * @since 0.0.0
 */
export const yeetRerunJobListingCommand = ({
  conclusion,
  databaseId,
}: Pick<GhStatusWorkflowRun, "conclusion" | "databaseId">): string =>
  `gh run view ${databaseId} --json jobs --jq '.jobs[] | select(${conclusion === "cancelled" ? RED_IN_A_CANCELLED_RUN : RED_IN_A_FAILED_RUN}) | [.databaseId, .name] | @tsv'`;

/**
 * Render the same-SHA rerun decision line that teaches the job-scoped form.
 *
 * **Details**
 *
 * A cancelled run alone does not prove a red job, because it may have been
 * stopped by hand. Its line leaves the decision to the job listing.
 *
 * **Example** (Name the job-scoped rerun for a red run)
 *
 * ```ts import.meta.vitest name="Name the job-scoped rerun for a red run"
 * import { yeetRerunDecisionText } from "@beep/repo-cli/test/Yeet"
 *
 * yeetRerunDecisionText({ conclusion: "failure", name: "Check" }).startsWith("same-SHA red detected") // => true
 * yeetRerunDecisionText({ conclusion: "cancelled", name: "Check" }).startsWith("same-SHA red detected") // => false
 * ```
 *
 * @param run - The conclusion and name of the workflow run.
 * @returns Operator guidance naming `gh run rerun --job`, never `--failed`.
 * @category formatting
 * @since 0.0.0
 */
export const yeetRerunDecisionText = ({
  conclusion,
  name,
}: Pick<GhStatusWorkflowRun, "conclusion" | "name">): string =>
  conclusion === "cancelled"
    ? `${name} was cancelled at this SHA; rerun a job the listing names with \`gh run rerun --job <databaseId>\`, never \`--failed\`; when it names none, no job in it failed or ran for five minutes`
    : `same-SHA red detected for ${name}; rerun one job with \`gh run rerun --job <databaseId>\`, never \`--failed\``;

// Use the shared pushed-branch REST lookup after any failed GraphQL read.
// Only a successful empty lookup proves absence; two failed reads stay unknown.
const readRemotePullRequest = Effect.fn("YeetStatus.readRemotePullRequest")(function* (context: RepoRunContext) {
  // KEEP (D-13): `mergeStateStatus` and `reviewDecision` are GraphQL-only fields `gh pr view` resolves from
  // the branch.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  const primary = yield* ghOutput({
    args: [
      "pr",
      "view",
      "--json",
      "id,number,url,state,baseRefName,mergeable,mergeStateStatus,isDraft,isCrossRepository,reviewDecision,headRefOid,labels,title,body",
    ],
    cwd: context.repoRoot,
    label: "gh pr view",
    onFailure: (failure) =>
      YeetCommandError.make({
        message: Match.value(failure).pipe(
          Match.tag("nonzero-exit", ({ output }) => `gh pr view failed: ${Str.trim(output)}`),
          Match.tag("truncated", () => "gh pr view output exceeded the repo-run capture limit"),
          Match.tag("spawn", () => "could not start gh pr view"),
          Match.exhaustive
        ),
        cause: failure,
      }),
  }).pipe(
    Effect.flatMap((output) =>
      decodeGhStatusPullRequest(output).pipe(
        Effect.mapError(YeetCommandError.new("Failed to decode gh pr view JSON for yeet status."))
      )
    ),
    Effect.result
  );
  if (Result.isSuccess(primary)) return O.some(primary.success);
  return yield* Effect.gen(function* () {
    const found = yield* findOpenPullRequestViaRest(context).pipe(provideYeetGhLogin(context.repoRoot));
    if (O.isNone(found)) return O.none<GhStatusPullRequest>();
    // KEEP (D-13): the REST `pulls/{n}` fallback keeps gh's tri-state `mergeable` projection.
    // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
    const output = yield* ghOutput({
      args: [
        "api",
        `repos/{owner}/{repo}/pulls/${found.value.number}`,
        "--jq",
        '{id: .node_id, number, url: .html_url, state: (if .merged then "MERGED" else (.state | ascii_upcase) end), baseRefName: .base.ref, mergeable: (if .mergeable == null then "UNKNOWN" elif .mergeable then "MERGEABLE" else "CONFLICTING" end), mergeStateStatus: (.mergeable_state // "unknown" | ascii_upcase), isDraft: .draft, isCrossRepository: (.head.repo.full_name != .base.repo.full_name), reviewDecision: null, headRefOid: .head.sha, labels, title, body}',
      ],
      cwd: context.repoRoot,
      label: "gh api pull request status",
      onFailure: YeetCommandError.new("Failed to read PR status through GitHub REST."),
    });
    return yield* decodeGhStatusPullRequest(output).pipe(
      // REST PR metadata has no review decision. Null from the projection
      // means unread here, whereas GraphQL null means no decision is required.
      Effect.mapBoth({
        onFailure: YeetCommandError.new("Failed to decode GitHub REST PR status."),
        onSuccess: (view) => O.some({ ...view, reviewDecision: "UNKNOWN" }),
      })
    );
  }).pipe(
    Effect.mapError((fallback) =>
      YeetCommandError.make({
        message: `${primary.failure.message}; REST fallback: ${fallback.message}`,
        cause: fallback,
      })
    )
  );
});

// As in the REST merge gate, no inline comments proves zero review threads.
// Existing comments cannot establish resolution state and must fail closed.
const confirmNoReviewComments = Effect.fn("YeetStatus.confirmNoReviewComments")(function* (
  number: number
): Effect.fn.Return<void, YeetCommandError, GithubRest> {
  const hasComments = yield* GithubRest.use((rest) => rest.hasReviewComments(number)).pipe(
    Effect.mapError((error) =>
      YeetCommandError.new(
        error.kind === "decode" ? "Could not decode REST review comments." : "Could not read REST review comments."
      )(error)
    )
  );
  if (hasComments) {
    return yield* YeetCommandError.make({ message: "review comments exist; thread resolution is unknown" });
  }
});

const collectRemoteStatus = Effect.fn("YeetStatus.collectRemoteStatus")(function* (
  context: RepoRunContext,
  remote: boolean
): Effect.fn.Return<
  YeetStatusRemote,
  YeetCommandError,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  if (!remote) {
    return skippedRemote;
  }
  const lookup = yield* readRemotePullRequest(context).pipe(Effect.result);
  if (Result.isFailure(lookup)) {
    return YeetStatusRemote.make({
      available: false,
      checked: true,
      detail: lookup.failure.message,
      readFailure: O.some(lookup.failure),
    });
  }
  if (O.isNone(lookup.success)) {
    return YeetStatusRemote.make({
      available: false,
      checked: true,
      detail: "GitHub REST found no open pull request for the current branch",
    });
  }
  const view = lookup.success.value;
  // Only the review-thread read needs the pull request view (its node id), so
  // the census, required census, thread pages and run list start together once
  // the view decodes: two gh round-trips deep instead of five (W10). Outcomes
  // surface in the old sequential order, so the first failing read in that
  // order still names the error and the snapshot is unchanged.
  const threadPagesRead: Effect.Effect<
    GhStatusReviewThreadPages,
    YeetCommandError,
    SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
  > = collectRemoteReviewThreads(view.id, view.number).pipe(provideYeetGhLogin(context.repoRoot));
  const [checksResult, requiredChecksResult, threadPagesResult, workflowRunsResult] = yield* Effect.all(
    [
      collectRemoteChecks(context, false),
      collectRemoteChecks(context, true),
      threadPagesRead,
      collectRemoteWorkflowRuns(context),
    ],
    { concurrency: "unbounded", mode: "result" }
  );
  const settledRows = O.map(skipDraftGate(view.isDraft)<GhStatusCheck>);
  const checks = yield* Effect.fromResult(Result.map(checksResult, settledRows));
  const markedRequired = yield* Effect.fromResult(Result.map(requiredChecksResult, settledRows));
  const requiredChecks = O.map(markedRequired, (marked) =>
    draftRequiredRows(view.isDraft)(O.getOrElse(checks, A.empty<GhStatusCheck>), marked)
  );
  const threadPages = yield* Effect.fromResult(threadPagesResult);
  const triage = classifyReviewThreads(threadPages.threads, threadPages.pullRequestAuthor);
  const unresolvedReviewThreads = A.map(
    triage.unresolvedThreads,
    (thread) => `${thread.threadId}${O.match(thread.path, { onNone: () => Str.empty, onSome: (path) => ` (${path})` })}`
  );
  const checkSummary = summarizeRemoteChecksForTesting(checks, requiredChecks);
  const workflowRuns = yield* Effect.fromResult(workflowRunsResult);
  const hasFailingCheck = pipe(
    checkSummary.failingCheckCount,
    O.exists((count) => count > 0)
  );
  // A same-SHA failed run stays in `gh run list` after a rerun turns the checks
  // green, so rerun guidance is only actionable while a check is still red.
  const rerunnableFailedRun = O.filter(redYeetWorkflowRunToRerun(workflowRuns, view.headRefOid), () => hasFailingCheck);
  const rerunFailedCommand = O.map(rerunnableFailedRun, yeetRerunJobListingCommand);
  const rerunFailedDecision = pipe(
    rerunnableFailedRun,
    O.map(yeetRerunDecisionText),
    O.orElse(() => O.some("no same-SHA failed workflow rerun is currently indicated"))
  );
  return YeetStatusRemote.make({
    available: true,
    checked: true,
    detail: `PR #${view.number} ${view.state}`,
    readFailure: O.match(O.all([checks, requiredChecks]), {
      onNone: () =>
        // biome-ignore lint/plugin/prefer-schema-make-option: Fail closed: None reads as a pass here, so a refused input must throw
        O.some(YeetCommandError.make({ message: "Failed to read the complete pull request check census." })),
      onSome: O.none,
    }),
    checks: A.map(O.getOrElse(checks, A.empty), (row) =>
      statusWatchCheck(
        row,
        O.exists(
          requiredChecks,
          A.some((required) => required.name === row.name)
        )
      )
    ),
    isDraft: view.isDraft,
    isCrossRepository: view.isCrossRepository,
    labels: A.map(view.labels, (label) => label.name),
    number: view.number,
    ...O.getSomesStruct({ title: O.fromUndefinedOr(view.title), body: O.fromUndefinedOr(view.body) }),
    state: view.state,
    url: view.url,
    unresolvedReviewThreadCount: triage.counts.unresolved,
    unresolvedReviewThreads,
    unresolvedThreads: O.some(triage.unresolvedThreads),
    followUpThreadCount: triage.counts.followUp,
    followUpThreads: O.some(triage.followUpThreads),
    acknowledgedThreadCount: triage.counts.acknowledged,
    acknowledgedThreads: O.some(triage.acknowledgedThreads),
    headSha: O.some(view.headRefOid),
    ...O.getSomesStruct({
      ...checkSummary,
      rerunFailedCommand,
      rerunFailedDecision,
    }),
    ...O.getSomesStruct({
      baseRefName: O.fromNullishOr(view.baseRefName),
      mergeStateStatus: O.fromNullishOr(view.mergeStateStatus),
      mergeable: O.fromNullishOr(view.mergeable),
      reviewDecision: O.fromNullishOr(view.reviewDecision),
    }),
  });
});

const STAGE_AND_PUBLISH_COMMAND =
  'stage intended files, then run `bun run beep yeet publish --staged-only --message "..."`';
const OPEN_PULL_REQUEST_COMMAND =
  'run `bun run beep yeet publish --message "..."` to open the draft PR and submit the readiness monitor';
const MERGE_READY_COMMAND = "re-read the review threads, confirm GitHub mergeability, then merge the PR";
const REVIEW_WINDOW_COMMAND =
  "wait for the review window, then re-run `bun run beep yeet status --remote`; never merge while it is open or unknown";
const REPLY_COMMAND = "run `bun run beep yeet reply` to answer the outstanding review threads";
// No review-bot gate here: which bots review a pull request rotates with the
// operator's quota, so the suggested closeout gates only on review threads.
const CLOSEOUT_COMMAND = "run `bun run beep yeet closeout --summary --require-review-comments 0`";
const VERIFY_OR_REMOTE_COMMAND = "run `bun run beep yeet verify` or pass `--remote` for PR status";

// The review window is read lazily, once it is the only criterion left: the
// read costs REST calls on every poll, and the window is named as the blocker
// only when nothing else blocks. A read that fails comes back `unknown`, which
// holds the gate exactly as an open window does.
const withReviewWindow = Effect.fn("YeetStatus.withReviewWindow")(function* (
  context: RepoRunContext,
  closeout: YeetStatusArtifact,
  remote: YeetStatusRemote
) {
  const target = pipe(
    deriveYeetMergeReady(closeout, remote),
    O.filter((ready) => yeetReviewWindowDue(ready.criteria)),
    O.flatMap(() => O.all({ prNumber: O.fromUndefinedOr(remote.number), headSha: remote.headSha }))
  );
  if (O.isNone(target)) return remote;
  const reviewWindow = yield* readYeetReviewWindowAsGhLogin(context, target.value);
  return YeetStatusRemote.make({ ...remote, reviewWindow: O.some(reviewWindow) });
});

// GitHub reports a draft pull request's merge state as `DRAFT`, so on a draft
// the merge-state criterion fails for the same reason `not-draft` does and says
// nothing about the base. Mergeability (`MERGEABLE` vs `CONFLICTING`) still
// carries the base-conflict signal on a draft.
// The review window starts when the draft is flipped, so on a draft it has not
// begun and cannot be the reason the flip is withheld.
const draftMaskedCriteria: ReadonlyArray<YeetMergeReadyCriterion> = [
  "not-draft",
  "merge-state-acceptable",
  "review-window-elapsed",
];

/**
 * Whether a draft pull request is blocked by its draft flag alone.
 *
 * **Details**
 *
 * True when the pull request is a draft, its merge state is `DRAFT` or an
 * accepted state, and every other hard criterion holds: the closeout bound the
 * current head, the required checks are green, every review thread is answered,
 * it is mergeable, and the review decision is acceptable. The review window is
 * not asked of a draft: it starts at the flip. `monitor --until-ready` ends
 * `ready-pending-flip` on it (push-first-publish D9) and leaves the flip to
 * `yeet ready`; the owner should have flipped at content-final, before the
 * checks finished (review-window ruling, 2026-10-06).
 *
 * **Example** (A green draft is pending its flip)
 *
 * ```ts
 * import { deriveYeetMergeReady, deriveYeetReadyPendingFlip, YeetStatusArtifact, YeetStatusRemote } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const remote = YeetStatusRemote.make({
 *   available: true, checked: true, detail: "PR #42 OPEN", state: "OPEN", isDraft: true,
 *   mergeable: "MERGEABLE", mergeStateStatus: "DRAFT", headSha: O.some("abc"),
 *   requiredCheckCount: 3, failingRequiredCheckCount: 0, pendingRequiredCheckCount: 0, unresolvedReviewThreadCount: 0,
 * })
 * const closeout = YeetStatusArtifact.make({
 *   detail: "closed", issueCount: 0, path: "pr-closeout.json", state: "present", reviewedHeadSha: O.some("abc"),
 * })
 * const ready = deriveYeetMergeReady(closeout, remote)
 * console.log(O.exists(ready, (value) => deriveYeetReadyPendingFlip(remote, value))) // true
 * ```
 *
 * @param remote - Live pull request summary the verdict was derived from.
 * @param mergeReady - The merge-readiness verdict for the same read.
 * @returns Whether only the draft flag keeps the pull request from readiness.
 * @category diagnostics
 * @since 0.0.0
 */
export const deriveYeetReadyPendingFlip: {
  (mergeReady: YeetMergeReady): (remote: YeetStatusRemote) => boolean;
  (remote: YeetStatusRemote, mergeReady: YeetMergeReady): boolean;
} = dual(
  2,
  (remote: YeetStatusRemote, mergeReady: YeetMergeReady): boolean =>
    remote.isDraft === true &&
    !mergeReady.ready &&
    O.exists(
      O.fromUndefinedOr(remote.mergeStateStatus),
      (status) => Str.toUpperCase(status) === "DRAFT" || mergeStateIsAcceptable(remote)
    ) &&
    A.every(
      YeetMergeReadyCriterion.literals,
      (criterion) =>
        A.contains(draftMaskedCriteria, criterion) || mergeReadyCriterionHolds(mergeReady.criteria, criterion)
    )
);

// Threads are the one blocker with a command of its own, and it is suggested
// only when posting those replies is what is left to do: live threads owe an
// answer and every other criterion already holds. Read
// across every criterion rather than off `failing` alone: `failing` names only
// the first blocker in protocol order, so threads leading it says nothing
// about the checks, mergeability, or review decision behind it, and naming
// replies while the pipeline is also red would send the operator to answer
// reviewers on a branch that cannot merge either way. A `threads-resolved`
// failure carried only by the closeout artifact's own thread issues is
// answered by re-running closeout, not by posting replies nobody is owed.
// The review window is not read while a thread blocks, so it is left out too.
const repliesAreTheNextStep = (mergeReady: O.Option<YeetMergeReady>, remote: YeetStatusRemote): boolean =>
  outstandingThreadCount(remote) > 0 &&
  O.exists(mergeReady, (value) =>
    A.every(
      YeetMergeReadyCriterion.literals,
      (criterion) =>
        YeetMergeReadyCriterion.is["threads-resolved"](criterion) ||
        YeetMergeReadyCriterion.is["review-window-elapsed"](criterion) ||
        mergeReadyCriterionHolds(value.criteria, criterion)
    )
  );

const nextCommandForRemote = (
  verdict: YeetStatusArtifact,
  closeout: YeetStatusArtifact,
  remote: YeetStatusRemote
): string => {
  if (closeout.state !== "present") {
    return CLOSEOUT_COMMAND;
  }
  const mergeReady = deriveYeetMergeReady(closeout, remote);
  if (O.exists(mergeReady, (value) => value.ready)) {
    return MERGE_READY_COMMAND;
  }
  if (repliesAreTheNextStep(mergeReady, remote)) {
    return REPLY_COMMAND;
  }
  if (O.exists(mergeReady, (value) => O.contains(value.failing, "review-window-elapsed"))) {
    return REVIEW_WINDOW_COMMAND;
  }
  if (remote.rerunFailedCommand !== undefined && verdict.outcome === "success") {
    return `${remote.rerunFailedCommand} # ${remote.rerunFailedDecision ?? "same-SHA failed workflow"}`;
  }
  return CLOSEOUT_COMMAND;
};

const nextCommandForStatus = (
  worktree: YeetStatusWorktree,
  verdict: YeetStatusArtifact,
  closeout: YeetStatusArtifact,
  remote: YeetStatusRemote
): string =>
  pipe(
    [
      O.fromUndefinedOr(verdict.repairCommand),
      worktree.clean ? O.none<string>() : O.some(STAGE_AND_PUBLISH_COMMAND),
      remote.checked && !remote.available ? O.some(OPEN_PULL_REQUEST_COMMAND) : O.none<string>(),
      remote.available ? O.some(nextCommandForRemote(verdict, closeout, remote)) : O.none<string>(),
    ],
    A.getSomes,
    A.head,
    O.getOrElse(() => VERIFY_OR_REMOTE_COMMAND)
  );

/**
 * Collect a local-first Yeet operator status snapshot.
 *
 * **Example** (Reference the status collector)
 *
 * ```ts
 * import { collectYeetStatus } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(collectYeetStatus)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category diagnostics
 * @since 0.0.0
 */
export const collectYeetStatus = Effect.fn("YeetStatus.collectYeetStatus")(function* (
  context: RepoRunContext,
  remote: boolean
): Effect.fn.Return<
  YeetStatusSnapshot,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const verdictPath = yield* runArtifactPathForContext(context, "verdict.json");
  const closeoutPath = yield* runArtifactPathForContext(context, "pr-closeout.json");
  const statusPath = yield* statusPathForContext(context);
  const [worktree, verdict, closeout, unwindowedRemote, gateVerdicts, createdAt] = yield* Effect.all(
    [
      collectWorktreeStatus(context),
      readVerdictArtifact(verdictPath),
      readCloseoutArtifact(closeoutPath),
      collectRemoteStatus(context, remote),
      collectYeetGateStaleness(context).pipe(Effect.orElseSucceed(A.empty<GateStalenessVerdict>)),
      DateTime.now.pipe(Effect.map(DateTime.formatIso)),
    ],
    { concurrency: "unbounded" }
  );
  const remoteStatus = yield* withReviewWindow(context, closeout, unwindowedRemote);
  return YeetStatusSnapshot.make({
    base: context.base,
    branch: context.branch,
    closeout,
    createdAt,
    head: context.head,
    nextCommand: nextCommandForStatus(worktree, verdict, closeout, remoteStatus),
    remote: remoteStatus,
    runId: yield* runIdForContext(context),
    schemaVersion: "yeet-status/v1",
    statusPath,
    verdict,
    worktree,
    mergeReady: deriveYeetMergeReady(closeout, remoteStatus),
    staleGates: staleGateVerdicts(gateVerdicts),
    unprovenGates: unprovenGateVerdicts(gateVerdicts),
  });
});

const renderWorktreeLine = (worktree: YeetStatusWorktree): string =>
  `${worktree.clean ? "clean" : "dirty"} (${worktree.staged} staged, ${worktree.unstaged} unstaged, ${worktree.untracked} untracked)`;

const optionalCount = (value: number | undefined): number =>
  pipe(
    O.fromUndefinedOr(value),
    O.getOrElse(() => 0)
  );

const renderCheckLine = (remote: YeetStatusRemote): string => {
  if (!remote.checked) return "checks: not checked";
  if (O.isSome(remote.readFailure)) return "checks: incomplete remote read; retry before assessing readiness";
  if (remote.requiredCheckCount !== undefined) {
    return `checks: ${remote.requiredCheckCount} required (${optionalCount(remote.failingRequiredCheckCount)} failing, ${optionalCount(remote.pendingRequiredCheckCount)} pending); ${optionalCount(remote.optionalCheckCount)} optional (${optionalCount(remote.failingOptionalCheckCount)} failing, ${optionalCount(remote.pendingOptionalCheckCount)} pending)`;
  }
  if (remote.checkCount !== undefined) {
    return `checks: ${remote.checkCount} total, ${optionalCount(remote.failingCheckCount)} failing, ${optionalCount(remote.pendingCheckCount)} pending (legacy unsplit snapshot)`;
  }
  return "checks: not checked";
};

const renderThreadTriageLine = (thread: YeetStatusReviewThread): string => {
  const location = pipe(
    thread.path,
    O.map((path) => ` ${path}${O.match(thread.line, { onNone: () => Str.empty, onSome: (line) => `:${line}` })}`),
    O.getOrElse(() => Str.empty)
  );
  const commentId = O.match(thread.commentDatabaseId, {
    onNone: () => Str.empty,
    onSome: (id) => ` comment ${id}`,
  });
  return `  - ${thread.threadId}${commentId}${location} @${thread.author}: ${thread.excerpt}`;
};

// A resolved-thread section prints only when it has threads: a snapshot taken
// before the state existed carries None, and a pull request with none carries
// an empty list, and neither should print a heading claiming zero.
const renderThreadSection = (
  threads: O.Option<ReadonlyArray<YeetStatusReviewThread>>,
  header: (count: number) => string
): ReadonlyArray<string> =>
  pipe(
    threads,
    O.filter(A.isReadonlyArrayNonEmpty),
    O.match({
      onNone: A.empty<string>,
      onSome: (present) => [header(A.length(present)), ...A.map(present, renderThreadTriageLine)],
    })
  );

/**
 * Render the unresolved-thread block of a status summary.
 *
 * **Details**
 *
 * When triage context is available each thread gets its own line carrying the
 * GraphQL thread id, the REST comment `databaseId`, the location, the author,
 * and a plain first-line excerpt — the exact columns a reply drafts file needs.
 * Snapshots written before that context existed fall back to the original
 * inline id list rather than losing the count.
 *
 * **Example** (Render an unchecked remote)
 *
 * ```ts
 * import { renderYeetReviewThreadBlock, YeetStatusRemote } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(renderYeetReviewThreadBlock(
 *   YeetStatusRemote.make({ available: false, checked: false, detail: "pass --remote" })
 * ))
 * ```
 *
 * @param remote - Live pull request summary, checked or not.
 * @returns The `review threads:` line plus one indented line per thread.
 * @category formatting
 * @since 0.0.0
 */
export const renderYeetReviewThreadBlock = (remote: YeetStatusRemote): string => {
  if (!remote.checked || !remote.available) {
    return "review threads: not checked";
  }
  const header = `review threads: ${remote.unresolvedReviewThreadCount ?? 0} unresolved`;
  const unresolvedBlock = pipe(
    remote.unresolvedThreads,
    O.filter(A.isReadonlyArrayNonEmpty),
    O.match({
      onNone: () => {
        const threads = remote.unresolvedReviewThreads ?? A.empty<string>();
        return A.isReadonlyArrayNonEmpty(threads) ? `${header} -> ${A.join(threads, ", ")}` : header;
      },
      onSome: (threads) => A.join([header, ...A.map(threads, renderThreadTriageLine)], "\n"),
    })
  );
  return A.join(
    [
      unresolvedBlock,
      ...renderThreadSection(
        remote.followUpThreads,
        (count) =>
          `review follow-ups: ${count} resolved thread(s) where a reviewer spoke last; read and answer them (yeet reply posts on them)`
      ),
      ...renderThreadSection(
        remote.acknowledgedThreads,
        (count) => `review acknowledgements: ${count} resolved thread(s) a review bot confirmed; advisory, nothing owed`
      ),
    ],
    "\n"
  );
};

const renderMergeReadyDetail = (mergeReady: YeetMergeReady, reviewWindow: O.Option<YeetReviewWindow>): string => {
  const greptile = O.match(mergeReady.criteria.greptileScore, {
    onNone: () => Str.empty,
    onSome: (score) => ` (greptile ${score})`,
  });
  return O.match(mergeReady.failing, {
    onNone: () => `merge-ready: yes${greptile}`,
    onSome: (failing) =>
      `merge-ready: no, blocked on ${failing}${renderYeetReviewWindowHold(mergeReady.failing, reviewWindow)}${greptile}`,
  });
};

const renderMergeReadyLine = (snapshot: YeetStatusSnapshot): string =>
  pipe(
    snapshot.mergeReady,
    O.match({
      onNone: () => "merge-ready: not checked",
      onSome: (mergeReady) => renderMergeReadyDetail(mergeReady, snapshot.remote.reviewWindow),
    })
  );

// Unmet review-bot gates from the last closeout, shown for the operator to
// judge and never folded into merge readiness.
const renderReviewBotAdvisoryLines = (closeout: YeetStatusArtifact): ReadonlyArray<string> =>
  pipe(
    O.fromUndefinedOr(closeout.gateIssues),
    O.filter(A.isReadonlyArrayNonEmpty),
    O.map((issues) => `- review-bot advisories (never block merge-ready): ${A.join(issues, " ")}`),
    O.toArray
  );

/**
 * Render a concise human-readable Yeet status block.
 *
 * **Example** (Render a yeet status summary)
 *
 * ```ts
 * import { renderYeetStatusSummary, YeetStatusSnapshot, YeetStatusWorktree, YeetStatusArtifact, YeetStatusRemote } from "@beep/repo-cli/test/Yeet"
 *
 * const text = renderYeetStatusSummary(YeetStatusSnapshot.make({
 *   base: "origin/main",
 *   branch: "feature",
 *   closeout: YeetStatusArtifact.make({ detail: "missing", path: "pr-closeout.json", state: "missing" }),
 *   createdAt: "2026-06-11T00:00:00.000Z",
 *   head: "HEAD",
 *   nextCommand: "bun run beep yeet verify",
 *   remote: YeetStatusRemote.make({ available: false, checked: false, detail: "pass --remote" }),
 *   runId: "feature",
 *   schemaVersion: "yeet-status/v1",
 *   statusPath: ".beep/yeet/runs/feature/status.json",
 *   verdict: YeetStatusArtifact.make({ detail: "missing", path: "verdict.json", state: "missing" }),
 *   worktree: YeetStatusWorktree.make({ clean: true, staged: 0, unstaged: 0, untracked: 0 }),
 * }))
 * console.log(text) // example value
 * ```
 *
 * @param snapshot - Yeet status snapshot to render.
 * @returns A compact text block for operator-facing status output.
 * @category formatting
 * @since 0.0.0
 */
export const renderYeetStatusSummary = (snapshot: YeetStatusSnapshot): string =>
  pipe(
    [
      "yeet status",
      `- branch: ${snapshot.branch}`,
      `- base/head: ${snapshot.base}...${snapshot.head}`,
      `- worktree: ${renderWorktreeLine(snapshot.worktree)}`,
      `- verdict: ${snapshot.verdict.detail}`,
      `- ${renderYeetLaneDigestBlock(snapshot.verdict)}`,
      `- closeout: ${snapshot.closeout.detail}`,
      `- remote: ${snapshot.remote.checked ? snapshot.remote.detail : "remote not checked"}`,
      `- ${renderCheckLine(snapshot.remote)}`,
      `- ${renderYeetReviewThreadBlock(snapshot.remote)}`,
      `- ${renderMergeReadyLine(snapshot)}`,
      ...renderReviewBotAdvisoryLines(snapshot.closeout),
      `- ${renderYeetGateStalenessBlock(snapshot.staleGates, snapshot.unprovenGates)}`,
      `- rerun-failed: ${snapshot.remote.rerunFailedDecision ?? "not checked"}`,
      `- status artifact: ${snapshot.statusPath}`,
      `- next: ${snapshot.nextCommand}`,
    ],
    A.join("\n")
  );

/**
 * Write a Yeet status snapshot to its status artifact path.
 *
 * **Example** (Reference the snapshot writer)
 *
 * ```ts
 * import { writeYeetStatusSnapshot } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(writeYeetStatusSnapshot)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category diagnostics
 * @since 0.0.0
 */
export const writeYeetStatusSnapshot = Effect.fn("YeetStatus.writeYeetStatusSnapshot")(function* (
  snapshot: YeetStatusSnapshot
): Effect.fn.Return<void, YeetCommandError, SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const json = yield* YeetStatusSnapshotJson.encode(snapshot).pipe(
    Effect.mapError(YeetCommandError.new("Failed to encode yeet status JSON."))
  );
  yield* fs
    .makeDirectory(path.dirname(snapshot.statusPath), { recursive: true })
    .pipe(Effect.mapError(YeetCommandError.new(`Failed to create yeet status directory for ${snapshot.statusPath}.`)));
  yield* fs
    .writeFileString(snapshot.statusPath, `${json}\n`)
    .pipe(Effect.mapError(YeetCommandError.new(`Failed to write yeet status artifact ${snapshot.statusPath}.`)));
});

/**
 * Expose the status artifact path helper to focused tests.
 *
 * @category testing
 * @since 0.0.0
 */
export const yeetStatusPathForTesting = statusPathForContext;

/**
 * Project a decoded verdict into the status artifact, exposed for tests.
 *
 * **Example** (Carry a lane digest into the artifact)
 *
 * ```ts
 * import { yeetStatusArtifactFromVerdictForTesting, YeetVerdict, YeetVerdictLane } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const lane = YeetVerdictLane.make({ id: "quality:fallow", label: "quality:fallow", phase: "full", status: "passed", inputDigest: O.some("abc") })
 * const verdict = YeetVerdict.make({
 *   schemaVersion: "yeet-verdict/v2",
 *   base: "origin/main",
 *   branch: "feat/x",
 *   committed: true,
 *   createdAt: "2026-09-12T00:00:00.000Z",
 *   head: "HEAD",
 *   lanes: [lane],
 *   message: "ok",
 *   mode: "publish",
 *   outcome: "success",
 *   packetPaths: [],
 *   pushed: true,
 *   runId: "feat_x",
 * })
 * console.log(yeetStatusArtifactFromVerdictForTesting("verdict.json", verdict).laneDigests?.length) // 1
 * ```
 *
 * @param path - The verdict artifact path recorded on the artifact.
 * @param verdict - The decoded verdict.
 * @returns The status artifact with its lane digests and first repair command.
 * @category testing
 * @since 0.0.0
 */
export const yeetStatusArtifactFromVerdictForTesting: {
  (verdict: YeetVerdict): (path: string) => YeetStatusArtifact;
  (path: string, verdict: YeetVerdict): YeetStatusArtifact;
} = dual(2, artifactFromVerdict);

/**
 * Project a closeout report into the status artifact, exposed for tests.
 *
 * **Details**
 *
 * The projection is where closeout issues split by source: `gateIssues`
 * carries the message of every issue a review-bot gate raised, shown as an
 * advisory, and the rest of `issueCount` stays charged to review threads.
 *
 * **Example** (Carry an unmet Greptile gate into the artifact)
 *
 * ```ts
 * import {
 *   gateIssues,
 *   GreptileSummary,
 *   PrCloseoutOptions,
 *   PrCloseoutReport,
 *   yeetStatusArtifactFromCloseoutForTesting,
 * } from "@beep/repo-cli/test/Yeet"
 *
 * const options = PrCloseoutOptions.make({
 *   bots: "greptile",
 *   requireGreptileIssues: -1,
 *   requireGreptileScore: "5/5",
 *   requireReviewComments: 0,
 *   retriggerGreptile: false
 * })
 * const issues = gateIssues(options, 0, GreptileSummary.make({}))
 * const report = PrCloseoutReport.make({
 *   actionableReviewThreadCount: 0,
 *   botCommentCount: 0,
 *   greptile: GreptileSummary.make({}),
 *   issueCount: issues.length,
 *   issues,
 *   prNumber: 42,
 *   prUrl: "https://github.com/o/r/pull/42",
 *   retriggeredGreptile: false,
 *   schemaVersion: "yeet-pr-closeout/v1",
 * })
 * console.log(yeetStatusArtifactFromCloseoutForTesting("pr-closeout.json", report).gateIssues)
 * ```
 *
 * @param path - The closeout artifact path recorded on the artifact.
 * @param report - The decoded closeout report.
 * @returns The status artifact with its issue count split by source.
 * @category testing
 * @since 0.0.0
 */
export const yeetStatusArtifactFromCloseoutForTesting: {
  (report: PrCloseoutReport): (path: string) => YeetStatusArtifact;
  (path: string, report: PrCloseoutReport): YeetStatusArtifact;
} = dual(2, artifactFromCloseout);

/**
 * Expose next-command selection to focused tests.
 *
 * @category testing
 * @since 0.0.0
 */
export const yeetStatusNextCommandForTesting: {
  (
    verdict: YeetStatusArtifact,
    closeout: YeetStatusArtifact,
    remote: YeetStatusRemote
  ): (worktree: YeetStatusWorktree) => string;
  (
    worktree: YeetStatusWorktree,
    verdict: YeetStatusArtifact,
    closeout: YeetStatusArtifact,
    remote: YeetStatusRemote
  ): string;
} = dual(4, nextCommandForStatus);
