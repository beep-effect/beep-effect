/**
 * The orchestrator's merge gate: re-verify one pull request at a pinned head
 * against AGENTS.md "Mergeable" plus the review-window ruling, then squash-merge.
 *
 * **Details**
 *
 * This is the CLI home of the gate the orchestrator session ran by hand on
 * 2026-10-06 (`merge.sh <pr> <sha10>`). The decision is a pure function of a
 * `MergeGateRead` in the pull request commands' `MergeDecision.ts`;
 * {@link readMergeGate} is the only read the decision depends on, and
 * {@link executeMergeGate} the only place that merges. After an S11 merge the
 * gate also lists and cancels the merged head's leftover runs and posts a
 * comment, all best effort. Every unknown fails closed: an unreadable ruleset,
 * a GraphQL thread count that did not come back, a missing head commit time,
 * a commitlint run that gave no verdict, and, in strict mode, a required
 * context with no check run.
 *
 * The read predicts GitHub's default squash message, folds its body, and lints
 * the exact explicit header/body the merge sends (`SquashCommitlint.ts`): `main`
 * is squash-only and its Commitlint range is previous-main..new-main, so a
 * squash body that fails `commitlint.config.ts` is a red on `main` that only
 * the next merge clears (ep47, 2026-10-19). A failing or missing verdict holds
 * the gate as `squash-commitlint`, in relaxed mode too.
 *
 * **Gotchas**
 *
 * A non-required red or pending check (Heavy / Coverage Regression, a
 * rate-limited Vercel deploy) is never tolerated by name alone. The caller
 * passes `--tolerate "<check>=<attribution>"` after reading the run, and the
 * attribution is echoed in the merge line so the hand-off log carries it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo } from "@beep/github/Repo";
import { outstanding, ReviewThread } from "@beep/github/ReviewThread";
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GithubAsyncMergeRequest, GithubRest, isAgentCancellableWorkflowRun } from "../../../internal/github/index.ts";
import { RepoRunContext } from "../../../internal/repo-run/index.ts";
import {
  renderYeetMergeSettlement,
  settleYeetMerge,
  YEET_MERGE_ENDPOINT_NAME,
  YeetMergeSettlement,
} from "../../Pr/internal/AsyncMerge.ts";
import { provideYeetHeadMoveClassifier } from "../../Pr/internal/HeadMove.ts";
import {
  atMergeLists,
  decideMergeGate,
  MergeGateBaseEvidence,
  MergeGateBaseRuns,
  MergeGateHold,
  MergeGateInput,
  MergeGateOptions,
  MergeGateRead,
  MergeGateTolerance,
  parseMergeGateTolerance,
  renderMergeGateDecision,
  toMergeGateCheckRun,
} from "../../Pr/internal/MergeDecision.ts";
import { readYeetReviewWindow } from "../../Pr/internal/ReviewWindow.ts";
import {
  renderSquashCommitlintVerdict,
  SquashCommitMessage,
  squashTitleDrift,
} from "../../Pr/internal/SquashCommitlint.ts";
import { headWorkflowSuites } from "../../Pr/internal/SuiteShadow.ts";
import { enforceReviewerGate, withReviewerOperatorClient } from "../../Reviewer/ReviewerRuleset.ts";
import { YeetCommandError } from "../Yeet.errors.ts";
import {
  parseYeetInheritedRedsRecord,
  provideYeetGhLogin,
  reassertProvenanceFooterAsGhLogin,
  yeetGithubFailure,
} from "./GhOps.ts";
import { hydrateYeetReadOnlyContext } from "./Handler.ts";
import { readYeetRulesetRequiredContexts } from "./Settle.ts";
import { broadcastPacketSiblings } from "./Siblings.ts";
import { readSquashCommitlint, SquashPullRequestFacts } from "./SquashCommitlint.ts";
import { yeetStackRulesBranch } from "./Stack.ts";
import {
  readYeetStackContainment,
  readYeetStackGatePlan,
  renderYeetStackLayerSuffix,
  YeetStackGatePlan,
  YeetStackMergedLayer,
  yeetStackLowerHeadDrift,
  yeetStackLowerMergeCommit,
} from "./StackGate.ts";
import type { Git } from "@beep/git/Git";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as FileSystem from "effect/FileSystem";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { GithubPullRequestRecord, GithubWorkflowRunRecord } from "../../../internal/github/index.ts";
import type { MergeGateDecision, MergeGateHoldReason, MergeGateMerge } from "../../Pr/internal/MergeDecision.ts";
import type { YeetGithubServices } from "./GhOps.ts";
import type { SquashCommitlintTarget } from "./SquashCommitlint.ts";
import type { YeetStackGateRefused, YeetStackGroup } from "./StackGate.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/MergeGate");

const AttributedCheckJson = S.fromJsonString(S.String);
const encodeAttributedCheckJson = S.encodeEffect(AttributedCheckJson);

/**
 * Decode every value of one repeatable `"<check>=<attribution>"` flag, or
 * refuse naming each malformed value before anything is read.
 *
 * **Example** (Decode the tolerances)
 *
 * ```ts
 * import { decodeAttributedCheckFlags, parseMergeGateTolerance } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * const tolerances = decodeAttributedCheckFlags("tolerate", ["Lint=flake"], parseMergeGateTolerance)
 * console.log(Effect.isEffect(tolerances)) // true
 * ```
 *
 * @param flag - The flag name, without the leading dashes, for the refusal.
 * @param values - The raw flag values.
 * @param parse - The parser for one value.
 * @returns The parsed values, or a `YeetCommandError` naming the malformed ones.
 * @category parsing
 * @since 0.0.0
 */
export const decodeAttributedCheckFlags = Effect.fnUntraced(function* <A>(
  flag: string,
  values: ReadonlyArray<string>,
  parse: (value: string) => O.Option<A>
): Effect.fn.Return<ReadonlyArray<A>, YeetCommandError> {
  const parsed = A.map(values, parse);
  const malformed = A.filter(A.zip(values, parsed), ([, value]) => O.isNone(value));
  if (A.isReadonlyArrayNonEmpty(malformed)) {
    const quoted = yield* Effect.forEach(
      malformed,
      ([value]) =>
        encodeAttributedCheckJson(value).pipe(
          Effect.mapError(YeetCommandError.new("Failed to encode a malformed attributed check."))
        ),
      { concurrency: 1 }
    );
    return yield* YeetCommandError.make({
      message: `--${flag} needs "<check name>=<attribution>"; got ${A.join(quoted, ", ")}.`,
      exitCode: 1,
    });
  }
  return A.getSomes(parsed);
});

const hold = (prNumber: number, reason: MergeGateHoldReason, detail: string): MergeGateHold =>
  MergeGateHold.make({ prNumber, reason, detail });

const sha10 = Str.slice(0, 10);

const GhCompare = S.Struct({
  merge_base_commit: S.Struct({ sha: S.String }),
  base_commit: S.Struct({ sha: S.String }),
});

const COMPARE_ROUTE = "GET /repos/{owner}/{repo}/compare/{basehead}";

const readBaseCommitRuns = (sha: string) =>
  GithubRest.use((rest) => rest.checkRuns(sha)).pipe(
    Effect.mapBoth({
      onFailure: yeetGithubFailure(`gh api base check-runs ${sha10(sha)}`),
      onSuccess: (runs) => MergeGateBaseRuns.make({ sha, checkRuns: A.map(runs, toMergeGateCheckRun) }),
    })
  );

const readMergeGatePull = (prNumber: number) =>
  GithubRest.use((rest) => rest.pullRequest(prNumber)).pipe(
    Effect.mapError(yeetGithubFailure(`gh api pulls/${prNumber}`))
  );

// The inherited-red evidence: one compare of base...head names the merge-base
// commit and the base tip; then every check run on each (one read when they
// are the same commit). Any read failing yields None, which holds an
// unattributed relaxed red (an unknown base is never green) and nothing else.
const readMergeBaseRuns = Effect.fnUntraced(function* (
  baseRef: string,
  headSha: string
): Effect.fn.Return<O.Option<MergeGateBaseEvidence>, never, GitHubClient | GithubRest | Repo> {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  return yield* client
    .requestDecoded(COMPARE_ROUTE, { owner, repo, basehead: `${baseRef}...${headSha}` }, GhCompare)
    .pipe(
      Effect.mapError(yeetGithubFailure("gh api compare base...head")),
      Effect.flatMap((compare) =>
        readBaseCommitRuns(compare.merge_base_commit.sha).pipe(
          Effect.flatMap((mergeBase) =>
            (compare.base_commit.sha === mergeBase.sha
              ? Effect.succeed(mergeBase)
              : readBaseCommitRuns(compare.base_commit.sha)
            ).pipe(Effect.map((baseTip) => MergeGateBaseEvidence.make({ mergeBase, baseTip })))
          )
        )
      ),
      Effect.asSome,
      Effect.orElseSucceed(O.none<MergeGateBaseEvidence>)
    );
});

/**
 * Read everything the gate needs for one pull request, once.
 *
 * **Details**
 *
 * REST for the pull request, its head's check runs and workflow runs (core
 * quota; a failed read fails the gate like the check runs do); the review window
 * and the base ruleset through the same readers `yeet monitor` uses; one
 * GraphQL query for the unresolved thread count; REST again for the
 * repository's squash defaults and the PR commits, from which the squash
 * message is predicted and linted. The thread read is the only call allowed to
 * fail softly, and it fails to `None`, which the decision treats as a hold; a
 * commitlint run that cannot happen is an `unavailable` verdict, held the same way.
 * `squash` picks the message linted: the one the merge sends, or GitHub's own
 * default for a stack's lower layer, which the stack merge sends none for.
 *
 * **Example** (Build the read effect)
 *
 * ```ts
 * import { readMergeGate } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof readMergeGate) // "function"
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
const readMergeGateForPull = Effect.fn("Yeet.readMergeGateForPull")(function* (
  context: RepoRunContext,
  pull: GithubPullRequestRecord,
  squash: SquashCommitlintTarget
): Effect.fn.Return<
  MergeGateRead,
  YeetCommandError,
  ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom | YeetGithubServices
> {
  const rest = yield* GithubRest;
  const reviewThreads = yield* ReviewThread;
  const prNumber = pull.number;
  const checkRuns = yield* rest.checkRuns(pull.headSha).pipe(Effect.mapError(yeetGithubFailure("gh api check-runs")));
  // The suites the check runs report into, so a check only an older run's suite reports is not read as green.
  const workflowRuns = yield* rest
    .workflowRunsForSha(pull.headSha)
    .pipe(Effect.mapError(yeetGithubFailure("gh api workflow runs")));
  // Every page of threads is read; a read that fails is unknown, never zero.
  const unresolvedThreads = yield* reviewThreads.list(prNumber).pipe(
    Effect.map((read) => O.some(outstanding(read))),
    Effect.orElseSucceed(O.none<number>)
  );
  const body = O.liftPredicate(pull.body, Str.isNonEmpty);
  // The PR's own base decides the required contexts, not the caller's --base;
  // a stack layer is gated on its trunk's rules, which GitHub evaluates at merge.
  const rulesBranch = yeetStackRulesBranch(pull);
  const rules = yield* readYeetRulesetRequiredContexts(
    RepoRunContext.make({ ...context, base: `origin/${rulesBranch}` })
  );
  const squashCommitlint = yield* readSquashCommitlint(
    context,
    SquashPullRequestFacts.make({ number: pull.number, title: pull.title, body }),
    squash
  );
  const baseRuns = yield* readMergeBaseRuns(pull.baseRef, pull.headSha);
  return MergeGateRead.make({
    prNumber: pull.number,
    title: pull.title,
    headSha: pull.headSha,
    draft: pull.draft,
    mergeableState: O.getOrElse(pull.mergeableState, () => "unknown"),
    labels: pull.labels,
    // The body record counts only on the head it was stamped for; a later push falls back to the base evidence.
    attributedChecks: parseYeetInheritedRedsRecord(pull.body).pipe(
      O.filter((record) => Str.startsWith(record.head)(pull.headSha)),
      O.map((record) => record.checks),
      O.getOrElse(A.empty<string>)
    ),
    requiredContexts: O.map(rules, ({ contexts }) => contexts),
    checkRuns: A.map(checkRuns, toMergeGateCheckRun),
    baseRuns,
    window: yield* readYeetReviewWindow({ prNumber: pull.number, headSha: pull.headSha, pull }).pipe(
      provideYeetHeadMoveClassifier(context.repoRoot)
    ),
    unresolvedThreads,
    squashCommitlint,
    readAt: yield* DateTime.now,
    workflowSuites: headWorkflowSuites(workflowRuns, pull.headSha),
  });
});

/**
 * Read the merge gate facts of one pull request.
 *
 * **Example** (Inspect the reader)
 * ```ts
 * import { readMergeGate } from "@beep/repo-cli/test/Yeet"
 * console.log(typeof readMergeGate) // function
 * ```
 * @category services
 * @since 0.0.0
 */
export const readMergeGate = Effect.fn("Yeet.readMergeGate")(function* (context: RepoRunContext, prNumber: number) {
  const pull = yield* readMergeGatePull(prNumber);
  return yield* readMergeGateForPull(context, pull, "merge-request");
});

/**
 * Result of the squash merge GitHub reported.
 *
 * **Details**
 *
 * `bypassRequested` is true only for an S11 merge that asked GitHub to bypass
 * the base's rules over the reds it recorded. `layers` is present only for a
 * stack merge: every layer the one request landed, bottom to top, each with its
 * own squash commit; the top fields then describe the top layer.
 *
 * **Example** (A confirmed merge)
 *
 * ```ts
 * import { MergeGateMerged } from "@beep/repo-cli/test/Yeet"
 *
 * const merged = MergeGateMerged.make({
 *   prNumber: 7,
 *   mergeSha: "feedface",
 *   commitTitle: "fix: x (#7)",
 *   bypassRequested: false,
 * })
 * console.log(merged.prNumber) // 7
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateMerged extends S.Opaque<MergeGateMerged, { readonly brand: unique symbol }>()(
  S.Struct({
    prNumber: S.Finite,
    mergeSha: S.String,
    commitTitle: S.NonEmptyString,
    bypassRequested: S.Boolean,
    layers: YeetStackMergedLayer.pipe(S.Array, S.optionalKey),
  }).pipe($I.annoteSchema("MergeGateMerged", { description: "The squash merge GitHub confirmed." }))
) {}

/**
 * Whether a met gate asks GitHub to bypass the base's rules.
 *
 * **Details**
 *
 * Strict merges never bypass. A relaxed (S11) merge asks for a bypass only when
 * it records at least one check that was not green or that the ruleset reads
 * as expected (shadowed), so the bypass always travels with the attributed
 * checks the S11 comment lists.
 *
 * **Example** (A strict merge sends no bypass)
 *
 * ```ts
 * import { MergeGateMerge, mergeGateRequestsBypass } from "@beep/repo-cli/test/Yeet"
 *
 * const met = MergeGateMerge.make({
 *   prNumber: 7,
 *   headSha: "abc",
 *   commitTitle: "fix: x (#7)",
 *   commitMessage: "",
 *   windowAgeSeconds: 1260,
 *   tolerated: [],
 *   relaxed: false,
 *   atMerge: [],
 * })
 * console.log(mergeGateRequestsBypass(met)) // false
 * ```
 *
 * @param decision - The met gate.
 * @returns Whether the merge request sends `bypass_rules: true`.
 * @category predicates
 * @since 0.0.0
 */
export const mergeGateRequestsBypass = (decision: MergeGateMerge): boolean =>
  decision.relaxed && A.isReadonlyArrayNonEmpty(decision.atMerge);

// The fleet reviewer gate for one pinned head, as the operator login.
const enforceMergeGateReviewer = (prNumber: number, headSha: string) =>
  enforceReviewerGate(prNumber, headSha).pipe(
    withReviewerOperatorClient(process.cwd()),
    Effect.mapError((error) => YeetCommandError.make({ message: error.message, exitCode: 1 }))
  );

/**
 * Squash-merge at the pinned head with `<title> (#n)` as the commit title,
 * through `PUT pulls/{n}/merge-async`, and wait for GitHub to settle it.
 *
 * **Details**
 *
 * GitHub evaluates the base's rules after it accepts the request, so the
 * accepted request is polled to a terminal outcome. A `failed` result holds as
 * `merge-failed` with GitHub's sentence (for example an unresolved
 * conversation); a request still pending when the poll runs out, or whose
 * result expired, holds as `merge-unsettled`. Neither is ever read as merged.
 * A request already in flight (HTTP 409) is waited on, not sent again. Strict
 * merges send `bypass_rules: false`; only {@link mergeGateRequestsBypass} sends
 * `true`.
 *
 * **Gotchas**
 *
 * The `sha` field makes GitHub refuse server-side when the head moved between
 * the read and the merge, before or after it accepts the request, so a push
 * landing in that window is never merged sight-unseen. The title has no such
 * pin, so the pull request is read again just before the request and a title
 * that no longer yields the linted header holds as `title-changed`.
 *
 * **Example** (Build the merge effect)
 *
 * ```ts
 * import { executeMergeGate } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof executeMergeGate) // "function"
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const executeMergeGate = Effect.fn("Yeet.executeMergeGate")(function* (
  decision: MergeGateMerge
): Effect.fn.Return<
  MergeGateMerged | MergeGateHold,
  YeetCommandError,
  ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom | GithubRest | FileSystem.FileSystem
> {
  yield* enforceMergeGateReviewer(decision.prNumber, decision.headSha);
  // The title read fresh at merge time must still yield the linted header (#3441).
  const fresh = yield* readMergeGatePull(decision.prNumber);
  const drift = squashTitleDrift(
    SquashCommitMessage.make({ header: decision.commitTitle, body: decision.commitMessage }),
    decision.prNumber,
    fresh.title
  );
  if (O.isSome(drift)) return hold(decision.prNumber, "title-changed", drift.value);
  const bypassRequested = mergeGateRequestsBypass(decision);
  // Send the exact header/body whose commitlint verdict admitted this decision.
  const settled = yield* settleYeetMerge(
    decision.prNumber,
    GithubAsyncMergeRequest.make({
      action: "direct_merge",
      method: "squash",
      sha: decision.headSha,
      bypassRules: bypassRequested,
      commitTitle: decision.commitTitle,
      commitMessage: decision.commitMessage,
    })
  ).pipe(Effect.mapError(yeetGithubFailure(`gh api merge-async #${decision.prNumber}`)));
  return YeetMergeSettlement.match(settled, {
    Merged: ({ sha, bypassRules }): MergeGateMerged | MergeGateHold =>
      MergeGateMerged.make({
        prNumber: decision.prNumber,
        mergeSha: sha,
        commitTitle: decision.commitTitle,
        // What the merging request sent, read back from the settlement.
        bypassRequested: bypassRules,
      }),
    Failed: () => hold(decision.prNumber, "merge-failed", renderYeetMergeSettlement(settled)),
    Unsettled: () => hold(decision.prNumber, "merge-unsettled", renderYeetMergeSettlement(settled)),
  });
});

// A stack merge: the reviewer gate on the lower layer, then the top's own merge
// (its reviewer gate and ONE strict request, which lands both layers), then the
// lower layer read back for its own squash commit. The poll names the top's
// commit only, and a lower layer that did not land is a loud failure.
const executeMergeGateStack = Effect.fnUntraced(function* (
  group: YeetStackGroup,
  lower: MergeGateMerge,
  top: MergeGateMerge
) {
  yield* enforceMergeGateReviewer(lower.prNumber, lower.headSha);
  const executed = yield* executeMergeGate(top);
  if (S.is(MergeGateHold)(executed)) return executed;
  const unsettled = (detail: string): MergeGateHold =>
    hold(
      lower.prNumber,
      "merge-unsettled",
      `#${top.prNumber} merged as ${sha10(executed.mergeSha)} through stack #${group.stackNumber}, but ${detail}; check stack #${group.stackNumber} by hand before anything else merges`
    );
  const readBack = yield* readMergeGatePull(lower.prNumber).pipe(Effect.result);
  if (Result.isFailure(readBack))
    return unsettled(`#${lower.prNumber} could not be read back (${readBack.failure.message})`);
  const lowerCommit = yeetStackLowerMergeCommit(group.lower, readBack.success);
  if (Result.isFailure(lowerCommit)) return unsettled(lowerCommit.failure);
  const drift = yeetStackLowerHeadDrift(group.lower, readBack.success);
  if (O.isSome(drift)) yield* Console.error(`[yeet] WARNING: ${drift.value}`);
  const layer = (gated: MergeGateMerge, position: number, mergeSha: string) =>
    YeetStackMergedLayer.make({
      stackNumber: group.stackNumber,
      position,
      prNumber: gated.prNumber,
      mergeSha,
      commitTitle: gated.commitTitle,
    });
  return MergeGateMerged.make({
    ...executed,
    layers: [
      layer(lower, group.lower.position, lowerCommit.success),
      layer(top, group.top.position, executed.mergeSha),
    ],
  });
});

/**
 * **Details**
 *
 * `alone` (default false) lets a stack layer with an open layer above it merge
 * by itself; GitHub then force-pushes the layer above onto the trunk.
 *
 * **Example** (Describe one run)
 *
 * ```ts
 * import { MergeGateRunOptions } from "@beep/repo-cli/test/Yeet"
 *
 * const run = MergeGateRunOptions.make({
 *   prNumber: 7,
 *   wantSha: "abc",
 *   tolerate: [],
 *   forceWindow: false,
 *   relaxed: false,
 *   dryRun: true,
 * })
 * console.log(run.dryRun) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateRunOptions extends S.Opaque<MergeGateRunOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    prNumber: S.Finite,
    wantSha: S.NonEmptyString,
    tolerate: S.Array(MergeGateTolerance),
    forceWindow: S.Boolean,
    relaxed: S.Boolean,
    dryRun: S.Boolean,
    alone: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
  }).pipe($I.annoteSchema("MergeGateRunOptions", { description: "One merge-gate invocation." }))
) {}

// Best-effort steps after a merge print a warning and never fail the command:
// the merge already happened.
const warnAfterMerge = (what: string) => (error: YeetCommandError) =>
  Console.error(`[yeet] warning: ${what} failed after the merge; continuing: ${error.message}`);

/**
 * The line `yeet merge-gate` prints for a confirmed merge: the merge sha, the
 * endpoint that merged it, and whether a rules bypass was requested.
 *
 * **Example** (A strict merge)
 *
 * ```ts
 * import { MergeGateMerged, renderMergeGateMergedLine } from "@beep/repo-cli/test/Yeet"
 *
 * const line = renderMergeGateMergedLine(
 *   MergeGateMerged.make({
 *     prNumber: 7,
 *     mergeSha: "feedfacefeedface",
 *     commitTitle: "fix: x (#7)",
 *     bypassRequested: false,
 *   })
 * )
 * console.log(line) // 'MERGED #7 -> feedfacefe "fix: x (#7)" via merge-async'
 * ```
 *
 * @param merged - The confirmed merge.
 * @returns The rendered line, without the `[yeet]` prefix.
 * @category formatting
 * @since 0.0.0
 */
export const renderMergeGateMergedLine = (merged: MergeGateMerged): string =>
  `MERGED #${merged.prNumber} -> ${Str.slice(0, 10)(merged.mergeSha)} "${merged.commitTitle}" via ${YEET_MERGE_ENDPOINT_NAME}${
    merged.bypassRequested ? ", rules bypass requested (S11)" : ""
  }`;

/**
 * The lines `yeet merge-gate` prints for a confirmed merge: one for a single
 * pull request, one per layer for a stack merge, lower layer first.
 *
 * **Details**
 *
 * Each layer's line names its own squash commit and ends with its place in the
 * stack; the bypass flag is the one request's.
 *
 * **Example** (A single pull request prints one line)
 *
 * ```ts
 * import { MergeGateMerged, renderMergeGateMergedLines } from "@beep/repo-cli/test/Yeet"
 *
 * const lines = renderMergeGateMergedLines(
 *   MergeGateMerged.make({
 *     prNumber: 7,
 *     mergeSha: "feedfacefeedface",
 *     commitTitle: "fix: x (#7)",
 *     bypassRequested: false,
 *   })
 * )
 * console.log(lines.length) // 1
 * ```
 *
 * @param merged - The confirmed merge.
 * @returns The rendered lines, without the `[yeet]` prefix.
 * @category formatting
 * @since 0.0.0
 */
export const renderMergeGateMergedLines = (merged: MergeGateMerged): ReadonlyArray<string> =>
  O.match(O.fromUndefinedOr(merged.layers), {
    onNone: () => [renderMergeGateMergedLine(merged)],
    onSome: A.map(
      (layer) =>
        `${renderMergeGateMergedLine(
          MergeGateMerged.make({
            prNumber: layer.prNumber,
            mergeSha: layer.mergeSha,
            commitTitle: layer.commitTitle,
            bypassRequested: merged.bypassRequested,
          })
        )}${renderYeetStackLayerSuffix(layer)}`
    ),
  });

const s11MergeComment = (decision: MergeGateMerge, merged: MergeGateMerged, windowForced: boolean): string =>
  A.join(
    [
      `yeet merge-gate (S11): merged ${Str.slice(0, 10)(decision.headSha)} as ${Str.slice(0, 10)(merged.mergeSha)} via ${YEET_MERGE_ENDPOINT_NAME}${
        merged.bypassRequested ? ", with a rules bypass requested over the checks below" : ", with no rules bypass"
      }.`,
      ...atMergeLists(decision.atMerge),
      `Merged under operator ruling S11 (AGENTS.md "Mergeable"): threads addressed, no conflict, ${
        windowForced ? "review window forced (a fix that unblocks main)" : "review window elapsed"
      }. Owner: \`bun run beep yeet sweep --retire\` from the lane.`,
    ],
    "\n\n"
  );

const postS11MergeComment = Effect.fn("Yeet.postS11MergeComment")(function* (
  decision: MergeGateMerge,
  merged: MergeGateMerged,
  windowForced: boolean
) {
  yield* GithubRest.use((rest) =>
    rest.createIssueComment(decision.prNumber, s11MergeComment(decision, merged, windowForced))
  ).pipe(Effect.mapError(yeetGithubFailure(`gh api comment #${decision.prNumber}`)));
  yield* Console.log(`[yeet] recorded the S11 merge in a comment on #${decision.prNumber}`);
});

// Only non-terminal pull-request runs on the merged head are cancelled; a push
// run on the same sha (a `refs/heads/main` run) is never cancelled. Listing and
// each cancellation are independently best effort after the merge.
const cancelMergedHeadRuns = Effect.fn("Yeet.cancelMergedHeadRuns")(function* (headSha: string) {
  const rest = yield* GithubRest;
  const runs = yield* rest.workflowRunsForSha(headSha).pipe(
    Effect.mapError(yeetGithubFailure("gh api merged head runs")),
    Effect.catch((error) =>
      warnAfterMerge("listing the merged head's workflow runs")(error).pipe(
        Effect.as(A.empty<GithubWorkflowRunRecord>())
      )
    )
  );
  const runIds = A.dedupe(
    A.map(
      A.filter(
        runs,
        (run) => run.headSha === headSha && run.status !== "completed" && isAgentCancellableWorkflowRun(run)
      ),
      (run) => run.id
    )
  );
  const [cancelled, failures] = yield* Effect.partition(runIds, (runId) =>
    rest.cancelWorkflowRun(runId).pipe(Effect.mapError(yeetGithubFailure(`gh api cancel run ${runId}`)))
  );
  yield* Effect.forEach(failures, warnAfterMerge("cancelling a leftover workflow run"), {
    concurrency: 1,
    discard: true,
  });
  yield* Console.log(
    `[yeet] cancelled ${A.length(cancelled)} of ${A.length(runIds)} active workflow run(s) on ${Str.slice(0, 10)(headSha)}`
  );
});

/**
 * Read, decide, print, and merge unless the gate held or `--dry-run` was passed.
 *
 * **Details**
 *
 * The predicted squash message's commitlint verdict is printed first, for
 * every outcome, so the hand-off log shows what GitHub would have written. A
 * hold exits non-zero with the routed reason so a background waiter can
 * loop on it; a merge prints the merge sha and any tolerated attribution (a
 * relaxed merge prints its at-merge lists instead). The
 * window override is printed whenever it was used. After a relaxed (S11)
 * merge it posts one PR comment recording the checks that were not green and
 * cancels the merged head's active workflow runs across all pages. After any
 * merge of a PR that touched `goals/<slug>/**` it comments on every other open
 * PR on that packet with the merged sibling and its predicted conflicting
 * files (B2, 2026-11-05). All three are best effort, so a failure prints a
 * warning and the command still succeeds. A dry run does none of them.
 *
 * A stacked pull request is gated by its merge scope first. A layer with an
 * open layer above it holds as `stack-below-top` unless `alone` is set; the top
 * of a two-layer group gates the lower layer too (trunk rules, GitHub's default
 * squash message, the head the stack listed), then the top, then that the top
 * contains the lower head, and lands both with one strict request on the top,
 * printing one merged line per layer. `relaxed` on a group holds as
 * `stack-relaxed`; an unknown or too deep stack holds too.
 *
 * **Example** (Build the gate effect)
 *
 * ```ts
 * import { runMergeGate } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof runMergeGate) // "function"
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const runMergeGate = Effect.fn("Yeet.runMergeGate")(function* (
  context: RepoRunContext,
  options: MergeGateRunOptions
): Effect.fn.Return<
  MergeGateDecision,
  YeetCommandError,
  ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom | FileSystem.FileSystem | Git
> {
  return yield* runMergeGateAsGhLogin(context, options).pipe(provideYeetGhLogin(context.repoRoot));
});

const failMergeGateHold = Effect.fnUntraced(function* (held: MergeGateHold) {
  yield* Console.log(`[yeet] ${renderMergeGateDecision(held)}`);
  return yield* YeetCommandError.make({ message: renderMergeGateDecision(held), exitCode: 1 });
});

// A stacked pull request the gate does not merge as a single one. A refused
// layout holds before any layer is decided. A group reads the lower layer with
// the same reader (trunk rules, GitHub's default squash message), decides both
// layers strictly with the same clock and flags, lower layer first, requires
// the top to contain the lower head, and lands both with one request on the top.
// `gated` is the read of the pull request the caller named: the top of a group.
const runMergeGateStack = Effect.fnUntraced(function* (
  context: RepoRunContext,
  options: MergeGateRunOptions,
  gated: MergeGateRead,
  plan: YeetStackGateRefused | YeetStackGroup
) {
  if (YeetStackGatePlan.guards.Refused(plan)) {
    return yield* failMergeGateHold(hold(gated.prNumber, plan.reason, plan.detail));
  }
  const group = plan;
  const lowerRead = yield* readMergeGatePull(group.lower.number).pipe(
    Effect.flatMap((pull) => readMergeGateForPull(context, pull, "github-default"))
  );
  yield* Console.log(
    `[yeet] squash-commitlint #${lowerRead.prNumber} (GitHub's default, stack #${group.stackNumber} layer ${group.lower.position}): ${renderSquashCommitlintVerdict(lowerRead.squashCommitlint.verdict)} (header "${lowerRead.squashCommitlint.message.header}")`
  );
  const decide = (read: MergeGateRead, wantSha: string) =>
    decideMergeGate(
      MergeGateInput.make({
        read,
        options: MergeGateOptions.make({
          wantSha,
          now: gated.readAt,
          tolerate: options.tolerate,
          forceWindow: options.forceWindow,
          relaxed: false,
        }),
      })
    );
  const lower = decide(lowerRead, group.lower.headSha);
  const top = decide(gated, options.wantSha);
  const forced = options.forceWindow ? " (review window forced)" : "";
  yield* Console.log(`[yeet] ${renderMergeGateDecision(lower)}${forced}`);
  yield* Console.log(`[yeet] ${renderMergeGateDecision(top)}${forced}`);
  if (lower._tag === "hold") {
    return yield* YeetCommandError.make({ message: renderMergeGateDecision(lower), exitCode: 1 });
  }
  if (top._tag === "hold") {
    return yield* YeetCommandError.make({ message: renderMergeGateDecision(top), exitCode: 1 });
  }
  const outOfDate = yield* readYeetStackContainment(group, gated.headSha);
  if (O.isSome(outOfDate)) {
    return yield* failMergeGateHold(hold(top.prNumber, outOfDate.value.reason, outOfDate.value.detail));
  }
  if (options.dryRun) {
    yield* Console.log(
      `[yeet] dry run: would squash-merge stack #${group.stackNumber} with one request on #${top.prNumber}: #${lower.prNumber} as "${lower.commitTitle}" (GitHub's default) and #${top.prNumber} as "${top.commitTitle}"`
    );
    return top;
  }
  const executed = yield* executeMergeGateStack(group, lower, top);
  if (S.is(MergeGateHold)(executed)) return yield* failMergeGateHold(executed);
  yield* Effect.forEach(renderMergeGateMergedLines(executed), (line) => Console.log(`[yeet] ${line}`), {
    concurrency: 1,
    discard: true,
  });
  // B2 (2026-11-05), once per layer the stack merge landed.
  yield* Effect.forEach(
    O.getOrElse(O.fromUndefinedOr(executed.layers), A.empty<YeetStackMergedLayer>),
    (layer) =>
      broadcastPacketSiblings(context, layer.prNumber, layer.mergeSha).pipe(
        Effect.catch(warnAfterMerge("the packet sibling broadcast"))
      ),
    { concurrency: 1, discard: true }
  );
  return top;
});

const runMergeGateAsGhLogin = Effect.fnUntraced(function* (context: RepoRunContext, options: MergeGateRunOptions) {
  const pull = yield* readMergeGatePull(options.prNumber);
  const read = yield* readMergeGateForPull(context, pull, "merge-request");
  yield* Console.log(
    `[yeet] squash-commitlint #${read.prNumber}: ${renderSquashCommitlintVerdict(read.squashCommitlint.verdict)} (header "${read.squashCommitlint.message.header}")`
  );
  // A stacked pull request may not be a single merge; a failed stack read is a hold, never `Single`.
  const plan = yield* readYeetStackGatePlan(pull, { alone: options.alone, relaxed: options.relaxed });
  if (!YeetStackGatePlan.guards.Single(plan)) return yield* runMergeGateStack(context, options, read, plan);
  const decision = decideMergeGate(
    MergeGateInput.make({
      read,
      options: MergeGateOptions.make({
        wantSha: options.wantSha,
        now: read.readAt,
        tolerate: options.tolerate,
        forceWindow: options.forceWindow,
        relaxed: options.relaxed,
      }),
    })
  );
  yield* Console.log(
    `[yeet] ${renderMergeGateDecision(decision)}${options.forceWindow ? " (review window forced)" : ""}`
  );
  if (decision._tag === "hold") {
    return yield* YeetCommandError.make({ message: renderMergeGateDecision(decision), exitCode: 1 });
  }
  if (options.dryRun) {
    yield* Console.log(`[yeet] dry run: would squash-merge #${decision.prNumber} as "${decision.commitTitle}"`);
    return decision;
  }
  const executed = yield* executeMergeGate(decision);
  if (S.is(MergeGateHold)(executed)) {
    yield* Console.log(`[yeet] ${renderMergeGateDecision(executed)}`);
    return yield* YeetCommandError.make({ message: renderMergeGateDecision(executed), exitCode: 1 });
  }
  const merged = executed;
  yield* Console.log(`[yeet] ${renderMergeGateMergedLine(merged)}`);
  if (decision.relaxed) {
    yield* postS11MergeComment(decision, merged, options.forceWindow).pipe(
      Effect.catch(warnAfterMerge("the S11 merge comment"))
    );
    yield* cancelMergedHeadRuns(decision.headSha);
  }
  // B2 (2026-11-05): every open PR on a goal packet this merge touched is told to merge main now.
  yield* broadcastPacketSiblings(context, merged.prNumber, merged.mergeSha).pipe(
    Effect.catch(warnAfterMerge("the packet sibling broadcast"))
  );
  return decision;
});

/**
 * The `yeet merge-gate` flags as the CLI parses them, before `--tolerate` is decoded.
 *
 * **Example** (Describe an invocation)
 *
 * ```ts
 * import { MergeGateCommandOptions } from "@beep/repo-cli/test/Yeet"
 *
 * const options = MergeGateCommandOptions.make({
 *   base: "origin/main",
 *   head: "HEAD",
 *   packetDir: ".beep/yeet",
 *   pr: 1459,
 *   sha: "212fe39b4f",
 *   tolerate: [],
 *   forceWindow: false,
 *   relaxed: false,
 *   dryRun: true,
 * })
 * console.log(options.pr) // 1459
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateCommandOptions extends S.Opaque<MergeGateCommandOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    base: S.String,
    head: S.String,
    packetDir: S.String,
    pr: S.Finite,
    sha: S.String,
    tolerate: S.Array(S.String),
    forceWindow: S.Boolean,
    relaxed: S.Boolean,
    dryRun: S.Boolean,
    alone: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
  }).pipe(
    $I.annoteSchema("MergeGateCommandOptions", {
      description: "Parsed yeet merge-gate flags before tolerances are decoded.",
    })
  )
) {}

// The last Yeet touch before the merge puts back a provenance footer that a
// body rewrite dropped. It records no session row (this checkout may not own the
// pull request), and a dry run writes nothing.
const provenanceFooterBeforeMerge = <E, R>({
  dryRun,
  reassert,
}: {
  readonly dryRun: boolean;
  readonly reassert: Effect.Effect<unknown, E, R>;
}): Effect.Effect<void, E, R> => (dryRun ? Effect.void : Effect.asVoid(reassert));

/**
 * Run the merge gate's provenance re-assert unless the run is a dry run.
 *
 * **Example** (Skip the re-assert on a dry run)
 *
 * ```ts
 * import { provenanceFooterBeforeMergeForTesting } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * Effect.runSync(provenanceFooterBeforeMergeForTesting({ dryRun: true, reassert: Effect.die("not run") }))
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const provenanceFooterBeforeMergeForTesting = provenanceFooterBeforeMerge;

/**
 * Run `yeet merge-gate`: decode the tolerances, resolve the repo root, gate, and merge.
 *
 * **Details**
 *
 * Unlike `yeet merge`, which merges the current branch's pull request and
 * sweeps the clone, this takes any pull request number and never sweeps: the
 * owning session retires its own lane after the orchestrator reports the
 * merge. A malformed `--tolerate` is refused before anything is read. Outside
 * `--dry-run` it first re-asserts the pull request's provenance footer from the
 * local registry rows, which only warns when it cannot.
 *
 * **Example** (Build the command effect)
 *
 * ```ts
 * import { runYeetMergeGate } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof runYeetMergeGate) // "function"
 * ```
 *
 * @param options - The parsed command flags.
 * @returns Nothing; a hold fails with the routed reason.
 * @category workflows
 * @since 0.0.0
 */
export const runYeetMergeGate = Effect.fn("Yeet.runMergeGateCommand")(function* (options: MergeGateCommandOptions) {
  const tolerate = yield* decodeAttributedCheckFlags("tolerate", options.tolerate, parseMergeGateTolerance);
  const context = yield* hydrateYeetReadOnlyContext(options);
  yield* provenanceFooterBeforeMerge({
    dryRun: options.dryRun,
    reassert: reassertProvenanceFooterAsGhLogin(context, options.pr),
  });
  yield* runMergeGate(
    context,
    MergeGateRunOptions.make({
      prNumber: options.pr,
      wantSha: options.sha,
      tolerate,
      forceWindow: options.forceWindow,
      relaxed: options.relaxed,
      dryRun: options.dryRun,
      alone: options.alone,
    })
  );
});
