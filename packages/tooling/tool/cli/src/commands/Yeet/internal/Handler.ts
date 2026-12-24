/**
 * Yeet command orchestration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { $RepoCliId } from "@beep/identity/packages";
import { printCommandJson } from "@beep/repo-cli-kit/cli/Json";
import { findRepoRoot } from "@beep/repo-utils";
import { GitObjectId } from "@beep/schema/Conformance";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GhPrView } from "../../../internal/github/index.ts";
import {
  AdmissionRequest,
  admissionTokenWeight,
  ComputeProfileProbe,
  commandTextForStep,
  noAdmissionOriginGate,
  processStartIdentityForPid,
  QualityScheduler,
  QualitySchedulerError,
  RepoPlanStep,
  RepoRunContext,
  RepoStepRunResult,
  repoProofStepDefinition,
  sortedUniquePaths,
} from "../../../internal/repo-run/index.ts";
import { patientGit } from "../../../internal/repo-run/PatientGit.ts";
import { CiLocalStepPlan } from "../../Ci/CiLane.ts";
import { HEAVY_ADMISSION_LABEL } from "../../Ci/HeavyAdmission.ts";
import {
  FLAKE_QUARANTINE_ARTIFACT_RELATIVE_PATH,
  FlakeQuarantineArtifactJson,
} from "../../Quality/internal/FlakeQuarantine.ts";
import { provideQualityConcurrency } from "../../Quality/Quality.plan.ts";
import {
  GITHUB_CHECK_RUN_REPORT_FILE_NAME,
  GithubCheckLaneRunStatus,
  QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV,
  QUALITY_TASK_LANE_RUN_PARENT_ID_ENV,
} from "../../Quality/Quality.schemas.ts";
import { YeetCommandError, YeetHandlerErrorKind, yeetHandlerErrorKind } from "../Yeet.errors.ts";
import {
  artifactDirForContext,
  runIdForContext,
  runArtifactPathForContext as runOutputPathForContext,
  safeArtifactName,
  writeTextFile,
} from "./ArtifactPaths.ts";
import {
  appendYeetAttemptJournalEvent,
  currentYeetAttemptOrigin,
  generateYeetAttemptId,
  YeetAttemptFinished,
  YeetAttemptStarted,
  YeetAttemptTerminated,
} from "./AttemptJournal.ts";
import { PrCloseoutOptions, runPrCloseout, writePrCloseoutReport } from "./Closeout.ts";
import { printYeetEconomicsCloseoutSummary, YeetEconomicsSource, YeetReviewLaneSource } from "./Economics.ts";
import { provideYeetGhLogin, recordMonitoredPrSessionAsGhLogin } from "./GhOps.ts";
import {
  collectStagedPublishPaths,
  collectUnstagedTrackedPaths,
  collectUntrackedPaths,
  currentCommitSha,
  currentYeetBranch,
  refreshAndPinBaseRef,
  refreshBaseRef,
  resolveYeetMergeBase,
  resolveYeetRev,
  yeetGitKitError,
} from "./GitExec.ts";
import { validateCommitMessage, validateMonitorGuards, validateRequiredMessage } from "./Guards.ts";
import { HEAD_INSTALL_PREFLIGHT_STEP_ID } from "./HeadInstallPreflight.ts";
import { renderHeadInstallReceiptRefusals } from "./HeadInstallReceipt.ts";
import { INNER_LANE_REPORT_FILE_NAME, readInnerLaneReports } from "./InnerLaneReports.ts";
import {
  emptyPlanResult,
  executeStepWithArtifacts,
  failWithIssueArtifacts,
  publishResult,
  writeIssueArtifacts,
} from "./IssueArtifacts.ts";
import { warnKnowledgeLeases } from "./KnowledgeLeaseWarnings.ts";
import { recordYeetLocalShardOutcome, YeetLocalShardOutcome } from "./LocalShardPoison.ts";
import { installYeetMergePreview, withYeetMergePreview, yeetMergedPreviewContext } from "./MergedPreview.ts";
import {
  awaitYeetCheckRegistration,
  isAwaitingYeetCheckRegistration,
  renderYeetCheckRegistrationExhausted,
  YEET_CHECK_REGISTRATION_BACKOFF,
} from "./MonitorChecks.ts";
import { replayYeetMonitorCommentsAsGhLogin, runYeetPullRequestCommentMonitor } from "./MonitorComments.ts";
import { YEET_SETTLE_TIMEOUT_DEFAULT_MILLIS } from "./MonitorPolicy.ts";
import { YeetOpenReady } from "./OpenReady.ts";
import {
  ciParityLaneCandidates,
  clearProofEnvironments,
  collectProofEnvironment,
  decideParityLaneReuse,
  proofEnvironmentDigests,
  provenLanesForAttempt,
  readProofEnvironments,
  recordProofEnvironment,
  renderParityLaneDecision,
} from "./ParityReuse.ts";
import {
  GIT_PUSH_STEP_ID,
  YeetPullRequestOpenMode,
  YeetRunMode,
  yeetPullRequestOpenModeFor,
} from "./Planner.schemas.ts";
import {
  buildYeetRunPlanWithMode,
  CI_PARITY_STEP_ID,
  emptyTurboPlanSnapshot,
  MONITOR_CONTEXT_STEP_ID,
  MONITOR_READY_SUBMIT_ARGV,
  MONITOR_READY_SUBMIT_STEP_ID,
  PR_HEAVY_ADMISSION_LABEL_STEP_ID,
  YeetProofTier,
  YeetRunPlanModeOptions,
} from "./Planner.ts";
import { enforcePortfolioIndexPublishIntent } from "./PortfolioIndexGuard.ts";
import { ProofJobOutcome, ProofJobRecord, ProofJobRunner, ReadyMonitorRequest } from "./ProofJob.ts";
import {
  findReusableReadyMonitor,
  ProofJobLauncher,
  readyMonitorRunnerStatus,
  updateProofJobBookkeeping,
} from "./ProofJobLauncher.ts";
import {
  changedPackagesForAttempt,
  proofShadowAttemptFacts,
  recordProofShadowForAttempt,
  renderProofChangedPackages,
  renderProofShadowAttemptSummary,
} from "./ProofShadow.ts";
import {
  acquireFullProofFallbackLockOrObserveAtPath,
  assertReusableVerifiedState,
  collectDiffFingerprint,
  proofLockPathForContext,
  releaseProofLock,
  retireFullProofLockOrObserveAtPath,
  verifiedHeadInstallReceiptRefusals,
  writeVerifiedState,
} from "./ProofState.ts";
import {
  collectPublishIntent,
  enforceBaseFreshness,
  failPublishScopeWithPacket,
  restorePublishStashOnFailure,
  restoreStashedWorktree,
  stageReviewedPublishIntent,
  stashUnstagedWorktree,
  validatePostCommitProofDidNotChangeWorktree,
  validatePublishBranch,
  warnOnMismatchedPublishUpstream,
} from "./PublishScope.ts";
import { applyPublishLabels, ensurePullRequest, findOpenPullRequest, YeetPrBodyRequest } from "./PullRequest.ts";
import { buildQualityIssueIndex } from "./QualityIssueIndex.ts";
import { linkYeetStackLayer, resolveYeetPublishStackLayer, YeetPublishStackLayer } from "./StackPublish.ts";
import { collectRemoteChecks, collectYeetStatus, renderYeetStatusSummary, writeYeetStatusSnapshot } from "./Status.ts";
import { decideTurboForce, turboForceReceiptFor } from "./TurboForce.ts";
import { collectTurboPlanSnapshot } from "./TurboQuery.ts";
import { BuildYeetVerdictInput, buildYeetVerdict, YeetExecutedStep, YeetVerdictJson } from "./Verdict.ts";
import { classifyYeetCheckOutcome, YeetCheckSignal } from "./WatchStream.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { AdmissionOriginGate, MemoryStats, RepoRunPlan } from "../../../internal/repo-run/index.ts";
import type { FlakeQuarantineIncident } from "../../Quality/internal/FlakeQuarantine.ts";
import type { QualityTaskLaneRunReport } from "../../Quality/Quality.schemas.ts";
import type { YeetPublishIntent, YeetRunOptions, YeetRunResult } from "../Yeet.schemas.ts";
import type { ParityLaneDecision, ProofEnvironment } from "./ParityReuse.ts";
import type { ProofEnvProfile, ProofStage } from "./ProofFact.ts";
import type { ProofJobLauncherShape, ReadyMonitorRunnerProbe } from "./ProofJobLauncher.ts";
import type { YeetStackLayerDecision } from "./StackPublish.ts";
import type { YeetStatusReviewThread } from "./Status.schemas.ts";
import type { YeetStatusSnapshot } from "./Status.ts";
import type { TurboForceReceipt } from "./TurboForce.ts";
import type { YeetBaseFreshness, YeetMergeReady, YeetStashState, YeetVerdict } from "./Verdict.ts";

const decodeGhPrViewJson = S.decodeEffect(S.fromJsonString(GhPrView));
const decodeProofJobRecordLine = S.decodeUnknownOption(S.fromJsonString(ProofJobRecord));

export { defaultYeetRunOptions } from "../Yeet.schemas.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/Handler");
type YeetAttemptId = YeetAttemptStarted["attemptId"];

const admissionAttemptFields = (attempt: O.Option<YeetAttemptStarted>) => ({
  attemptId: O.map(attempt, (value) => value.attemptId),
  resolvedHeadSha: O.flatMap(attempt, (value) => value.resolvedHeadSha),
  diffFingerprint: O.flatMap(attempt, (value) => value.diffFingerprint),
  proofTier: O.flatMap(attempt, (value) => value.proofTier),
  envProfile: O.flatMap(attempt, (value) => value.envProfile),
  computeProfile: O.flatMap(attempt, (value) => value.computeProfile),
  stage: O.flatMap(attempt, (value) => value.stage),
});

const isNamedLocalProofShard = (step: RepoPlanStep): boolean =>
  step.mutability === "readonly" && (step.phase === "feedback" || step.phase === "full");

const recordLocalShardOutcome = Effect.fn("Yeet.recordLocalShardOutcome")(function* (
  context: RepoRunContext,
  step: RepoPlanStep,
  result: RepoStepRunResult
): Effect.fn.Return<
  void,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  if (!isNamedLocalProofShard(step)) {
    return;
  }

  yield* recordYeetLocalShardOutcome(
    context.repoRoot,
    YeetLocalShardOutcome.make({
      command: result.commandText,
      exitCode: result.exitCode,
      headSha: yield* currentCommitSha(context),
      shard: step.id,
    })
  );
});

/**
 * The three repository coordinates every yeet run context needs before any
 * turbo work is planned. Structural on purpose: each caller passes its own
 * parsed flag bag rather than importing a shared option type.
 */
interface YeetContextCoordinates {
  readonly base: string;
  readonly head: string;
  readonly packetDir: string;
}

const currentRepoRootAndBranch = Effect.fnUntraced(function* () {
  const repoRoot = yield* findRepoRoot().pipe(Effect.mapError(YeetCommandError.new("Failed to locate repo root.")));
  const branch = yield* currentYeetBranch(repoRoot);
  return { repoRoot, branch };
});

const readOnlyRunContext = (repoRoot: string, branch: string, options: YeetContextCoordinates): RepoRunContext =>
  RepoRunContext.make({
    repoRoot,
    cwd: process.cwd(),
    base: options.base,
    head: options.head,
    branch,
    packetDir: options.packetDir,
    originalArgv: [],
    turbo: emptyTurboPlanSnapshot([]),
  });

/**
 * Hydrate a run context for commands that read the clone instead of planning
 * turbo work.
 *
 * **Details**
 *
 * The porcelain subcommands — sweep, merge, reply, and the merge loop — need the
 * repo root, the checked-out branch, and the packet directory, and nothing else.
 * Skipping {@link collectTurboPlanSnapshot} keeps them off the `turbo run --dry`
 * critical path, which is the whole reason they feel instant next to a publish.
 *
 * **Example** (Hydrate a read-only context)
 *
 * ```ts
 * import { hydrateYeetReadOnlyContext } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(hydrateYeetReadOnlyContext)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Base ref, head ref, and packet directory for the run.
 * @returns Run context carrying an empty turbo snapshot.
 * @category utilities
 * @since 0.0.0
 */
export const hydrateYeetReadOnlyContext = Effect.fn("Yeet.hydrateYeetReadOnlyContext")(function* (
  options: YeetContextCoordinates
): Effect.fn.Return<
  RepoRunContext,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  const { repoRoot, branch } = yield* currentRepoRootAndBranch();
  return readOnlyRunContext(repoRoot, branch, options);
});

/**
 * Hydrate a shared yeet run context from repository state.
 *
 * **Example** (Hydrate a plan-mode run context)
 *
 * ```ts
 * import { defaultYeetRunOptions, hydrateYeetRunContext } from "@beep/repo-cli/test/Yeet"
 *
 * const context = hydrateYeetRunContext(defaultYeetRunOptions({ plan: true }))
 * console.log(context) // example value
 * ```
 *
 * @param options - Runtime options.
 * @returns Shared run context.
 * @category utilities
 * @since 0.0.0
 */
export const hydrateYeetRunContext = Effect.fn("Yeet.hydrateYeetRunContext")(function* (
  options: YeetRunOptions
): Effect.fn.Return<
  RepoRunContext,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  const { repoRoot, branch } = yield* currentRepoRootAndBranch();
  if (options.mode === "status") {
    if (options.remote) {
      yield* refreshBaseRef(repoRoot, options.base);
    }
    return readOnlyRunContext(repoRoot, branch, options);
  }

  const baseSha = options.plan ? O.none<string>() : yield* refreshAndPinBaseRef(repoRoot, options.base);
  const turbo = yield* collectTurboPlanSnapshot(repoRoot, options);

  return RepoRunContext.make({
    repoRoot,
    cwd: process.cwd(),
    base: options.base,
    ...O.getSomesStruct({ baseSha }),
    head: options.head,
    branch,
    packetDir: options.packetDir,
    originalArgv: [],
    turbo,
  });
});

const executeMeasuredStep = Effect.fn("Yeet.executeMeasuredStep")(function* (
  context: RepoRunContext,
  step: RepoPlanStep
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (!(yield* fs.exists("/usr/bin/time").pipe(Effect.orElseSucceed(() => false)))) {
    return yield* executeStepWithArtifacts(context, step);
  }
  const artifactDir = yield* artifactDirForContext(context);
  const rssDir = path.join(artifactDir, "rss");
  const crypto = yield* SecureRandom.SecureRandom;
  const rssPath = path.join(rssDir, `${safeArtifactName(step.id)}-${yield* crypto.uuidV4()}.txt`);
  yield* fs.makeDirectory(rssDir, { recursive: true });
  const measuredStep = RepoPlanStep.make({
    ...step,
    command: "/usr/bin/time",
    args: ["-f", "%M", "-o", rssPath, "--", step.command, ...step.args],
  });
  const result = yield* executeStepWithArtifacts(context, measuredStep);
  const peakRssKb = yield* fs.readFileString(rssPath).pipe(
    Effect.map(Str.trim),
    Effect.map((value) => globalThis.Number.parseInt(value, 10)),
    Effect.option,
    Effect.map(O.filter(globalThis.Number.isFinite))
  );
  yield* fs.remove(rssPath).pipe(Effect.ignore);
  return RepoStepRunResult.make({
    ...result,
    commandText: commandTextForStep(step),
    ...O.getSomesStruct({ peakRssKb }),
  });
});

const runPhaseStep = Effect.fn("Yeet.runPhaseStep")(function* (
  context: RepoRunContext,
  step: RepoPlanStep,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>
) {
  const fallbackStartedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
  const [duration, result] = yield* executeMeasuredStep(context, step).pipe(
    Effect.mapError(YeetCommandError.new(`RSS-instrumented ${step.id} failed.`)),
    Effect.timed
  );
  const fallbackEndedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
  const elapsedMs = result.elapsedMs ?? Duration.toMillis(duration);
  const timedResult = RepoStepRunResult.make({
    ...result,
    startedAt: result.startedAt ?? fallbackStartedAt,
    endedAt: result.endedAt ?? fallbackEndedAt,
    elapsedMs,
  });
  yield* Ref.update(recorder, A.append(YeetExecutedStep.make({ durationMs: elapsedMs, result: timedResult, step })));
  yield* recordLocalShardOutcome(context, step, timedResult).pipe(
    Effect.catch((error) =>
      Console.error(`[yeet] failed to update the local-shard inbox for ${step.id}: ${error.message}`)
    )
  );
  return timedResult;
});

// A step's environment as its child process sees it: the step's `env`
// overrides the process environment, and `undefined` unsets a variable.
const effectiveStepEnvironment = (step: RepoPlanStep): Readonly<Record<string, string | undefined>> => ({
  ...Bun.env,
  ...step.env,
});

// The base the run pinned, else the ref resolved now (plan-only contexts).
const proofBaseSha = (context: RepoRunContext) =>
  O.match(O.fromUndefinedOr(context.baseSha), {
    onNone: () => resolveYeetRev(context.repoRoot, context.base),
    onSome: Effect.succeed,
  });

// Same-attempt parity reuse (perf audit M12): decide which parity lanes a
// pre-push lane of this attempt already proved under the same command and
// environment identity. Any failure to decide runs the whole battery.
const decideCiParityReuse = Effect.fn("Yeet.decideCiParityReuse")(function* (
  context: RepoRunContext,
  step: RepoPlanStep,
  previewRoot: string,
  previewBaseSha: string
) {
  const parity = yield* collectProofEnvironment(step.id, previewRoot, effectiveStepEnvironment(step), previewBaseSha);
  yield* recordProofEnvironment(context, parity);
  const innerLaneReports = yield* readInnerLaneReports(context);
  const proofEnvironments = yield* readProofEnvironments(context);
  const proven = provenLanesForAttempt(innerLaneReports, proofEnvironments);
  const decisions = yield* decideParityLaneReuse(
    ciParityLaneCandidates(
      previewRoot,
      CiLocalStepPlan.make({ affected: true, base: context.base, onMainBranch: context.branch === "main" })
    ),
    proven,
    parity
  );
  yield* Effect.forEach(A.getSomes(A.map(decisions, renderParityLaneDecision)), Console.log, {
    concurrency: 1,
    discard: true,
  });
  return decisions;
});

const runCiParityStep = Effect.fn("Yeet.runCiParityStep")(function* (
  context: RepoRunContext,
  step: RepoPlanStep,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>
) {
  return yield* withYeetMergePreview(
    context,
    Effect.fnUntraced(function* (preview) {
      yield* Console.log(
        `[yeet] CI parity on merge preview ${Str.takeLeft(12)(preview.commitSha)} against ${Str.takeLeft(12)(preview.baseSha)}`
      );
      yield* installYeetMergePreview(context, preview.worktreePath);
      const decisions = yield* decideCiParityReuse(context, step, preview.worktreePath, preview.baseSha).pipe(
        Effect.tapError((error) =>
          Console.log(`[yeet] ci-parity: reuse unavailable, running every lane (${error.message})`)
        ),
        Effect.orElseSucceed(A.empty<ParityLaneDecision>)
      );
      const reused = A.filter(decisions, (decision) => decision.reuse);
      const remaining = A.map(
        A.filter(decisions, (decision) => !decision.reuse),
        (decision) => decision.laneId
      );
      if (A.isReadonlyArrayNonEmpty(reused) && A.isReadonlyArrayEmpty(remaining)) {
        const output = `skipped: every CI parity lane was proven in this attempt (${A.length(reused)} lanes)`;
        yield* recordSkippedSteps(recorder, [step], output);
        return RepoStepRunResult.make({ stepId: step.id, commandText: commandTextForStep(step), exitCode: 0, output });
      }
      const previewStep = RepoPlanStep.make({
        ...step,
        cwd: preview.worktreePath,
        args: A.isReadonlyArrayNonEmpty(reused) ? [...step.args, "--lanes", A.join(remaining, ",")] : step.args,
      });
      return yield* runPhaseStep(context, previewStep, recorder);
    })
  );
});

// Record the environment each non-parity proof step runs its lanes under, so
// the parity battery and the proof ledger can compare like with like. One
// virtual-tree hash serves every step: proof steps never change the tree.
const recordProofStepEnvironments = Effect.fn("Yeet.recordProofStepEnvironments")(function* (
  context: RepoRunContext,
  steps: ReadonlyArray<RepoPlanStep>
) {
  const proofSteps = A.filter(steps, (step) => step.id !== CI_PARITY_STEP_ID);
  if (A.isReadonlyArrayEmpty(proofSteps)) return;
  const baseSha = yield* proofBaseSha(context);
  yield* Effect.forEach(
    proofSteps,
    (step) =>
      collectProofEnvironment(step.id, context.repoRoot, effectiveStepEnvironment(step), baseSha).pipe(
        Effect.flatMap((environment) => recordProofEnvironment(context, environment))
      ),
    { concurrency: 1, discard: true }
  );
});

const runProofPhase = Effect.fn("Yeet.runProofPhase")(function* (
  context: RepoRunContext,
  steps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>
): Effect.fn.Return<
  ReadonlyArray<RepoStepRunResult>,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  yield* recordProofStepEnvironments(context, steps).pipe(
    Effect.catch((error) => Console.log(`[yeet] proof environments not recorded: ${error.message}`))
  );
  let results = A.empty<RepoStepRunResult>();
  for (const step of steps) {
    const result = yield* step.id === CI_PARITY_STEP_ID
      ? runCiParityStep(context, step, recorder)
      : runPhaseStep(context, step, recorder);
    results = A.append(results, result);
    if (result.exitCode !== 0) {
      return results;
    }
  }
  return results;
});

interface FullProofAdmissionIntent {
  readonly priority: "publish" | "verify";
}

const defaultFullProofAdmissionIntent: FullProofAdmissionIntent = { priority: "verify" };

const isQualitySchedulerError = S.is(QualitySchedulerError);

const schedulerErrorToYeetError = <Success, Error, Requirements>(
  effect: Effect.Effect<Success, Error | QualitySchedulerError, Requirements>
): Effect.Effect<Success, Error | YeetCommandError, Requirements> =>
  Effect.mapError(effect, (error) =>
    isQualitySchedulerError(error)
      ? YeetCommandError.make({ message: error.message, command: "bun run beep yeet verify", exitCode: 1 })
      : error
  );

type FullProofAdmissionOriginLease = O.Option<Parameters<typeof releaseProofLock>[0]>;

const retiredProofLockLease = O.none<Parameters<typeof releaseProofLock>[0]>();

const fullProofAdmissionOriginGate = (
  lockPath: string,
  context: RepoRunContext,
  command: string
): AdmissionOriginGate<
  FullProofAdmissionOriginLease,
  YeetCommandError,
  Digest.Digest | SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path
> => ({
  tryAcquire: retireFullProofLockOrObserveAtPath(lockPath).pipe(Effect.map(O.as(retiredProofLockLease))),
  tryAcquireFallback: retireFullProofLockOrObserveAtPath(lockPath).pipe(
    Effect.flatMap(
      O.match({
        onNone: () => Effect.succeed(O.none<FullProofAdmissionOriginLease>()),
        onSome: () =>
          acquireFullProofFallbackLockOrObserveAtPath(lockPath, context, command).pipe(Effect.map(O.map(O.some))),
      })
    )
  ),
  release: flow(
    O.match({
      onNone: () => Effect.void,
      onSome: releaseProofLock,
    })
  ),
});

// Machine-wide weighted admission (ship-velocity D1) becomes the sole
// current-version concurrency authority after the fail-closed legacy origin
// lock is retired. Hosts below the scheduler envelope retain an exclusive
// fallback lock through the gate's fallback acquisition.
const runWithFullProofCoordinator = Effect.fn("Yeet.runWithFullProofCoordinator")(function* <
  Success,
  Error,
  Requirements,
>(
  context: RepoRunContext,
  proofSteps: ReadonlyArray<RepoPlanStep>,
  use: Effect.Effect<Success, Error, Requirements>,
  intent?: FullProofAdmissionIntent,
  attempt: O.Option<YeetAttemptStarted> = O.none()
) {
  const resolved = intent ?? defaultFullProofAdmissionIntent;
  const path = yield* Path.Path;
  const lockPath = yield* proofLockPathForContext(context);
  const kind = A.some(proofSteps, (step) => step.id === CI_PARITY_STEP_ID) ? "merged-preview" : "full-proof";
  const request = AdmissionRequest.make({
    kind,
    weightTokens: admissionTokenWeight(kind),
    priority: resolved.priority,
    originKey: path.basename(lockPath, ".lock"),
    checkoutRoot: context.repoRoot,
    branch: context.branch,
    command: A.join(A.map(proofSteps, commandTextForStep), " && "),
    ...admissionAttemptFields(attempt),
  });
  const originGate = fullProofAdmissionOriginGate(lockPath, context, request.command);
  const scheduler = yield* QualityScheduler;
  return yield* scheduler.admit(request, originGate, use).pipe(schedulerErrorToYeetError, provideQualityConcurrency);
});

const runWithMergedPreviewAdmission = Effect.fn("Yeet.runWithMergedPreviewAdmission")(function* <
  Success,
  Error,
  Requirements,
>(context: RepoRunContext, use: Effect.Effect<Success, Error, Requirements>, attempt: YeetAttemptStarted) {
  const path = yield* Path.Path;
  const lockPath = yield* proofLockPathForContext(context);
  const request = AdmissionRequest.make({
    kind: "merged-preview",
    weightTokens: admissionTokenWeight("merged-preview"),
    priority: "verify",
    originKey: path.basename(lockPath, ".lock"),
    checkoutRoot: context.repoRoot,
    branch: context.branch,
    command: "bun run beep yeet verify --merged",
    ...admissionAttemptFields(O.some(attempt)),
  });
  const originGate = fullProofAdmissionOriginGate(lockPath, context, request.command);
  const scheduler = yield* QualityScheduler;
  return yield* scheduler.admit(request, originGate, use).pipe(schedulerErrorToYeetError, provideQualityConcurrency);
});

// Review-fix loops take one admission token (class-capped at three concurrent
// leases) but never the per-origin proof lock, preserving the cheaper loop
// lane while a sibling full proof runs.
const runWithReviewFixAdmission = Effect.fn("Yeet.runWithReviewFixAdmission")(function* <Success, Error, Requirements>(
  context: RepoRunContext,
  use: Effect.Effect<Success, Error, Requirements>,
  attempt: O.Option<YeetAttemptStarted> = O.none()
) {
  const request = AdmissionRequest.make({
    kind: "review-fix",
    weightTokens: admissionTokenWeight("review-fix"),
    priority: "verify",
    originKey: "",
    checkoutRoot: context.repoRoot,
    branch: context.branch,
    command: "bun run beep yeet verify --tier review-fix",
    ...admissionAttemptFields(attempt),
  });
  const scheduler = yield* QualityScheduler;
  return yield* scheduler
    .admit(request, noAdmissionOriginGate, use)
    .pipe(schedulerErrorToYeetError, provideQualityConcurrency);
});

/**
 * Run proof steps with fail-fast behavior between top-level proof steps.
 *
 * **Example** (Reference the proof-phase test helper)
 *
 * ```ts
 * import { runProofPhaseForTesting } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const helper = Effect.succeed(runProofPhaseForTesting)
 * console.log(Effect.isEffect(helper)) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runProofPhaseForTesting = runProofPhase;

/**
 * Run an effect while holding the cross-checkout full-proof coordinator.
 *
 * **Example** (Reference the coordinator-scope test helper)
 *
 * ```ts
 * import { runWithFullProofCoordinatorForTesting } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const helper = Effect.succeed(runWithFullProofCoordinatorForTesting)
 * console.log(Effect.isEffect(helper)) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runWithFullProofCoordinatorForTesting = runWithFullProofCoordinator;

const runPhase = Effect.fn("Yeet.runPhase")(function* (
  context: RepoRunContext,
  steps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>
): Effect.fn.Return<
  ReadonlyArray<RepoStepRunResult>,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  return yield* Effect.forEach(steps, (step) => runPhaseStep(context, step, recorder), { concurrency: 1 });
});

const runVerifyMode = Effect.fn("Yeet.runVerifyMode")(function* (
  context: RepoRunContext,
  fullSteps: ReadonlyArray<RepoPlanStep>,
  tier: YeetProofTier,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const verifyResults = yield* runProofPhase(context, fullSteps, recorder);
  if (A.some(verifyResults, (result) => result.exitCode !== 0)) {
    return yield* failWithIssueArtifacts(context, fullSteps, verifyResults, "yeet verification proof failed.");
  }
  yield* writeVerifiedState(context, tier, fullSteps);
  // Lease expiry and violations are warnings here; the knowledge doctor's own gate blocks.
  yield* warnKnowledgeLeases(context.repoRoot);
  return yield* emptyPlanResult(context);
});

const runRequiredPhase = Effect.fn("Yeet.runRequiredPhase")(function* (
  context: RepoRunContext,
  steps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  failureMessage: string
): Effect.fn.Return<
  void,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const results = yield* runPhase(context, steps, recorder);
  if (A.some(results, (result) => result.exitCode !== 0)) {
    return yield* failWithIssueArtifacts(context, steps, results, failureMessage);
  }
});

// The `--message` first line titles the pull request (and so its squash-merge
// commit); without one the branch's first non-merge commit subject does. The
// body request carries `--body-file` and the `yeet open` proof route; a stack
// layer opens on its parent's branch.
const ensureRequestedPullRequest = Effect.fn("Yeet.ensureRequestedPullRequest")(function* (
  context: RepoRunContext,
  steps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  message: O.Option<string> = O.none(),
  bodyRequest: YeetPrBodyRequest = YeetPrBodyRequest.make({}),
  stackLayer: O.Option<YeetStackLayerDecision> = O.none()
) {
  return yield* ensurePullRequest(
    context,
    recorder,
    A.findFirst(steps, (step) => step.id === "publish:02-pr-create"),
    A.findFirst(steps, (step) => step.id === "publish:03-pr-provenance-stamp"),
    {},
    message,
    bodyRequest,
    stackLayer
  );
});

// `--body-file`, read relative to the invoking directory. `runYeet` reads it
// once before anything runs so a bad path fails before the push.
const readPrBodySummary = Effect.fn("Yeet.readPrBodySummary")(function* (
  context: RepoRunContext,
  bodyFile: string
): Effect.fn.Return<O.Option<string>, YeetCommandError, FileSystem.FileSystem | Path.Path> {
  if (Str.isEmpty(Str.trim(bodyFile))) return O.none();
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.resolve(context.cwd, bodyFile);
  const text = yield* fs
    .readFileString(file)
    .pipe(Effect.mapError(YeetCommandError.new(`yeet could not read --body-file ${file}.`, { exitCode: 1 })));
  if (Str.isEmpty(Str.trim(text))) {
    return yield* YeetCommandError.make({ message: `yeet --body-file ${file} is empty.`, exitCode: 1 });
  }
  return O.some(text);
});

// The branch is already pushed when the body is built, so a body file that
// vanished since `runYeet` read it costs only the custom summary.
const prBodyRequestFor = Effect.fn("Yeet.prBodyRequestFor")(function* (
  context: RepoRunContext,
  options: YeetRunOptions
) {
  const summary = yield* readPrBodySummary(context, options.bodyFile).pipe(
    Effect.catchTag("YeetCommandError", (error) =>
      Console.error(`[yeet] warning: ${error.message} Using the generated summary.`).pipe(Effect.as(O.none<string>()))
    )
  );
  return YeetPrBodyRequest.make({
    summary,
    hostedProof: options.hostedProof,
    monitor: O.some(options.noMonitor ? "not-started" : "requested"),
  });
});

const reusablePublishMaySkipCommit = (options: YeetRunOptions): boolean =>
  options.pushOnly || options.hostedProof || (options.reuseVerified && options.amend && options.noEdit);

const reusablePublishStagingIsClean = Effect.fn("Yeet.reusablePublishStagingIsClean")(function* (
  context: RepoRunContext,
  options: YeetRunOptions,
  stagedPaths: ReadonlyArray<string>
): Effect.fn.Return<
  boolean,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> {
  if (A.isReadonlyArrayEmpty(stagedPaths)) return true;
  if (options.hostedProof) {
    return yield* failPublishScopeWithPacket(context, {
      message: "yeet open refuses staged changes: it pushes the committed HEAD and never creates a commit.",
      paths: stagedPaths,
      remediation: "Commit the staged files (git commit), or unstage them, then retry yeet open.",
      subCategory: "reuse-staged",
    });
  }
  if (!options.pushOnly) return false;
  return yield* failPublishScopeWithPacket(context, {
    message: options.reuseVerified
      ? "yeet publish --push-only --reuse-verified refuses staged changes. Commit or unstage these files before pushing an already-verified commit."
      : "yeet publish --push-only refuses staged changes. Commit or unstage these files before pushing a base-sync merge.",
    paths: stagedPaths,
    remediation: "Commit the staged files through a normal publish, or unstage them, then retry --push-only.",
    subCategory: "reuse-staged",
  });
});

const requireCleanReusablePublishWorktree = Effect.fn("Yeet.requireCleanReusablePublishWorktree")(function* (
  context: RepoRunContext,
  options: YeetRunOptions,
  changedPaths: ReadonlyArray<string>
): Effect.fn.Return<
  void,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> {
  if (A.isReadonlyArrayEmpty(changedPaths)) return;
  if (options.hostedProof) {
    return yield* failPublishScopeWithPacket(context, {
      message: "yeet open found uncommitted or untracked changes; only the committed HEAD would be pushed.",
      paths: changedPaths,
      remediation: "Commit, stash, or remove these changes so the pull request carries all of the work, then retry.",
      subCategory: "reuse-dirty",
    });
  }
  return yield* failPublishScopeWithPacket(context, {
    message: options.pushOnly
      ? options.reuseVerified
        ? "yeet publish --push-only --reuse-verified found uncommitted changes."
        : "yeet publish --push-only found uncommitted changes."
      : "yeet publish --reuse-verified found uncommitted changes but no staged amend intent.",
    paths: changedPaths,
    remediation:
      "Commit, stash, or remove the uncommitted changes so the worktree exactly matches the verified commit, then retry.",
    subCategory: "reuse-dirty",
  });
});

const shouldSkipCommitForReusablePublish = Effect.fn("Yeet.shouldSkipCommitForReusablePublish")(function* (
  context: RepoRunContext,
  options: YeetRunOptions
): Effect.fn.Return<
  boolean,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  if (!reusablePublishMaySkipCommit(options)) return false;

  const stagedPaths = yield* collectStagedPublishPaths(context.repoRoot);
  if (!(yield* reusablePublishStagingIsClean(context, options, stagedPaths))) return false;

  const unstagedPaths = yield* collectUnstagedTrackedPaths(context.repoRoot);
  const untrackedPaths = yield* collectUntrackedPaths(context.repoRoot);
  const changedPaths = sortedUniquePaths([...unstagedPaths, ...untrackedPaths]);
  yield* requireCleanReusablePublishWorktree(context, options, changedPaths);

  return true;
});

/**
 * Decide whether a reusable publish should skip the commit phase.
 *
 * @category testing
 * @since 0.0.0
 */
export const shouldSkipCommitForReusablePublishForTesting = shouldSkipCommitForReusablePublish;

// `--amend --no-edit` reuses the subject of the commit it rewrites, so a
// staged-fix retry legitimately carries no `--message`; every other publish that
// creates or rewrites a commit subject must supply one.
const validatePublishCommitMessage = Effect.fn("Yeet.validatePublishCommitMessage")(function* (
  context: RepoRunContext,
  message: O.Option<string>,
  options: YeetRunOptions
): Effect.fn.Return<
  void,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> {
  if (O.isSome(message)) {
    return yield* validateCommitMessage(context, message.value);
  }
  if (options.amend && options.noEdit) {
    return;
  }
  return yield* YeetCommandError.make({
    message: "yeet publish requires --message with a conventional commit message for reviewed staged changes.",
    exitCode: 1,
    handlerErrorKind: YeetHandlerErrorKind.Enum["publish-input"],
  });
});

/**
 * Decide whether a publish run may proceed without an explicit commit message.
 *
 * @category testing
 * @since 0.0.0
 */
export const validatePublishCommitMessageForTesting = validatePublishCommitMessage;

type PreparedPublishCommit = readonly [skipCommit: boolean, stash: O.Option<YeetStashState>];

const stageAndCommitPublishIntent = Effect.fn("Yeet.stageAndCommitPublishIntent")(function* (
  plan: RepoRunPlan,
  message: O.Option<string>,
  options: YeetRunOptions,
  commitSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  publishIntent: YeetPublishIntent
): Effect.fn.Return<
  PreparedPublishCommit,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  if (publishIntent.kind === "existing-commit") {
    yield* Console.log(
      `[yeet] skipped commit; clean local HEAD ${Str.takeLeft(12)(publishIntent.commitSha)} is ahead of the publish remote/base`
    );
    return [true, O.none()];
  }
  yield* validatePublishCommitMessage(plan.context, message, options);
  yield* stageReviewedPublishIntent(plan.context, publishIntent, options.stagedOnly);
  const stash = options.stagedOnly ? yield* stashUnstagedWorktree(plan.context) : O.none<YeetStashState>();
  if (O.isSome(stash)) yield* Ref.update(extras, (state) => ({ ...state, stash }));
  yield* Effect.gen(function* () {
    yield* enforcePortfolioIndexPublishIntent(plan.context, publishIntent);
    const commitResults = yield* runPhase(plan.context, commitSteps, recorder);
    if (A.some(commitResults, (result) => result.exitCode !== 0)) {
      return yield* failWithIssueArtifacts(plan.context, commitSteps, commitResults, "yeet commit phase failed.");
    }
    const committedHead = yield* readPublishedHead(plan.context);
    yield* Ref.update(extras, (state) => ({ ...state, committedHeadSha: O.some(committedHead) }));
  }).pipe(restorePublishStashOnFailure({ context: plan.context, stash }));
  return [false, stash];
});

const preparePublishCommit = Effect.fn("Yeet.preparePublishCommit")(function* (
  plan: RepoRunPlan,
  message: O.Option<string>,
  options: YeetRunOptions,
  commitSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean
): Effect.fn.Return<
  PreparedPublishCommit,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  if (skipCommit) {
    yield* Console.log(
      options.hostedProof
        ? "[yeet] open: pushing the committed HEAD without local gates; hosted CI is the proof"
        : options.reuseVerified
          ? "[yeet] skipped commit; exact reusable proof state matches the current clean commit"
          : "[yeet] skipped commit; clean base-sync merge will run cheap gates and head-install preflight"
    );
    return [true, O.none()];
  }
  const publishIntent = yield* collectPublishIntent(plan.context, options.stagedOnly);
  return yield* stageAndCommitPublishIntent(plan, message, options, commitSteps, recorder, extras, publishIntent);
});

// A verified-proof reuse also reuses the clean-HEAD install its verify run
// proved, while the receipt still matches the commit's lockfile, manifests and
// Bun build and has not expired; otherwise it says why and installs again.
const reuseVerifiedHeadInstall = Effect.fn("Yeet.reuseVerifiedHeadInstall")(function* (
  context: RepoRunContext,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  preflightSteps: ReadonlyArray<RepoPlanStep>
) {
  const decision = yield* verifiedHeadInstallReceiptRefusals(context).pipe(Effect.option);
  if (O.isNone(decision) || A.isReadonlyArrayNonEmpty(decision.value.refusals) || O.isNone(decision.value.receipt)) {
    const reasons = O.match(decision, {
      onNone: () => "the verified state could not be read",
      onSome: ({ refusals }) => renderHeadInstallReceiptRefusals(refusals),
    });
    yield* Console.log(`[yeet] running clean-HEAD install preflight: install receipt not reused (${reasons})`);
    return false;
  }
  const { inputs, installedAt, expiresAt } = decision.value.receipt.value;
  const summary = `install receipt from ${installedAt} matches commit ${Str.takeLeft(12)(inputs.commitSha)} (bun.lock ${Str.takeLeft(12)(inputs.lockfileDigest)}, manifests ${Str.takeLeft(12)(inputs.manifestsDigest)}, bun ${inputs.bunVersion}), valid until ${expiresAt}`;
  yield* Console.log(`[yeet] skipped clean-HEAD install preflight: ${summary}`);
  yield* recordSkippedSteps(recorder, preflightSteps, `skipped: ${summary}`);
  return true;
});

/**
 * Decide, log and record whether a verified-proof reuse skips its clean-HEAD
 * install preflight.
 *
 * **Example** (Reference the decision for a wiring test)
 *
 * ```ts
 * import { reuseVerifiedHeadInstallForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof reuseVerifiedHeadInstallForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const reuseVerifiedHeadInstallForTesting = reuseVerifiedHeadInstall;

const runStandardPublishPhases = Effect.fn("Yeet.runStandardPublishPhases")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  fullSteps: ReadonlyArray<RepoPlanStep>,
  publishSteps: ReadonlyArray<RepoPlanStep>,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean,
  attempt: YeetAttemptStarted
) {
  const preparedHead = yield* readPublishedHead(plan.context);
  yield* runWithFullProofCoordinator(
    plan.context,
    fullSteps,
    Effect.gen(function* () {
      const preflightSteps = A.filter(publishSteps, (step) => step.id === HEAD_INSTALL_PREFLIGHT_STEP_ID);
      const reusedInstall = options.reuseVerified
        ? yield* reuseVerifiedHeadInstall(plan.context, recorder, preflightSteps)
        : false;
      if (!reusedInstall) {
        yield* runRequiredPhase(
          plan.context,
          preflightSteps,
          recorder,
          "yeet clean-HEAD install preflight failed before proof and push."
        );
      }
      if (options.reuseVerified) {
        yield* Console.log("[yeet] skipped local full proof after exact reusable proof-state match");
      } else {
        const fullResults = yield* runProofPhase(plan.context, fullSteps, recorder);
        if (A.some(fullResults, (result) => result.exitCode !== 0)) {
          return yield* failWithIssueArtifacts(
            plan.context,
            fullSteps,
            fullResults,
            "yeet publish proof failed after creating the local commit. Fix the issue, then amend or reset the commit that has not yet been pushed before retrying."
          );
        }
        yield* writeVerifiedState(plan.context, "full", fullSteps);
      }
      yield* validatePostCommitProofDidNotChangeWorktree(plan.context);
    }),
    { priority: "publish" },
    O.some(attempt)
  );

  return yield* pushAndFinishPublish(
    plan,
    options,
    publishSteps,
    monitorSteps,
    recorder,
    extras,
    skipCommit,
    preparedHead
  );
});

/**
 * Run the prove-first publish tail with its real proof and head-drift guards.
 *
 * **Example** (Reference the prove-first route for a wiring test)
 * ```ts
 * import { runStandardPublishPhasesForTesting } from "@beep/repo-cli/test/Yeet"
 * console.assert(typeof runStandardPublishPhasesForTesting === "function")
 * ```
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export const runStandardPublishPhasesForTesting = runStandardPublishPhases;

/**
 * Injectable collaborators for the publish pull-request tail, so tests can
 * drive it against a fake job registry and a known pull request.
 *
 * **Example** (Default collaborators)
 *
 * ```ts
 * import type { PublishTailDependencies } from "@beep/repo-cli/test/Yeet"
 *
 * const dependencies: PublishTailDependencies = {}
 * console.log(Object.keys(dependencies).length) // 0
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export interface PublishTailDependencies {
  readonly ensurePullRequest?: typeof ensureRequestedPullRequest;
  readonly listJobs?: (
    context: RepoRunContext
  ) => Effect.Effect<
    ReadonlyArray<ProofJobRecord>,
    YeetCommandError,
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly monitorSupport?: ProofJobLauncherShape["support"];
  readonly runnerStatus?: ReadyMonitorRunnerProbe;
}

// The checkout's own job registry: the same records `yeet job list` prints.
const listCheckoutProofJobs = Effect.fn("Yeet.listCheckoutProofJobs")(function* (context: RepoRunContext) {
  const launcher = yield* ProofJobLauncher.make(context.repoRoot);
  return yield* launcher.list;
});

// The newest live monitor on the pull request with the readiness flags publish
// would submit, whose runner is not provably dead. A dead one is named and
// skipped, and a registry read failure falls back to submitting a fresh monitor.
const findRunningReadyMonitor = (
  context: RepoRunContext,
  prNumber: number,
  listJobs: NonNullable<PublishTailDependencies["listJobs"]>,
  runnerStatus: ReadyMonitorRunnerProbe
) =>
  findReusableReadyMonitor(
    listJobs(context),
    ReadyMonitorRequest.make({ branch: context.branch, prNumber: O.some(prNumber), argv: MONITOR_READY_SUBMIT_ARGV }),
    runnerStatus
  );

const renderReadyMonitorJob = (record: ProofJobRecord, reused: boolean): string =>
  `[yeet] readiness monitor job: ${record.jobId}${reused ? ` (already ${record.phase}; not re-submitted)` : ""}\n[yeet] wait with: bun run beep yeet job wait ${record.jobId}`;

// Whether the plan opens a pull request it creates ready for review: the
// create step carries `--draft` for the two draft open modes.
const planOpensReady = (steps: ReadonlyArray<RepoPlanStep>): boolean =>
  A.some(steps, (step) => step.id === "publish:02-pr-create" && !A.contains(step.args, "--draft"));

// A publish opens a pull request ready only on a head with a passing
// final-check receipt (decision 2026-11-13, open ready at content-final). Asked
// before the push, so a refusal leaves nothing on the remote. A branch whose
// pull request is already open is a fix push: it keeps that pull request's
// state and needs no receipt to push.
const requireOpenReadyProof = Effect.fn("Yeet.requireOpenReadyProof")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  headSha: string
): Effect.fn.Return<
  void,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  if (!options.pr || !planOpensReady(plan.steps)) return;
  const hooks = yield* YeetOpenReady;
  const existing = yield* hooks.findOpen === undefined
    ? findOpenPullRequest(plan.context).pipe(provideYeetGhLogin(plan.context.repoRoot))
    : hooks.findOpen(plan.context);
  if (O.isSome(existing)) return;
  yield* hooks.requireProof(plan.context, headSha);
});

/**
 * Run the receipt gate a publish takes before it pushes a branch whose pull
 * request it would open ready.
 *
 * **Example** (Reference the gate for a wiring test)
 *
 * ```ts
 * import { requireOpenReadyProofForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof requireOpenReadyProofForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const requireOpenReadyProofForTesting = requireOpenReadyProof;

// What follows the create of a pull request, by how it opened. Opened ready,
// the open is the ready transition: record the review round and request the
// reviewer, as a flip does. A `--draft` open plans no label step, so its owner
// is told how its monitor behaves. Returns whether it opened ready.
const settleOpenedPullRequest = Effect.fn("Yeet.settleOpenedPullRequest")(function* (
  plan: RepoRunPlan,
  prNumber: number,
  created: boolean,
  noMonitor: boolean
) {
  if (!created) return false;
  if (planOpensReady(plan.steps)) {
    const hooks = yield* YeetOpenReady;
    const openedHead = yield* readPublishedHead(plan.context);
    yield* hooks.afterOpen(plan.context, prNumber, openedHead);
    return true;
  }
  if (!A.some(plan.steps, (step) => step.id === PR_HEAVY_ADMISSION_LABEL_STEP_ID)) {
    yield* Console.log(
      `[yeet] draft #${prNumber} runs the cheap hosted tier only. ${noMonitor ? "" : "Its readiness monitor reports cheap-tier reds, then holds at heavy-not-admitted instead of ending green. "}When the content is final: \`bun run beep yeet final-check\`, then \`bun run beep yeet ready\` (flips it and applies ${HEAVY_ADMISSION_LABEL}).`
    );
  }
  return false;
});

// The pull-request tail every publish path shares (push-first-publish D4, D7):
// ensure the pull request, apply the heavy-admission label, then reuse
// the readiness monitor already polling that pull request, submit a detached
// one, or stay attached when `--monitor` asked to. A running monitor keeps
// polling across fix pushes, so a second publish must not submit a second job.
const finishPublishWithPullRequest = Effect.fn("Yeet.finishPublishWithPullRequest")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean,
  dependencies: PublishTailDependencies = {}
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  if (!options.pr) {
    return yield* runPublishMonitorAndResult(plan.context, monitorSteps, recorder, extras, skipCommit);
  }
  const message = yield* validateRequiredMessage(options);
  const bodyRequest = yield* prBodyRequestFor(plan.context, options);
  const stackLayer = yield* YeetPublishStackLayer;
  // One gh login for the pull request create (or reuse), its provenance stamp, its label and its stack link.
  const pullRequest = yield* Effect.gen(function* () {
    const ensured = yield* (dependencies.ensurePullRequest ?? ensureRequestedPullRequest)(
      plan.context,
      plan.steps,
      recorder,
      message,
      bodyRequest,
      stackLayer
    );
    // The worker label goes first, so the ready-for-heavy run is the newest Heavy Admit run and no later
    // label run queues behind its matrix only to re-report it.
    yield* applyPublishLabels(
      plan.context,
      recorder,
      A.findFirst(plan.steps, (step) => step.id === PR_HEAVY_ADMISSION_LABEL_STEP_ID),
      ensured,
      options.hostedProof
    );
    // A layer not yet in a stack (just created, or a link that failed after its create) is linked now.
    yield* O.match(
      O.filter(stackLayer, (layer) => O.isNone(layer.stackNumber)),
      {
        onNone: () => Effect.void,
        onSome: (layer) => Effect.asVoid(linkYeetStackLayer(layer.parentNumber, ensured.number)),
      }
    );
    return ensured;
  }).pipe(provideYeetGhLogin(plan.context.repoRoot));
  const openedReady = yield* settleOpenedPullRequest(plan, pullRequest.number, pullRequest.created, options.noMonitor);
  const opened = `[yeet] pull request: ${O.getOrElse(pullRequest.url, () => `#${pullRequest.number}`)}${pullRequest.created ? (openedReady ? " (ready for review)" : " (draft)") : ""}`;
  if (options.noMonitor) {
    yield* Console.log(
      `${opened}\n[yeet] no readiness monitor started (--no-monitor); start one with: bun run beep yeet monitor --until-ready --detach`
    );
    return yield* publishResult(plan.context, !skipCommit);
  }
  const submitSteps = A.filter(monitorSteps, (step) => step.id === MONITOR_READY_SUBMIT_STEP_ID);
  if (A.isReadonlyArrayEmpty(submitSteps)) {
    return yield* runPublishMonitorAndResult(plan.context, monitorSteps, recorder, extras, skipCommit);
  }
  // Read-then-submit runs under the checkout's submit lock: two publishes
  // racing here would otherwise both read a registry with no monitor and both
  // submit one.
  const launcher = yield* ProofJobLauncher.make(plan.context.repoRoot);
  const { job, running, attached } = yield* launcher.withReadyMonitorSubmitLock(
    Effect.gen(function* () {
      const running = yield* findRunningReadyMonitor(
        plan.context,
        pullRequest.number,
        dependencies.listJobs ?? listCheckoutProofJobs,
        dependencies.runnerStatus ?? readyMonitorRunnerStatus
      );
      const attached = O.isNone(running) && (yield* dependencies.monitorSupport ?? launcher.support) !== "active";
      const job = O.isSome(running)
        ? yield* Effect.as(recordReusedReadyMonitor(recorder, submitSteps, running.value), running)
        : attached
          ? O.none<ProofJobRecord>()
          : yield* submitDetachedReadyMonitor(plan.context, submitSteps, recorder);
      return { job, running, attached };
    })
  );
  yield* Console.log(opened);
  if (attached) {
    yield* Console.log(
      "[yeet] background monitoring is unavailable; publication succeeded, continuing with the attached readiness monitor. Keep this process running until merge-ready or an actionable wave."
    );
    const attachedSteps = A.map(submitSteps, (step) =>
      RepoPlanStep.make({
        ...step,
        label: "monitor:until-ready:attached",
        args: A.filter(step.args, (arg) => arg !== "--detach"),
        verification: "attached-until-ready-monitor",
      })
    );
    yield* runRequiredPhase(
      plan.context,
      attachedSteps,
      recorder,
      "The branch is published; its attached monitor needs attention. Continue with `bun run beep yeet monitor --until-ready`."
    );
    return yield* publishResult(plan.context, !skipCommit);
  }
  yield* O.match(job, {
    onNone: () =>
      Console.error(
        "[yeet] warning: the readiness monitor was submitted but its job id could not be read; run `bun run beep yeet job list`"
      ),
    onSome: (record) => Console.log(renderReadyMonitorJob(record, O.isSome(running))),
  });
  return yield* publishResult(plan.context, !skipCommit);
});

const remoteBranchOf = (context: RepoRunContext, step: RepoPlanStep): string =>
  pipe(
    A.last(step.args),
    O.filter(Str.startsWith("HEAD:refs/heads/")),
    O.match({ onNone: () => `refs/heads/${context.branch}`, onSome: Str.slice(Str.length("HEAD:")) })
  );

const pushDestinations = Effect.fn("Yeet.pushDestinations")(function* (repoRoot: string) {
  const git = yield* Git;
  const pushUrls = yield* git.configGetAll(repoRoot, "remote.origin.pushurl");
  return A.isReadonlyArrayNonEmpty(pushUrls) ? pushUrls : yield* git.configGetAll(repoRoot, "remote.origin.url");
});

// decision: worker-open-skips-hook-on-pushed-head
const skippingProvedHook = Effect.fn("Yeet.skippingProvedHook")(function* (
  context: RepoRunContext,
  steps: ReadonlyArray<RepoPlanStep>,
  head: GitObjectId
) {
  const push = A.findFirst(steps, (step) => step.id === GIT_PUSH_STEP_ID);
  if (O.isNone(push)) return steps;
  const git = yield* Git;
  const branch = remoteBranchOf(context, push.value);
  const alreadyPushed = yield* pushDestinations(context.repoRoot).pipe(
    Effect.filterOrFail((urls) => A.length(urls) === 1),
    Effect.andThen(git.remoteUrl(context.repoRoot, { push: true })),
    Effect.flatMap(Effect.fromOption),
    Effect.flatMap((url) => git.lsRemote(context.repoRoot, url, { patterns: [branch] })),
    Effect.map(A.some((entry) => entry.ref === branch && entry.sha === head)),
    Effect.orElseSucceed(() => false)
  );
  if (!alreadyPushed) return steps;
  yield* Console.log(
    `[yeet] ${branch} already holds ${Str.takeLeft(12)(head)} on the remote; not running the pre-push hook again`
  );
  return A.map(steps, (step) =>
    step.id === GIT_PUSH_STEP_ID
      ? RepoPlanStep.make({ ...step, args: ["push", "--no-verify", ...A.drop(step.args, 1)] })
      : step
  );
});

// The end every publish route shares once its local gates have passed: the
// receipt a ready open needs, the push, then the pull-request tail.
const pushAndFinishPublish = Effect.fn("Yeet.pushAndFinishPublish")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  publishSteps: ReadonlyArray<RepoPlanStep>,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean,
  preparedHead: GitObjectId
) {
  yield* requireOpenReadyProof(plan, options, preparedHead);
  const pushSteps = options.trustPushedHead
    ? yield* skippingProvedHook(plan.context, publishSteps, preparedHead)
    : publishSteps;
  yield* runPublishPushPhase(plan.context, pushSteps, recorder, extras, preparedHead);
  return yield* finishPublishWithPullRequest(plan, options, monitorSteps, recorder, extras, skipCommit);
});

/**
 * Run the publish pull-request tail — pull request, heavy-admission label, and
 * the readiness monitor reuse-or-submit — in isolation.
 *
 * **Example** (Reference the tail for a wiring test)
 *
 * ```ts
 * import { finishPublishWithPullRequestForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof finishPublishWithPullRequestForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const finishPublishWithPullRequestForTesting = finishPublishWithPullRequest;

// A planned step that a reuse decision did not run is still recorded, as
// skipped, so the verdict and the attempt journal show why it did not run.
const recordSkippedSteps = (
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  steps: ReadonlyArray<RepoPlanStep>,
  output: string
) =>
  Ref.update(
    recorder,
    A.appendAll(
      A.map(steps, (step) =>
        YeetExecutedStep.make({
          result: RepoStepRunResult.make({
            stepId: step.id,
            commandText: `${step.command} ${A.join(step.args, " ")}`,
            exitCode: 0,
            output,
          }),
          status: "skipped",
          step,
        })
      )
    )
  );

// The submit step is planned but not run: record it as skipped so the verdict
// and the attempt journal show which job the publish handed back.
const recordReusedReadyMonitor = (
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  submitSteps: ReadonlyArray<RepoPlanStep>,
  record: ProofJobRecord
) =>
  recordSkippedSteps(
    recorder,
    submitSteps,
    `skipped: readiness monitor job ${record.jobId} is already ${record.phase} for this pull request`
  );

const PUSH_PHASE_EXCLUDED_STEP_IDS: ReadonlyArray<string> = [
  "publish:02-pr-create",
  PR_HEAVY_ADMISSION_LABEL_STEP_ID,
  "publish:03-pr-provenance-stamp",
  HEAD_INSTALL_PREFLIGHT_STEP_ID,
];

// The detached submit prints the job record as one JSON line; `bun run` and
// the child CLI may print other lines around it, so the last line that decodes
// as a job record wins.
const submittedProofJob = (result: RepoStepRunResult): O.Option<ProofJobRecord> =>
  pipe(
    O.fromUndefinedOr(result.output),
    O.map(Str.split("\n")),
    O.flatMap(A.findLast((line: string) => decodeProofJobRecordLine(line)))
  );

const submitDetachedReadyMonitor = Effect.fn("Yeet.submitDetachedReadyMonitor")(function* (
  context: RepoRunContext,
  submitSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>
): Effect.fn.Return<
  O.Option<ProofJobRecord>,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const results = yield* runPhase(context, submitSteps, recorder);
  if (A.some(results, (result) => result.exitCode !== 0)) {
    return yield* failWithIssueArtifacts(
      context,
      submitSteps,
      results,
      "yeet publish pushed the branch but could not submit the detached readiness monitor. Run `bun run beep yeet monitor --until-ready --detach`."
    );
  }
  return pipe(A.head(results), O.flatMap(submittedProofJob));
});

// `yeet open` (hostedProof): no cheap gate and no head-install preflight. The
// committed HEAD is pushed, then the shared tail opens or reuses the pull
// request, labels it, stamps its provenance footer and submits the readiness
// monitor. No scheduler admission is taken, so a saturated host cannot hold
// it. Opening ready still needs the head's final-check receipt, where each
// gate constrained compute could not run is a recorded `--skip`.
const runHostedProofPublishPhases = Effect.fn("Yeet.runHostedProofPublishPhases")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  publishSteps: ReadonlyArray<RepoPlanStep>,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const preparedHead = yield* readPublishedHead(plan.context);
  return yield* pushAndFinishPublish(
    plan,
    options,
    publishSteps,
    monitorSteps,
    recorder,
    extras,
    skipCommit,
    preparedHead
  );
});

/**
 * Run the `yeet open` tail — push, pull request, label, provenance stamp and
 * the readiness-monitor submit — in isolation.
 *
 * **Example** (Reference the tail for a wiring test)
 *
 * ```ts
 * import { runHostedProofPublishPhasesForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof runHostedProofPublishPhasesForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runHostedProofPublishPhasesForTesting = runHostedProofPublishPhases;

// Push-first publish (push-first-publish D1-D8): the cheap-gates tier and the
// head-install preflight are the whole local gate. Cheap gates hold a weighted
// lease because the schema-catalog scan peaks near 12.6 GiB. Hosted CI and
// review are the proof; publish ends once the
// readiness monitor is submitted.
const runPushFirstPublishPhases = Effect.fn("Yeet.runPushFirstPublishPhases")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  gateSteps: ReadonlyArray<RepoPlanStep>,
  publishSteps: ReadonlyArray<RepoPlanStep>,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean,
  attempt: O.Option<YeetAttemptStarted> = O.none()
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | MemoryStats
  | QualityScheduler
  | Digest.Digest
  | Git
> {
  const preparedHead = yield* readPublishedHead(plan.context);
  const gateResults = yield* runWithFullProofCoordinator(
    plan.context,
    gateSteps,
    runProofPhase(plan.context, gateSteps, recorder),
    { priority: "publish" },
    attempt
  );
  if (A.some(gateResults, (result) => result.exitCode !== 0)) {
    return yield* failWithIssueArtifacts(
      plan.context,
      gateSteps,
      gateResults,
      "yeet publish cheap-gates failed after creating the local commit; nothing was pushed. Fix the gate, then amend or reset the unpushed commit before retrying."
    );
  }
  yield* validatePostCommitProofDidNotChangeWorktree(plan.context);
  yield* runRequiredPhase(
    plan.context,
    A.filter(publishSteps, (step) => step.id === HEAD_INSTALL_PREFLIGHT_STEP_ID),
    recorder,
    "yeet clean-HEAD install preflight failed before push."
  );
  return yield* pushAndFinishPublish(
    plan,
    options,
    publishSteps,
    monitorSteps,
    recorder,
    extras,
    skipCommit,
    preparedHead
  );
});

/**
 * Run the push-first publish tail — cheap-gates, preflight, push, pull request,
 * and the readiness-monitor submit — in isolation.
 *
 * **Example** (Reference the tail for a wiring test)
 *
 * ```ts
 * import { runPushFirstPublishPhasesForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof runPushFirstPublishPhasesForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runPushFirstPublishPhasesForTesting = runPushFirstPublishPhases;

/**
 * Refuse an unverified push unless HEAD is exactly a base merge onto the published tip.
 *
 * **Details**
 * Refreshes the published branch, requires two ordered parents and compares the
 * tree with Git's merge result. A merge carrying extra edits fails closed.
 * Conflicted merges whose resolutions cannot be reproduced require verified reuse.
 * A stack layer's merge of its parent's branch (`origin/<parent branch>`)
 * counts as a base merge too.
 *
 * **Example** (Reference the merge guard)
 *
 * ```ts
 * import { assertMergeOnlyPublish } from "@beep/repo-cli/test/Yeet"
 * console.log(assertMergeOnlyPublish.name)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const assertMergeOnlyPublish = Effect.fn("Yeet.assertMergeOnlyPublish")(function* (
  context: RepoRunContext,
  stackLayer: O.Option<YeetStackLayerDecision> = O.none()
): Effect.fn.Return<void, YeetCommandError, ChildProcessSpawner.ChildProcessSpawner | Git> {
  const refuse = () =>
    Effect.fail(
      YeetCommandError.make({
        message:
          "yeet publish --push-only requires --reuse-verified unless HEAD is a reproducible merge of the base into the published branch.",
      })
    );
  const git = yield* Git;
  // Exactly two parents: `HEAD^1` and `HEAD^2` resolve and `HEAD^3` does not. A missing parent is the
  // refusal, as a parent count other than two was (W7a Y18, SPEC D-18).
  const parent = (ref: string) => resolveYeetRev(context.repoRoot, ref).pipe(Effect.option);
  const first = yield* parent("HEAD^1");
  const second = yield* parent("HEAD^2");
  const third = yield* git
    .refExists(context.repoRoot, "HEAD^3")
    .pipe(Effect.mapError(yeetGitKitError(GitCommand.refExists("HEAD^3"))));
  if (O.isNone(first) || O.isNone(second) || third) return yield* refuse();
  // FETCH_HEAD avoids trusting a stale tracking ref or updating any other checkout.
  const ref = `refs/heads/${context.branch}`;
  const fetching = yield* patientGit;
  yield* fetching
    .fetch(context.repoRoot, { remote: "origin", ref, noTags: true })
    .pipe(
      Effect.mapError(
        yeetGitKitError(GitCommand.fetch("origin", ref, undefined, false, false, false, { noTags: true }))
      )
    );
  const published = yield* resolveYeetRev(context.repoRoot, "FETCH_HEAD");
  const baseAncestor = yield* resolveYeetMergeBase(context.repoRoot, second.value, context.base);
  // A stack layer may instead have merged its parent's branch.
  const parentMerge =
    baseAncestor !== second.value &&
    O.isSome(stackLayer) &&
    (yield* git
      .isAncestor(context.repoRoot, second.value, `origin/${stackLayer.value.parentHeadRef}`)
      .pipe(Effect.orElseSucceed(() => false)));
  if (first.value !== published || (baseAncestor !== second.value && !parentMerge)) return yield* refuse();
  const merged = yield* git.mergeTree(context.repoRoot, first.value, second.value).pipe(Effect.option);
  const tree = yield* resolveYeetRev(context.repoRoot, "HEAD^{tree}");
  const clean = O.flatMap(merged, (result) => (result._tag === "clean" ? O.some(result.tree) : O.none()));
  if (O.isNone(clean) || clean.value !== tree) return yield* refuse();
});

// The route a publish takes once its commit exists: `yeet open` pushes with no
// gate, `--prove-first` and verified push-only reuse prove before the push, and
// every other publish is push-first (cheap-gates, then the push).
const publishPostCommitPhases = (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  fullSteps: ReadonlyArray<RepoPlanStep>,
  publishSteps: ReadonlyArray<RepoPlanStep>,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean,
  committedAttempt: YeetAttemptStarted
): Effect.Effect<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | MemoryStats
  | QualityScheduler
  | Digest.Digest
  | Git
> =>
  Match.value(options).pipe(
    Match.when({ hostedProof: true }, () =>
      runHostedProofPublishPhases(plan, options, publishSteps, monitorSteps, recorder, extras, skipCommit)
    ),
    Match.when(
      ({ proveFirst, pushOnly, reuseVerified }) => proveFirst || (pushOnly && reuseVerified),
      () =>
        runStandardPublishPhases(
          plan,
          options,
          fullSteps,
          publishSteps,
          monitorSteps,
          recorder,
          extras,
          skipCommit,
          committedAttempt
        )
    ),
    Match.orElse(() =>
      runPushFirstPublishPhases(
        plan,
        options,
        fullSteps,
        publishSteps,
        monitorSteps,
        recorder,
        extras,
        skipCommit,
        O.some(committedAttempt)
      )
    )
  );

const runPublishMode = Effect.fn("Yeet.runPublishMode")(function* (
  plan: RepoRunPlan,
  message: O.Option<string>,
  options: YeetRunOptions,
  commitSteps: ReadonlyArray<RepoPlanStep>,
  fullSteps: ReadonlyArray<RepoPlanStep>,
  publishSteps: ReadonlyArray<RepoPlanStep>,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  attempt: YeetAttemptStarted
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | MemoryStats
  | QualityScheduler
  | Digest.Digest
  | Git
> {
  const reusableSkipCommit = yield* shouldSkipCommitForReusablePublish(plan.context, options);
  if (options.reuseVerified) yield* assertReusableVerifiedState(plan.context);

  // Resolved before any commit or push, so a refused --stack-on changes nothing.
  const stackLayer = yield* resolveYeetPublishStackLayer(plan.context, options);
  const freshness = yield* enforceBaseFreshness(plan.context, options, stackLayer);
  if (options.pushOnly && !options.reuseVerified) yield* assertMergeOnlyPublish(plan.context, stackLayer);
  yield* Ref.update(extras, (state) => ({ ...state, baseFreshness: O.some(freshness) }));
  const [skipCommit, stash] = yield* preparePublishCommit(
    plan,
    message,
    options,
    commitSteps,
    recorder,
    extras,
    reusableSkipCommit
  );
  const committedExtras = yield* Ref.get(extras);
  const committedAttempt = attemptAtCommittedHead(attempt, committedExtras);

  if (!options.pr) {
    yield* Console.error(
      "[yeet] warning: --no-pr: no pull request will be opened. check.yml runs only on pull_request events, so no hosted checks will run until this branch has a pull request."
    );
  }
  const runPostCommitPhases = publishPostCommitPhases(
    plan,
    options,
    fullSteps,
    publishSteps,
    monitorSteps,
    recorder,
    extras,
    skipCommit,
    committedAttempt
  ).pipe(Effect.provideService(YeetPublishStackLayer, stackLayer));

  return yield* pipe(
    stash,
    O.match({
      onNone: () => runPostCommitPhases,
      onSome: (state) => runPostCommitPhases.pipe(Effect.ensuring(restoreStashedWorktree(plan.context, state))),
    })
  );
});

const runMonitorMode = Effect.fn("Yeet.runMonitorMode")(function* (
  context: RepoRunContext,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  yield* runMonitorPhase(context, monitorSteps, recorder, "yeet monitor failed.").pipe(
    Effect.catch((error) => failWithRerunGuidance(context, error))
  );
  const snapshot = yield* printOperatorStatusSummary(context, true);
  yield* Ref.update(extras, (state) => ({ ...state, mergeReady: snapshot.mergeReady }));
  yield* assertNoUnresolvedReviewThreads(snapshot);
  return yield* emptyPlanResult(context);
});

const printOperatorStatusSummary = Effect.fn("Yeet.printOperatorStatusSummary")(function* (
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
  const snapshot = yield* collectYeetStatus(context, remote);
  yield* writeYeetStatusSnapshot(snapshot);
  yield* Console.log(renderYeetStatusSummary(snapshot));
  return snapshot;
});

const rerunGuidanceSuffix = (snapshot: YeetStatusSnapshot): string =>
  snapshot.remote.rerunFailedCommand === undefined
    ? Str.empty
    : `\nSame-SHA rerun decision: ${snapshot.remote.rerunFailedDecision ?? "rerun failed jobs"}.\nRun: ${snapshot.remote.rerunFailedCommand}`;

const failWithRerunGuidance = Effect.fn("Yeet.failWithRerunGuidance")(function* (
  context: RepoRunContext,
  error: YeetCommandError
): Effect.fn.Return<
  never,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const snapshot = yield* printOperatorStatusSummary(context, true);
  return yield* YeetCommandError.make({
    message: `${error.message}${rerunGuidanceSuffix(snapshot)}`,
    ...O.getSomesStruct({
      command: O.fromUndefinedOr(error.command),
      exitCode: O.fromUndefinedOr(error.exitCode),
    }),
  });
});

const threadDescriptors = (threads: O.Option<ReadonlyArray<YeetStatusReviewThread>>): ReadonlyArray<string> =>
  O.getOrElse(
    O.map(
      threads,
      A.map(
        (thread) =>
          `${thread.threadId}${O.match(thread.path, { onNone: () => Str.empty, onSome: (path) => ` (${path})` })}`
      )
    ),
    A.empty<string>
  );

// The gate is the COUNTS, not the id list: a snapshot can report a thread
// count it has no triage rows for (a legacy artifact, a listing that decoded
// but carried no context), and reading the list alone would wave that pull
// request through. Follow-ups count with unresolved threads because both owe
// a reply; acknowledgements are excluded because nothing is owed on them.
const assertNoUnresolvedReviewThreads = Effect.fn("Yeet.assertNoUnresolvedReviewThreads")(function* (
  snapshot: YeetStatusSnapshot
): Effect.fn.Return<void, YeetCommandError> {
  const remote = snapshot.remote;
  const outstanding = (remote.unresolvedReviewThreadCount ?? 0) + (remote.followUpThreadCount ?? 0);
  if (outstanding === 0) {
    return;
  }
  const named = [
    ...(remote.unresolvedReviewThreads ?? threadDescriptors(remote.unresolvedThreads)),
    ...threadDescriptors(remote.followUpThreads),
  ];
  const detail = A.isReadonlyArrayNonEmpty(named) ? `: ${A.join(named, ", ")}` : Str.empty;
  return yield* YeetCommandError.make({
    message: `Yeet merge readiness requires zero outstanding review threads; found ${outstanding} (${remote.unresolvedReviewThreadCount ?? 0} unresolved, ${remote.followUpThreadCount ?? 0} reviewer follow-up)${detail}`,
    command: "bun run beep yeet reply",
    exitCode: 1,
    handlerErrorKind: YeetHandlerErrorKind.Enum["review-threads"],
  });
});

const MonitorCheckReconciliation = S.TaggedUnion({
  retry: { results: S.Array(RepoStepRunResult) },
  "optional-only": {},
  "required-red": {},
  timeout: { names: S.String },
  unreadable: {},
}).pipe(
  $I.annoteSchema("MonitorCheckReconciliation", {
    description: "Required-census decision after a nonzero check watch attempt.",
  })
);
type MonitorCheckReconciliation = typeof MonitorCheckReconciliation.Type;

const retryPendingMonitorChecks = Effect.fn("Yeet.retryPendingMonitorChecks")(function* (
  names: string,
  deadline: number,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  attempt: Effect.Effect<
    ReadonlyArray<RepoStepRunResult>,
    YeetCommandError,
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Git
  >
): Effect.fn.Return<
  MonitorCheckReconciliation,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const remaining = deadline - (yield* Clock.currentTimeMillis);
  if (remaining <= 0) return MonitorCheckReconciliation.cases.timeout.make({ names });
  yield* Console.log(`[yeet] required checks pending: ${names}; retrying check watch`);
  const lastAttempt = yield* Ref.get(recorder);
  const retried = yield* Effect.sleep(Math.min(10_000, remaining)).pipe(
    Effect.andThen(attempt),
    Effect.timeoutOption(remaining)
  );
  if (O.isNone(retried)) {
    yield* Ref.set(recorder, lastAttempt);
    return MonitorCheckReconciliation.cases.timeout.make({ names });
  }
  return MonitorCheckReconciliation.cases.retry.make({ results: retried.value });
});

const reconcileMonitorCheckCensus = Effect.fn("Yeet.reconcileMonitorCheckCensus")(function* (
  context: RepoRunContext,
  results: ReadonlyArray<RepoStepRunResult>,
  deadline: number,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  attempt: Effect.Effect<
    ReadonlyArray<RepoStepRunResult>,
    YeetCommandError,
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Git
  >
): Effect.fn.Return<
  MonitorCheckReconciliation,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  if (isAwaitingYeetCheckRegistration(results)) return MonitorCheckReconciliation.cases.unreadable.make({});
  const required = yield* collectRemoteChecks(context, true);
  if (O.isNone(required)) return MonitorCheckReconciliation.cases.unreadable.make({});
  const outcome = flow(YeetCheckSignal.make, classifyYeetCheckOutcome);
  if (A.some(required.value, (check) => outcome(check) === "fail")) {
    return MonitorCheckReconciliation.cases["required-red"].make({});
  }
  const pending = A.filter(required.value, (check) => outcome(check) === "pending");
  if (A.isReadonlyArrayNonEmpty(pending)) {
    const names = A.join(
      A.map(pending, (check) => check.name),
      ", "
    );
    return yield* retryPendingMonitorChecks(names, deadline, recorder, attempt);
  }
  const all = yield* collectRemoteChecks(context, false);
  if (O.isNone(all)) return MonitorCheckReconciliation.cases.unreadable.make({});
  const optionalRed = A.filter(
    all.value,
    (check) => outcome(check) === "fail" && !A.some(required.value, (row) => row.name === check.name)
  );
  if (A.isReadonlyArrayEmpty(optionalRed)) return MonitorCheckReconciliation.cases.unreadable.make({});
  yield* Console.log(
    `[yeet] optional check(s) red: ${A.join(
      A.map(optionalRed, (check) => check.name),
      ", "
    )}; required census green`
  );
  return MonitorCheckReconciliation.cases["optional-only"].make({});
});

const acceptOptionalMonitorReds = Effect.fn("Yeet.acceptOptionalMonitorReds")(function* (
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  checkSteps: ReadonlyArray<RepoPlanStep>
) {
  yield* Ref.update(recorder, (entries) =>
    A.map(entries, (entry) =>
      A.some(checkSteps, (step) => step.id === entry.step.id)
        ? YeetExecutedStep.make({ ...entry, result: RepoStepRunResult.make({ ...entry.result, exitCode: 0 }) })
        : entry
    )
  );
  return O.none<string>();
});

// A pushed head whose checks have not registered yet is not a head with
// nothing to watch. The watch re-attempts on a bounded backoff, and only an
// exhausted backoff lets the empty answer stand — as a failure naming that
// condition, never as a pass.
const runMonitorCheckWatch = Effect.fn("Yeet.runMonitorCheckWatch")(function* (
  context: RepoRunContext,
  checkSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  failureMessage: string,
  delays: ReadonlyArray<Duration.Duration> = YEET_CHECK_REGISTRATION_BACKOFF,
  settleTimeoutMs: number = YEET_SETTLE_TIMEOUT_DEFAULT_MILLIS
): Effect.fn.Return<
  void,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  // `runPhase` appends to the recorder, and the recorder is what the verdict,
  // the PR body, and `yeet status` all read. A retried attempt must therefore
  // REPLACE the previous attempt's record rather than add to it: otherwise one
  // step id carries both a failed entry (no checks registered yet) and a passed
  // one, and every downstream surface reports the same lane as both — the
  // misattributed-hint class this packet already has receipts for. Rewinding to
  // the pre-attempt snapshot before each try makes the last attempt the only
  // one that survives.
  const beforeAttempts = yield* Ref.get(recorder);
  const attempt = Ref.set(recorder, beforeAttempts).pipe(
    Effect.andThen(runPhase(context, checkSteps, recorder)),
    awaitYeetCheckRegistration(delays)
  );
  let results = yield* attempt;
  const deadline = (yield* Clock.currentTimeMillis) + settleTimeoutMs;
  while (!A.every(results, (result) => result.exitCode === 0)) {
    const reconciled = yield* reconcileMonitorCheckCensus(context, results, deadline, recorder, attempt);
    if (MonitorCheckReconciliation.guards.retry(reconciled)) {
      results = reconciled.results;
      continue;
    }
    const failure = yield* Match.value(reconciled).pipe(
      Match.tag("optional-only", () => acceptOptionalMonitorReds(recorder, checkSteps)),
      Match.tag("required-red", () => Effect.succeedSome(failureMessage)),
      Match.tag("timeout", ({ names }) => Effect.succeedSome(`${failureMessage} settle-timeout; pending: ${names}`)),
      Match.tag("unreadable", () => Effect.succeedSome(failureMessage)),
      Match.exhaustive
    );
    if (O.isNone(failure)) return;
    failureMessage = failure.value;
    break;
  }
  if (A.every(results, (result) => result.exitCode === 0)) return;
  return yield* failWithIssueArtifacts(
    context,
    checkSteps,
    results,
    isAwaitingYeetCheckRegistration(results)
      ? `${failureMessage} ${renderYeetCheckRegistrationExhausted(delays)}`
      : failureMessage
  );
});

/**
 * Run the monitor check watch in isolation, with injectable registration and settle bounds.
 *
 * **Example** (Prepare a bounded monitor test)
 *
 * ```ts
 * import { runMonitorCheckWatchForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * const runWatch = runMonitorCheckWatchForTesting
 * console.log(typeof runWatch) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runMonitorCheckWatchForTesting = runMonitorCheckWatch;

const runMonitorPhase = Effect.fn("Yeet.runMonitorPhase")(function* (
  context: RepoRunContext,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  failureMessage: string
): Effect.fn.Return<
  void,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  // The planner emits monitor steps only under `--monitor`, so every other
  // publish arrives here with an empty list. Falling through decoded the absent
  // PR context and failed the whole run with "Failed to decode pull request
  // number for yeet monitor" *after* a full success; an empty monitor phase is
  // a no-op by contract.
  if (A.isReadonlyArrayEmpty(monitorSteps)) {
    return;
  }
  const contextSteps = A.filter(monitorSteps, (step) => step.id === MONITOR_CONTEXT_STEP_ID);
  const checkSteps = A.filter(monitorSteps, (step) => step.id === "monitor:02-pr-checks-watch");
  const contextResults = yield* runPhase(context, contextSteps, recorder);
  if (A.some(contextResults, (result) => result.exitCode !== 0)) {
    return yield* failWithIssueArtifacts(context, contextSteps, contextResults, failureMessage);
  }
  const contextOutput = pipe(
    contextResults,
    A.head,
    O.flatMap((result) => O.fromUndefinedOr(result.output)),
    O.getOrElse(() => Str.empty)
  );
  const pullRequestNumber = yield* decodeGhPrViewJson(contextOutput).pipe(
    Effect.mapBoth({
      onFailure: YeetCommandError.new("Failed to decode pull request number for yeet monitor."),
      onSuccess: (pullRequest) => pullRequest.number,
    })
  );
  yield* recordMonitoredPrSessionAsGhLogin(context, pullRequestNumber);
  yield* Effect.raceFirst(
    runMonitorCheckWatch(context, checkSteps, recorder, failureMessage),
    runYeetPullRequestCommentMonitor(context, pullRequestNumber)
  );
});

const runPublishMonitorAndResult = Effect.fn("Yeet.runPublishMonitorAndResult")(function* (
  context: RepoRunContext,
  monitorSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  skipCommit: boolean
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  yield* runMonitorPhase(context, monitorSteps, recorder, "yeet publish monitor phase failed.").pipe(
    Effect.catch((error) => failWithRerunGuidance(context, error))
  );
  if (!A.isReadonlyArrayEmpty(monitorSteps)) {
    const snapshot = yield* printOperatorStatusSummary(context, true);
    yield* Ref.update(extras, (state) => ({ ...state, mergeReady: snapshot.mergeReady }));
    yield* assertNoUnresolvedReviewThreads(snapshot);
  }
  return yield* publishResult(context, !skipCommit);
});

/**
 * Run the monitor phase in isolation.
 *
 * @category testing
 * @since 0.0.0
 */
export const runMonitorPhaseForTesting = runMonitorPhase;

/**
 * Run the publish tail — monitor phase, operator summary, and run result.
 *
 * @category testing
 * @since 0.0.0
 */
export const runPublishMonitorAndResultForTesting = runPublishMonitorAndResult;

const runStatusMode = Effect.fn("Yeet.runStatusMode")(function* (
  context: RepoRunContext,
  options: YeetRunOptions
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const snapshot = yield* collectYeetStatus(context, options.remote);
  yield* writeYeetStatusSnapshot(snapshot);
  // A read-first status is the operator's first look at the pull request since
  // the last session ended, so it replays what was said in between — but never
  // under `--json`, where a comment printed to stdout would corrupt the
  // document the caller is parsing.
  if (!options.json && snapshot.remote.number !== undefined) {
    yield* replayYeetMonitorCommentsAsGhLogin(context, snapshot.remote.number);
  }
  if (options.json) {
    yield* printCommandJson(snapshot).pipe(Effect.mapError(YeetCommandError.new("Failed to print yeet status JSON.")));
  } else {
    yield* Console.log(renderYeetStatusSummary(snapshot));
  }
  return yield* emptyPlanResult(context);
});

/**
 * Run `yeet status` end to end, for tests that need the whole mode.
 *
 * **Details**
 *
 * The seam the comment-replay guard is proved through: replay is a side effect
 * of the mode, not of `collectYeetStatus`, so nothing below this function can
 * show whether `--json` suppressed it.
 *
 * **Example** (Name the status mode runner)
 *
 * ```ts
 * import { runStatusModeForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof runStatusModeForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runStatusModeForTesting = runStatusMode;

/**
 * Expose the closeout artifact writer to focused tests.
 *
 * **Example** (Reference the closeout artifact writer)
 *
 * ```ts
 * import { writePrCloseoutReportForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof writePrCloseoutReportForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const writePrCloseoutReportForTesting = writePrCloseoutReport;

const runCloseoutMode = Effect.fn("Yeet.runCloseoutMode")(function* (
  context: RepoRunContext,
  options: YeetRunOptions,
  attemptId: YeetAttemptId
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const report = yield* runPrCloseout(
    context,
    PrCloseoutOptions.make({
      bots: options.bots,
      requireGreptileIssues: options.requireGreptileIssues,
      requireGreptileScore: options.requireGreptileScore,
      requireReviewComments: options.requireReviewComments,
      retriggerGreptile: options.retriggerGreptile,
      replyBody: options.replyBody,
      replyThread: options.replyThread,
      resolveThreads: options.resolveThreads,
    })
  );
  const reportPath = yield* writePrCloseoutReport(context, report);
  yield* Console.log(`[yeet] PR closeout report written to ${reportPath}`);
  // Where the branch's minutes went (A3); a failed read is one log line and
  // never fails the closeout. This closeout's own start is already journaled,
  // so it is passed as in flight rather than counted as a death.
  yield* printYeetEconomicsCloseoutSummary(context.repoRoot, context.branch, context.packetDir, O.some(attemptId)).pipe(
    Effect.provideServiceEffect(YeetEconomicsSource, YeetEconomicsSource.make),
    Effect.provideServiceEffect(YeetReviewLaneSource, YeetReviewLaneSource.make)
  );
  // The closeout is the read-first surface an agent runs after a gap, so it is
  // where a comment posted while nothing was attached has to surface.
  yield* replayYeetMonitorCommentsAsGhLogin(context, report.prNumber);
  if (options.summary) {
    yield* printOperatorStatusSummary(context, true);
  }

  if (A.isReadonlyArrayEmpty(report.issues)) {
    return yield* emptyPlanResult(context);
  }

  const index = buildQualityIssueIndex(report.issues);
  const artifacts = yield* writeIssueArtifacts(context, index);
  yield* Console.error(
    `yeet PR closeout failed with ${report.issueCount} issue(s).\nYeet quality packets written to ${artifacts.artifactDir}`
  );
  for (const packetPath of artifacts.packetPaths) {
    yield* Console.error(`  - ${packetPath}`);
  }
  return yield* YeetCommandError.make({
    message: `yeet PR closeout failed with ${report.issueCount} issue(s).`,
    command: "bun run beep yeet closeout",
    exitCode: 1,
  });
});

type YeetVerdictExtras = {
  readonly baseFreshness: O.Option<YeetBaseFreshness>;
  readonly mergeReady: O.Option<YeetMergeReady>;
  readonly stash: O.Option<YeetStashState>;
  readonly publishedHeadSha: YeetVerdict["publishedHeadSha"];
  readonly committedHeadSha: YeetVerdict["publishedHeadSha"];
};

// A publish that commits proves and pushes the commit it created, so every fact
// written after that commit (scheduler tickets, the proof shadow, the verdict and
// the terminal journal row) resolves to it. The started row, `head` and the diff
// fingerprint keep the state the attempt began from.
const attemptAtCommittedHead = (attempt: YeetAttemptStarted, extras: YeetVerdictExtras): YeetAttemptStarted =>
  O.match(extras.committedHeadSha, {
    onNone: () => attempt,
    onSome: (committedHead) => YeetAttemptStarted.make({ ...attempt, resolvedHeadSha: O.some(committedHead) }),
  });

const readPublishedHead = Effect.fn("Yeet.readPublishedHead")(
  flow(
    currentCommitSha,
    Effect.flatMap(S.decodeEffect(GitObjectId)),
    Effect.mapError(YeetCommandError.new("Cannot read the publication commit identity."))
  )
);

const runPublishPushPhase = Effect.fn("Yeet.runPublishPushPhase")(function* (
  context: RepoRunContext,
  publishSteps: ReadonlyArray<RepoPlanStep>,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  preparedHead: GitObjectId
) {
  yield* warnOnMismatchedPublishUpstream(context);
  const steps = A.filter(publishSteps, (step) => !A.contains(PUSH_PHASE_EXCLUDED_STEP_IDS, step.id));
  const before = A.some(steps, (step) => step.id === GIT_PUSH_STEP_ID) ? O.some(preparedHead) : O.none<GitObjectId>();
  const verifyHead = O.match(before, {
    onNone: () => Effect.void,
    onSome: Effect.fn("Yeet.verifyPublishedHead")(function* (expected) {
      const publishedHead = yield* readPublishedHead(context);
      if (!S.toEquivalence(GitObjectId)(publishedHead, expected))
        return yield* YeetCommandError.make({
          message:
            "The checkout head changed during publication; the pushed commit is unproven. Inspect the remote before retrying.",
          command: "bun run beep yeet publish",
          exitCode: 1,
        });
    }),
  });
  yield* verifyHead;
  const results = yield* runPhase(context, steps, recorder);
  if (A.some(results, (result) => result.exitCode !== 0))
    return yield* failWithIssueArtifacts(context, steps, results, "yeet publish phase failed.");
  yield* verifyHead;
  yield* Ref.update(extras, (state) => ({ ...state, publishedHeadSha: before }));
});

// Only the pre-push proof runs the quality lane group that deletes this
// artifact at group start and rewrites it on quarantine. Other full-phase
// steps (review-fix proof, head-install preflight) never touch it, so a
// verdict may read it only after a successful pre-push proof step in the same
// run — anything else could attach a previous run's incidents.
const PRE_PUSH_PROOF_STEP_ID = repoProofStepDefinition("pre-push").id;

type PrePushInnerLaneSummary = {
  readonly firstRed: string;
  readonly skippedAfterRed: number;
};

/**
 * Summarize the first failed pre-push lane and its unlaunched tail.
 *
 * **Example** (No pre-push report)
 *
 * ```ts
 * import { summarizePrePushInnerLanesForTesting } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(summarizePrePushInnerLanesForTesting([]))) // true
 * ```
 *
 * @param reports - Durable inner-lane reports attached to a Yeet attempt.
 * @returns The first red and skipped count when the pre-push proof failed.
 * @category testing
 * @since 0.0.0
 */
export const summarizePrePushInnerLanesForTesting = (
  reports: ReadonlyArray<QualityTaskLaneRunReport>
): O.Option<PrePushInnerLaneSummary> => {
  const lanes = pipe(
    reports,
    A.filter((report) => O.contains(report.parentLaneId, PRE_PUSH_PROOF_STEP_ID)),
    A.flatMap((report) => report.lanes)
  );
  return pipe(
    lanes,
    A.findFirst((lane) => GithubCheckLaneRunStatus.is.failed(lane.status)),
    O.map((firstRed) => ({
      firstRed: firstRed.label,
      skippedAfterRed: A.length(
        A.filter(lanes, (lane) => GithubCheckLaneRunStatus.is["not-run-early-stop"](lane.status))
      ),
    }))
  );
};

const readFlakeQuarantineIncidents = Effect.fn("Yeet.readFlakeQuarantineIncidents")(function* (
  repoRoot: string
): Effect.fn.Return<ReadonlyArray<FlakeQuarantineIncident>, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const artifactPath = path.join(repoRoot, FLAKE_QUARANTINE_ARTIFACT_RELATIVE_PATH);
  return yield* fs.readFileString(artifactPath).pipe(
    Effect.flatMap(FlakeQuarantineArtifactJson.decode),
    Effect.map((artifact) => artifact.incidents),
    Effect.orElseSucceed(A.empty<FlakeQuarantineIncident>)
  );
});

const writeRunVerdict = Effect.fn("Yeet.writeRunVerdict")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  attempt: YeetAttemptStarted,
  startedAtEpochMillis: number,
  recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
  extras: Ref.Ref<YeetVerdictExtras>,
  outcome: "success" | "failure",
  message: string,
  artifacts: O.Option<YeetRunResult>,
  handlerErrorKind: O.Option<YeetHandlerErrorKind> = O.none()
): Effect.fn.Return<
  void,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const executed = yield* Ref.get(recorder);
  const extraState = yield* Ref.get(extras);
  const reached = attemptAtCommittedHead(attempt, extraState);
  const innerLaneReports = yield* readInnerLaneReports(plan.context);
  yield* pipe(
    summarizePrePushInnerLanesForTesting(innerLaneReports),
    O.match({
      onNone: () => Effect.void,
      onSome: (summary) =>
        Console.log(`[yeet] pre-push first red: ${summary.firstRed}; skipped after red: ${summary.skippedAfterRed}`),
    })
  );
  // Shadow mode (ruling 63): observe what the proof ledger would have reused,
  // never change what ran, and never let a ledger fault fail the attempt. The
  // attempt's changed package set is read once here and feeds the ledger's
  // changed-package tripwire (rulings 69, 70); it never fails.
  const changedPackages = yield* changedPackagesForAttempt(plan.context);
  yield* Console.log(`[yeet] ${renderProofChangedPackages(changedPackages)}`);
  const proofEnvironments = yield* readProofEnvironments(plan.context).pipe(
    Effect.orElseSucceed(A.empty<ProofEnvironment>)
  );
  const environmentDigests = proofEnvironmentDigests(proofEnvironments);
  yield* recordProofShadowForAttempt(
    plan.context.repoRoot,
    proofShadowAttemptFacts(reached),
    innerLaneReports,
    changedPackages,
    environmentDigests
  ).pipe(
    Effect.flatMap((summary) => Console.log(`[yeet] ${renderProofShadowAttemptSummary(summary)}`)),
    Effect.catch((error) => Console.error(`[yeet] proof shadow skipped: ${error.message}`))
  );
  const endedAtEpochMillis = yield* Clock.currentTimeMillis;
  const endedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
  const artifactDir = yield* artifactDirForContext(plan.context);
  const fallbackIndexPath = path.join(artifactDir, "quality-issue-index.json");
  const indexPath = yield* pipe(
    artifacts,
    O.flatMap((result) => O.fromUndefinedOr(result.indexPath)),
    O.match({
      onNone: () =>
        fs.exists(fallbackIndexPath).pipe(
          Effect.orElseSucceed(() => false),
          Effect.map((exists) => (exists ? O.some(fallbackIndexPath) : O.none<string>()))
        ),
      onSome: (value) => Effect.succeedSome(value),
    })
  );

  const ranPrePushProof = A.some(
    executed,
    (entry) => entry.step.id === PRE_PUSH_PROOF_STEP_ID && entry.result.exitCode === 0
  );
  const flakeQuarantine = ranPrePushProof
    ? yield* readFlakeQuarantineIncidents(plan.context.repoRoot)
    : A.empty<FlakeQuarantineIncident>();
  if (!A.isReadonlyArrayEmpty(flakeQuarantine)) {
    yield* Console.log(
      `[yeet] recorded ${A.length(flakeQuarantine)} environment-only flake quarantine incident(s) in the verdict`
    );
  }

  const failedExecution = A.findFirst(executed, (entry) => entry.result.exitCode !== 0);
  const executedIds = A.map(executed, (entry) => entry.step.id);
  const failedStepId = pipe(
    failedExecution,
    O.map((entry) => entry.step.id),
    O.orElse(() =>
      outcome === "failure"
        ? pipe(
            plan.steps,
            A.findFirst((step) => !A.contains(executedIds, step.id)),
            O.map((step) => step.id)
          )
        : O.none()
    )
  );

  const verdict = buildYeetVerdict(
    BuildYeetVerdictInput.make({
      attemptId: O.some(attempt.attemptId),
      base: plan.context.base,
      branch: plan.context.branch,
      createdAt: endedAt,
      startedAt: O.some(attempt.startedAt),
      endedAt: O.some(endedAt),
      elapsedMs: O.some(endedAtEpochMillis - startedAtEpochMillis),
      executed,
      innerLaneReports,
      failurePolicy: options.collectAll ? "collect-all" : "fail-fast",
      flakeQuarantine,
      head: attempt.head,
      resolvedHeadSha: reached.resolvedHeadSha,
      publishedHeadSha: extraState.publishedHeadSha,
      diffFingerprint: attempt.diffFingerprint,
      proofTier: attempt.proofTier,
      message,
      mode: options.mode,
      outcome,
      packetPaths: pipe(
        artifacts,
        O.map((result) => result.packetPaths),
        O.getOrElse(A.empty<string>)
      ),
      planned: plan.steps,
      runId: yield* runIdForContext(plan.context),
      // Only the publish/monitor paths observe a live status snapshot, so runs
      // that never read the pull request omit the key rather than asserting an
      // unknown merge readiness.
      ...O.getSomesStruct({
        baseFreshness: extraState.baseFreshness,
        indexPath,
        mergeReady: extraState.mergeReady,
        stash: extraState.stash,
        failedStepId,
        handlerErrorKind,
      }),
      ...(outcome === "failure" ? { failureKind: O.isSome(failedExecution) ? "step-exit" : "handler-error" } : {}),
    })
  );
  const verdictPath = yield* runOutputPathForContext(plan.context, "verdict.json");
  // Encode through the verdict's own schema codec: a generic JSON render of the
  // decoded instance writes Option fields as `{"_id":"Option",...}`, which the
  // status reader then rejects as "verdict artifact could not be decoded".
  const verdictJson = yield* YeetVerdictJson.encode(verdict).pipe(
    Effect.mapError(YeetCommandError.new("Failed to encode the yeet verdict artifact."))
  );
  yield* writeTextFile(verdictPath, `${verdictJson}\n`);
  yield* appendYeetAttemptJournalEvent(
    plan.context,
    YeetAttemptFinished.make({
      schemaVersion: "yeet-attempt-journal/v1",
      _tag: "attempt-finished",
      attemptId: attempt.attemptId,
      recordedAt: endedAt,
      verdict,
      resolvedHeadSha: reached.resolvedHeadSha,
      diffFingerprint: attempt.diffFingerprint,
      proofTier: attempt.proofTier,
      envProfile: attempt.envProfile,
      computeProfile: attempt.computeProfile,
      stage: attempt.stage,
    })
  );
  yield* updateProofJobBookkeeping(plan.context.repoRoot, (launcher, jobId) =>
    launcher.markFinished(
      jobId,
      ProofJobOutcome.make({
        verdictOutcome: outcome,
        verdictPath: O.some(verdictPath),
        elapsedMs: verdict.elapsedMs,
        endedAt,
      })
    )
  );
  yield* Console.log(`[yeet] verdict written to ${verdictPath}`);
});

/**
 * Verdict facts collected outside the step recorder during one run.
 *
 * @category testing
 * @since 0.0.0
 */
export type YeetVerdictExtrasForTesting = YeetVerdictExtras;

/**
 * Write the run verdict artifact and append its attempt-journal record.
 *
 * @category testing
 * @since 0.0.0
 */
export const writeRunVerdictForTesting = writeRunVerdict;

const ensureAttemptTerminated = Effect.fn("Yeet.ensureAttemptTerminated")(function* (
  context: RepoRunContext,
  attempt: YeetAttemptStarted,
  terminalWritten: Ref.Ref<boolean>,
  exit: Exit.Exit<unknown, unknown>
): Effect.fn.Return<void, never, SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | Digest.Digest> {
  if (yield* Ref.get(terminalWritten)) {
    return;
  }
  const reason = Exit.isSuccess(exit)
    ? "terminal-row-missing"
    : Cause.hasInterruptsOnly(exit.cause)
      ? "interrupted"
      : "unrecorded-failure";
  const recordedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
  yield* appendYeetAttemptJournalEvent(
    context,
    YeetAttemptTerminated.make({
      schemaVersion: "yeet-attempt-journal/v1",
      _tag: "attempt-terminated",
      attemptId: attempt.attemptId,
      recordedAt,
      reason,
      verdict: O.none(),
      resolvedHeadSha: attempt.resolvedHeadSha,
      diffFingerprint: attempt.diffFingerprint,
      proofTier: attempt.proofTier,
      envProfile: attempt.envProfile,
      computeProfile: attempt.computeProfile,
      stage: attempt.stage,
    })
  ).pipe(
    Effect.tap(() => Ref.set(terminalWritten, true)),
    Effect.catch((error) => Console.error(`[yeet] failed to write terminal attempt row: ${error.message}`))
  );
});

/**
 * Guarantee a terminal attempt row for an arbitrary execution exit.
 *
 * **Example** (Reference the terminal finalizer)
 *
 * ```ts
 * import { ensureAttemptTerminatedForTesting } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof ensureAttemptTerminatedForTesting) // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const ensureAttemptTerminatedForTesting = ensureAttemptTerminated;

const attemptStageFor = (options: YeetRunOptions): ProofStage =>
  options.merged
    ? "merged-preview"
    : options.mode === "repair" || options.tier === "review-fix"
      ? "repair-loop"
      : "pre-push";

const attemptEnvProfileFor = (options: YeetRunOptions): ProofEnvProfile => (options.merged ? "pr-posture" : "local");

// A push-first publish proves only the cheap-gates tier before it pushes, so its
// attempt facts say so; `--prove-first` and verified push-only reuse keep the full tier.
// `yeet open` proves nothing locally, so its attempt records no tier at all.
const attemptProofTierFor = (options: YeetRunOptions): O.Option<YeetProofTier> =>
  options.hostedProof
    ? O.none()
    : O.some(
        options.mode === "publish" && !options.proveFirst && !(options.pushOnly && options.reuseVerified)
          ? "cheap-gates"
          : options.tier
      );

/**
 * Test-only stage classifier used by attempt-fact writer coverage.
 *
 * **Example** (Classify a merged preview)
 *
 * ```ts
 * import { attemptStageForTesting, defaultYeetRunOptions } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(attemptStageForTesting(defaultYeetRunOptions({ merged: true }))) // "merged-preview"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const attemptStageForTesting = attemptStageFor;

/**
 * Test-only environment-profile classifier used by attempt-fact writer coverage.
 *
 * **Example** (Classify merged-preview posture)
 *
 * ```ts
 * import { attemptEnvProfileForTesting, defaultYeetRunOptions } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(attemptEnvProfileForTesting(defaultYeetRunOptions({ merged: true }))) // "pr-posture"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const attemptEnvProfileForTesting = attemptEnvProfileFor;

// The attempt fact records the compute profile as evidence only; an
// unreadable override leaves it unset instead of failing the attempt (the
// admission scheduler surfaces that error).
const attemptComputeProfile = ComputeProfileProbe.use((probe) => probe.resolve).pipe(
  Effect.map((resolution) => O.some(resolution.profile)),
  Effect.orElseSucceed(O.none)
);

const makeYeetAttempt = Effect.fn("Yeet.makeAttempt")(function* (
  context: RepoRunContext,
  options: YeetRunOptions,
  attemptId: YeetAttemptId,
  turboForce: O.Option<TurboForceReceipt>
): Effect.fn.Return<
  YeetAttemptStarted,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const startedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
  const resolvedHeadSha = yield* currentCommitSha(context);
  const diffFingerprint = yield* collectDiffFingerprint(context);
  const ownerProcStart = yield* processStartIdentityForPid(process.pid);
  const origin = yield* currentYeetAttemptOrigin;
  return YeetAttemptStarted.make({
    schemaVersion: "yeet-attempt-journal/v1",
    _tag: "attempt-started",
    attemptId,
    runId: yield* runIdForContext(context),
    branch: context.branch,
    base: context.base,
    head: resolvedHeadSha,
    mode: options.mode,
    startedAt,
    ownerPid: O.some(process.pid),
    ownerProcStart,
    resolvedHeadSha: O.some(resolvedHeadSha),
    diffFingerprint: O.some(diffFingerprint),
    proofTier: attemptProofTierFor(options),
    envProfile: O.some(attemptEnvProfileFor(options)),
    computeProfile: yield* attemptComputeProfile,
    forceLocal: options.forceLocal ? O.some(true) : O.none(),
    stage: O.some(attemptStageFor(options)),
    turboForce,
    host: origin.host,
    seat: origin.seat,
  });
});

const attachInnerLaneReportSideChannel = (step: RepoPlanStep, reportPath: string): RepoPlanStep =>
  step.id === PRE_PUSH_PROOF_STEP_ID ||
  step.id === CI_PARITY_STEP_ID ||
  step.id === repoProofStepDefinition("cheap-gates").id ||
  step.id === "feedback:00-cheap-gates"
    ? RepoPlanStep.make({
        ...step,
        env: {
          ...(step.env ?? {}),
          [QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV]: reportPath,
          [QUALITY_TASK_LANE_RUN_PARENT_ID_ENV]: step.id,
        },
      })
    : step;

const runPlanExecution = Effect.fn("Yeet.runPlanExecution")(function* (
  plan: RepoRunPlan,
  options: YeetRunOptions,
  message: O.Option<string>,
  providedAttempt: O.Option<YeetAttemptStarted> = O.none(),
  turboForce: O.Option<TurboForceReceipt> = O.none()
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | MemoryStats
  | QualityScheduler
  | Digest.Digest
  | Git
> {
  if (options.mode === "status") {
    return yield* runStatusMode(plan.context, options);
  }
  const startedAtEpochMillis = yield* Clock.currentTimeMillis;
  const attempt = yield* O.match(providedAttempt, {
    onNone: () =>
      Effect.flatMap(generateYeetAttemptId(), (attemptId) =>
        makeYeetAttempt(plan.context, options, attemptId, turboForce)
      ),
    onSome: Effect.succeed,
  });
  const recorder = yield* Ref.make<ReadonlyArray<YeetExecutedStep>>(A.empty());
  const extras = yield* Ref.make<YeetVerdictExtras>({
    baseFreshness: O.none(),
    mergeReady: O.none(),
    stash: O.none(),
    publishedHeadSha: O.none(),
    committedHeadSha: O.none(),
  });
  const terminalWritten = yield* Ref.make(false);
  yield* appendYeetAttemptJournalEvent(plan.context, attempt).pipe(Effect.uninterruptible);
  yield* updateProofJobBookkeeping(plan.context.repoRoot, (launcher, jobId) =>
    launcher.markRunning(
      jobId,
      ProofJobRunner.make({
        pid: process.pid,
        procStart: attempt.ownerProcStart,
        attemptId: O.some(attempt.attemptId),
        startedAt: attempt.startedAt,
      })
    )
  );

  const fs = yield* FileSystem.FileSystem;
  const innerLaneReportPath = yield* runOutputPathForContext(plan.context, INNER_LANE_REPORT_FILE_NAME);
  yield* fs.remove(innerLaneReportPath, { force: true }).pipe(Effect.ignore);
  // The GitHub-check batteries write their run reports beside it; start this attempt with neither.
  const githubCheckReportPath = yield* runOutputPathForContext(plan.context, GITHUB_CHECK_RUN_REPORT_FILE_NAME);
  yield* fs.remove(githubCheckReportPath, { force: true }).pipe(Effect.ignore);
  yield* clearProofEnvironments(plan.context);
  const executionSteps = A.map(plan.steps, (originalStep) =>
    attachInnerLaneReportSideChannel(
      originalStep.id === "advisory:01-fallow-feedback"
        ? RepoPlanStep.make({ ...originalStep, args: [...originalStep.args, "--run-started-at", attempt.startedAt] })
        : originalStep,
      innerLaneReportPath
    )
  );
  const prepareSteps = A.filter(executionSteps, (step) => step.phase === "prepare");
  const feedbackSteps = A.filter(executionSteps, (step) => step.phase === "feedback");
  const commitSteps = A.filter(executionSteps, (step) => step.phase === "commit");
  const fullSteps = A.filter(executionSteps, (step) => step.phase === "full");
  const publishSteps = A.filter(executionSteps, (step) => step.phase === "publish");
  const monitorSteps = A.filter(executionSteps, (step) => step.phase === "monitor");

  const execution = Effect.gen(function* () {
    const prepareResults = yield* runPhase(plan.context, prepareSteps, recorder);
    if (A.some(prepareResults, (result) => result.exitCode !== 0)) {
      return yield* failWithIssueArtifacts(plan.context, prepareSteps, prepareResults, "yeet prepare phase failed.");
    }

    const feedbackExecution = runPhase(plan.context, feedbackSteps, recorder);
    const feedbackResults = yield* options.mode === "repair"
      ? runWithFullProofCoordinator(
          plan.context,
          feedbackSteps,
          feedbackExecution,
          { priority: "verify" },
          O.some(attempt)
        )
      : feedbackExecution;
    if (A.some(feedbackResults, (result) => result.exitCode !== 0)) {
      return yield* failWithIssueArtifacts(plan.context, feedbackSteps, feedbackResults, "yeet feedback phase failed.");
    }

    return yield* YeetRunMode.match(options.mode, {
      repair: () => emptyPlanResult(plan.context),
      verify: () => runVerifyMode(plan.context, fullSteps, options.tier, recorder),
      publish: () =>
        runPublishMode(
          plan,
          message,
          options,
          commitSteps,
          fullSteps,
          publishSteps,
          monitorSteps,
          recorder,
          extras,
          attempt
        ),
      monitor: () => runMonitorMode(plan.context, monitorSteps, recorder, extras),
      closeout: () => runCloseoutMode(plan.context, options, attempt.attemptId),
      status: () => runStatusMode(plan.context, options),
    });
  });

  const coordinatedExecution =
    options.mode === "verify" && (options.tier === "full" || options.tier === "cheap-gates") && !options.merged
      ? runWithFullProofCoordinator(plan.context, fullSteps, execution, { priority: "verify" }, O.some(attempt))
      : options.mode === "verify" && options.tier === "review-fix"
        ? runWithReviewFixAdmission(plan.context, execution, O.some(attempt))
        : execution;

  return yield* coordinatedExecution.pipe(
    Effect.tapError((error) =>
      options.mode === "status"
        ? Effect.void
        : writeRunVerdict(
            plan,
            options,
            attempt,
            startedAtEpochMillis,
            recorder,
            extras,
            "failure",
            error.message,
            O.none(),
            yeetHandlerErrorKind(error)
          ).pipe(
            Effect.tap(() => Ref.set(terminalWritten, true)),
            Effect.uninterruptible,
            Effect.tapError((journalError) =>
              Console.error(`[yeet] failed to write terminal verdict/journal: ${journalError.message}`)
            ),
            Effect.ignore
          )
    ),
    Effect.tap((result) =>
      options.mode === "status"
        ? Effect.void
        : writeRunVerdict(
            plan,
            options,
            attempt,
            startedAtEpochMillis,
            recorder,
            extras,
            "success",
            `yeet ${options.mode} succeeded.`,
            O.some(result)
          ).pipe(
            Effect.tap(() => Ref.set(terminalWritten, true)),
            Effect.uninterruptible
          )
    ),
    Effect.onExit((exit) =>
      Effect.flatMap(Ref.get(extras), (state) =>
        ensureAttemptTerminated(plan.context, attemptAtCommittedHead(attempt, state), terminalWritten, exit)
      )
    )
  );
});

/**
 * Execute a hydrated plan through the runtime admission and verdict wiring.
 *
 * **Example** (Reference plan execution in a wiring test)
 *
 * ```ts
 * import { runPlanExecutionForTesting } from "@beep/repo-cli/test/Yeet";
 * console.log(typeof runPlanExecutionForTesting); // "function"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runPlanExecutionForTesting = runPlanExecution;

/**
 * Prove the merge preview instead of the branch tree.
 *
 * Hosted lanes check out `refs/pull/N/merge`, so a branch-tree proof answers a
 * question hosted CI never asks whenever the base has moved. This materializes
 * the same merge in a throwaway worktree, installs the *merged* lockfile there,
 * and runs the ordinary full proof against it — the plan is rebuilt from the
 * preview's context so every step's `cwd` and every affected-lane diff range
 * follow the merged tree rather than the operator's.
 *
 * Artifacts still land in the primary worktree's packet directory, because the
 * preview is removed the moment the proof finishes and a failing merged proof's
 * whole value is the issue artifacts it leaves behind.
 *
 * The preview merges the *committed* HEAD, which is the only thing hosted CI
 * can ever see. Uncommitted work is therefore excluded, and excluded silently
 * would be this tier's own false green — so a dirty worktree is named before
 * the proof starts, with the paths the run is about to ignore.
 */
/**
 * Name the uncommitted work a merged proof is about to leave out.
 *
 * `git merge-tree` merges the committed HEAD, which is the only thing hosted CI
 * can ever check out. Excluding uncommitted edits is therefore correct — and
 * excluding them silently would make this tier's own green mean less than it
 * appears to, which is the failure class the tier exists to close.
 */
const warnMergedVerifyIgnoresUncommittedWork = Effect.fn("Yeet.warnMergedVerifyIgnoresUncommittedWork")(function* (
  context: RepoRunContext
): Effect.fn.Return<void, YeetCommandError, SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Git> {
  const staged = yield* collectStagedPublishPaths(context.repoRoot);
  const unstaged = yield* collectUnstagedTrackedPaths(context.repoRoot);
  const untracked = yield* collectUntrackedPaths(context.repoRoot);
  const uncommitted = sortedUniquePaths([...staged, ...unstaged, ...untracked]);
  if (A.isReadonlyArrayEmpty(uncommitted)) {
    return;
  }
  yield* Console.error(
    `[yeet] warning: --merged proves the merge of committed HEAD, so ${A.length(uncommitted)} uncommitted path(s) are NOT in this proof:\n${A.join(
      A.map(uncommitted, (path) => `  - ${path}`),
      "\n"
    )}\n[yeet] commit them first if you want them covered; hosted CI will never see them otherwise.`
  );
});

const runMergedVerify = Effect.fn("Yeet.runMergedVerify")(function* (
  context: RepoRunContext,
  options: YeetRunOptions,
  message: O.Option<string>,
  modeOptions: YeetRunPlanModeOptions,
  attemptId: YeetAttemptId,
  turboForce: O.Option<TurboForceReceipt>
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | MemoryStats
  | QualityScheduler
  | Digest.Digest
  | Git
> {
  const artifactDir = yield* artifactDirForContext(context);
  yield* warnMergedVerifyIgnoresUncommittedWork(context);
  return yield* withYeetMergePreview(
    context,
    Effect.fnUntraced(function* (preview) {
      yield* Console.log(
        `[yeet] proving the merge preview ${pipe(preview.commitSha, Str.takeLeft(12))} (${context.branch} merged with ${context.base} at ${pipe(preview.baseSha, Str.takeLeft(12))})`
      );
      const previewContext = yeetMergedPreviewContext(context, preview, artifactDir);
      const attempt = yield* makeYeetAttempt(previewContext, options, attemptId, turboForce);
      return yield* runWithMergedPreviewAdmission(
        context,
        Effect.gen(function* () {
          yield* installYeetMergePreview(context, preview.worktreePath);
          return yield* runPlanExecution(
            buildYeetRunPlanWithMode(previewContext, message, modeOptions),
            options,
            message,
            O.some(attempt)
          );
        }),
        attempt
      );
    })
  );
});

const renderPlan = Effect.fn("Yeet.renderPlan")(function* (
  plan: RepoRunPlan,
  json: boolean
): Effect.fn.Return<void, YeetCommandError> {
  if (json) {
    yield* printCommandJson(plan).pipe(Effect.mapError(YeetCommandError.new("Failed to print yeet plan JSON.")));
    return;
  }
  yield* Console.log("yeet plan");
  yield* Console.log(`- branch: ${plan.context.branch}`);
  yield* Console.log(`- base/head: ${plan.context.base}...${plan.context.head}`);
  yield* Console.log(`- artifacts: ${plan.context.packetDir}`);
  for (const step of plan.steps) {
    yield* Console.log(`- ${step.phase}: ${step.label} -> ${step.command} ${A.join(step.args, " ")}`);
  }
});

/**
 * Run yeet with the provided options.
 *
 * **Example** (Run the yeet workflow)
 *
 * ```ts
 * import { defaultYeetRunOptions, runYeet } from "@beep/repo-cli/test/Yeet"
 *
 * const result = runYeet(defaultYeetRunOptions({ plan: true }))
 * console.log(result) // example value
 * ```
 *
 * @param options - Yeet runtime options.
 * @returns Yeet run result when execution succeeds.
 * @category use-cases
 * @since 0.0.0
 */
export const runYeet = Effect.fn("Yeet.runYeet")(function* (
  options: YeetRunOptions
): Effect.fn.Return<
  YeetRunResult,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | MemoryStats
  | QualityScheduler
  | Digest.Digest
  | Git
> {
  const message = yield* validateRequiredMessage(options);
  const context = yield* hydrateYeetRunContext(options);
  yield* validatePublishBranch(context, options);
  yield* validateMonitorGuards(context, options);
  // A bad --body-file fails here, before anything is committed or pushed.
  yield* readPrBodySummary(context, options.bodyFile);
  const forceDecision = yield* decideTurboForce(context, options.mode);
  const modeOptions = YeetRunPlanModeOptions.make({
    amend: options.amend,
    ciParity: options.ciParity,
    collectAll: options.collectAll,
    forceTurbo: A.isReadonlyArrayNonEmpty(forceDecision.reasons),
    hostedProof: options.hostedProof,
    mode: options.mode,
    monitor: options.monitor,
    noEdit: options.noEdit,
    noMonitor: options.noMonitor,
    openAs: yeetPullRequestOpenModeFor({ requested: options.openAs, stackLayer: O.isSome(options.stackOn) }),
    pr: options.pr,
    proveFirst: options.proveFirst,
    pushOnly: options.pushOnly,
    reuseVerified: options.reuseVerified,
    remote: options.remote,
    tier: options.tier,
  });
  const plan = buildYeetRunPlanWithMode(context, message, modeOptions);
  if (options.plan) {
    yield* renderPlan(plan, options.json);
    return yield* emptyPlanResult(context);
  }
  // Recorded on the attempt row only; nothing reads it to plan or decide (ruling D14).
  const turboForce = yield* turboForceReceiptFor(context, options.mode, forceDecision);
  if (options.merged) {
    const attemptId = yield* generateYeetAttemptId();
    return yield* runMergedVerify(context, options, message, modeOptions, attemptId, turboForce);
  }

  return yield* runPlanExecution(plan, options, message, O.none(), turboForce);
});

/**
 * Test-only inputs for building a Yeet run plan without reading repository state.
 *
 * @category testing
 * @since 0.0.0
 */
export class BuildYeetRunPlanTestOptions extends S.Opaque<
  BuildYeetRunPlanTestOptions,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    amend: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    ciParity: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    collectAll: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    context: RepoRunContext,
    forceTurbo: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    hostedProof: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    message: S.Option(S.String),
    mode: YeetRunMode.pipe(S.withConstructorDefault(Effect.succeed("publish"))),
    monitor: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    noEdit: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    openAs: YeetPullRequestOpenMode.pipe(S.withConstructorDefault(Effect.succeed("ready" as const))),
    pr: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    proveFirst: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    pushOnly: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    reuseVerified: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    remote: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    tier: YeetProofTier.pipe(S.withConstructorDefault(Effect.succeed("full"))),
  }).pipe(
    $I.annoteSchema("BuildYeetRunPlanTestOptions", {
      description: "Hydrated test context, optional message, and optional mode for building a Yeet run plan.",
    })
  )
) {}

/**
 * Build a plan for tests without reading repository state.
 *
 * @param options - Hydrated test context, optional message, and optional mode.
 * @returns Ordered Yeet run plan.
 * @category testing
 * @since 0.0.0
 */
export const buildYeetRunPlanForTesting = (
  options: Parameters<typeof BuildYeetRunPlanTestOptions.make>[0]
): RepoRunPlan => {
  const normalized = BuildYeetRunPlanTestOptions.make(options);
  return buildYeetRunPlanWithMode(
    normalized.context,
    normalized.message,
    YeetRunPlanModeOptions.make({
      amend: normalized.amend,
      ciParity: normalized.ciParity,
      collectAll: normalized.collectAll,
      forceTurbo: normalized.forceTurbo,
      hostedProof: normalized.hostedProof,
      mode: normalized.mode,
      monitor: normalized.monitor,
      noEdit: normalized.noEdit,
      openAs: normalized.openAs,
      pr: normalized.pr,
      proveFirst: normalized.proveFirst,
      pushOnly: normalized.pushOnly,
      reuseVerified: normalized.reuseVerified,
      remote: normalized.remote,
      tier: normalized.tier,
    })
  );
};
