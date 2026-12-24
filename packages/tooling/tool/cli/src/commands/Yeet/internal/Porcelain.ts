/**
 * Command-layer runners for the merge-loop porcelain: `yeet sweep`,
 * `yeet merge`, `yeet reply`, and `yeet monitor --until-merged`.
 *
 * **Details**
 *
 * Each engine — {@link executeSweep}, {@link mergePr}, {@link runYeetReply},
 * {@link runYeetMonitorUntilMerged} — takes a hydrated `RepoRunContext` and
 * knows nothing about flags. This module is the seam that turns parsed flag
 * values into that context and renders the result for the operator, so
 * `Yeet.command.ts` stays a declaration of the CLI surface rather than a place
 * where behavior accumulates.
 *
 * **Gotchas**
 *
 * `runYeetMerge` is the only runner here that writes to a pull request, and it
 * exists solely so a human can type it. Nothing in this repository may call it
 * from a monitor, closeout, or publish path — the sweep is safe to automate on a
 * merged-PR detection, the merge itself never is.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { configStringOption } from "@beep/repo-cli-kit/cli/EnvConfig";
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import * as OptionUtils from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import { RepoRunContext } from "../../../internal/repo-run/index.ts";
import { YeetCommandError } from "../Yeet.errors.ts";
import { provideYeetGhLogin } from "./GhOps.ts";
import { hydrateYeetReadOnlyContext } from "./Handler.ts";
import { mergePr } from "./Merge.ts";
import { runYeetMonitorUntilMerged } from "./MonitorLoop.ts";
import {
  YeetMonitorAttachment,
  YeetUntilMergedPolicy,
  yeetMonitorExitFor,
  yeetMonitorPolicyConverges,
} from "./MonitorPolicy.ts";
import { readCurrentProofJobRecord, updateProofJobBookkeeping } from "./ProofJobLauncher.ts";
import { recordMonitoredPrSession } from "./ProvenanceFooter.ts";
import { runGhPullRequestView } from "./PullRequest.ts";
import {
  initYeetReplyDrafts,
  renderYeetReplyFailureVerdict,
  replyReportPathForContext,
  runYeetReply,
} from "./Reply.ts";
import {
  YeetRetireSweepPlan,
  YeetRetireSweepPlanJson,
  YeetRetireSweepReport,
  YeetRetireSweepReportJson,
  YeetRetireVerdict,
} from "./Retire.schemas.ts";
import {
  activePacketsAmong,
  checkTouchedCloseouts,
  owningCloneContext,
  planRetire,
  renderActivePackets,
  renderCloseoutChecks,
  renderRetireGate,
  renderRetirement,
  renderRetirePlan,
  renderStoppedLaneJobs,
  retireInvokingWorktree,
  retireVerdict,
  stopLaneJobs,
  touchedPacketsOnBranch,
  withStoppedLaneJobs,
} from "./Retire.ts";
import { SweepPlanJson, SweepReportJson } from "./Sweep.schemas.ts";
import { executeSweep, observeSweepGitState, overrideSweepBranch, planSweep, renderSweepReport } from "./Sweep.ts";
import { runYeetWatchStream, yeetWatchExitFailure } from "./WatchMode.ts";
import type { Git } from "@beep/git/Git";
import type { CliReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as Duration from "effect/Duration";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { GoalCloseoutCheck } from "../../Goals/CloseoutCheck.ts";
import type { WorktreeRemovalReceipt } from "../../Worktree/Worktree.schemas.ts";
import type { WorktreeRemovalService } from "../../Worktree/Worktree.service.ts";
import type { runYeetAutomaticCloseout } from "./Closeout.ts";
import type { YeetMonitorLoopPolicy, YeetMonitorTerminalState } from "./MonitorPolicy.ts";
import type { PrSessionRegistryShape } from "./PrSessionRegistry.ts";
import type { ReplyReport } from "./Reply.schemas.ts";
import type { StoppedLaneJob, YeetRetirePlan } from "./Retire.schemas.ts";
import type { readYeetRulesetRequiredContexts } from "./Settle.ts";
import type { collectYeetStatus } from "./Status.ts";
import type { SweepPlan, SweepPlanStep, SweepReport } from "./Sweep.schemas.ts";
import type { SweepGitState } from "./Sweep.ts";

/**
 * The parsed flag values every merge-loop subcommand accepts, matching the
 * coordinates `hydrateYeetReadOnlyContext` needs.
 */
interface YeetPorcelainOptions {
  readonly base: string;
  readonly head: string;
  readonly packetDir: string;
}

/**
 * Injectable boundaries of the monitor routes, so every loop test runs against
 * stubs instead of `gh`.
 *
 * **Details**
 *
 * `collectStatus`, `rulesetRead`, and `closeout` are the B7 seams the merge
 * loop reads through on every poll: the status snapshot, the base branch's
 * required contexts (read once per head), and the read-first closeout it runs
 * itself when the required census settles for a head with no bound closeout
 * artifact. Each defaults to the live implementation.
 */
interface YeetMonitorRouteDependencies {
  readonly closeout?: typeof runYeetAutomaticCloseout;
  readonly collectStatus?: typeof collectYeetStatus;
  readonly hydrate?: typeof hydrateYeetReadOnlyContext;
  readonly mergeLoop?: (
    context: RepoRunContext,
    options: Parameters<typeof runYeetMonitorUntilMerged>[1]
  ) => ReturnType<typeof runYeetMonitorUntilMerged>;
  readonly policy?: YeetMonitorLoopPolicy;
  readonly pollInterval?: Duration.Duration | undefined;
  readonly registry?: PrSessionRegistryShape;
  readonly rulesetRead?: typeof readYeetRulesetRequiredContexts;
  readonly settleTimeoutMs?: number;
  readonly view?: typeof runGhPullRequestView;
  readonly watchStream?: typeof runYeetWatchStream;
}

const hydrateMonitoredContext = Effect.fn("Yeet.hydrateMonitoredContext")(function* (
  options: YeetPorcelainOptions,
  dependencies: YeetMonitorRouteDependencies,
  bindPullRequest: boolean
) {
  const context = yield* (dependencies.hydrate ?? hydrateYeetReadOnlyContext)(options);
  // One gh login for the pull request read and the provenance stamp.
  const pullRequest = yield* Effect.gen(function* () {
    const viewed = yield* (dependencies.view ?? runGhPullRequestView)(context);
    yield* recordMonitoredPrSession(context, viewed.number, dependencies.registry);
    return viewed;
  }).pipe(provideYeetGhLogin(context.repoRoot));
  // Inside a detached job, bind the pull request to the job record so
  // `yeet job wait` returns only on waves for this pull request. Outside a job
  // this is a no-op, and a failed bind is reported, never fatal. An
  // until-ready loop binds later, after it pins the wave record to the head
  // it observes, so the waiter never reads the previous head's rows as new.
  if (bindPullRequest) {
    yield* updateProofJobBookkeeping(context.repoRoot, (launcher, jobId) =>
      launcher.bindPullRequest(jobId, pullRequest.number)
    );
  }
  return context;
});

// Words a shell reads back unchanged, so the re-run can be printed verbatim.
const plainShellWord = /^[A-Za-z0-9_./:=@%+,-]+$/u;

/**
 * The command an attached monitor's wave gate line names as its re-run.
 *
 * **Details**
 *
 * The re-run of an attached `yeet monitor --until-ready` is the command the
 * operator ran: the CLI words after the entrypoint, behind `bun run beep`. It
 * is `None` when those words do not start with `yeet` or a word would need
 * shell quoting; the loop then names the canonical attached recipe.
 *
 * **Example** (Echo the operator's command)
 *
 * ```ts
 * import { yeetAttachedMonitorRerunCommand } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const argv = ["bun", "/repo/bin.ts", "--", "yeet", "monitor", "--until-ready", "--settle-timeout", "20m"]
 * console.log(O.getOrNull(yeetAttachedMonitorRerunCommand(argv)))
 * // "bun run beep yeet monitor --until-ready --settle-timeout 20m"
 * ```
 *
 * @param argv - The process argv: runtime, entrypoint, then the CLI words.
 * @returns The re-run command, or `None` when it cannot be printed verbatim.
 * @category formatting
 * @since 0.0.0
 */
export const yeetAttachedMonitorRerunCommand = (argv: ReadonlyArray<string>): O.Option<string> =>
  O.map(
    O.liftPredicate(
      A.dropWhile(A.drop(argv, 2), (word) => word === "--"),
      (words) => O.contains(A.head(words), "yeet") && A.every(words, (word) => plainShellWord.test(word))
    ),
    (words) => `bun run beep ${A.join(words, " ")}`
  );

/**
 * Parsed `yeet sweep` flag values. `plan` is the dry run — observe the clone,
 * build the plan, print it, execute nothing — and `json` selects the artifact
 * codec instead of the operator text, for both the plan and the report. An
 * empty `branch` means "the checked-out branch"; any other value re-aims the
 * sweep through {@link overrideSweepBranch}, which is how a second pass reaches
 * a merged branch the clone is no longer standing on.
 */
interface YeetSweepOptions extends YeetPorcelainOptions {
  readonly branch: string;
  readonly json: boolean;
  readonly lane?: O.Option<string>;
  readonly plan: boolean;
  readonly retire?: boolean;
}

const encodeSweepPlan = (plan: SweepPlan): Effect.Effect<string, YeetCommandError> =>
  SweepPlanJson.encode(plan).pipe(Effect.mapError(YeetCommandError.new("Failed to encode the yeet sweep plan.")));

const encodeSweepReport = (report: SweepReport): Effect.Effect<string, YeetCommandError> =>
  SweepReportJson.encode(report).pipe(Effect.mapError(YeetCommandError.new("Failed to encode the yeet sweep report.")));

const renderSweepPlanStep = (planStep: SweepPlanStep): ReadonlyArray<string> =>
  O.match(planStep.alreadyDone, {
    onSome: (observation) => [`  ${planStep.id}: nothing to do: ${observation}`],
    onNone: () => [
      `  ${planStep.id}: ${planStep.action}${planStep.requiresOperator ? " (needs operator)" : ""}`,
      ...A.map(
        planStep.preconditions,
        (precondition) => `    ${precondition.satisfied ? "ok" : "unmet"}: ${precondition.description}`
      ),
    ],
  });

const renderSweepPlan = (plan: SweepPlan): string =>
  A.join([`[yeet] sweep plan ${plan.branch} (dry run)`, ...A.flatMap(plan.steps, renderSweepPlanStep)], "\n");

const renderPlanOutput: {
  (json: boolean): (plan: SweepPlan) => Effect.Effect<string, YeetCommandError>;
  (plan: SweepPlan, json: boolean): Effect.Effect<string, YeetCommandError>;
} = dual(2, (plan: SweepPlan, json: boolean) => (json ? encodeSweepPlan(plan) : Effect.succeed(renderSweepPlan(plan))));

const renderReportOutput: {
  (json: boolean): (report: SweepReport) => Effect.Effect<string, YeetCommandError>;
  (report: SweepReport, json: boolean): Effect.Effect<string, YeetCommandError>;
} = dual(2, (report: SweepReport, json: boolean) =>
  json ? encodeSweepReport(report) : Effect.succeed(renderSweepReport(report))
);

// Plan or execute the sweep against `context`, whichever checkout that names.
const sweepClone = Effect.fn("Yeet.sweepClone")(function* (options: YeetSweepOptions, context: RepoRunContext) {
  if (options.plan) {
    yield* planSweep(context).pipe(Effect.flatMap(renderPlanOutput(options.json)), Effect.flatMap(Console.log));
    return;
  }
  yield* executeSweep(context).pipe(Effect.flatMap(renderReportOutput(options.json)), Effect.flatMap(Console.log));
});

const encodeRetireSweepPlan = (document: YeetRetireSweepPlan): Effect.Effect<string, YeetCommandError> =>
  YeetRetireSweepPlanJson.encode(document).pipe(
    Effect.mapError(YeetCommandError.new("Failed to encode the yeet retire plan."))
  );

const encodeRetireSweepReport = (document: YeetRetireSweepReport): Effect.Effect<string, YeetCommandError> =>
  YeetRetireSweepReportJson.encode(document).pipe(
    Effect.mapError(YeetCommandError.new("Failed to encode the yeet retire report."))
  );

// One document in JSON mode, prose otherwise: automation that asked for
// --json must be able to decode stdout as a whole.
const printRetirePlan = Effect.fn("Yeet.printRetirePlan")(function* (
  options: YeetSweepOptions,
  retire: YeetRetirePlan,
  state: SweepGitState,
  activePackets: ReadonlyArray<string>,
  sweep: SweepPlan
) {
  const text = options.json
    ? yield* encodeRetireSweepPlan(
        YeetRetireSweepPlan.make({
          schemaVersion: "yeet-retire-sweep-plan/v2",
          retire,
          verdict: retireVerdict(retire, state),
          activePackets,
          sweep,
        })
      )
    : A.join(
        A.filter(
          [renderRetirePlan(retire, state), renderActivePackets(activePackets), renderSweepPlan(sweep)],
          Str.isNonEmpty
        ),
        "\n"
      );
  yield* Console.log(text);
});

const printRetireReport = Effect.fn("Yeet.printRetireReport")(function* (
  options: YeetSweepOptions,
  retire: YeetRetirePlan,
  verdict: YeetRetireVerdict,
  receipt: WorktreeRemovalReceipt,
  activePackets: ReadonlyArray<string>,
  sweep: SweepReport,
  stoppedJobs: ReadonlyArray<StoppedLaneJob>,
  closeoutChecks: ReadonlyArray<GoalCloseoutCheck>
) {
  const text = options.json
    ? yield* encodeRetireSweepReport(
        YeetRetireSweepReport.make({
          schemaVersion: "yeet-retire-sweep-report/v2",
          retire,
          verdict,
          receipt,
          activePackets,
          sweep,
          stoppedJobs,
          closeoutChecks,
        })
      )
    : A.join(
        A.filter(
          [
            renderRetirement(retire, receipt),
            renderStoppedLaneJobs(stoppedJobs),
            renderRetireGate(verdict),
            renderActivePackets(activePackets),
            renderSweepReport(sweep),
            renderCloseoutChecks(closeoutChecks),
          ],
          Str.isNonEmpty
        ),
        "\n"
      );
  yield* Console.log(text);
});

// Inside a linked worktree the merged branch is checked out right here and
// main lives in the owning clone, so --retire removes this worktree first and
// then sweeps the clone instead of the checkout it was started in. The lane's
// own HEAD is the branch that is retired; --branch would let a merged PR for
// one branch authorize removing another branch's worktree, so it is refused.
const retireThenSweep = Effect.fn("Yeet.retireThenSweep")(function* (
  options: YeetSweepOptions,
  hydrated: RepoRunContext
) {
  if (Str.isNonEmpty(options.branch)) {
    return yield* YeetCommandError.make({
      message: "yeet sweep --retire retires the branch checked out in the lane; --branch cannot override it.",
    });
  }
  const retire = yield* planRetire(hydrated, options.lane ?? O.none<string>());
  const laneContext = RepoRunContext.make({
    ...hydrated,
    repoRoot: retire.worktreePath,
    cwd: retire.worktreePath,
    branch: retire.branch,
  });
  const state = yield* observeSweepGitState(laneContext);
  const cloneContext = owningCloneContext(laneContext, retire);
  // Read before the lane is archived: the merged packet content lives there.
  const touchedPackets = yield* touchedPacketsOnBranch(retire, state);
  const activePackets = yield* activePacketsAmong(retire, touchedPackets);
  if (options.plan) {
    const planSweep3 = yield* planSweep(cloneContext);
    return yield* printRetirePlan(options, retire, state, activePackets, planSweep3);
  }
  // A refused gate stops nothing: the verdict is checked again inside the removal.
  const stoppedJobs = YeetRetireVerdict.guards.refused(retireVerdict(retire, state))
    ? A.empty<StoppedLaneJob>()
    : yield* stopLaneJobs(retire);
  const receipt = yield* retireInvokingWorktree(retire, state).pipe(Effect.mapError(withStoppedLaneJobs(stoppedJobs)));
  // The lane is gone; the sweep closes the lane's ledger row, not the clone's,
  // on the strength of the gate the retirement just passed.
  const sweep = yield* executeSweep(cloneContext, { ledgerCheckout: retire.worktreePath });
  // The sweep's fetch refreshed origin/<main>: classify every touched packet's
  // committed closeout there, raising a P0 inbox row in the clone for one that
  // did not verify. The lane is already gone, so the exit status stays 0.
  const closeoutChecks = yield* checkTouchedCloseouts(
    cloneContext.repoRoot,
    touchedPackets,
    `origin/${state.mainBranch}`
  );
  yield* printRetireReport(
    options,
    retire,
    retireVerdict(retire, state),
    receipt,
    activePackets,
    sweep,
    stoppedJobs,
    closeoutChecks
  );
});

/**
 * Run one post-merge workspace sweep, or print the plan it would run.
 *
 * **Details**
 *
 * A sweep never fails on a step: every outcome is recorded, `needs-operator`
 * outcomes are batched into a handoff block, and the command exits 0 whether the
 * clone was already clean or every step skipped. That is the point — "merged,
 * cleanup skipped: reason" is a success, not a red run. With `--retire` (not
 * `--plan`), the report also classifies the committed closeout of every goal
 * packet the retired branch touched; a merged closeout that did not verify
 * raises a P0 inbox row in the owning clone, and the exit status stays 0.
 *
 * **Example** (Build the sweep runner effect)
 *
 * ```ts
 * import { runYeetSweep } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(runYeetSweep)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Parsed `yeet sweep` flag values.
 * @returns Void once the plan or the executed report has been printed.
 * @category commands
 * @since 0.0.0
 */
export const runYeetSweep = Effect.fn("Yeet.runSweepCommand")(function* (
  options: YeetSweepOptions
): Effect.fn.Return<
  void,
  YeetCommandError,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | WorktreeRemovalService
  | Digest.Digest
  | Git
> {
  const hydrated = yield* hydrateYeetReadOnlyContext(options);
  if (options.retire === true) {
    return yield* retireThenSweep(options, hydrated);
  }
  const branched = Str.isEmpty(options.branch) ? hydrated : yield* overrideSweepBranch(hydrated, options.branch);
  yield* sweepClone(options, branched);
});

/**
 * Squash-merge the current branch's pull request, then sweep the clone.
 *
 * **Gotchas**
 *
 * Operator-authorized only. The merge is a decision, not a step: no monitor
 * loop, closeout path, or publish flow may reach this runner.
 *
 * **Example** (Build the merge runner effect)
 *
 * ```ts
 * import { runYeetMerge } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(runYeetMerge)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Parsed `yeet merge` flag values.
 * @returns Void once the merge and its sweep tail have been printed.
 * @category commands
 * @since 0.0.0
 */
export const runYeetMerge = Effect.fn("Yeet.runMergeCommand")(function* (
  options: YeetPorcelainOptions
): Effect.fn.Return<
  void,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  const outcome = yield* hydrateYeetReadOnlyContext(options).pipe(Effect.flatMap(mergePr));
  yield* Console.log(`[yeet] pull request #${outcome.pullRequestNumber} is ${outcome.state}`);
  yield* Console.log(renderSweepReport(outcome.sweep));
});

/**
 * Post and resolve the drafted review-thread replies for the current branch.
 *
 * **Details**
 *
 * The drafts artifact names its own pull request, so either party — the agent
 * that wrote the drafts or the operator whose auth may post them — can run this
 * from any worktree. Every draft gets its turn: a denied scope or a deleted
 * thread becomes that draft's outcome, never an aborted pass.
 *
 * **Gotchas**
 *
 * The batch running to completion is not the same as the batch succeeding, and
 * this seam is where the two part company. Any `failed` outcome exits non-zero
 * through {@link CliReportedExit}, because an unwritten reply leaves its review
 * thread open — an unresolved thread is a hard merge gate, so an exit-0 pass
 * would hand `yeet reply && bun run beep yeet monitor` a green it has not
 * earned. `stale` is not a failure: the thread was already resolved upstream,
 * so there was nothing to write. The exit is silent by construction — the pass
 * already printed every outcome and the report path, so the sentinel adds the
 * code and the verdict line, not a second rendering of the same failure.
 *
 * **Example** (Build the reply runner effect)
 *
 * ```ts
 * import { runYeetReplyPass } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(runYeetReplyPass)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Parsed `yeet reply` flag values.
 * @returns Void once every draft was written; a non-zero exit when any failed.
 * @category commands
 * @since 0.0.0
 */
export const runYeetReplyPass = Effect.fn("Yeet.runReplyCommand")(function* (
  options: YeetPorcelainOptions
): Effect.fn.Return<
  void,
  YeetCommandError | CliReportedExit,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  const context = yield* hydrateYeetReadOnlyContext(options);
  const report = yield* runYeetReply(context);
  const replyReportPathForContext5 = yield* replyReportPathForContext(context);
  yield* failYeetReplyOnFailedOutcomes(report, replyReportPathForContext5);
});

/**
 * Write an empty reply drafts file for the current branch's pull request.
 *
 * **Example** (Build the init runner effect)
 *
 * ```ts
 * import { runYeetReplyInit } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(runYeetReplyInit)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Parsed `yeet reply` flag values.
 * @returns Void once the drafts file exists; fails when one is already there.
 * @category commands
 * @since 0.0.0
 */
export const runYeetReplyInit = Effect.fn("Yeet.runReplyInitCommand")(function* (
  options: YeetPorcelainOptions
): Effect.fn.Return<
  void,
  YeetCommandError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  yield* hydrateYeetReadOnlyContext(options).pipe(Effect.flatMap(initYeetReplyDrafts));
});

/**
 * Exit non-zero when a reply pass left any drafted reply unwritten.
 *
 * **Details**
 *
 * The report is the accounting and this is the verdict read off it. It is a
 * separate function because the decision is the interesting part: which
 * outcomes count as failure (`failed` only — `stale` wrote nothing because
 * there was nothing to write) and what the operator is told. The exit is
 * silent, since the pass already printed every outcome; this adds the verdict
 * line and the code.
 *
 * **Example** (A clean report exits normally)
 *
 * ```ts
 * import { failYeetReplyOnFailedOutcomes, ReplyReport } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const report = ReplyReport.make({
 *   schemaVersion: "yeet-reply-report/v1",
 *   prNumber: 558,
 *   createdAt: "2026-08-16T00:00:00.000Z",
 *   outcomes: [],
 * })
 * const verdict = failYeetReplyOnFailedOutcomes(report, "reply-report.json").pipe(Effect.as("clean"))
 * console.log(Effect.runSync(verdict))
 * ```
 *
 * @param report - The report written by one reply pass.
 * @param reportPath - Where that report was written, quoted in the verdict.
 * @returns Void when every draft was written; a reported non-zero exit otherwise.
 * @category commands
 * @since 0.0.0
 */
export const failYeetReplyOnFailedOutcomes = Effect.fn("Yeet.failReplyOnFailedOutcomes")(function* (
  report: ReplyReport,
  reportPath: string
): Effect.fn.Return<void, CliReportedExit> {
  const verdict = renderYeetReplyFailureVerdict(report, reportPath);
  if (O.isNone(verdict)) {
    return;
  }
  yield* Console.error(verdict.value);
  return yield* failWithReportedExit(verdict.value);
});

/**
 * Follow the current branch's pull request through its fix waves until it
 * merges or closes.
 *
 * **Details**
 *
 * This is `yeet monitor --until-merged`. Plain `yeet monitor` exits on the first
 * red wave and has to be re-armed after every push; the loop re-reads status
 * each poll instead, so a mid-session push simply becomes the next budget scope,
 * and the merged path ends in the workspace sweep.
 *
 * **Example** (Build the merge-loop runner effect)
 *
 * ```ts
 * import { runYeetMergeLoop } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(runYeetMergeLoop)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Parsed `yeet monitor` flag values.
 * @param dependencies - Injectable route boundaries for deterministic tests.
 * @returns The terminal state that ended the loop.
 * @category commands
 * @since 0.0.0
 */
export const runYeetMergeLoop: {
  (
    dependencies?: YeetMonitorRouteDependencies
  ): (
    options: YeetPorcelainOptions
  ) => Effect.Effect<
    YeetMonitorTerminalState,
    YeetCommandError | CliReportedExit,
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Git
  >;
  (
    options: YeetPorcelainOptions,
    dependencies?: YeetMonitorRouteDependencies
  ): Effect.Effect<
    YeetMonitorTerminalState,
    YeetCommandError | CliReportedExit,
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Git
  >;
} = dual(
  (args) => P.hasProperty(args[0], "base"),
  Effect.fn("Yeet.runMergeLoopCommand")(function* (
    options: YeetPorcelainOptions,
    dependencies: YeetMonitorRouteDependencies = {}
  ): Effect.fn.Return<
    YeetMonitorTerminalState,
    YeetCommandError | CliReportedExit,
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Digest.Digest
    | Git
  > {
    const policy =
      dependencies.policy ??
      YeetUntilMergedPolicy.make(
        dependencies.settleTimeoutMs === undefined ? {} : { settleTimeoutMs: dependencies.settleTimeoutMs }
      );
    const context = yield* hydrateMonitoredContext(options, dependencies, !yeetMonitorPolicyConverges(policy));
    // A detached job's comment window starts at its submit time
    // (pr-event-awareness D32); an attached run starts it with the loop.
    const job = yield* readCurrentProofJobRecord(context.repoRoot);
    // Only a job's unit sets BEEP_YEET_JOB_ID, the same test that routes the
    // loop through the job's outcome reporting.
    const configStringOption6 = yield* configStringOption("BEEP_YEET_JOB_ID");
    const attachment = O.isSome(configStringOption6)
      ? YeetMonitorAttachment.Enum.detached
      : YeetMonitorAttachment.Enum.attached;
    const terminal = yield* (dependencies.mergeLoop ?? runYeetMonitorUntilMerged)(context, {
      attachment,
      collectStatus: dependencies.collectStatus,
      commentsSince: O.getOrUndefined(O.map(job, (record) => record.submittedAt)),
      rulesetRead: dependencies.rulesetRead,
      closeout: dependencies.closeout,
      policy,
      pollInterval: dependencies.pollInterval,
      waveRerunCommand: O.getOrUndefined(yeetAttachedMonitorRerunCommand(process.argv)),
    });
    const exit = yeetMonitorExitFor(terminal);
    yield* Console.log(`[yeet] ${exit.summary}`);
    if (exit.exitCode !== 0) return yield* failWithReportedExit(exit.summary, exit.exitCode);
    return terminal;
  })
);

/**
 * Default poll interval for `yeet monitor --watch`, matching the GitHub CLI's
 * own check-watch cadence.
 *
 * **Example** (Read the interval)
 *
 * ```ts
 * import { YEET_WATCH_INTERVAL_MILLIS } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YEET_WATCH_INTERVAL_MILLIS) // 10000
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const YEET_WATCH_INTERVAL_MILLIS = 10_000;

/**
 * Stream the current branch PR's state transitions until it settles.
 *
 * **Details**
 *
 * This is `yeet monitor --watch`: one NDJSON row per transition on stdout,
 * ending when the PR merges, closes, or every check is terminal. The exit code
 * is the backpressure contract — a red wave, a closed PR, or a poll error
 * exits non-zero so a supervising session treats the stream's end as a signal,
 * not a shrug.
 *
 * With `untilEvent` — `yeet monitor --watch --until-event` — the stream also
 * exits on the first actionable batch: immediately on a failing check, and a
 * short settle window after the first new PR comment. The supervising session
 * blocks on the command, acts on the emitted rows the moment it returns, and
 * re-arms it; the durable comment watermark and idempotent failure capsules
 * make that relaunch loop lossless.
 *
 * **Example** (Build the watch-loop runner effect)
 *
 * ```ts
 * import { runYeetWatchLoop } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(runYeetWatchLoop)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Parsed `yeet monitor` flag values.
 * @param untilEvent - Whether the stream exits on the first actionable event
 * batch instead of only at terminal PR states.
 * @param dependencies - Injectable route boundaries for deterministic tests.
 * @returns Nothing on a green settle or a comment-only event exit; a reported
 * non-zero exit otherwise.
 * @category commands
 * @since 0.0.0
 */
export const runYeetWatchLoop = Effect.fn("Yeet.runWatchLoopCommand")(function* (
  options: YeetPorcelainOptions,
  untilEvent = false,
  dependencies: YeetMonitorRouteDependencies = {}
): Effect.fn.Return<
  void,
  YeetCommandError | CliReportedExit,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Git
> {
  const context = yield* hydrateMonitoredContext(options, dependencies, true);
  const ended = yield* (dependencies.watchStream ?? runYeetWatchStream)(context, {
    intervalMillis: YEET_WATCH_INTERVAL_MILLIS,
    rulesetRead: dependencies.rulesetRead,
    ...OptionUtils.getSomesStruct({ settleTimeoutMs: O.fromUndefinedOr(dependencies.settleTimeoutMs) }),
    untilEvent,
  });
  const verdict = `yeet watch ended ${ended.reason} with ${ended.failing} failing check(s).`;
  yield* Console.error(verdict).pipe(
    Effect.andThen(failWithReportedExit(verdict)),
    Effect.when(Effect.succeed(yeetWatchExitFailure(ended))),
    Effect.asVoid
  );
});

const YEET_UNTIL_EVENT_PAIRING_MESSAGE =
  "yeet monitor --until-event requires --watch and cannot be combined with --until-merged.";

/**
 * Reject an `--until-event` invocation that is not paired with `--watch`.
 *
 * **Details**
 *
 * The event-exit contract belongs to the watch stream alone: the classic
 * monitor already exits on the first red check, and the merge loop's whole
 * point is not exiting. Failing loudly beats silently ignoring the flag —
 * a supervisor that believes it armed an event exit and did not would wait on
 * a process with a completely different lifetime.
 *
 * **Example** (Build the rejection effect)
 *
 * ```ts
 * import { rejectYeetUntilEventPairing } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(rejectYeetUntilEventPairing)) // true
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const rejectYeetUntilEventPairing: Effect.Effect<never, CliReportedExit> = Console.error(
  YEET_UNTIL_EVENT_PAIRING_MESSAGE
).pipe(Effect.andThen(failWithReportedExit(YEET_UNTIL_EVENT_PAIRING_MESSAGE)));

/**
 * Reject conflicting readiness monitor modes before any remote work.
 *
 * **Details**
 *
 * The monitor route selector owns legality because these routes never construct YeetRunOptions.
 *
 * **Example** (Reference the rejection)
 *
 * ```ts
 * import { rejectYeetUntilReadyPairing } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(rejectYeetUntilReadyPairing))
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const rejectYeetUntilReadyPairing = Console.error(
  "--until-ready cannot be combined with --until-merged, --until-event, or --watch."
).pipe(Effect.andThen(failWithReportedExit("Invalid --until-ready pairing.")));
