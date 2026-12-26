/**
 * The merge decision: one pull request, read at a pinned head, merges or is
 * held on its first unmet criterion of AGENTS.md "Mergeable".
 *
 * **Details**
 *
 * The decision is a pure function of a {@link MergeGateRead}, so it can be
 * tested from recorded GitHub payloads. Every unknown fails closed: an
 * unreadable ruleset, a thread count that did not come back, an unknown review
 * window, a commitlint run that gave no verdict, and, in strict mode, a
 * required context with no check run.
 *
 * The read also lists the head's workflow runs, because the base ruleset reads
 * only the newest run's check suite per workflow file and event: a check run in
 * an older run's suite does not count there, however new its id (#3133,
 * 2026-11-12). The gate drops a required context's runs there before it takes
 * the newest run per name, so red, pending and green are judged on the run
 * GitHub reads; an optional check, which the ruleset does not read, keeps its
 * newest run over every suite, so a red in a replaced suite still holds in
 * strict mode and is recorded in relaxed mode. A
 * required check left with no counted run is judged by its newest hidden copy
 * (`SuiteShadow.ts`), never dropped: a red copy is a red, held in strict mode
 * and sent through the own-red check in relaxed mode like a live one; a green
 * copy reads as "expected", so strict mode holds it as `required-shadowed` and
 * `--relaxed` records it with an attribution and requests the rules bypass;
 * a copy or replacing run still going is pending.
 *
 * **Gotchas**
 *
 * A non-required red or pending check (Heavy / Coverage Regression, a
 * rate-limited Vercel deploy) is never tolerated by name alone. The caller
 * passes `--tolerate "<check>=<attribution>"` after reading the run, and the
 * attribution is echoed in the merge line so the hand-off log carries it.
 *
 * `--relaxed` is the S11 merge (operator ruling 2026-10-09, AGENTS.md
 * "Mergeable"): no pending check holds and no inherited red holds, required
 * ones included, but the structural, ruleset, window and thread holds stay,
 * and a head on which not one required context has run still holds. Since
 * 2026-11-02 a red the PR introduced holds as `own-red`: the same required
 * check is a completed success on the merge-base commit or on the base tip
 * (`compare/base...head`, then each commit's check runs) and nothing
 * attributes it (`--tolerate`, the body's "Inherited reds (S11)" section
 * stamped with this head, the `unblocks-main` label).
 * Every check that was not green is recorded with its
 * attribution in the merge line and in a PR comment, and the merged head's
 * leftover workflow runs are cancelled.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import { identity } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { BEHIND_GATE, GATE_CHECK, withChecksBehindGate } from "./BehindGate.ts";
import { MergeGateCheckRun, mergeGateGoodConclusion } from "./MergeGate.schemas.ts";
import { renderYeetReviewWindow, YeetReviewWindow } from "./ReviewWindow.ts";
import { renderSquashCommitlintVerdict, SquashCommitlintReport } from "./SquashCommitlint.ts";
import {
  gateCountsCheck,
  HeadWorkflowSuitesField,
  hiddenRequiredAttribution,
  hiddenRequiredChecksOf,
  renderHiddenRequiredChecks,
  SHADOWED_REQUIRED_REMEDY,
} from "./SuiteShadow.ts";
import type { GithubCheckRunRecord } from "../../../internal/github/GithubRest.ts";
import type { HeadCheckVerdict, HiddenRequiredCheck, HiddenRequiredState } from "./SuiteShadow.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/MergeGate");

/**
 * A check the orchestrator tolerates red or pending, with the attribution that
 * justifies it: non-required checks only, unless the gate is `--relaxed` (S11),
 * where it attributes required checks too.
 *
 * **Example** (Tolerate an inherited coverage red)
 *
 * ```ts
 * import { MergeGateTolerance } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * const tolerance = MergeGateTolerance.make({
 *   check: "Heavy / Coverage Regression",
 *   attribution: "inherited: red on main since 2c1cb448ba, fix in #1477",
 * })
 * console.log(tolerance.check)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateTolerance extends S.Opaque<MergeGateTolerance, { readonly brand: unique symbol }>()(
  S.Struct({ check: S.NonEmptyString, attribution: S.NonEmptyString }).pipe(
    $I.annoteSchema("MergeGateTolerance", {
      description:
        "A check tolerated red or pending with its attribution: non-required only, unless the gate is relaxed (S11).",
    })
  )
) {}

/**
 * Build a parser for one `"<check>=<attribution>"` flag value: split on the
 * first `=`, trim both sides, refuse an empty side. `--tolerate` and
 * `yeet ready --inherited` share this form.
 *
 * **Example** (Parse an attributed check into a tolerance)
 *
 * ```ts
 * import { MergeGateTolerance, parseAttributedCheck } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import * as O from "effect/Option"
 *
 * const parse = parseAttributedCheck((fields) => MergeGateTolerance.make(fields))
 * console.log(O.getOrThrow(parse("Lint = red on main since 2c1cb448ba")).check) // "Lint"
 * console.log(O.isNone(parse("Lint"))) // true
 * ```
 *
 * @param make - Builds the model from the trimmed check name and attribution.
 * @returns A parser that yields none when there is no `=` or either side is empty.
 * @category parsing
 * @since 0.0.0
 */
export const parseAttributedCheck =
  <A>(make: (fields: { readonly check: string; readonly attribution: string }) => A) =>
  (value: string): O.Option<A> =>
    Str.indexOf("=")(value).pipe(
      O.map((separator) => ({
        check: Str.trim(Str.slice(0, separator)(value)),
        attribution: Str.trim(Str.slice(separator + 1)(value)),
      })),
      O.filter(({ check, attribution }) => Str.isNonEmpty(check) && Str.isNonEmpty(attribution)),
      O.map(make)
    );

/**
 * Parse one `--tolerate "<check>=<attribution>"` argument.
 *
 * **Example** (Parse a tolerance)
 *
 * ```ts
 * import { parseMergeGateTolerance } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(parseMergeGateTolerance("Heavy / Coverage Regression=inherited from main"))) // true
 * console.log(O.isNone(parseMergeGateTolerance("Heavy / Coverage Regression"))) // true
 * ```
 *
 * @param value - One `--tolerate` argument.
 * @returns The tolerance, or none when the form is wrong.
 * @category models
 * @since 0.0.0
 */
export const parseMergeGateTolerance = parseAttributedCheck((fields) => MergeGateTolerance.make(fields));

/**
 * Whether a check that did not hold an S11 merge was red, still pending, or
 * shadowed: green only in a check suite a newer run of the same workflow and
 * event replaced, so the base ruleset reads it as expected.
 *
 * **Example** (Narrow a state)
 *
 * ```ts
 * import { MergeGateCheckState } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * console.log(MergeGateCheckState.is.red("red")) // true
 * console.log(MergeGateCheckState.is.shadowed("shadowed")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MergeGateCheckState = LiteralKit(["red", "pending", "shadowed"]).pipe(
  $I.annoteSchema("MergeGateCheckState", {
    description: "Whether a check that was not green at an S11 merge was red, still pending, or shadowed.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type MergeGateCheckState = typeof MergeGateCheckState.Type;

/**
 * **Details**
 *
 * `required` is membership in the base ruleset's contexts; `attribution` is
 * the matching `--tolerate` text, else the evidence the gate has (the base
 * runs for a red, the newest hidden copy and the run that replaced its suite
 * for a shadowed or pending hidden check), else
 * {@link MERGE_GATE_S11_DEFAULT_ATTRIBUTION}.
 *
 * **Example** (A required red recorded at merge)
 *
 * ```ts
 * import { MergeGateCheckAtMerge } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * const entry = MergeGateCheckAtMerge.make({
 *   check: "Lint",
 *   state: "red",
 *   required: true,
 *   attribution: "inherited: red on main since 2c1cb448ba, fix in #1477",
 * })
 * console.log(entry.state) // "red"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateCheckAtMerge extends S.Opaque<MergeGateCheckAtMerge, { readonly brand: unique symbol }>()(
  S.Struct({
    check: S.NonEmptyString,
    state: MergeGateCheckState,
    required: S.Boolean,
    attribution: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("MergeGateCheckAtMerge", {
      description: "One check that was not green when an S11 merge went through, with its attribution.",
    })
  )
) {}

/**
 * The attribution an S11 merge records for a check no `--tolerate` named.
 *
 * **Example** (Read the default attribution)
 *
 * ```ts
 * import { MERGE_GATE_S11_DEFAULT_ATTRIBUTION } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * console.log(MERGE_GATE_S11_DEFAULT_ATTRIBUTION.startsWith("S11:")) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const MERGE_GATE_S11_DEFAULT_ATTRIBUTION = "S11: unattributed at merge; the same-day fix PR burns it down";

/**
 * The label that marks a pull request as the one fix for a red `main`: under
 * S11 every red on it is inherited by definition, so the gate merges over them.
 *
 * **Example** (Read the label)
 *
 * ```ts
 * import { MERGE_GATE_UNBLOCKS_MAIN_LABEL } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * console.log(MERGE_GATE_UNBLOCKS_MAIN_LABEL) // "unblocks-main"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const MERGE_GATE_UNBLOCKS_MAIN_LABEL = "unblocks-main";

/**
 * The label an owner puts on a pull request it will merge itself: the gate
 * holds it as `owner-hold` in both modes, and the gate table never offers it.
 *
 * **Example** (Read the label)
 *
 * ```ts
 * import { MERGE_GATE_OWNER_HOLD_LABEL } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * console.log(MERGE_GATE_OWNER_HOLD_LABEL) // "owner-merge-hold"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const MERGE_GATE_OWNER_HOLD_LABEL = "owner-merge-hold";

/**
 * The check runs on one commit of the pull request's base branch, reduced to
 * the latest per name by the gate.
 *
 * **Example** (A green base)
 *
 * ```ts
 * import { MergeGateBaseRuns } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import { MergeGateCheckRun } from "@beep/repo-cli/commands/Pr/internal/MergeGate.schemas"
 *
 * const base = MergeGateBaseRuns.make({
 *   sha: "2c1cb448ba0000000000000000000000000000ab",
 *   checkRuns: [MergeGateCheckRun.make({ id: 1, name: "Lint", status: "completed", conclusion: "success" })],
 * })
 * console.log(base.checkRuns.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateBaseRuns extends S.Opaque<MergeGateBaseRuns, { readonly brand: unique symbol }>()(
  S.Struct({ sha: S.NonEmptyString, checkRuns: S.Array(MergeGateCheckRun) }).pipe(
    $I.annoteSchema("MergeGateBaseRuns", {
      description: "The check runs on one base-branch commit, half of the inherited-red evidence.",
    })
  )
) {}

/**
 * The evidence that tells a red the PR inherited from one it introduced: the
 * check runs on the merge-base commit and on the base branch tip.
 *
 * **Details**
 *
 * Both come from one `compare/<base>...<head>` read (`merge_base_commit` and
 * `base_commit`). Hosted CI tests `refs/pull/N/merge`, the head on the base
 * tip at run time, so neither commit alone is what CI saw: a `main` red at
 * the merge-base that was fixed later would excuse a red the PR now causes, and
 * a `main` red introduced after the merge-base would read as the PR's own. A
 * red is inherited only when the check is not a completed success on both
 * commits; green on either makes it the PR's own. When the PR is up to date
 * with its base the two are the same commit.
 *
 * **Example** (An up-to-date PR)
 *
 * ```ts
 * import { MergeGateBaseEvidence, MergeGateBaseRuns } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * const base = MergeGateBaseRuns.make({ sha: "2c1cb448ba0000000000000000000000000000ab", checkRuns: [] })
 * console.log(MergeGateBaseEvidence.make({ mergeBase: base, baseTip: base }).baseTip.sha === base.sha) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateBaseEvidence extends S.Opaque<MergeGateBaseEvidence, { readonly brand: unique symbol }>()(
  S.Struct({ mergeBase: MergeGateBaseRuns, baseTip: MergeGateBaseRuns }).pipe(
    $I.annoteSchema("MergeGateBaseEvidence", {
      description: "Check runs on the merge-base commit and the base tip: the inherited-red evidence.",
    })
  )
) {}

/**
 * Everything the gate decides on, read once from GitHub at a point in time.
 *
 * **Details**
 *
 * `requiredContexts` is `None` when the base ruleset could not be read;
 * `unresolvedThreads` is `None` when the GraphQL thread read failed or was
 * truncated; `window` is `unknown` when the review-window reads failed;
 * `squashCommitlint` carries an `unavailable` verdict when commitlint could not
 * judge the predicted squash message; `baseRuns` is `None` when the merge-base
 * commit, the base tip or their check runs could not be read. Each unknown
 * holds the gate rather than reading as "nothing to worry about". `labels` are
 * the PR's label names and `attributedChecks` the check names its body
 * attributes in the "Inherited reds (S11)" section, counted only when that
 * section is stamped with this head; both feed the relaxed gate's
 * inherited-versus-own distinction. `workflowSuites` are the head's workflow
 * runs with their check suites, from which the gate finds required checks a
 * newer run of the same workflow and event shadows; it defaults to none
 * listed, which shadows nothing.
 *
 * **Example** (Build a read)
 *
 * ```ts
 * import { MergeGateRead } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import { SquashCommitlintPass, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option"
 *
 * const read = MergeGateRead.make({
 *   prNumber: 1459,
 *   title: "feat(ciops): P2 projection",
 *   headSha: "212fe39b4f0000000000000000000000000000ab",
 *   draft: false,
 *   mergeableState: "clean",
 *   labels: [],
 *   attributedChecks: [],
 *   requiredContexts: O.some(["Lint"]),
 *   checkRuns: [],
 *   baseRuns: O.none(),
 *   window: { _tag: "elapsed", anchor: "ready-for-review", anchoredAt: "2026-10-06T08:00:52Z", windowMs: 1200000 },
 *   unresolvedThreads: O.some(0),
 *   squashCommitlint: {
 *     message: SquashCommitMessage.make({ header: "feat(ciops): P2 projection (#1459)", body: "" }),
 *     verdict: SquashCommitlintPass.make({}),
 *   },
 *   readAt: DateTime.makeUnsafe(0),
 * })
 * console.log(read.prNumber) // 1459
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateRead extends S.Opaque<MergeGateRead, { readonly brand: unique symbol }>()(
  S.Struct({
    prNumber: S.Finite,
    title: S.String,
    headSha: S.NonEmptyString,
    draft: S.Boolean,
    mergeableState: S.String,
    labels: S.Array(S.String),
    attributedChecks: S.Array(S.NonEmptyString),
    requiredContexts: S.NonEmptyString.pipe(S.Array, S.Option),
    checkRuns: S.Array(MergeGateCheckRun),
    baseRuns: S.Option(MergeGateBaseEvidence),
    window: YeetReviewWindow,
    unresolvedThreads: S.Option(S.Finite),
    squashCommitlint: SquashCommitlintReport,
    readAt: S.DateTimeUtcFromString,
    workflowSuites: HeadWorkflowSuitesField,
  }).pipe($I.annoteSchema("MergeGateRead", { description: "The pull request facts the merge gate decides on." }))
) {}

/**
 * Why the gate held, as a closed domain so a caller can route each hold.
 *
 * **Example** (Narrow a reason)
 *
 * ```ts
 * import { MergeGateHoldReason } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * console.log(MergeGateHoldReason.is["review-window-open"]("review-window-open")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MergeGateHoldReason = LiteralKit([
  "head-moved",
  "draft",
  "owner-hold",
  "conflicting",
  "mergeable-unknown",
  "base-not-main",
  "stacked",
  "reviewer-required",
  "squash-commitlint",
  "required-contexts-unknown",
  "required-pending",
  "required-red",
  "required-shadowed",
  "own-red",
  "base-runs-unknown",
  "pending",
  "red",
  "review-window-unknown",
  "review-window-open",
  "threads-unknown",
  "threads-unresolved",
  "merge-failed",
  "merge-unsettled",
  "title-changed",
  "stack-unknown",
  "stack-too-deep",
  "stack-below-top",
  "stack-relaxed",
  "stack-out-of-date",
]).pipe($I.annoteSchema("MergeGateHoldReason", { description: "An unmet merge-gate criterion." }));

/**
 * @category models
 * @since 0.0.0
 */
export type MergeGateHoldReason = typeof MergeGateHoldReason.Type;

/**
 * The gate held: nothing is merged, and the reason is routed to whoever owns it.
 *
 * **Example** (A routed hold)
 *
 * ```ts
 * import { MergeGateHold } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * const held = MergeGateHold.make({ prNumber: 7, reason: "draft", detail: "still draft" })
 * console.log(held._tag) // "hold"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateHold extends S.Opaque<MergeGateHold, { readonly brand: unique symbol }>()(
  S.TaggedStruct("hold", { prNumber: S.Finite, reason: MergeGateHoldReason, detail: S.NonEmptyString }).pipe(
    $I.annoteSchema("MergeGateHold", { description: "The merge gate refused on its first unmet criterion." })
  )
) {}

/**
 * The gate is met: merge at this head with this linted squash title and body.
 *
 * **Details**
 *
 * `atMerge` lists every check that was not green when a `relaxed` (S11) gate
 * was met, required first and then by name; it is empty when not relaxed.
 *
 * **Example** (A met gate)
 *
 * ```ts
 * import { MergeGateMerge } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * const met = MergeGateMerge.make({
 *   prNumber: 7,
 *   headSha: "abc",
 *   commitTitle: "fix: x (#7)",
 *   commitMessage: "The exact linted body.",
 *   windowAgeSeconds: 1260,
 *   tolerated: [],
 *   relaxed: false,
 *   atMerge: [],
 * })
 * console.log(met._tag) // "merge"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateMerge extends S.Opaque<MergeGateMerge, { readonly brand: unique symbol }>()(
  S.TaggedStruct("merge", {
    prNumber: S.Finite,
    headSha: S.NonEmptyString,
    commitTitle: S.NonEmptyString,
    commitMessage: S.String,
    windowAgeSeconds: S.Finite,
    tolerated: S.Array(MergeGateTolerance),
    relaxed: S.Boolean,
    atMerge: S.Array(MergeGateCheckAtMerge),
  }).pipe($I.annoteSchema("MergeGateMerge", { description: "The merge gate is met at a pinned head." }))
) {}

/**
 * **Example** (Check a decision)
 *
 * ```ts
 * import { MergeGateDecision, MergeGateHold } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(MergeGateDecision)(MergeGateHold.make({ prNumber: 7, reason: "draft", detail: "still draft" }))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MergeGateDecision = S.Union([MergeGateHold, MergeGateMerge]).pipe(
  $I.annoteSchema("MergeGateDecision", { description: "Hold with a routed reason, or merge at a pinned head." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type MergeGateDecision = typeof MergeGateDecision.Type;

/**
 * What the caller asserts about the merge: the head it saw, the time, the
 * attributed tolerances, and whether the review window is overridden.
 *
 * **Details**
 *
 * The window itself (20 minutes by default, `BEEP_YEET_REVIEW_WINDOW`) is
 * read by `readYeetReviewWindow`, the same reader `yeet monitor` uses, so one
 * definition governs both. `forceWindow` exists for one case only: a fix that
 * unblocks `main`. The ruling text is in `feedback-review-window-before-merge`;
 * the flag is recorded in the merge line so the hand-off log shows every override.
 * `relaxed` is the S11 merge: no red or pending check holds, and `tolerate`
 * may then attribute required checks too.
 *
 * **Example** (State the caller's assertions)
 *
 * ```ts
 * import { MergeGateOptions } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import * as DateTime from "effect/DateTime";
 * const options = MergeGateOptions.make({
 *   wantSha: "abc",
 *   now: DateTime.makeUnsafe(0),
 *   tolerate: [],
 *   forceWindow: false,
 *   relaxed: false,
 * })
 * console.log(options.forceWindow) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateOptions extends S.Opaque<MergeGateOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    wantSha: S.NonEmptyString,
    now: S.DateTimeUtcFromString,
    tolerate: S.Array(MergeGateTolerance),
    forceWindow: S.Boolean,
    relaxed: S.Boolean,
  }).pipe($I.annoteSchema("MergeGateOptions", { description: "What the caller asserts when it asks the gate." }))
) {}

/**
 * One gate question: the read and what the caller asserts about it.
 *
 * **Example** (Build a question)
 *
 * ```ts
 * import { MergeGateInput } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * console.log(typeof MergeGateInput.make) // "function"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateInput extends S.Opaque<MergeGateInput, { readonly brand: unique symbol }>()(
  S.Struct({ read: MergeGateRead, options: MergeGateOptions }).pipe(
    $I.annoteSchema("MergeGateInput", { description: "The read and the caller's assertions the gate decides from." })
  )
) {}

/**
 * The newest run per check name (highest run id), the run a re-run replaced dropped.
 *
 * **Example** (A re-run replaces the first attempt)
 *
 * ```ts
 * import { mergeGateLatestRunPerName } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import { MergeGateCheckRun } from "@beep/repo-cli/commands/Pr/internal/MergeGate.schemas"
 * import * as HashMap from "effect/HashMap"
 *
 * const latest = mergeGateLatestRunPerName([
 *   MergeGateCheckRun.make({ id: 1, name: "Lint", status: "completed", conclusion: "failure" }),
 *   MergeGateCheckRun.make({ id: 2, name: "Lint", status: "completed", conclusion: "success" }),
 * ])
 * console.log(HashMap.size(latest)) // 1
 * ```
 *
 * @param runs - Every run on one commit.
 * @returns The newest run keyed by check name.
 * @category models
 * @since 0.0.0
 */
export const mergeGateLatestRunPerName = (
  runs: ReadonlyArray<MergeGateCheckRun>
): HashMap.HashMap<string, MergeGateCheckRun> =>
  A.reduce(runs, HashMap.empty<string, MergeGateCheckRun>(), (latest, run) =>
    latest.pipe(
      HashMap.get(run.name),
      O.exists((current) => current.id >= run.id)
    )
      ? latest
      : HashMap.set(latest, run.name, run)
  );

const hold = (prNumber: number, reason: MergeGateHoldReason, detail: string): MergeGateHold =>
  MergeGateHold.make({ prNumber, reason, detail });

const holdWhen = (
  condition: boolean,
  prNumber: number,
  reason: MergeGateHoldReason,
  detail: string
): O.Option<MergeGateHold> => (condition ? O.some(hold(prNumber, reason, detail)) : O.none());

const names = (runs: ReadonlyArray<MergeGateCheckRun>): string =>
  A.join(
    A.map(runs, (run) => run.name),
    ", "
  );

const sameHead = (want: string, head: string): boolean => Str.startsWith(want)(head) || want === head;

// Cheap structural refusals, before any check is read.
const structuralHolds = ({ read, options }: MergeGateInput): ReadonlyArray<O.Option<MergeGateHold>> => [
  holdWhen(
    !sameHead(options.wantSha, read.headSha),
    read.prNumber,
    "head-moved",
    `head is ${Str.slice(0, 10)(read.headSha)}, caller saw ${Str.slice(0, 10)(options.wantSha)}`
  ),
  holdWhen(read.draft, read.prNumber, "draft", "still draft; the owner flips ready at content-final"),
  holdWhen(
    A.contains(read.labels, MERGE_GATE_OWNER_HOLD_LABEL),
    read.prNumber,
    "owner-hold",
    `labelled ${MERGE_GATE_OWNER_HOLD_LABEL}; the owner merges it, the orchestrator does not`
  ),
  holdWhen(read.mergeableState === "dirty", read.prNumber, "conflicting", "conflicts with the base; owner merges main"),
];

// The squash message GitHub will write is commitlint input on main; a failing
// or missing verdict holds in both modes, like the structural refusals.
const squashCommitlintHold = (read: MergeGateRead): O.Option<MergeGateHold> =>
  holdWhen(
    read.squashCommitlint.verdict._tag !== "pass",
    read.prNumber,
    "squash-commitlint",
    renderSquashCommitlintVerdict(read.squashCommitlint.verdict)
  );

const runsHold = (
  runs: ReadonlyArray<MergeGateCheckRun>,
  prNumber: number,
  reason: MergeGateHoldReason,
  prefix: string
): O.Option<MergeGateHold> => holdWhen(A.isReadonlyArrayNonEmpty(runs), prNumber, reason, `${prefix}: ${names(runs)}`);

const isPending = (run: MergeGateCheckRun): boolean => run.status !== "completed";
const isRed = ({ conclusion, name }: MergeGateCheckRun): boolean =>
  name === GATE_CHECK ? conclusion !== "success" : !mergeGateGoodConclusion(conclusion);
const isGreen = (run: MergeGateCheckRun): boolean => !isPending(run) && !isRed(run);
const isFinishedRed = (run: MergeGateCheckRun): boolean => !isPending(run) && isRed(run);

// The check runs the gate counts: a required context's only in a suite the
// base ruleset reads (none a newer run of the same workflow and event
// replaced), every other check's wherever it reported.
const countedRuns = (read: MergeGateRead, contexts: ReadonlyArray<string>): ReadonlyArray<MergeGateCheckRun> => {
  const counts = gateCountsCheck(read.workflowSuites, contexts);
  return A.filter(read.checkRuns, (run) => counts(run.name, run.checkSuiteId));
};

const verdictOf = (run: MergeGateCheckRun): HeadCheckVerdict =>
  isPending(run) ? "pending" : isRed(run) ? "red" : "green";

// Required contexts with no run the ruleset reads, each judged by its newest
// copy in a suite a newer run of the same workflow and event replaced.
const hiddenOf = (read: MergeGateRead, contexts: ReadonlyArray<string>): ReadonlyArray<HiddenRequiredCheck> =>
  hiddenRequiredChecksOf({ requiredContexts: contexts, runs: read.checkRuns, suites: read.workflowSuites, verdictOf });

const hiddenIn = (
  hidden: ReadonlyArray<HiddenRequiredCheck>,
  state: HiddenRequiredState
): ReadonlyArray<HiddenRequiredCheck> => A.filter(hidden, (entry) => entry.state === state);

const isHidden = (hidden: ReadonlyArray<HiddenRequiredCheck>, context: string): boolean =>
  A.some(hidden, (entry) => entry.context === context);

// A hidden red is judged like a live one: its newest hidden copy stands in as
// the context's run, so the own-red check, the base evidence and the S11
// record all read it, and nothing records it as shadowed or pending.
const withHiddenReds = (
  read: MergeGateRead,
  live: HashMap.HashMap<string, MergeGateCheckRun>,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): HashMap.HashMap<string, MergeGateCheckRun> => {
  // Every hidden copy is one of the read's own check runs, so select them directly; a copy
  // reports its own context, so the run's name is the context it judges.
  const redCopies = HashSet.fromIterable(A.map(hiddenIn(hidden, "red"), (entry) => entry.copy.id));
  return A.reduce(
    A.filter(read.checkRuns, (run) => HashSet.has(redCopies, run.id)),
    live,
    (judged, run) => HashMap.set(judged, run.name, run)
  );
};

// A hidden red holds as a red; a passing copy whose replacing run finished
// needs a person; a copy or replacing run still going may yet report it.
const hiddenHolds = (
  read: MergeGateRead,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): ReadonlyArray<O.Option<MergeGateHold>> => {
  const red = hiddenIn(hidden, "red");
  const shadowed = hiddenIn(hidden, "shadowed");
  const pending = hiddenIn(hidden, "pending");
  return [
    holdWhen(
      A.isReadonlyArrayNonEmpty(red),
      read.prNumber,
      "required-red",
      `required red in a replaced check suite: ${renderHiddenRequiredChecks(red)}`
    ),
    holdWhen(
      A.isReadonlyArrayNonEmpty(shadowed),
      read.prNumber,
      "required-shadowed",
      `required context(s) the ruleset reads as expected: ${renderHiddenRequiredChecks(shadowed)}; ${SHADOWED_REQUIRED_REMEDY}`
    ),
    holdWhen(
      A.isReadonlyArrayNonEmpty(pending),
      read.prNumber,
      "required-pending",
      `required context(s) hidden until the newest run reports them: ${renderHiddenRequiredChecks(pending)}`
    ),
  ];
};

// The ruleset is how the gate tells required from optional, so an unreadable
// or empty one holds in both modes, relaxed included.
const requiredContextsStep = (read: MergeGateRead): Result.Result<ReadonlyArray<string>, MergeGateHold> =>
  O.match(read.requiredContexts, {
    onNone: () =>
      Result.fail(
        hold(read.prNumber, "required-contexts-unknown", "base ruleset unreadable; never evaluate the gate without it")
      ),
    onSome: (contexts) =>
      A.isReadonlyArrayNonEmpty(contexts)
        ? Result.succeed(contexts)
        : Result.fail(
            hold(
              read.prNumber,
              "required-contexts-unknown",
              "base ruleset requires no status checks; no CI evidence to gate on"
            )
          ),
  });

// Required contexts must be registered, complete and green in a suite the
// ruleset reads (`latest` holds only such runs for them), and a hidden one
// holds by its newest hidden copy; every other check's newest run on the head,
// whatever suite it sits in, must be complete and green too unless the caller
// attributed it with --tolerate.
const checksHolds = (
  { read, options }: MergeGateInput,
  latest: HashMap.HashMap<string, MergeGateCheckRun>,
  contexts: ReadonlyArray<string>,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): ReadonlyArray<O.Option<MergeGateHold>> => {
  const required = HashSet.fromIterable(contexts);
  const tolerated = HashSet.fromIterable(A.map(options.tolerate, (tolerance) => tolerance.check));
  const runs = latest.pipe(HashMap.values, A.fromIterable);
  const requiredRuns = A.filter(runs, (run) => HashSet.has(required, run.name));
  const optionalRuns = A.filter(runs, (run) => !HashSet.has(required, run.name) && !HashSet.has(tolerated, run.name));
  const missing = A.filter(contexts, (context) => !HashMap.has(latest, context) && !isHidden(hidden, context));
  return [
    holdWhen(
      A.isReadonlyArrayNonEmpty(missing),
      read.prNumber,
      "required-pending",
      `required context(s) not registered on the head: ${A.join(missing, ", ")}`
    ),
    runsHold(A.filter(requiredRuns, isPending), read.prNumber, "required-pending", "required still running"),
    runsHold(A.filter(requiredRuns, isFinishedRed), read.prNumber, "required-red", "required red"),
    ...hiddenHolds(read, hidden),
    runsHold(
      A.filter(optionalRuns, isPending),
      read.prNumber,
      "pending",
      "still running; wait for it, or name it with an attribution to merge over it"
    ),
    runsHold(A.filter(optionalRuns, isFinishedRed), read.prNumber, "red", "red, attribute it before tolerating"),
  ];
};

// S11 merges over failing jobs, never without CI evidence: when not one
// required context has registered a run on the head (CI never fired, as on an
// informally stacked PR), relaxed mode holds like strict mode does. A context
// whose only runs sit in a replaced suite did run, so it counts as evidence.
const relaxedEvidenceHold = (
  { read }: MergeGateInput,
  latest: HashMap.HashMap<string, MergeGateCheckRun>,
  contexts: ReadonlyArray<string>,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): O.Option<MergeGateHold> =>
  holdWhen(
    !A.some(contexts, (context) => HashMap.has(latest, context)) && A.isReadonlyArrayEmpty(hidden),
    read.prNumber,
    "required-pending",
    `no required context has run on the head (${A.join(contexts, ", ")}); S11 merges over failing jobs, never without CI evidence`
  );

const isUnblocksMain = (read: MergeGateRead): boolean => A.contains(read.labels, MERGE_GATE_UNBLOCKS_MAIN_LABEL);

// A red the PR attributes: --tolerate names it, or the body's "Inherited reds
// (S11)" section (written by `yeet ready --inherited`) does.
const isAttributed = ({ read, options }: MergeGateInput, check: string): boolean =>
  A.contains(read.attributedChecks, check) || A.some(options.tolerate, (tolerance) => tolerance.check === check);

const latestBaseRun = (base: MergeGateBaseRuns, check: string): O.Option<MergeGateCheckRun> =>
  HashMap.get(mergeGateLatestRunPerName(base.checkRuns), check);

const describeBaseRun = (run: MergeGateCheckRun): string =>
  `run ${run.id} ${isPending(run) ? run.status : (run.conclusion ?? "without conclusion")}`;

const sha10 = Str.slice(0, 10);

// The two base commits, once when the PR is up to date with its base.
const evidenceCommits = (evidence: MergeGateBaseEvidence): ReadonlyArray<readonly [string, MergeGateBaseRuns]> =>
  evidence.mergeBase.sha === evidence.baseTip.sha
    ? [["merge-base", evidence.mergeBase]]
    : [
        ["merge-base", evidence.mergeBase],
        ["base tip", evidence.baseTip],
      ];

// The first base commit on which the check completed green: proof the PR owns the red.
const greenBaseRun = (
  evidence: MergeGateBaseEvidence,
  check: string
): O.Option<readonly [string, MergeGateBaseRuns, MergeGateCheckRun]> =>
  A.findFirst(
    A.getSomes(
      A.map(evidenceCommits(evidence), ([label, base]) =>
        O.map(latestBaseRun(base, check), (run) => [label, base, run] as const)
      )
    ),
    ([, , run]) => isGreen(run)
  );

// S11 as amended 2026-11-02: a relaxed merge still holds on a red required
// check the PR introduced. A red is inherited when the same check is not a
// completed success on the merge-base commit nor on the base tip (red, pending
// or absent on both), when the PR attributes it, or when the PR carries the
// unblocks-main label; every other red is the PR's own and holds as `own-red`.
// An unattributed red with no readable base holds too: an unknown base never
// proves a red inherited.
const ownRedHold = (
  input: MergeGateInput,
  latest: HashMap.HashMap<string, MergeGateCheckRun>,
  contexts: ReadonlyArray<string>
): O.Option<MergeGateHold> => {
  const { read } = input;
  if (isUnblocksMain(read)) return O.none();
  const required = HashSet.fromIterable(contexts);
  const reds = latest.pipe(
    HashMap.values,
    A.fromIterable,
    A.filter((run) => HashSet.has(required, run.name) && isFinishedRed(run))
  );
  const gateHasNamedReds = A.some(reds, (run) => A.contains(BEHIND_GATE, run.name));
  const unattributedReds = A.filter(
    reds,
    (run) => !isAttributed(input, run.name) && !(gateHasNamedReds && run.name === GATE_CHECK)
  );
  if (!A.isReadonlyArrayNonEmpty(unattributedReds)) return O.none();
  return O.match(read.baseRuns, {
    onNone: () =>
      O.some(
        hold(
          read.prNumber,
          "base-runs-unknown",
          `base check runs unreadable for ${names(unattributedReds)}; an unknown base never proves a red inherited`
        )
      ),
    onSome: (evidence) => {
      const own = A.getSomes(
        A.map(unattributedReds, (run) =>
          O.map(
            greenBaseRun(evidence, run.name),
            ([label, base, baseRun]) => `${run.name} (base run ${baseRun.id} green at ${label} ${sha10(base.sha)})`
          )
        )
      );
      return holdWhen(A.isReadonlyArrayNonEmpty(own), read.prNumber, "own-red", A.join(own, ", "));
    },
  });
};

// Describe the check on each base commit, for the attribution of an inherited red.
const baseEvidenceText = (evidence: MergeGateBaseEvidence, check: string): string =>
  A.join(
    A.map(evidenceCommits(evidence), ([label, base]) =>
      O.match(latestBaseRun(base, check), {
        onNone: () => `no run on ${label} ${sha10(base.sha)}`,
        onSome: (run) => `${describeBaseRun(run)} on ${label} ${sha10(base.sha)}`,
      })
    ),
    "; "
  );

// The attribution a relaxed merge records for a red no --tolerate named: the
// label, the body record, or the merge-base evidence, else the S11 default.
const inheritedAttribution = (read: MergeGateRead, check: string): O.Option<string> =>
  isUnblocksMain(read)
    ? O.some(`inherited: ${MERGE_GATE_UNBLOCKS_MAIN_LABEL} PR, the fix for a red main`)
    : A.contains(read.attributedChecks, check)
      ? O.some('inherited: attributed in the PR body ("Inherited reds (S11)")')
      : read.baseRuns.pipe(
          O.filter((evidence) => O.isNone(greenBaseRun(evidence, check))),
          O.filter((evidence) => A.some(evidenceCommits(evidence), ([, base]) => O.isSome(latestBaseRun(base, check)))),
          O.map((evidence) => `inherited: ${baseEvidenceText(evidence, check)}`)
        );

const atMergeOrder = Order.combine(
  Order.mapInput(Order.flip(Order.Boolean), (entry: MergeGateCheckAtMerge) => entry.required),
  Order.mapInput(Order.String, (entry: MergeGateCheckAtMerge) => entry.check)
);

const toleranceAttribution = (options: MergeGateOptions, check: string): O.Option<string> =>
  A.findFirst(options.tolerate, (tolerance) => tolerance.check === check).pipe(
    O.map((tolerance) => tolerance.attribution)
  );

// A hidden required check that is not red (a red is in `latest`): shadowed
// when its passing copy's replacing run finished, else pending. --tolerate
// attributes it, else its newest hidden copy and the run that replaced it do.
const hiddenAtMerge = (
  options: MergeGateOptions,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): ReadonlyArray<MergeGateCheckAtMerge> =>
  A.map(
    A.filter(hidden, (entry) => entry.state !== "red"),
    (entry) =>
      MergeGateCheckAtMerge.make({
        check: entry.context,
        state: entry.state,
        required: true,
        attribution: O.getOrElse(toleranceAttribution(options, entry.context), () => hiddenRequiredAttribution(entry)),
      })
  );

// S11: no inherited check holds, so record every one that is not green. An
// unregistered required context and a run still going are pending; a completed
// run with a bad conclusion is red, a hidden red included (`latest` holds its
// newest hidden copy), and so is an optional check's newest run in a replaced
// suite; any other hidden required check is shadowed or pending.
// --tolerate supplies the attribution for required and optional checks alike;
// a red without one carries the evidence that made it inherited when the gate
// has any.
const checksAtMerge = (
  { read, options }: MergeGateInput,
  latest: HashMap.HashMap<string, MergeGateCheckRun>,
  contexts: ReadonlyArray<string>,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): ReadonlyArray<MergeGateCheckAtMerge> => {
  const required = HashSet.fromIterable(contexts);
  const atMerge = (check: string, state: MergeGateCheckState) =>
    MergeGateCheckAtMerge.make({
      check,
      state,
      required: HashSet.has(required, check),
      attribution: toleranceAttribution(options, check).pipe(
        O.orElse(() => (state === "red" ? inheritedAttribution(read, check) : O.none())),
        O.getOrElse(() => MERGE_GATE_S11_DEFAULT_ATTRIBUTION)
      ),
    });
  const unregistered = A.filter(
    A.dedupe(contexts),
    (context) => !HashMap.has(latest, context) && !isHidden(hidden, context)
  );
  const notGreen = latest.pipe(
    HashMap.values,
    A.fromIterable,
    A.filter((run) => isPending(run) || isRed(run))
  );
  return A.sort(
    [
      ...A.map(unregistered, (context) => atMerge(context, "pending")),
      ...A.map(notGreen, (run) => atMerge(run.name, isPending(run) ? "pending" : "red")),
      ...hiddenAtMerge(options, hidden),
    ],
    atMergeOrder
  );
};

// An unknown window always holds; an open one holds unless the caller forced
// it. Otherwise the step yields how long the window has run, for the merge line.
const windowStep = ({ read, options }: MergeGateInput): Result.Result<number, MergeGateHold> => {
  const window = read.window;
  if (window._tag === "unknown") {
    return Result.fail(hold(read.prNumber, "review-window-unknown", renderYeetReviewWindow(window)));
  }
  if (!options.forceWindow && window._tag === "open") {
    return Result.fail(hold(read.prNumber, "review-window-open", renderYeetReviewWindow(window)));
  }
  return Result.succeed(
    DateTime.make(window.anchoredAt).pipe(
      O.map((anchored) => Math.floor((DateTime.toEpochMillis(options.now) - DateTime.toEpochMillis(anchored)) / 1000)),
      O.getOrElse(() => 0)
    )
  );
};

const threadsHold = (read: MergeGateRead): O.Option<MergeGateHold> =>
  O.match(read.unresolvedThreads, {
    onNone: () =>
      O.some(
        hold(
          read.prNumber,
          "threads-unknown",
          "review threads unreadable (GraphQL quota?); a missing count is never zero"
        )
      ),
    onSome: (count) => holdWhen(count > 0, read.prNumber, "threads-unresolved", `${count} unresolved thread(s)`),
  });

const judge = (input: MergeGateInput) => {
  const { read, options } = input;
  const contexts = Result.map(requiredContextsStep(read), options.relaxed ? withChecksBehindGate : identity);
  const ruleset = Result.getOrElse(contexts, A.empty<string>);
  const live = mergeGateLatestRunPerName(countedRuns(read, ruleset));
  const hidden = hiddenOf(read, ruleset);
  // The live runs plus each hidden red's newest copy: what relaxed mode and the S11 record judge.
  const judged = withHiddenReds(read, live, hidden);
  const window = windowStep(input);
  const holds = A.getSomes([
    ...structuralHolds(input),
    squashCommitlintHold(read),
    // The ruleset holds in both modes; relaxed mode only needs one required run.
    ...Result.match(contexts, {
      onFailure: (held): ReadonlyArray<O.Option<MergeGateHold>> => [O.some(held)],
      onSuccess: (required): ReadonlyArray<O.Option<MergeGateHold>> =>
        options.relaxed
          ? [O.orElse(relaxedEvidenceHold(input, judged, required, hidden), () => ownRedHold(input, judged, required))]
          : checksHolds(input, live, required, hidden),
    }),
    Result.getFailure(window),
    threadsHold(read),
  ]);
  return { contexts, hidden, holds, judged, window };
};

/**
 * Every criterion that holds one read, in the order {@link decideMergeGate} weighs them.
 *
 * **Details**
 *
 * The first entry is the hold `decideMergeGate` answers with. An empty list means
 * that the gate is met. When the ruleset cannot be read, no check is judged.
 *
 * **Example** (A draft with an unknown window has two reasons)
 *
 * ```ts import.meta.vitest name="A draft with an unknown window has two reasons"
 * import { MergeGateRead, mergeGateHolds } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import { SquashCommitlintPass, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option"
 *
 * const read = MergeGateRead.make({
 *   prNumber: 1,
 *   title: "fix: x",
 *   headSha: "abc",
 *   draft: true,
 *   mergeableState: "clean",
 *   labels: [],
 *   attributedChecks: [],
 *   requiredContexts: O.some(["Lint"]),
 *   checkRuns: [{ id: 1, name: "Lint", status: "completed", conclusion: "success" }],
 *   baseRuns: O.none(),
 *   window: { _tag: "unknown", reason: "not read" },
 *   unresolvedThreads: O.some(0),
 *   squashCommitlint: {
 *     message: SquashCommitMessage.make({ header: "fix: x (#1)", body: "" }),
 *     verdict: SquashCommitlintPass.make({}),
 *   },
 *   readAt: DateTime.makeUnsafe(0),
 * })
 * const holds = mergeGateHolds({
 *   read,
 *   options: { wantSha: "abc", now: DateTime.makeUnsafe(0), tolerate: [], forceWindow: false, relaxed: false },
 * })
 * holds.map((hold) => hold.reason) // => ["draft", "review-window-unknown"]
 * ```
 *
 * @param input - The read and the caller's assertions.
 * @returns Every hold, empty when the gate is met.
 * @category workflows
 * @since 0.0.0
 */
export const mergeGateHolds = (input: MergeGateInput): ReadonlyArray<MergeGateHold> => judge(input).holds;

/**
 * Decide the gate from one read. Pure, so recorded payloads prove every branch.
 *
 * **Details**
 *
 * Every criterion judges a required context on the check runs the base
 * ruleset reads: its run in a check suite a newer run of the same workflow and
 * event replaced is dropped before the newest run per name is taken, so a live
 * red stays red however green an older suite's copy is. An optional check is
 * judged on its newest run over every suite, as before #3133, so its red in a
 * replaced suite still holds or is recorded. A required context left with no such run is
 * judged by its newest hidden copy, never dropped: a completed red is a red in
 * both modes (strict `required-red`, relaxed the own-red check below), a green
 * copy whose replacing run finished is shadowed, and a copy or replacing run
 * still going is pending.
 *
 * Criteria in order, first failure wins: head unchanged since the caller
 * looked; not draft; not labelled `owner-merge-hold`; not conflicting; the predicted squash commit message
 * passes commitlint; base ruleset readable; every required
 * context registered, complete and green; no hidden required context
 * (`required-red` for a red copy, `required-shadowed` for a green one whose
 * replacing run finished, `required-pending` otherwise); every other
 * check complete and
 * green unless tolerated with an attribution; review window known and
 * elapsed unless forced; thread count known and zero. The order puts
 * the cheap structural refusals first and the two judgment calls (window,
 * threads) last, matching the hand-run gate.
 *
 * With `relaxed` (S11) a required `Gate` stands for each check behind it, so a
 * red `Gate` on the base excuses only the checks that are red there. `Gate`
 * itself is judged when no check behind it is red.
 * A pending check never holds, and a red one holds only
 * when the PR introduced it: a required red whose check is a completed success
 * on the merge-base commit or on the base tip, that neither `--tolerate` nor
 * the PR body (on this head) attributes, on a PR without the `unblocks-main`
 * label (`own-red`, amendment of 2026-11-02). An unattributed red with no readable merge-base runs holds
 * as `base-runs-unknown`. A hidden red goes through the same check on its
 * newest hidden copy and is attributed only as inherited, never as shadowed.
 * Every other check that is not green is recorded in
 * `atMerge` instead, a shadowed or pending hidden required context included,
 * with its hidden copy as the attribution. Relaxed mode still holds when not one required context
 * has registered a run on the head (no CI evidence). Every other criterion,
 * the ruleset included, holds exactly as it does without it.
 *
 * **Example** (A draft never merges)
 *
 * ```ts
 * import { MergeGateRead, decideMergeGate } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import { SquashCommitlintPass, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option"
 *
 * const read = MergeGateRead.make({
 *   prNumber: 1,
 *   title: "fix: x",
 *   headSha: "abc",
 *   draft: true,
 *   mergeableState: "clean",
 *   labels: [],
 *   attributedChecks: [],
 *   requiredContexts: O.some([]),
 *   checkRuns: [],
 *   baseRuns: O.none(),
 *   window: { _tag: "unknown", reason: "not read" },
 *   unresolvedThreads: O.some(0),
 *   squashCommitlint: {
 *     message: SquashCommitMessage.make({ header: "fix: x (#1)", body: "" }),
 *     verdict: SquashCommitlintPass.make({}),
 *   },
 *   readAt: DateTime.makeUnsafe(0),
 * })
 * const decision = decideMergeGate({
 *   read,
 *   options: { wantSha: "abc", now: DateTime.makeUnsafe(0), tolerate: [], forceWindow: false, relaxed: true },
 * })
 * console.log(decision._tag) // "hold"
 * ```
 *
 * @param input - The read and the caller's assertions.
 * @returns Hold with a routed reason, or merge at the pinned head.
 * @category workflows
 * @since 0.0.0
 */
export const decideMergeGate = (input: MergeGateInput): MergeGateDecision => {
  const { read, options } = input;
  const { contexts, hidden, holds, judged, window } = judge(input);
  return O.getOrElse(
    A.head(holds),
    (): MergeGateDecision =>
      MergeGateMerge.make({
        prNumber: read.prNumber,
        headSha: read.headSha,
        commitTitle: read.squashCommitlint.message.header,
        commitMessage: read.squashCommitlint.message.body,
        // Every hold above is None here, so the ruleset and window steps succeeded.
        windowAgeSeconds: Result.getOrThrow(window),
        tolerated: A.filter(options.tolerate, (tolerance) => HashMap.has(judged, tolerance.check)),
        relaxed: options.relaxed,
        atMerge: options.relaxed ? checksAtMerge(input, judged, Result.getOrThrow(contexts), hidden) : [],
      })
  );
};

const attributedList = (
  label: string,
  entries: ReadonlyArray<MergeGateTolerance | MergeGateCheckAtMerge>
): O.Option<string> =>
  A.isReadonlyArrayNonEmpty(entries)
    ? O.some(
        `${label}: ${A.join(
          A.map(entries, (entry) => `${entry.check} [${entry.attribution}]`),
          "; "
        )}`
      )
    : O.none();

/**
 * The non-empty "reds at merge", "pending at merge" and "shadowed at merge" lists, in that order.
 *
 * **Example** (One pending check)
 *
 * ```ts import.meta.vitest name="One pending check"
 * import { atMergeLists, MergeGateCheckAtMerge } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * const pending = MergeGateCheckAtMerge.make({ check: "Lint", state: "pending", required: true, attribution: "flake" })
 * atMergeLists([pending]) // => ["pending at merge: Lint [flake]"]
 * ```
 *
 * @param atMerge - Every check that was not green at a relaxed merge.
 * @returns One line of text per state that has a check.
 * @category formatting
 * @since 0.0.0
 */
export const atMergeLists = (atMerge: ReadonlyArray<MergeGateCheckAtMerge>): ReadonlyArray<string> =>
  A.getSomes([
    attributedList(
      "reds at merge",
      A.filter(atMerge, (entry) => entry.state === "red")
    ),
    attributedList(
      "pending at merge",
      A.filter(atMerge, (entry) => entry.state === "pending")
    ),
    attributedList(
      "shadowed at merge",
      A.filter(atMerge, (entry) => entry.state === "shadowed")
    ),
  ]);

const suffixed = (lists: ReadonlyArray<string>): string =>
  A.join(
    A.map(lists, (list) => ` ${list}`),
    ""
  );

const renderMerge = (decision: MergeGateMerge): string => {
  const met = `at ${Str.slice(0, 10)(decision.headSha)} (window ${decision.windowAgeSeconds}s)`;
  return decision.relaxed
    ? `#${decision.prNumber} GATE-MET (S11) ${met}${suffixed(atMergeLists(decision.atMerge))}`
    : `#${decision.prNumber} GATE-MET ${met}${suffixed(A.getSomes([attributedList("tolerated", decision.tolerated)]))}`;
};

/**
 * Render a decision as the one line the hand-off log keeps.
 *
 * **Details**
 *
 * A relaxed (S11) merge renders as `GATE-MET (S11)` followed by the checks
 * that were red, then those still pending, each with its attribution.
 *
 * **Example** (Render a hold)
 *
 * ```ts
 * import { MergeGateHold, renderMergeGateDecision } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * console.log(renderMergeGateDecision(MergeGateHold.make({ prNumber: 7, reason: "draft", detail: "still draft" })))
 * // "#7 HOLD draft: still draft"
 * ```
 *
 * @param decision - The gate verdict.
 * @returns One line for the hand-off log.
 * @category formatting
 * @since 0.0.0
 */
export const renderMergeGateDecision = (decision: MergeGateDecision): string =>
  decision._tag === "hold"
    ? `#${decision.prNumber} HOLD ${decision.reason}: ${decision.detail}`
    : renderMerge(decision);

/**
 * Reduce one check run of the GitHub client to what the gate reads.
 *
 * **Example** (Convert a finished run)
 *
 * ```ts import.meta.vitest name="Convert a finished run"
 * import { GithubCheckRunRecord } from "@beep/repo-cli/test/SharedInternals"
 * import { toMergeGateCheckRun } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import * as O from "effect/Option"
 *
 * const run = GithubCheckRunRecord.make({ id: 1, name: "Lint", status: "completed", conclusion: O.some("success") })
 * toMergeGateCheckRun(run).conclusion // => "success"
 * ```
 *
 * @param run - The check run as the GitHub client reads it.
 * @returns The check run the decision judges.
 * @category models
 * @since 0.0.0
 */
export const toMergeGateCheckRun = (run: GithubCheckRunRecord): MergeGateCheckRun =>
  MergeGateCheckRun.make({
    id: run.id,
    name: run.name,
    status: run.status,
    conclusion: O.getOrNull(run.conclusion),
    checkSuiteId: run.checkSuiteId,
  });
