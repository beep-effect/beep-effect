/**
 * Yeet quality feedback and commit/push command.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { $RepoCliId } from "@beep/identity/packages";
import { configStringOption } from "@beep/repo-cli-kit/cli/EnvConfig";
import { yeetStateRootEnvVar, yeetStateRootFlag } from "@beep/repo-cli-kit/cli/Flags";
import { readContainedFileStringNoFollow } from "@beep/repo-cli-kit/cli/FsGuards";
import { UUID } from "@beep/repo-cli-kit/schema/Uuid";
import { findRepoRoot } from "@beep/repo-utils";
import { Fn, LiteralKit } from "@beep/schema";
import { O } from "@beep/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { adaptGitKitError } from "../../internal/repo-run/GitExec.ts";
import { processStartIdentityForPid } from "../../internal/repo-run/ProcessIdentity.ts";
import { runRepoCommandCapture } from "../../internal/repo-run/RepoRun.executor.ts";
import { WorktreeRemovalServiceLive } from "../Worktree/Worktree.service.ts";
import { yeetGhCommand } from "./Gh.command.ts";
import { writeYeetAckReceipt, YeetAckObservedResolution, YeetAckReceipt } from "./internal/Ack.ts";
import { readYeetComputeProfile } from "./internal/ComputeProfileRead.ts";
import { runYeetEconomicsCommand } from "./internal/Economics.ts";
import { runYeetFallowFeedback } from "./internal/FallowFeedback.ts";
import { YeetFinalCheckOptions } from "./internal/FinalCheck.schemas.ts";
import { runYeetFinalCheck } from "./internal/FinalCheck.ts";
import { GateTableCommandOptions, runYeetGateTable } from "./internal/GateTable.ts";
import { validateProofJobDetach } from "./internal/Guards.ts";
import { runYeet } from "./internal/Handler.ts";
import { YeetInboxSeverity, yeetProofJobRowId } from "./internal/Inbox.ts";
import { runYeetInboxAck, runYeetInboxAppend, runYeetInboxList } from "./internal/InboxPorcelain.ts";
import { renderYeetPrWaveLine } from "./internal/InboxView.ts";
import { MergeGateCommandOptions, runYeetMergeGate } from "./internal/MergeGate.ts";
import { YEET_SETTLE_TIMEOUT_DEFAULT_MILLIS, YeetUntilReadyPolicy } from "./internal/MonitorPolicy.ts";
import { YeetOpenReady } from "./internal/OpenReady.ts";
import { DEFAULT_YEET_PACKET_DIR, YeetPullRequestOpenMode, yeetRequestedOpenMode } from "./internal/Planner.schemas.ts";
import {
  YeetProofTier,
  YeetPublishOwnRouteFlags,
  YeetPublishPostureInput,
  yeetPublishKeepsOwnRoute,
  yeetPublishPostureFor,
  yeetWorkerPublishBody,
} from "./internal/Planner.ts";
import {
  rejectYeetUntilEventPairing,
  rejectYeetUntilReadyPairing,
  runYeetMerge,
  runYeetMergeLoop,
  runYeetReplyInit,
  runYeetReplyPass,
  runYeetSweep,
  runYeetWatchLoop,
} from "./internal/Porcelain.ts";
import {
  isSettledProofJob,
  isTerminalProofJobPhase,
  ProofJobExitCode,
  ProofJobRecord,
  ProofJobRequest,
  ProofJobRuntimeCapRequest,
  ProofJobServiceResult,
  ProofJobSubmission,
  ProofJobSubmitter,
  ProofJobSystemdResult,
  ProofJobWaitOptions,
  ProofJobWaitOutcome,
  proofJobRuntimeCapSeconds,
  proofJobSettledWaitOutcome,
  proofJobUnitName,
  proofJobWaitExitFor,
} from "./internal/ProofJob.ts";
import {
  ProofJobLauncher,
  ProofJobWaitResult,
  reportProofJobCommand,
  submitProofJobReusingReadyMonitor,
} from "./internal/ProofJobLauncher.ts";
import { runYeetProofReportCommand } from "./internal/ProofShadow.ts";
import { runYeetReady, yeetOpenReadyHooks } from "./internal/ReadyGate.ts";
import { PositiveInt, ResumeOptions } from "./internal/Resume.schemas.ts";
import { parsePrRef, runYeetResume } from "./internal/Resume.ts";
import { runYeetSiblings, SiblingsCommandOptions } from "./internal/Siblings.ts";
import { YeetCommandError } from "./Yeet.errors.ts";
import { YeetReadyOptions, YeetRunOptions } from "./Yeet.schemas.ts";
import type { GitCommandErrorAdapter } from "../../internal/repo-run/GitExec.ts";
import type { YeetRunMode } from "./internal/Planner.schemas.ts";
import type { ProofJobLauncherShape } from "./internal/ProofJobLauncher.ts";

const $I = $RepoCliId.create("commands/Yeet/Yeet.command");
const decodeOptionalPositiveInt = S.decodeEffect(S.Option(PositiveInt));

const baseFlag = Flag.String("base").pipe(
  Flag.withDescription("Base ref for affected feedback planning"),
  Flag.withDefault("origin/main")
);

const retireFlag = Flag.Boolean("retire").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Inside a linked worktree whose PR is MERGED (or whose never-PR'd tip origin/main already contains, with a clean tree): archive-retire this worktree into its owning clone, delete the branch, then sweep the clone"
  )
);

const laneFlag = Flag.String("lane").pipe(
  Flag.optional,
  Flag.withDescription(
    "With --retire: the linked worktree to retire when the command runs from its owning clone (default: the worktree the command runs in)"
  )
);

const branchFlag = Flag.String("branch").pipe(
  Flag.withDescription("Sweep this branch instead of the checked-out one, so a second pass can finish a merged branch"),
  Flag.withDefault("")
);

const headFlag = Flag.String("head").pipe(
  Flag.withDescription("Head ref for affected feedback planning"),
  Flag.withDefault("HEAD")
);

const jsonFlag = Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Render plan output as JSON"));

const resumeListFlag = Flag.Boolean("list").pipe(
  Flag.withDefault(false),
  Flag.withDescription("List every locally recorded agent for the pull request")
);
const resumePrintFlag = Flag.Boolean("print").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Print the resolved local command without executing it")
);
const resumeForceFlag = Flag.Boolean("force").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Resume even when the recorded Claude session is already live")
);
const resumeAgentFlag = Flag.Int("agent").pipe(
  Flag.optional,
  Flag.withDescription("Select a one-based agent from the newest-first ledger")
);

const provideYeetStateRoot = Effect.fn("Yeet.provideStateRoot")(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  stateRoot: O.Option<string>
) {
  return yield* O.match(stateRoot, {
    onNone: () => effect,
    onSome: (root) =>
      Effect.flatMap(ConfigProvider.ConfigProvider, (current) =>
        effect.pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.orElse(ConfigProvider.fromUnknown({ [yeetStateRootEnvVar]: root }), current)
          )
        )
      ),
  });
});

const packetDirFlag = Flag.String("packet-dir").pipe(
  Flag.withDescription("Ignored directory for yeet run context, logs, and packets"),
  Flag.withDefault(DEFAULT_YEET_PACKET_DIR)
);

const planFlag = Flag.Boolean("plan").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Print the yeet plan without running commands")
);

const messageFlag = Flag.String("message").pipe(
  Flag.withDescription("Conventional commit message required before publish"),
  Flag.withDefault("")
);

const proveFirstFlag = Flag.Boolean("prove-first").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Run the full local proof and CI parity before the push (the pre-push-first order) instead of cheap-gates only"
  )
);

const monitorFlag = Flag.Boolean("monitor").pipe(
  Flag.withDescription(
    "Watch hosted PR checks attached after the push instead of submitting the detached --until-ready monitor; --no-monitor starts neither, for an agent whose orchestrator watches the PR"
  ),
  Flag.optional
);

const untilReadyFlag = Flag.Boolean("until-ready").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Settle required checks and run read-first closeout, then exit when merge-ready")
);

const untilMergedFlag = Flag.Boolean("until-merged").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Keep monitoring across pushes until the PR merges or closes, rerunning known-flake jobs once per job per head SHA and sweeping the clone on merge"
  )
);

const summaryFlag = Flag.Boolean("summary").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Print a compact operator summary after monitor or closeout reads")
);

const remoteFlag = Flag.Boolean("remote").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Include live GitHub PR and check data in yeet status")
);

const tierFlag = Flag.ChoiceWithValue("tier", [
  ["full", "full"],
  ["cheap-gates", "cheap-gates"],
  ["review-fix", "review-fix"],
]).pipe(
  Flag.withDescription("Local proof tier for verify; publish always uses full"),
  Flag.withDefault("full" as const)
);

const mergedFlag = Flag.Boolean("merged").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Prove the merge preview of HEAD with the base ref — the tree hosted CI runs — instead of the branch tree"
  )
);

const ciParityFlag = Flag.Boolean("ci-parity").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Run the exact affected CI battery in an installed merge-preview worktree")
);

const collectAllFlag = Flag.Boolean("collect-all").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Run every local preflight wave after failures instead of stopping before later waves")
);

const noFailFastFlag = Flag.Boolean("no-fail-fast").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Keep launching local gates after a precise red to collect the full diagnostic picture")
);

const amendFlag = Flag.Boolean("amend").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Amend the current local commit during publish")
);

const stagedOnlyFlag = Flag.Boolean("staged-only").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Publish exactly the staged index: stash unstaged/untracked residue after commit, prove the clean tree, restore after push"
  )
);

const allowStaleBaseFlag = Flag.Boolean("allow-stale-base").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Proceed with publish even when branch files overlap commits landed on the base since merge-base"
  )
);

const bodyFileFlag = Flag.String("body-file").pipe(
  Flag.withDefault(""),
  Flag.withDescription(
    "Markdown file that replaces the generated commit-log summary of a pull request this run creates; an existing pull request keeps its body (use `yeet gh pr body`)"
  )
);

const stackOnFlag = Flag.Int("stack-on").pipe(
  Flag.optional,
  Flag.withDescription(
    "Publish this branch as a layer on this open pull request (a two-layer native stack); the PR is created on that pull request's branch and linked"
  )
);

const titleFlag = Flag.String("title").pipe(
  Flag.withDefault(""),
  Flag.withDescription("Pull request title (default: the branch's first non-merge commit subject)")
);

const prFlag = Flag.Boolean("pr").pipe(
  Flag.withDefault(true),
  Flag.withDescription(
    "Open a pull request after the push unless one is already open (default): ready for review and labelled ready-for-heavy, which needs the head's passing final-check receipt; --no-pr pushes without one, so no hosted checks run"
  )
);

const draftFlag = Flag.Boolean("draft").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Open the pull request as a draft with no ready-for-heavy label, so only the cheap hosted tier runs and no final-check receipt is needed; yeet ready flips it and applies the label. For work that needs a hosted run before it is final"
  )
);

const noEditFlag = Flag.Boolean("no-edit").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Reuse the current commit message with --amend during publish")
);

const reuseVerifiedFlag = Flag.Boolean("reuse-verified").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Skip publish proof only when durable Yeet full-proof state exactly matches")
);

const pushOnlyFlag = Flag.Boolean("push-only").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Push a clean verified commit or base-sync merge without creating a commit")
);

const botsFlag = Flag.String("bots").pipe(
  Flag.withDescription(
    "Comma-separated PR review bots to classify and gate during closeout (default greptile; pass greptile,coderabbit,chatgpt to restore the legacy lineup)"
  ),
  Flag.withDefault("greptile")
);

const requireGreptileScoreFlag = Flag.String("require-greptile-score").pipe(
  Flag.withDescription("Required Greptile score, for example 5/5; empty disables the gate"),
  Flag.withDefault("")
);

const requireGreptileIssuesFlag = Flag.Int("require-greptile-issues").pipe(
  Flag.withDescription("Required Greptile open issue count; negative disables the gate"),
  Flag.withDefault(-1)
);

const requireReviewCommentsFlag = Flag.Int("require-review-comments").pipe(
  Flag.withDescription("Required unresolved actionable PR review comment count; negative disables the gate"),
  Flag.withDefault(-1)
);

const replyThreadFlag = Flag.String("reply-thread").pipe(
  Flag.withDescription("Review thread id to reply to during closeout; requires --reply-body"),
  Flag.withDefault("")
);

const replyBodyFlag = Flag.String("reply-body").pipe(
  Flag.withDescription("Reply body posted to --reply-thread during closeout"),
  Flag.withDefault("")
);

const resolveThreadsFlag = Flag.String("resolve-threads").pipe(
  Flag.withDescription("Comma-separated review thread ids to resolve during closeout"),
  Flag.withDefault("")
);

const retriggerGreptileFlag = Flag.Boolean("retrigger-greptile").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Post the explicit Greptile retrigger comment after reading current PR state")
);

const fallowFromFlag = Flag.String("from").pipe(
  Flag.withDescription("Directory containing Fallow advisory envelopes"),
  Flag.withDefault(".beep/fallow")
);

const fallowEmitFlag = Flag.String("emit").pipe(
  Flag.withDescription("QualityIssueIndex output path for Fallow advisory feedback"),
  Flag.withDefault(".beep/yeet/fallow-quality-issues.json")
);

const fallowAdvisoryFlag = Flag.Boolean("advisory").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Keep every Fallow-derived Yeet issue nonblocking")
);

const fallowRunStartedAtFlag = Flag.String("run-started-at").pipe(
  Flag.withDescription("Reject advisory envelopes generated before this Yeet run timestamp"),
  Flag.withDefault("")
);

const inboxUnackedFlag = Flag.Boolean("unacked").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Show only rows without an ack receipt")
);

const inboxSeverityFlagChoices: ReadonlyArray<readonly ["all" | YeetInboxSeverity, "all" | YeetInboxSeverity]> = [
  ["all", "all"],
  ...A.map(YeetInboxSeverity.literals, (tier) => [tier, tier] as const),
];

const inboxSeverityFlag = Flag.ChoiceWithValue("severity", inboxSeverityFlagChoices).pipe(
  Flag.withDescription("Show only rows of this severity tier"),
  Flag.withDefault("all" as const)
);

const inboxFixShaFlag = Flag.String("fix-sha").pipe(
  Flag.withDescription("Acknowledge the row as fixed by this commit"),
  Flag.withDefault("")
);

const inboxEnvironmentOnlyFlag = Flag.Boolean("environment-only").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Acknowledge the row as environmental rather than a repository-code defect; requires --reason")
);

const inboxWontfixFlag = Flag.Boolean("wontfix").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Acknowledge the row as deliberately not fixed; requires --reason")
);

const inboxReasonFlag = Flag.String("reason").pipe(
  Flag.withDescription("Why an environment-only, wontfix, or waiver resolution applies"),
  Flag.withDefault("")
);

const inboxThreadUrlFlag = Flag.String("thread-url").pipe(
  Flag.withDescription("Acknowledge the row as continued in this review thread"),
  Flag.withDefault("")
);

const inboxWaiveFlag = Flag.Boolean("waive").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Temporarily waive the row; requires actor, shard, reason, and expiry")
);

const inboxActorFlag = Flag.String("actor").pipe(
  Flag.withDescription("Actor accountable for an expiring waiver"),
  Flag.withDefault("")
);

const inboxExpiresAtFlag = Flag.String("expires-at").pipe(
  Flag.withDescription("ISO timestamp after which a waiver stops acknowledging the row"),
  Flag.withDefault("")
);

const inboxShardFlag = Flag.String("shard").pipe(
  Flag.withDescription("Named local shard or required context covered by a waiver"),
  Flag.withDefault("")
);

const inboxRowStdinFlag = Flag.Boolean("from-stdin").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Read one inbox row JSON document from stdin")
);

const inboxAckIdArgument = Argument.String("id").pipe(
  Argument.withDescription("Inbox row id to acknowledge, as printed by yeet inbox list")
);

const inboxListFlags = {
  json: jsonFlag,
  severity: inboxSeverityFlag,
  unacked: inboxUnackedFlag,
} as const;

const sharedFlags = {
  base: baseFlag,
  collectAll: collectAllFlag,
  head: headFlag,
  json: jsonFlag,
  noFailFast: noFailFastFlag,
  packetDir: packetDirFlag,
  plan: planFlag,
  tier: tierFlag,
} as const;

const detachedFlags = {
  detach: Flag.Boolean("detach").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Submit a durable systemd proof job")
  ),
  jobMaxRuntime: Flag.String("job-max-runtime").pipe(
    Flag.withDefault(""),
    Flag.withDescription(
      "Detached job runtime ceiling, for example '1 hour'; 'none' asks for no ceiling, so a reused readiness monitor must have none"
    )
  ),
};

const verifyFlags = {
  ...detachedFlags,
  ...sharedFlags,
  ciParity: ciParityFlag,
  merged: mergedFlag,
} as const;

const publishFlags = {
  ...detachedFlags,
  ...sharedFlags,
  allowStaleBase: allowStaleBaseFlag,
  amend: amendFlag,
  bodyFile: bodyFileFlag,
  draft: draftFlag,
  message: messageFlag,
  monitor: monitorFlag,
  noEdit: noEditFlag,
  pr: prFlag,
  proveFirst: proveFirstFlag,
  pushOnly: pushOnlyFlag,
  reuseVerified: reuseVerifiedFlag,
  stackOn: stackOnFlag,
  stagedOnly: stagedOnlyFlag,
  stateRoot: yeetStateRootFlag,
  summary: summaryFlag,
  forceLocal: Flag.Boolean("force-local").pipe(
    Flag.withDefault(false),
    Flag.withDescription(
      "On a worker compute profile, keep the local push-first publish instead of the yeet open posture; recorded on the attempt"
    )
  ),
} as const;

// `yeet open` takes no proof, commit or detach flags: it pushes the committed
// HEAD and opens the pull request, nothing else.
const openFlags = {
  allowStaleBase: allowStaleBaseFlag,
  base: baseFlag,
  bodyFile: bodyFileFlag,
  draft: draftFlag,
  head: headFlag,
  json: jsonFlag,
  monitor: monitorFlag,
  packetDir: packetDirFlag,
  plan: planFlag,
  stackOn: stackOnFlag,
  stateRoot: yeetStateRootFlag,
  title: titleFlag,
} as const;

const watchFlag = Flag.Boolean("watch").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Stream one NDJSON row per PR state transition until the PR settles, instead of the blocking check watch"
  )
);

const untilEventFlag = Flag.Boolean("until-event").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "With --watch: exit on the first actionable event batch (a failing check immediately, new PR comments after a short settle window) so a supervising session is woken the moment there is something to act on"
  )
);

const settleTimeoutFlag = Flag.String("settle-timeout").pipe(
  Flag.withDefault(""),
  Flag.withDescription("Maximum wait for required checks to register and settle (default 30 minutes; loop modes only)")
);

const decodeDurationFromString = S.decodeEffect(S.DurationFromString);
const decodePositiveMillis = S.decodeEffect(S.Finite.pipe(S.check(S.isGreaterThan(0))));

/**
 * Decode a positive finite monitor duration, accepting compact units.
 *
 * **Details**
 *
 * An empty flag selects the thirty-minute default. Compact seconds, minutes,
 * and hours normalize before the Effect duration codec decodes them.
 *
 * **Example** (Decode thirty minutes)
 *
 * ```ts
 * import { yeetMonitorDurationMillis } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = yeetMonitorDurationMillis("30m")
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param value - Duration flag text.
 * @returns Positive finite milliseconds, or a typed command error.
 * @category codecs
 * @since 0.0.0
 */
export const yeetMonitorDurationMillis = Effect.fn("Yeet.monitorDurationMillis")(
  function* (value: string) {
    const text = Str.trim(value);
    if (Str.isEmpty(text)) return YEET_SETTLE_TIMEOUT_DEFAULT_MILLIS;
    const normalized = pipe(
      text,
      Str.replace(/^([0-9]+(?:\.[0-9]+)?)s$/u, "$1 seconds"),
      Str.replace(/^([0-9]+(?:\.[0-9]+)?)m$/u, "$1 minutes"),
      Str.replace(/^([0-9]+(?:\.[0-9]+)?)h$/u, "$1 hours")
    );
    const duration = yield* decodeDurationFromString(normalized);
    const millis = Duration.toMillis(duration);
    return yield* decodePositiveMillis(millis);
  },
  Effect.mapError(YeetCommandError.new("--settle-timeout requires a positive finite duration."))
);

const monitorFlags = {
  ...detachedFlags,
  ...sharedFlags,
  pollInterval: Flag.String("poll-interval").pipe(
    Flag.withDefault(""),
    Flag.withDescription("Positive polling duration for --until-ready or --until-merged (default 90 seconds)")
  ),
  summary: summaryFlag,
  stateRoot: yeetStateRootFlag,
  settleTimeout: settleTimeoutFlag,
  untilEvent: untilEventFlag,
  untilMerged: untilMergedFlag,
  untilReady: untilReadyFlag,
  watch: watchFlag,
} as const;

const porcelainFlags = {
  base: baseFlag,
  head: headFlag,
  packetDir: packetDirFlag,
} as const;

const sweepFlags = {
  ...porcelainFlags,
  branch: branchFlag,
  json: jsonFlag,
  lane: laneFlag,
  plan: planFlag,
  retire: retireFlag,
} as const;

const closeoutFlags = {
  ...detachedFlags,
  ...sharedFlags,
  bots: botsFlag,
  replyBody: replyBodyFlag,
  replyThread: replyThreadFlag,
  requireGreptileIssues: requireGreptileIssuesFlag,
  requireGreptileScore: requireGreptileScoreFlag,
  requireReviewComments: requireReviewCommentsFlag,
  resolveThreads: resolveThreadsFlag,
  retriggerGreptile: retriggerGreptileFlag,
  summary: summaryFlag,
} as const;

const statusFlags = {
  ...sharedFlags,
  remote: remoteFlag,
} as const;

class SharedOptions extends S.Opaque<SharedOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    detach: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    jobMaxRuntime: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultTypeKey(Effect.succeed(""))
    ),
    allowStaleBase: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    amend: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    base: S.String,
    bodyFile: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultTypeKey(Effect.succeed(""))
    ),
    forceLocal: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    bots: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("greptile")),
      S.withDecodingDefaultTypeKey(Effect.succeed("greptile"))
    ),
    ciParity: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    collectAll: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    head: S.String,
    hostedProof: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    json: S.Boolean,
    merged: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    monitor: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    noFailFast: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    noEdit: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    noMonitor: S.Boolean.pipe(
      S.annotateKey({ description: "Open the pull request without starting a readiness monitor." }),
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    openAs: YeetPullRequestOpenMode.pipe(
      S.withConstructorDefault(Effect.succeed("ready" as const)),
      S.withDecodingDefaultTypeKey(Effect.succeed("ready" as const))
    ),
    packetDir: S.String,
    plan: S.Boolean,
    pr: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    proveFirst: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    pushOnly: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    remote: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    replyBody: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultTypeKey(Effect.succeed(""))
    ),
    replyThread: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultTypeKey(Effect.succeed(""))
    ),
    requireGreptileIssues: S.optionalKey(S.Finite),
    requireGreptileScore: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultTypeKey(Effect.succeed(""))
    ),
    requireReviewComments: S.optionalKey(S.Finite),
    resolveThreads: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultTypeKey(Effect.succeed(""))
    ),
    retriggerGreptile: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    reuseVerified: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    stackOn: S.Option(S.Int).pipe(S.withConstructorDefault(Effect.succeedNone)),
    stagedOnly: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    summary: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    tier: YeetProofTier.pipe(
      S.withConstructorDefault(Effect.succeed("full" as const)),
      S.withDecodingDefaultTypeKey(Effect.succeed("full" as const))
    ),
    trustPushedHead: S.Boolean.pipe(
      S.annotateKey({ description: "Skip the local pre-push hook for a head the remote branch already holds." }),
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
  }).pipe(
    $I.annoteSchema("SharedOptions", {
      description: "CLI option bag shared by Yeet commands before handler defaults are applied.",
    })
  )
) {}
type SharedOptionsInput = (typeof SharedOptions)["~type.make.in"];

const runYeetMode = (mode: YeetRunMode, options: SharedOptionsInput & { readonly message?: string }) => {
  const sharedOptions = SharedOptions.make(options);
  if (sharedOptions.detach) return submitDetachedProofJob(mode, sharedOptions);
  if (Str.isNonEmpty(sharedOptions.jobMaxRuntime))
    return Effect.fail(YeetCommandError.make({ message: "--job-max-runtime requires --detach." }));

  return runYeet(
    YeetRunOptions.make({
      ...sharedOptions,
      allowStaleBase: sharedOptions.allowStaleBase,
      amend: sharedOptions.amend,
      bodyFile: sharedOptions.bodyFile,
      forceLocal: sharedOptions.forceLocal,
      bots: sharedOptions.bots,
      ciParity: sharedOptions.ciParity,
      collectAll: sharedOptions.collectAll || sharedOptions.noFailFast,
      hostedProof: sharedOptions.hostedProof,
      merged: sharedOptions.merged,
      message: options.message ?? "",
      mode,
      monitor: sharedOptions.monitor,
      noEdit: sharedOptions.noEdit,
      noMonitor: sharedOptions.noMonitor,
      openAs: sharedOptions.openAs,
      pr: sharedOptions.pr,
      proveFirst: sharedOptions.proveFirst,
      pushOnly: sharedOptions.pushOnly,
      remote: sharedOptions.remote,
      replyBody: sharedOptions.replyBody,
      replyThread: sharedOptions.replyThread,
      requireGreptileIssues: sharedOptions.requireGreptileIssues ?? -1,
      requireGreptileScore: sharedOptions.requireGreptileScore,
      requireReviewComments: sharedOptions.requireReviewComments ?? -1,
      resolveThreads: sharedOptions.resolveThreads,
      retriggerGreptile: sharedOptions.retriggerGreptile,
      reuseVerified: sharedOptions.reuseVerified,
      stackOn: sharedOptions.stackOn,
      stagedOnly: sharedOptions.stagedOnly,
      summary: sharedOptions.summary,
      tier: sharedOptions.tier,
      trustPushedHead: sharedOptions.trustPushedHead,
    })
  ).pipe(Effect.asVoid, Effect.provideService(YeetOpenReady, yeetOpenReadyHooks()));
};

const writeSynthesizedWorkerBody = Effect.fnUntraced(function* (message: string) {
  const fs = yield* FileSystem.FileSystem;
  const file = yield* fs
    .makeTempFileScoped({ prefix: "yeet-worker-body-", suffix: ".md" })
    .pipe(Effect.mapError(YeetCommandError.new("yeet publish could not write the synthesized PR body.")));
  yield* fs
    .writeFileString(file, yeetWorkerPublishBody(message))
    .pipe(Effect.mapError(YeetCommandError.new("yeet publish could not write the synthesized PR body.")));
  return file;
});

// An explicit --body-file wins; otherwise the redirected publish synthesizes one.
const workerPublishBodyFile = (bodyFile: string, message: string) =>
  Str.isNonEmpty(Str.trim(bodyFile)) ? Effect.succeed(bodyFile) : writeSynthesizedWorkerBody(message);

type MonitorChoice = Omit<SharedOptionsInput, "monitor" | "noMonitor"> & { readonly monitor: O.Option<boolean> };

const monitorOptions = (monitor: O.Option<boolean>) => ({
  monitor: O.contains(monitor, true),
  noMonitor: O.contains(monitor, false),
});

// `yeet publish` on a worker compute profile takes the `yeet open` posture
// (goal compute-profile-gate-routing P1): the cheap gates it would run are
// hosted-only there, so it pushes the committed HEAD and lets hosted CI prove
// them. `--force-local` and the commit-reusing flags keep the local publish.
const runYeetPublish = Effect.fnUntraced(function* ({
  draft,
  monitor,
  ...flags
}: MonitorChoice & { readonly message: string; readonly draft: boolean }) {
  const options = {
    ...flags,
    ...monitorOptions(monitor),
    openAs: yeetRequestedOpenMode({ draft, hostedOnlyProof: false }),
  };
  const shared = SharedOptions.make(options);
  const profile = yield* readYeetComputeProfile("yeet publish");
  const posture = yeetPublishPostureFor(
    YeetPublishPostureInput.make({
      profile,
      mode: "publish",
      forceLocal: shared.forceLocal,
      keepsOwnRoute: yeetPublishKeepsOwnRoute(
        YeetPublishOwnRouteFlags.make({
          detach: shared.detach,
          proveFirst: shared.proveFirst,
          pushOnly: shared.pushOnly,
          reuseVerified: shared.reuseVerified,
          amend: shared.amend,
          noEdit: shared.noEdit,
          stagedOnly: shared.stagedOnly,
        })
      ),
    })
  );
  if (posture === "publish") return yield* runYeetMode("publish", options);
  yield* Console.log(
    "[yeet] compute-profile=worker: publish takes the yeet open posture (push the committed HEAD, draft PR admitted to heavy, no local proof; hosted CI is the proof, then yeet ready flips it). Pass --force-local to run the local publish."
  );
  const bodyFile = yield* workerPublishBodyFile(shared.bodyFile, options.message);
  return yield* runYeetMode("publish", {
    ...options,
    bodyFile,
    hostedProof: true,
    openAs: yeetRequestedOpenMode({ draft, hostedOnlyProof: true }),
    pr: true,
    trustPushedHead: true,
  });
}, Effect.scoped);

// `yeet open` pushes the committed HEAD with no cheap gate. On a worker
// compute profile the final-check gates are hosted-only, so it opens a
// heavy-admitted draft; everywhere else it opens ready on the head's receipt.
const runYeetOpen = Effect.fnUntraced(function* ({
  draft,
  monitor,
  title,
  ...options
}: MonitorChoice & { readonly title: string; readonly draft: boolean }) {
  const profile = yield* readYeetComputeProfile("yeet open");
  return yield* runYeetMode("publish", {
    ...options,
    hostedProof: true,
    message: title,
    ...monitorOptions(monitor),
    openAs: yeetRequestedOpenMode({ draft, hostedOnlyProof: profile === "worker" }),
    pr: true,
    trustPushedHead: profile === "worker",
  });
});

const jobIdArgument = Argument.String("jobId").pipe(Argument.withSchema(UUID));
const decodeDuration = S.decodeEffect(S.DurationFromString);
const encodeProofJobRecordJson = S.encodeEffect(S.fromJsonString(ProofJobRecord));
const encodeProofJobListJson = S.encodeEffect(ProofJobRecord.pipe(S.Array, S.fromJsonString));
const encodeProofJobStatusJson = S.encodeEffect(
  S.fromJsonString(S.Struct({ record: ProofJobRecord, telemetry: S.NullOr(S.String) }))
);
const isPositiveFiniteDuration = S.is(S.Finite.check(S.isGreaterThan(0)));
const decodeServiceResultOption = S.decodeUnknownOption(ProofJobServiceResult);
const decodeExitCodeOption = S.decodeUnknownOption(ProofJobExitCode);
const durationMillis = Effect.fn("Yeet.jobDuration")(function* (text: string) {
  const normalized = pipe(
    text,
    Str.replace(/^(\d+(?:\.\d+)?)\s*ms$/u, "$1 millis"),
    Str.replace(/^(\d+(?:\.\d+)?)\s*s$/u, "$1 seconds"),
    Str.replace(/^(\d+(?:\.\d+)?)\s*m$/u, "$1 minutes"),
    Str.replace(/^(\d+(?:\.\d+)?)\s*h$/u, "$1 hours"),
    Str.replace(/^(\d+(?:\.\d+)?)\s*d$/u, "$1 days")
  );
  const duration = yield* decodeDuration(normalized).pipe(
    Effect.mapError(YeetCommandError.new("Expected a duration such as '30 seconds'."))
  );
  const millis = Duration.toMillis(duration);
  if (!isPositiveFiniteDuration(millis))
    return yield* YeetCommandError.make({ message: "Job duration must be positive and finite." });
  return millis;
});

// The `--job-max-runtime` value that asks explicitly for no runtime cap.
const YEET_JOB_MAX_RUNTIME_NONE = "none";

/**
 * Read `--job-max-runtime` as the runtime cap a detached job asks for.
 *
 * **Details**
 *
 * An empty value (the flag's default) asks for nothing, `none` asks explicitly
 * for no cap, and any other value is a positive duration such as `6h` or
 * `90 minutes`, rounded up to whole seconds for `RuntimeMaxSec`. A new job runs
 * without a cap in the first two cases; they differ only when
 * `monitor --until-ready --detach` would hand back a live monitor, which
 * `none` refuses when that monitor has a cap.
 *
 * **Example** (Ask for six hours)
 *
 * ```ts
 * import { yeetJobRuntimeCap } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * const program = yeetJobRuntimeCap("6h")
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param text - The `--job-max-runtime` flag value.
 * @returns The requested cap, or a typed command error for a value that is not a positive duration.
 * @category codecs
 * @since 0.0.0
 */
export const yeetJobRuntimeCap = Effect.fn("Yeet.jobRuntimeCap")(function* (
  text: string
): Effect.fn.Return<ProofJobRuntimeCapRequest, YeetCommandError> {
  const parsed: Effect.Effect<ProofJobRuntimeCapRequest, YeetCommandError> = Match.value(text).pipe(
    Match.when(Str.isEmpty, () => Effect.succeed(ProofJobRuntimeCapRequest.cases.unspecified.make({}))),
    Match.when(YEET_JOB_MAX_RUNTIME_NONE, () => Effect.succeed(ProofJobRuntimeCapRequest.cases.uncapped.make({}))),
    Match.orElse((value) =>
      Effect.map(durationMillis(value), (millis) =>
        ProofJobRuntimeCapRequest.cases.capped.make({ seconds: Math.ceil(millis / 1000) })
      )
    )
  );
  return yield* parsed;
});
const jobRoot = () => findRepoRoot().pipe(Effect.mapError(YeetCommandError.new("Failed to locate job checkout.")));
const renderJob = Effect.fn("Yeet.renderJob")(function* (record: ProofJobRecord, json: boolean) {
  if (json) {
    const pipe1 = yield* encodeProofJobRecordJson(record).pipe(
      Effect.mapError(YeetCommandError.new("Failed to encode job record."))
    );
    yield* Console.log(pipe1);
    return;
  }
  yield* Console.log(
    `job ${record.jobId}: ${record.phase}\nunit: ${record.unit.unitName}\nlog: ${record.unit.logPath}\nbun run beep yeet job wait ${record.jobId}`
  );
});
const detachedJobGitAdapter: GitCommandErrorAdapter<YeetCommandError> = {
  onSpawnFailure: () => YeetCommandError.new("Failed to read detached job git coordinates."),
  onNonZeroExit: ({ output }) => YeetCommandError.make({ message: Str.trim(output) }),
  onTruncated: O.none(),
};
const submitDetachedProofJob = Effect.fn("Yeet.submitDetached")(function* (mode: YeetRunMode, options: SharedOptions) {
  yield* validateProofJobDetach(options.plan);
  const root = yield* jobRoot();
  const path = yield* Path.Path;
  // The kit passes the inherited `PATH` the capture injected (`extendEnv`), so both coordinates read
  // as they did: a detached HEAD is the literal `HEAD`, a failure git reported is its stderr.
  const git = yield* Git;
  const branch = yield* git.currentBranch(root).pipe(
    Effect.mapBoth({
      onFailure: adaptGitKitError(GitCommand.currentBranch(), detachedJobGitAdapter),
      onSuccess: O.getOrElse(() => "HEAD"),
    })
  );
  const head = yield* git
    .revParse(root, options.head)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.revParse(options.head), detachedJobGitAdapter)));
  const entrypoint = O.fromUndefinedOr(process.argv[1]);
  if (O.isNone(entrypoint)) return yield* YeetCommandError.make({ message: "Cannot detach without a CLI entrypoint." });
  const words = A.dropWhile(A.drop(process.argv, 2), (word) => word === "--");
  if (A.head(words).pipe(O.getOrElse(() => "")) !== "yeet")
    return yield* YeetCommandError.make({ message: "Cannot detach: original argv must begin with yeet." });
  const runtimeCap = yield* yeetJobRuntimeCap(options.jobMaxRuntime);
  const launcher = yield* ProofJobLauncher.make(root);
  // A second `monitor --until-ready --detach` with the same readiness flags hands back the live job
  // when its runtime cap is at least the one asked for.
  const record = yield* submitProofJobReusingReadyMonitor(
    launcher,
    ProofJobSubmission.make({
      request: ProofJobRequest.make({
        mode,
        argv: A.drop(words, 1),
        checkout: root,
        branch,
        base: options.base,
        head,
        forwardedEnvNames: [],
      }),
      submitter: ProofJobSubmitter.make({
        pid: process.pid,
        cwd: process.cwd(),
        procStart: yield* processStartIdentityForPid(process.pid),
      }),
      execPath: process.execPath,
      entrypoint: path.resolve(process.cwd(), entrypoint.value),
      maxRuntimeSeconds: proofJobRuntimeCapSeconds(runtimeCap),
    }),
    runtimeCap
  );
  yield* renderJob(record, options.json);
});
const requireJob = Effect.fn("Yeet.requireJob")(function* (launcher: ProofJobLauncherShape, id: UUID) {
  const result = yield* launcher.read(id);
  if (O.isNone(result)) return yield* YeetCommandError.make({ message: `Unknown proof job ${id}.` });
  return result.value;
});
const jobListCommand = Command.make(
  "list",
  { json: jsonFlag },
  Effect.fn("Yeet.jobList")(function* (options) {
    const jobRoot2 = yield* jobRoot();
    const launcher = yield* ProofJobLauncher.make(jobRoot2);
    const records = yield* launcher.list;
    if (options.json) {
      const pipe3 = yield* encodeProofJobListJson(records).pipe(
        Effect.mapError(YeetCommandError.new("Failed to encode jobs."))
      );
      yield* Console.log(pipe3);
    } else {
      for (const record of records) yield* renderJob(record, false);
    }
  })
);
const jobStatusCommand = Command.make(
  "status",
  { jobId: jobIdArgument, json: jsonFlag, ack: Flag.Boolean("ack").pipe(Flag.withDefault(false)) },
  Effect.fn("Yeet.jobStatus")(function* (options) {
    const root = yield* jobRoot();
    const launcher = yield* ProofJobLauncher.make(root);
    const record = yield* requireJob(launcher, options.jobId);
    const live = isTerminalProofJobPhase(record.phase)
      ? O.none<string>()
      : yield* runRepoCommandCapture(
          "systemctl",
          ["--user", "show", record.unit.unitName, "-p", "ActiveState,SubState,MainPID,MemoryPeak"],
          root,
          O.getSomesStruct({ PATH: yield* configStringOption("PATH") })
        ).pipe(
          Effect.mapBoth({
            onFailure: YeetCommandError.new("Failed to read job telemetry."),
            onSuccess: (result) => (result.exitCode === 0 ? O.some(result.output) : O.none<string>()),
          })
        );
    if (options.json) {
      const pipe4 = yield* encodeProofJobStatusJson({ record, telemetry: O.getOrNull(live) }).pipe(
        Effect.mapError(YeetCommandError.new("Failed to encode job status."))
      );
      yield* Console.log(pipe4);
    } else {
      yield* renderJob(record, false);
      if (!isTerminalProofJobPhase(record.phase)) yield* Console.log(O.getOrElse(live, () => "unit not loaded"));
    }
    if (options.ack && isSettledProofJob(record)) {
      yield* writeYeetAckReceipt(
        root,
        YeetAckReceipt.make({
          id: yeetProofJobRowId(record),
          ackedAt: yield* DateTime.now.pipe(Effect.map(DateTime.formatIso)),
          resolution: YeetAckObservedResolution.make({ via: "job-status" }),
        })
      );
    }
  })
);
const jobWaitCommand = Command.make(
  "wait",
  { jobId: jobIdArgument, json: jsonFlag, timeout: Flag.String("timeout").pipe(Flag.withDefault("")) },
  Effect.fn("Yeet.jobWait")(function* (options) {
    const jobRoot5 = yield* jobRoot();
    const launcher = yield* ProofJobLauncher.make(jobRoot5);
    const timeoutMs = Str.isEmpty(options.timeout)
      ? O.none<number>()
      : yield* Effect.asSome(durationMillis(options.timeout));
    const result = yield* launcher.wait(options.jobId, ProofJobWaitOptions.make({ timeoutMs }));
    yield* renderJob(result.record, options.json);
    const outcome = ProofJobWaitResult.match(result, {
      settled: ({ record }) => Effect.succeed(proofJobSettledWaitOutcome(record)),
      // The wave rows stay unacknowledged; the gate line names them and the
      // re-run. JSON mode keeps stdout the record, so the line goes to stderr.
      wave: ({ record, wave }) => {
        const line = renderYeetPrWaveLine(wave, "job-wait", `bun run beep yeet job wait ${record.jobId}`);
        return (options.json ? Console.error(line) : Console.log(line)).pipe(Effect.as(ProofJobWaitOutcome.Enum.wave));
      },
    });
    const outcome6 = yield* outcome;
    const exit = proofJobWaitExitFor(outcome6);
    if (exit.exitCode !== 0)
      return yield* YeetCommandError.make({
        message: `Proof job ${result.record.jobId}: ${exit.summary}.`,
        exitCode: exit.exitCode,
      });
  })
);
const jobLogsCommand = Command.make(
  "logs",
  { jobId: jobIdArgument, tail: Flag.Int("tail").pipe(Flag.withDefault(100)) },
  Effect.fn("Yeet.jobLogs")(function* (options) {
    if (options.tail < 0) return yield* YeetCommandError.make({ message: "--tail must be nonnegative." });
    const root = yield* jobRoot();
    const made = yield* ProofJobLauncher.make(root);
    const record = yield* requireJob(made, options.jobId);
    const read = yield* readContainedFileStringNoFollow(root, record.unit.logPath).pipe(
      Effect.mapError(YeetCommandError.new("Failed to read job log."))
    );
    const text = O.getOrElse(read.contents, () => "");
    const lines = Str.endsWith("\n")(text) ? A.dropRight(Str.split(text, "\n"), 1) : Str.split(text, "\n");
    yield* Console.log(A.join(A.takeRight(lines, options.tail), "\n"));
  })
);
const jobCancelCommand = Command.make(
  "cancel",
  { jobId: jobIdArgument },
  Effect.fn("Yeet.jobCancel")(function* (options) {
    const jobRoot7 = yield* jobRoot();
    const launcher = yield* ProofJobLauncher.make(jobRoot7);
    const outcome = yield* launcher.cancel(options.jobId);
    yield* Console.log(outcome);
    if (outcome === "stop-failed")
      return yield* YeetCommandError.make({ message: "systemctl could not stop the job." });
  })
);
/**
 * Fence accidental finalization by same-user processes; these environment
 * checks are an accident fence, not an authorization boundary.
 */
const jobFinalizeCommand = Command.make(
  "finalize",
  { jobId: jobIdArgument },
  Effect.fn("Yeet.jobFinalize")(function* (options) {
    for (const [name, expected] of [
      ["BEEP_YEET_JOB_ID", options.jobId],
      ["BEEP_YEET_JOB_UNIT", proofJobUnitName(options.jobId)],
    ] as const) {
      const configStringOption8 = yield* configStringOption(name);
      if (!O.contains(configStringOption8, expected)) {
        return yield* YeetCommandError.make({ message: `${name} does not match the proof job.` });
      }
    }
    const jobRoot9 = yield* jobRoot();
    const launcher = yield* ProofJobLauncher.make(jobRoot9);
    const record = yield* requireJob(launcher, options.jobId);
    const invocationId = yield* configStringOption("INVOCATION_ID");
    if (
      O.isSome(record.unit.invocationId) &&
      O.isSome(invocationId) &&
      record.unit.invocationId.value !== invocationId.value
    )
      return yield* YeetCommandError.make({ message: "INVOCATION_ID does not match the proof job." });
    const serviceResult = yield* configStringOption("SERVICE_RESULT");
    const exitCode = yield* configStringOption("EXIT_CODE");
    const result = ProofJobSystemdResult.make({
      serviceResult: O.getOrElse(O.flatMap(serviceResult, decodeServiceResultOption), () => "unknown"),
      exitCode: O.flatMap(exitCode, decodeExitCodeOption),
      exitStatus: yield* configStringOption("EXIT_STATUS"),
      invocationId,
      finalizedAt: yield* DateTime.now.pipe(Effect.map(DateTime.formatIso)),
    });
    yield* launcher.finalize(options.jobId, result);
  })
).pipe(Command.unlisted);
const yeetJobCommand = Command.make("job").pipe(
  Command.withDescription("Observe and manage durable detached proof jobs"),
  Command.withSubcommands([
    jobListCommand,
    jobStatusCommand,
    jobWaitCommand,
    jobLogsCommand,
    jobCancelCommand,
    jobFinalizeCommand,
  ])
);

const yeetVerifyCommand = Command.make("verify", verifyFlags, (options) => runYeetMode("verify", options)).pipe(
  Command.withDescription("Run the canonical pre-push proof without duplicate affected feedback")
);

const yeetRepairCommand = Command.make("repair", { ...sharedFlags, ...detachedFlags }, (options) =>
  runYeetMode("repair", options)
).pipe(Command.withDescription("Run deterministic fixers and artifact generators, then affected feedback"));

const yeetPublishCommand = Command.make("publish", publishFlags, ({ stateRoot, ...options }) =>
  provideYeetStateRoot(runYeetPublish(options), stateRoot)
).pipe(
  Command.withDescription(
    "Commit reviewed staged changes, run cheap-gates, push, open the PR ready for review (needs the head's passing final-check receipt; --draft opens a cheap-tier draft instead), and submit the detached readiness monitor; --no-monitor starts no monitor"
  )
);

const yeetOpenCommand = Command.make("open", openFlags, ({ stateRoot, ...options }) =>
  provideYeetStateRoot(runYeetOpen(options), stateRoot)
).pipe(
  Command.withDescription(
    "Push the committed HEAD and open (or reuse) its PR ready for review with the heavy-admission label, provenance footer and detached readiness monitor, running no cheap gate. Needs the head's passing final-check receipt, where each gate this machine could not run is a recorded --skip; --draft opens a cheap-tier draft instead; --no-monitor starts no monitor"
  )
);

const YeetMonitorCommandRoute = LiteralKit([
  "classic",
  "invalid-until-event",
  "invalid-until-ready",
  "ready-loop",
  "invalid-settle-timeout",
  "merge-loop",
  "watch",
]);

const SelectYeetMonitorCommandRoute = Fn({
  input: S.Struct({
    plan: S.Boolean,
    settleTimeout: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultTypeKey(Effect.succeed(""))
    ),
    untilEvent: S.Boolean,
    untilMerged: S.Boolean,
    untilReady: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    watch: S.Boolean,
  }),
  output: YeetMonitorCommandRoute,
}).pipe(
  $I.annoteSchema("SelectYeetMonitorCommandRoute", {
    description: "Selects the monitor runtime from the four parsed mode switches.",
  })
);

/**
 * Select the runtime route for a parsed `yeet monitor` invocation.
 *
 * **Details**
 *
 * Legal plan-mode requests retain the classic planner. Readiness mode rejects
 * every other loop mode before planning or remote work. Outside plan mode,
 * `untilEvent` is valid only with watch mode and never with the merge loop.
 * Keeping the precedence in one pure selector makes the CLI pairing contract
 * directly testable without executing a monitor.
 *
 * **Example** (Select event watch mode)
 *
 * ```ts
 * import { yeetMonitorCommandRoute } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(yeetMonitorCommandRoute({ plan: false, untilEvent: true, untilMerged: false, watch: true })) // "watch"
 * ```
 *
 * @param options - Parsed monitor mode switches and the optional settle duration.
 * @returns The monitor implementation the handler should construct.
 * @category utilities
 * @since 0.0.0
 */
export const yeetMonitorCommandRoute = SelectYeetMonitorCommandRoute.implementSync((options) =>
  Match.value(options).pipe(
    Match.when(
      (value) => Str.isNonEmpty(value.settleTimeout) && !value.untilMerged && !value.untilReady && !value.watch,
      () => YeetMonitorCommandRoute.Enum["invalid-settle-timeout"]
    ),
    Match.when(
      (value) => value.untilReady && (value.untilMerged || value.untilEvent || value.watch),
      () => YeetMonitorCommandRoute.Enum["invalid-until-ready"]
    ),
    Match.when({ plan: true }, () => YeetMonitorCommandRoute.Enum.classic),
    Match.when({ untilEvent: true, untilMerged: true }, () => YeetMonitorCommandRoute.Enum["invalid-until-event"]),
    Match.when({ untilEvent: true, watch: false }, () => YeetMonitorCommandRoute.Enum["invalid-until-event"]),
    Match.when({ untilReady: true }, () => YeetMonitorCommandRoute.Enum["ready-loop"]),
    Match.when({ untilMerged: true }, () => YeetMonitorCommandRoute.Enum["merge-loop"]),
    Match.when({ watch: true }, () => YeetMonitorCommandRoute.Enum.watch),
    Match.orElse(() => YeetMonitorCommandRoute.Enum.classic)
  )
);

// The porcelain monitor loops write no run verdict, so inside a detached job they record their
// own outcome; the classic monitor records it through the run verdict like verify does.
const reportDetachedMonitor = Effect.fnUntraced(function* <A, E, R>(self: Effect.Effect<A, E, R>) {
  const configStringOption10 = yield* configStringOption("BEEP_YEET_JOB_ID");
  if (O.isNone(configStringOption10)) {
    return yield* self;
  }
  const jobRoot11 = yield* jobRoot();
  return yield* reportProofJobCommand(jobRoot11, self);
});

const yeetMonitorCommand = Command.make(
  "monitor",
  monitorFlags,
  Effect.fn("Yeet.monitorCommand")(function* ({
    stateRoot,
    pollInterval,
    settleTimeout,
    untilEvent,
    untilMerged,
    untilReady,
    watch,
    ...options
  }) {
    if (Str.isNonEmpty(pollInterval) && !untilMerged && !untilReady)
      return yield* YeetCommandError.make({ message: "--poll-interval requires --until-ready or --until-merged." });
    const interval = Str.isEmpty(pollInterval)
      ? undefined
      : yield* durationMillis(pollInterval).pipe(
          Effect.mapBoth({
            onFailure: YeetCommandError.new("--poll-interval requires a positive finite duration."),
            onSuccess: Duration.millis,
          })
        );
    return yield* Match.value(options.detach).pipe(
      Match.when(true, () => provideYeetStateRoot(runYeetMode("monitor", options), stateRoot)),
      Match.orElse(
        Effect.fnUntraced(function* () {
          const route = yeetMonitorCommandRoute({
            plan: options.plan,
            settleTimeout,
            untilEvent,
            untilMerged,
            untilReady,
            watch,
          });
          const settleTimeoutMs = yield* yeetMonitorDurationMillis(settleTimeout);
          return yield* provideYeetStateRoot(
            {
              "invalid-settle-timeout": Effect.fail(
                YeetCommandError.make({
                  message: "--settle-timeout requires --until-merged, --until-ready, or --watch.",
                  exitCode: 1,
                })
              ),
              classic: runYeetMode("monitor", options),
              "invalid-until-event": rejectYeetUntilEventPairing,
              "invalid-until-ready": rejectYeetUntilReadyPairing,
              "ready-loop": reportDetachedMonitor(
                runYeetMergeLoop(options, {
                  pollInterval: interval,
                  policy: YeetUntilReadyPolicy.make({ settleTimeoutMs }),
                }).pipe(Effect.asVoid)
              ),
              "merge-loop": reportDetachedMonitor(
                runYeetMergeLoop(options, { pollInterval: interval, settleTimeoutMs }).pipe(Effect.asVoid)
              ),
              watch: reportDetachedMonitor(runYeetWatchLoop(options, untilEvent, { settleTimeoutMs })),
            }[route],
            stateRoot
          );
        })
      )
    );
  })
).pipe(Command.withDescription("Monitor hosted PR checks for the current branch"));

const yeetSweepCommand = Command.make("sweep", sweepFlags, (options) => runYeetSweep(options)).pipe(
  Command.withDescription(
    "Reset the clone after a merge: prune refs, fast-forward main, delete merged branches; --retire first archive-retires the linked worktree it runs in"
  ),
  Command.provide(WorktreeRemovalServiceLive)
);

const yeetMergeCommand = Command.make("merge", porcelainFlags, (options) => runYeetMerge(options)).pipe(
  Command.withDescription("Squash-merge this branch's pull request, confirm MERGED, then sweep the clone")
);

const mergeGatePrArgument = Argument.Int("pr").pipe(Argument.withDescription("Pull request number to gate"));
const mergeGateShaArgument = Argument.String("sha").pipe(
  Argument.withDescription(
    "The head sha (or its 10-char prefix) the caller verified; the gate refuses when the head moved"
  )
);
const mergeGateTolerateFlag = Flag.String("tolerate").pipe(
  Flag.atMost(16),
  Flag.withDescription(
    'Tolerate a NON-required check red or pending, once attributed: "<check name>=<attribution>" (repeatable); under --relaxed it may also attribute required checks'
  )
);
const mergeGateRelaxedFlag = Flag.Boolean("relaxed").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    'S11 merge (AGENTS.md "Mergeable"): pending checks and reds inherited from main (not green on the merge-base commit nor on the base tip, attributed by --tolerate or the PR body on this head, or on an unblocks-main PR) do not hold and are recorded with their attribution in the merge line and a PR comment; a red the PR introduced holds as own-red'
  )
);
const mergeGateForceWindowFlag = Flag.Boolean("force-window").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Skip the 20-minute review window; only for a fix that unblocks main")
);
const mergeGateDryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Decide and print, never merge")
);
const mergeGateAloneFlag = Flag.Boolean("alone").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Land a stack layer that has an open layer above it by itself (GitHub then force-pushes the layer above onto the trunk); no effect on the top layer, whose merge always lands the layer below it"
  )
);

const yeetMergeGateCommand = Command.make(
  "merge-gate",
  {
    ...porcelainFlags,
    pr: mergeGatePrArgument,
    sha: mergeGateShaArgument,
    tolerate: mergeGateTolerateFlag,
    forceWindow: mergeGateForceWindowFlag,
    relaxed: mergeGateRelaxedFlag,
    dryRun: mergeGateDryRunFlag,
    alone: mergeGateAloneFlag,
  },
  flow(MergeGateCommandOptions.make, runYeetMergeGate)
).pipe(
  Command.withDescription(
    "Orchestrator merge gate: re-verify one PR at a pinned head (required checks, attributed tolerances, 20-minute review window, re-read threads, the predicted squash message under the repo's commitlint) and squash-merge it; --relaxed is the S11 merge over attributed reds"
  )
);

const gateTableJsonFlag = Flag.Boolean("json").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Emit the table as a yeet-gate-table/v1 JSON report")
);

const yeetGateTableCommand = Command.make(
  "gate-table",
  { ...porcelainFlags, json: gateTableJsonFlag },
  flow(GateTableCommandOptions.make, runYeetGateTable)
).pipe(
  Command.withDescription(
    "Orchestrator gate table: one row per open PR (draft, mergeable state, required checks green, outstanding threads, review window, reds, pending commit statuses) with GATE-MET when merge-gate would be worth asking; reads only, never merges"
  )
);

const siblingsPrArgument = Argument.Int("pr").pipe(
  Argument.withDescription("Pull request number whose goal-packet siblings to list")
);

const yeetSiblingsCommand = Command.make(
  "siblings",
  { ...porcelainFlags, pr: siblingsPrArgument },
  flow(SiblingsCommandOptions.make, runYeetSiblings)
).pipe(
  Command.withDescription(
    "List the open PRs that share a goals/<slug>/ packet with this PR and the files each would conflict on against the base (git merge-tree); the merge gate posts the same report to every sibling when a packet PR merges"
  )
);

const replyInitFlag = Flag.Boolean("init").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Write an empty reply-drafts.json for this branch's pull request and post nothing")
);

const yeetReplyCommand = Command.make("reply", { ...porcelainFlags, init: replyInitFlag }, ({ init, ...options }) =>
  init ? runYeetReplyInit(options) : runYeetReplyPass(options)
).pipe(Command.withDescription("Post and resolve the drafted review-thread replies for this branch's pull request"));

const readyInheritedFlag = Flag.String("inherited").pipe(
  Flag.atMost(16),
  Flag.withDescription(
    'S11: a required check red inherited from main, attributed: "<check name>=<attribution>" (repeatable); recorded in the PR body before the flip'
  )
);

const yeetReadyCommand = Command.make("ready", { ...porcelainFlags, inherited: readyInheritedFlag }, (options) =>
  runYeetReady(YeetReadyOptions.make(options))
).pipe(
  Command.withDescription(
    "Flip this branch's draft pull request to ready and apply the ready-for-heavy label once its head has a passing yeet final-check receipt, every review thread is answered, and no required check is red; under S11, --inherited attributes a required red inherited from main and records it in the PR body first"
  )
);

const finalCheckGatesFlag = Flag.String("gates").pipe(
  Flag.atMost(16),
  Flag.withDescription(
    "Run only these final-check gates (comma separated or repeated); a subset writes an incomplete receipt to its own file under .beep/yeet/final-check/subsets/<head>/, never admits yeet ready, and leaves the head receipt as it was"
  )
);

const finalCheckSkipFlag = Flag.String("skip").pipe(
  Flag.atMost(16),
  Flag.withDescription(
    'Skip a gate locally with the reason recorded in the receipt: "<gate>=<reason>" (repeatable), e.g. coverage="admission waited 10 minutes"'
  )
);

const finalCheckDryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Print the final-check plan for the committed head without running it")
);

const finalCheckFailFastFlag = Flag.Boolean("fail-fast").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Stop after the first red gate (the receipt is then incomplete)")
);

const yeetFinalCheckCommand = Command.make(
  "final-check",
  {
    base: baseFlag,
    gates: finalCheckGatesFlag,
    skip: finalCheckSkipFlag,
    dryRun: finalCheckDryRunFlag,
    failFast: finalCheckFailFastFlag,
    resume: Flag.Boolean("resume").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Reuse completed steps only when source, base, command and environment still match")
    ),
    forceLocal: Flag.Boolean("force-local").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "On a worker compute profile, run coverage over the diff's affected packages one task at a time; every other hosted-only gate refuses with its measured reason. The receipt records forceLocal: true when a gate was forced"
      )
    ),
  },
  (options) => runYeetFinalCheck(YeetFinalCheckOptions.make(options)).pipe(Effect.asVoid)
).pipe(
  Command.withDescription(
    "Replay, scoped to the diff, every hosted gate the cheap tier skips (Lint Policy, Lint, Check, Docgen, Repo Sanity, Fallow, Coverage, rewritten test expectations) and write the head-pinned receipt that opening a ready pull request (yeet publish, yeet open) and yeet ready require"
  )
);

const yeetCloseoutCommand = Command.make("closeout", closeoutFlags, (options) => runYeetMode("closeout", options)).pipe(
  Command.withDescription("Inspect PR review threads and bot gates for merge closeout")
);

const yeetStatusCommand = Command.make("status", statusFlags, (options) => runYeetMode("status", options)).pipe(
  Command.withDescription("Summarize local Yeet operator status for the current branch")
);

const yeetResumeCommand = Command.make(
  "resume",
  {
    ref: Argument.String("number|url").pipe(Argument.withDescription("Pull request number or GitHub pull request URL")),
    list: resumeListFlag,
    print: resumePrintFlag,
    force: resumeForceFlag,
    json: jsonFlag,
    agent: resumeAgentFlag,
    stateRoot: yeetStateRootFlag,
  },
  ({ ref, list, print, force, json, agent, stateRoot }) =>
    parsePrRef(ref).pipe(
      Effect.flatMap((parsed) =>
        decodeOptionalPositiveInt(agent).pipe(
          Effect.mapError(() =>
            YeetCommandError.make({ message: "Agent selection must be a positive one-based integer.", exitCode: 4 })
          ),
          Effect.flatMap((validatedAgent) =>
            provideYeetStateRoot(
              runYeetResume(ResumeOptions.make({ ref: parsed, list, print, force, json, agent: validatedAgent })),
              stateRoot
            )
          )
        )
      )
    )
).pipe(Command.withDescription("Resume an agent session recorded for a pull request"));

const yeetFallowFeedbackCommand = Command.make(
  "fallow-feedback",
  {
    advisory: fallowAdvisoryFlag,
    emit: fallowEmitFlag,
    from: fallowFromFlag,
    runStartedAt: fallowRunStartedAtFlag,
  },
  ({ advisory, emit, from, runStartedAt }) => runYeetFallowFeedback({ advisory, emit, from, runStartedAt })
).pipe(Command.withDescription("Convert Fallow advisory envelopes into a Yeet QualityIssueIndex"));

const yeetInboxListCommand = Command.make("list", inboxListFlags, runYeetInboxList).pipe(
  Command.withDescription("List the checkout's failure inbox rows joined with ack state and wave liveness")
);

const yeetInboxAckCommand = Command.make(
  "ack",
  {
    observed: Flag.Boolean("observed").pipe(Flag.withDefault(false)),
    actor: inboxActorFlag,
    environmentOnly: inboxEnvironmentOnlyFlag,
    expiresAt: inboxExpiresAtFlag,
    fixSha: inboxFixShaFlag,
    id: inboxAckIdArgument,
    reason: inboxReasonFlag,
    shard: inboxShardFlag,
    threadUrl: inboxThreadUrlFlag,
    waive: inboxWaiveFlag,
    wontfix: inboxWontfixFlag,
  },
  runYeetInboxAck
).pipe(
  Command.withDescription(
    "Acknowledge one inbox row with a fix, environment-only attribution, wontfix, thread, or attributed expiring waiver"
  )
);

const yeetInboxAppendCommand = Command.make("append", { fromStdin: inboxRowStdinFlag }, runYeetInboxAppend).pipe(
  Command.withDescription("Append one typed failure row from stdin to the checkout's inbox")
);

const yeetInboxCommand = Command.make("inbox", inboxListFlags, runYeetInboxList).pipe(
  Command.withDescription("Read and acknowledge the checkout's typed failure inbox"),
  Command.withSubcommands([yeetInboxListCommand, yeetInboxAckCommand, yeetInboxAppendCommand])
);

const proofReportJsonFlag = Flag.Boolean("json").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Render the proof shadow report as JSON (proof-shadow-report/v1)")
);

const proofReportSinceFlag = Flag.String("since").pipe(
  Flag.withSchema(S.DateTimeUtcFromString),
  Flag.optional,
  Flag.withDescription(
    "Count only shadow rows recorded at or after this ISO timestamp toward the enforcement bar (ruling 80)"
  )
);

const yeetProofReportCommand = Command.make(
  "proof-report",
  { json: proofReportJsonFlag, since: proofReportSinceFlag },
  runYeetProofReportCommand
).pipe(
  Command.withDescription(
    "Print the proof-ledger shadow report: sample size, would-have-reused lanes, disagreements, and the enforcement bar"
  )
);

const yeetEconomicsCommand = Command.make(
  "economics",
  {
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Render the economics report as JSON (yeet-economics/v4)")
    ),
    branch: Flag.String("branch").pipe(
      Flag.optional,
      Flag.withDescription("Read only this branch's run directory instead of every run in the checkout")
    ),
    fleet: Flag.Boolean("fleet").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Add every sibling beep-effect* checkout, beep-effect*-worktrees lane, and clone .claude/worktrees lane under the projects root"
      )
    ),
    fleetHosts: Flag.Boolean("fleet-hosts").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Also read the fleet hosts in the fleet's hosts.json, read-only over their existing SSH wrappers, one at a time (implies --fleet; each may ask for a YubiKey touch)"
      )
    ),
    packetDir: packetDirFlag,
  },
  runYeetEconomicsCommand
).pipe(
  Command.withDescription(
    "Print where the checkout's proof minutes went: attempt mixes, wrapper and inner lanes, the review lane (rounds to ready, reviewer precision), first failure, red-to-green episodes, and terminations"
  )
);

/**
 * Command that repairs, verifies, or publishes repository work through Yeet.
 *
 * **Example** (Wire the yeet command)
 *
 * ```ts
 * import { yeetCommand } from "@beep/repo-cli/commands/Yeet"
 * import * as Command from "effect/cli/Command";
 * import * as Effect from "effect/Effect"
 *
 * const run = Command.run(yeetCommand, { version: "0.0.0" })
 * console.log(Effect.isEffect(run)) // true
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const yeetCommand = Command.make("yeet", publishFlags, ({ stateRoot, ...options }) =>
  provideYeetStateRoot(runYeetPublish(options), stateRoot)
).pipe(
  Command.withDescription("Repair, verify, or publish repository work with canonical quality proof"),
  Command.withSubcommands([
    yeetVerifyCommand,
    yeetRepairCommand,
    yeetPublishCommand,
    yeetOpenCommand,
    yeetMonitorCommand,
    yeetCloseoutCommand,
    yeetStatusCommand,
    yeetResumeCommand,
    yeetSweepCommand,
    yeetMergeCommand,
    yeetMergeGateCommand,
    yeetGateTableCommand,
    yeetSiblingsCommand,
    yeetReplyCommand,
    yeetReadyCommand,
    yeetFinalCheckCommand,
    yeetInboxCommand,
    yeetJobCommand,
    yeetProofReportCommand,
    yeetEconomicsCommand,
    yeetFallowFeedbackCommand,
    yeetGhCommand,
  ])
);
