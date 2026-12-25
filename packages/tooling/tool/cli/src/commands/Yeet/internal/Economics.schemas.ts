/**
 * Schemas for the run-mode durations folded from yeet attempt journals, and
 * for the review lane section.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import { YeetAttemptTerminationReason } from "../../../internal/repo-run/AttemptTerminationJournal.ts";
import { YeetReviewerKind } from "./ReviewLane.schemas.ts";
import { YeetFailureKind, YeetLaneStatus, YeetOutcome } from "./Verdict.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/Economics.schemas");

/**
 * How reviewer precision is computed (ruling 81), stated on the surface so a
 * reader of the JSON never has to look it up.
 *
 * **Example** (Label the precision column)
 *
 * ```ts
 * import { YEET_ECONOMICS_PRECISION_METHOD } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YEET_ECONOMICS_PRECISION_METHOD.startsWith("fixed /")) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const YEET_ECONOMICS_PRECISION_METHOD =
  "fixed / (fixed + rejected + immaterial); intentional and unknown are counted beside it and enter neither side";

const EconomicsCount = S.Int.check(S.isGreaterThanOrEqualTo(0));
const OptionalMs = S.OptionFromNullOr(S.Int);
const OptionalString = S.OptionFromNullOr(S.String);

/**
 * **Details**
 *
 * Every mix in the report is an array of these rows sorted by count
 * descending, then key, so the document is deterministic.
 *
 * **Example** (Count one outcome)
 *
 * ```ts
 * import { EconomicsCountRow } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(EconomicsCountRow.make({ key: "success", count: 3 }).count) // 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsCountRow extends S.Opaque<EconomicsCountRow, { readonly brand: unique symbol }>()(
  S.Struct({
    key: S.String,
    count: EconomicsCount,
  }).pipe(
    $I.annoteSchema("EconomicsCountRow", {
      description: "One key of a count mix and how many observations carried it; mixes sort by count desc, then key.",
    })
  )
) {}

const countRowOrder = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (row: EconomicsCountRow) => row.count),
  Order.mapInput(Order.String, (row: EconomicsCountRow) => row.key)
);

/**
 * Count how often each key occurs: one row per distinct key, most frequent
 * first, ties by key.
 *
 * **Example** (Mix of two outcomes)
 *
 * ```ts
 * import { economicsCountMix } from "@beep/repo-cli/test/Yeet"
 * import * as A from "effect/Array"
 *
 * const mix = economicsCountMix(["red", "green", "red"])
 * console.log(A.map(mix, (row) => `${row.key}=${row.count}`)) // ["red=2", "green=1"]
 * ```
 *
 * @param keys - One key per observation.
 * @returns The sorted count rows.
 * @category utilities
 * @since 0.0.0
 */
export const economicsCountMix = (keys: ReadonlyArray<string>): ReadonlyArray<EconomicsCountRow> =>
  A.sort(
    A.map(R.toEntries(A.groupBy(keys, identity)), ([key, members]) =>
      EconomicsCountRow.make({ key, count: A.length(members) })
    ),
    countRowOrder
  );

/**
 * How an attempt counts in the economics fold (MEAS-03, PERIL-11): `green`,
 * `red`, `terminated` apart from reds, or `monitor` when a monitor wait
 * decided it.
 *
 * **Details**
 *
 * A verdict decides when there is one: `success` is green, `failure` red. A
 * verdict-less attempt (an `attempt-terminated` row) is classed by its
 * termination reason: `unrecorded-failure` and the legacy `failure` name a
 * failure of the attempt itself and are red; every other reason (an
 * interrupt, a signal, a timeout, an OOM kill, a dead owner, an eviction, a
 * lost or legacy terminal record) means the attempt was cut off or its
 * outcome was never recorded, so it is `terminated`. A verdict without an
 * outcome and with no reason stays red, as before.
 *
 * Hosted-CI waiting decides no local class. A `monitor`-mode run is
 * classed `monitor` whatever it watched (a green or red check, a cut-off
 * wait), unless the monitor itself failed: a handler error, a verdict-less
 * red, or a failed lane that is not a wait stays red. Any other red whose
 * failure is a step exit and whose failed lanes are all monitor wait lanes
 * finished its local work first, so it is classed `monitor` too.
 *
 * **Example** (Recognise a termination)
 *
 * ```ts
 * import { EconomicsAttemptClass } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(EconomicsAttemptClass.is.terminated("terminated")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const EconomicsAttemptClass = LiteralKit(["green", "red", "terminated", "monitor"]).pipe(
  $I.annoteSchema("EconomicsAttemptClass", {
    description:
      "How an attempt counts: green or red by its verdict; a verdict-less attempt is red when its termination reason names a failure, else terminated apart from reds; an attempt a monitor wait decided is monitor.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type EconomicsAttemptClass = typeof EconomicsAttemptClass.Type;

/**
 * Attempt counts and local-work percentiles of one run mode (MEAS-03,
 * PERIL-11).
 *
 * **Details**
 *
 * `attempts` counts every attempt of the mode (a missing mode is `unknown`);
 * `redAttempts`, `terminatedAttempts` and `monitorAttempts` count its
 * {@link EconomicsAttemptClass} rows, so the green attempts are the rest. The
 * percentile sample is every attempt that ran to its end (one with a verdict,
 * or a verdict-less red) whose local work is non-negative
 * (`measuredAttempts`). Local work is the attempt's `elapsedMs` less the
 * summed durations of its monitor wait lanes, so a publish that watched
 * hosted CI for an hour measures only its own work, and a `monitor` run only
 * its overhead. A cut-off attempt (a termination, or a monitor run stopped
 * before its verdict) ran only until it was stopped, so it is counted beside
 * the percentiles and never inside them. `final-check` runs are one row here,
 * which reports their p50 and p95; nothing is gated on them.
 *
 * **Example** (A mode with no measured attempt)
 *
 * ```ts
 * import { EconomicsModeDurationRow } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const row = EconomicsModeDurationRow.make({
 *   mode: "final-check",
 *   attempts: 1,
 *   redAttempts: 0,
 *   terminatedAttempts: 1,
 *   measuredAttempts: 0,
 *   p50ElapsedMs: O.none(),
 *   p95ElapsedMs: O.none(),
 * })
 * console.log(row.terminatedAttempts) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsModeDurationRow extends S.Opaque<EconomicsModeDurationRow, { readonly brand: unique symbol }>()(
  S.Struct({
    mode: S.String,
    attempts: EconomicsCount,
    redAttempts: EconomicsCount,
    terminatedAttempts: EconomicsCount,
    monitorAttempts: EconomicsCount.pipe(S.withConstructorDefault(Effect.succeed(0))),
    measuredAttempts: EconomicsCount,
    p50ElapsedMs: OptionalMs,
    p95ElapsedMs: OptionalMs,
  }).pipe(
    $I.annoteSchema("EconomicsModeDurationRow", {
      description:
        "One run mode's attempts, red, terminated and monitor-decided counts, and nearest-rank local-work p50/p95 (elapsed less monitor waits) over its attempts that ran to their end.",
    })
  )
) {}

/**
 * One pull request's rounds-to-ready facts (ruling 81).
 *
 * **Details**
 *
 * `rounds` counts the distinct heads a review named between `flipAt` and
 * `mergeReadyAt` (or to the end of the ledger while the pull request is
 * open). `reviews` and `heads` count the deduplicated rows inside that window;
 * `unassignedReviews` are reviews in the window that GitHub pins to no
 * commit, which are never a round.
 *
 * **Example** (A pull request that passed on its second round)
 *
 * ```ts
 * import { EconomicsReviewLanePullRequest } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const pullRequest = EconomicsReviewLanePullRequest.make({
 *   prNumber: 2300,
 *   flipAt: "2026-10-27T10:00:00.000Z",
 *   mergeReadyAt: O.some("2026-10-27T11:00:00.000Z"),
 *   rounds: 2,
 *   reviews: 3,
 *   heads: 2,
 *   unassignedReviews: 0,
 *   authorReviews: 1,
 * })
 * console.log(pullRequest.rounds) // 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsReviewLanePullRequest extends S.Opaque<
  EconomicsReviewLanePullRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    prNumber: S.Int.check(S.isGreaterThan(0)),
    flipAt: S.String,
    mergeReadyAt: OptionalString,
    rounds: EconomicsCount,
    reviews: EconomicsCount,
    heads: EconomicsCount,
    unassignedReviews: EconomicsCount,
    authorReviews: EconomicsCount,
  }).pipe(
    $I.annoteSchema("EconomicsReviewLanePullRequest", {
      description:
        "One pull request's flip, merge-ready instant when reached, the rounds, reviews, heads, and unassigned reviews inside that window, and the author's own review submissions counted beside them.",
    })
  )
) {}

/**
 * Rounds-to-ready over the pull requests the ledger closed (ruling 81).
 *
 * **Details**
 *
 * The percentiles are nearest rank over the closed pull requests' round
 * counts; an open pull request (a flip with no merge-ready yet) is counted
 * and never sampled. `roundsMix` tallies the closed counts by value.
 *
 * **Example** (No closed pull request yet)
 *
 * ```ts
 * import { EconomicsReviewLaneRounds } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const rounds = EconomicsReviewLaneRounds.make({
 *   closedPullRequests: 0,
 *   openPullRequests: 1,
 *   p50Rounds: O.none(),
 *   p95Rounds: O.none(),
 *   roundsMix: [],
 *   unassignedReviews: 0,
 *   authorReviews: 0,
 *   pullRequests: [],
 * })
 * console.log(rounds.openPullRequests) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsReviewLaneRounds extends S.Opaque<EconomicsReviewLaneRounds, { readonly brand: unique symbol }>()(
  S.Struct({
    closedPullRequests: EconomicsCount,
    openPullRequests: EconomicsCount,
    p50Rounds: S.OptionFromNullOr(EconomicsCount),
    p95Rounds: S.OptionFromNullOr(EconomicsCount),
    roundsMix: S.Array(EconomicsCountRow),
    unassignedReviews: EconomicsCount,
    authorReviews: EconomicsCount,
    pullRequests: S.Array(EconomicsReviewLanePullRequest),
  }).pipe(
    $I.annoteSchema("EconomicsReviewLaneRounds", {
      description:
        "Closed and open pull request counts, nearest-rank p50/p95 of rounds to ready over the closed ones, the rounds mix, the author review submissions counted beside the rounds, and every pull request's facts.",
    })
  )
) {}

/**
 * One reviewer kind's disposition tallies and precision (ruling 81).
 *
 * **Details**
 *
 * `precisionPct` is fixed / (fixed + rejected + immaterial) as a percentage
 * rounded to two decimals, and none when that denominator is zero.
 *
 * **Example** (Three of five findings were real)
 *
 * ```ts
 * import { EconomicsReviewLanePrecisionRow } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const row = EconomicsReviewLanePrecisionRow.make({
 *   reviewer: "beep-reviewer",
 *   fixed: 3,
 *   rejected: 1,
 *   intentional: 2,
 *   immaterial: 1,
 *   unknown: 1,
 *   precisionPct: O.some(60),
 * })
 * console.log(row.precisionPct)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsReviewLanePrecisionRow extends S.Opaque<
  EconomicsReviewLanePrecisionRow,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    reviewer: YeetReviewerKind,
    fixed: EconomicsCount,
    rejected: EconomicsCount,
    intentional: EconomicsCount,
    immaterial: EconomicsCount,
    unknown: EconomicsCount,
    precisionPct: S.OptionFromNullOr(S.Finite),
  }).pipe(
    $I.annoteSchema("EconomicsReviewLanePrecisionRow", {
      description:
        "One reviewer kind's fixed, rejected, intentional, immaterial, and unknown thread dispositions, and its precision when the denominator is non-zero.",
    })
  )
) {}

/**
 * What the review lane ledgers contributed and what the fold set aside.
 *
 * **Example** (One clean ledger)
 *
 * ```ts
 * import { EconomicsReviewLaneLedgerQuality } from "@beep/repo-cli/test/Yeet"
 *
 * const quality = EconomicsReviewLaneLedgerQuality.make({
 *   ledgersRead: 1,
 *   unreadableLedgers: 0,
 *   rows: 12,
 *   malformedRows: 0,
 *   duplicateReviewRowsDeduplicated: 0,
 *   pullRequestsWithoutFlip: 0,
 *   unattributedDispositions: 0,
 * })
 * console.log(quality.rows) // 12
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsReviewLaneLedgerQuality extends S.Opaque<
  EconomicsReviewLaneLedgerQuality,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    ledgersRead: EconomicsCount,
    unreadableLedgers: EconomicsCount,
    rows: EconomicsCount,
    malformedRows: EconomicsCount,
    duplicateReviewRowsDeduplicated: EconomicsCount,
    pullRequestsWithoutFlip: EconomicsCount,
    unattributedDispositions: EconomicsCount,
  }).pipe(
    $I.annoteSchema("EconomicsReviewLaneLedgerQuality", {
      description:
        "Ledgers read and unreadable, rows decoded and malformed, duplicate review rows the fold deduplicated, pull requests with reviews but no flip, and dispositions with no attributable reviewer.",
    })
  )
) {}

/**
 * **Details**
 *
 * Its denominators are pull requests and review threads, not attempt minutes.
 * `precision` carries one row per reviewer kind, in the kind's
 * declared order, so a reviewer with no dispositions still prints `n/a`.
 *
 * **Example** (An empty review lane)
 *
 * ```ts
 * import {
 *   EconomicsReviewLane,
 *   EconomicsReviewLaneLedgerQuality,
 *   EconomicsReviewLaneRounds,
 *   YEET_ECONOMICS_PRECISION_METHOD,
 * } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const reviewLane = EconomicsReviewLane.make({
 *   roundsToReady: EconomicsReviewLaneRounds.make({
 *     closedPullRequests: 0,
 *     openPullRequests: 0,
 *     p50Rounds: O.none(),
 *     p95Rounds: O.none(),
 *     roundsMix: [],
 *     unassignedReviews: 0,
 *     authorReviews: 0,
 *     pullRequests: [],
 *   }),
 *   precisionMethod: YEET_ECONOMICS_PRECISION_METHOD,
 *   precision: [],
 *   ledgerQuality: EconomicsReviewLaneLedgerQuality.make({
 *     ledgersRead: 0,
 *     unreadableLedgers: 0,
 *     rows: 0,
 *     malformedRows: 0,
 *     duplicateReviewRowsDeduplicated: 0,
 *     pullRequestsWithoutFlip: 0,
 *     unattributedDispositions: 0,
 *   }),
 * })
 * console.log(reviewLane.precision.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsReviewLane extends S.Opaque<EconomicsReviewLane, { readonly brand: unique symbol }>()(
  S.Struct({
    roundsToReady: EconomicsReviewLaneRounds,
    precisionMethod: S.tag(YEET_ECONOMICS_PRECISION_METHOD),
    precision: S.Array(EconomicsReviewLanePrecisionRow),
    ledgerQuality: EconomicsReviewLaneLedgerQuality,
  }).pipe(
    $I.annoteSchema("EconomicsReviewLane", {
      description:
        "The review lane measured as a verification lane: rounds to ready per pull request, reviewer precision from thread dispositions, and ledger quality.",
    })
  )
) {}

/**
 * The run-mode durations folded from the attempt journals of one scope.
 *
 * **Details**
 *
 * `beep ci certainty` reads its local publish and verify row from these rows.
 *
 * **Example** (A scope with no attempt)
 *
 * ```ts
 * import { YeetEconomicsReport } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YeetEconomicsReport.make({ modeDurations: [] }).modeDurations.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetEconomicsReport extends S.Opaque<YeetEconomicsReport, { readonly brand: unique symbol }>()(
  S.Struct({
    modeDurations: S.Array(EconomicsModeDurationRow),
  }).pipe(
    $I.annoteSchema("YeetEconomicsReport", {
      description: "One row per run mode over the attempt journals in scope.",
    })
  )
) {}

/**
 * **Details**
 *
 * `branch` narrows the read to that branch's run directory. `fleet` adds the
 * sibling checkouts and the retained journals.
 *
 * **Example** (Ask for the fleet)
 *
 * ```ts
 * import { YeetEconomicsOptions } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const options = YeetEconomicsOptions.make({ json: false, branch: O.none(), fleet: true })
 * console.log(options.fleet) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetEconomicsOptions extends S.Opaque<YeetEconomicsOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    json: S.Boolean,
    branch: OptionalString,
    fleet: S.Boolean,
  }).pipe(
    $I.annoteSchema("YeetEconomicsOptions", {
      description: "Which attempt journals a collector reads, and whether its caller prints JSON.",
    })
  )
) {}

/**
 * One verdict lane as the run-mode fold consumes it.
 *
 * **Example** (A lane that failed)
 *
 * ```ts
 * import { EconomicsLane } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const lane = EconomicsLane.make({
 *   id: "quality:coverage",
 *   label: "quality:coverage",
 *   status: "failed",
 *   durationMs: O.some(1200),
 * })
 * console.log(lane.status) // "failed"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsLane extends S.Opaque<EconomicsLane, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    label: S.String,
    status: YeetLaneStatus,
    durationMs: S.OptionFromNullOr(S.Finite),
  }).pipe(
    $I.annoteSchema("EconomicsLane", {
      description: "A verdict lane's identity, status and duration.",
    })
  )
) {}

/**
 * One terminal attempt, normalized from its journal rows and verdict.
 *
 * **Details**
 *
 * `mode` comes from the verdict, then the start row. `elapsedMs` comes from
 * the verdict, else it is the time from the start to the end: the start is
 * the verdict's `startedAt`, then the start row's; the end is the verdict's
 * `endedAt`, then its `createdAt`, then the terminal row's `recordedAt`. A
 * terminated attempt has no verdict, so its `outcome` is none and it has no
 * lanes; its `terminationReason` decides its {@link EconomicsAttemptClass}.
 * A termination the reconciler wrote later
 * (`legacy-unowned-start`, `owner-dead`, `stale-unverifiable-owner`) is
 * stamped when the reconciler ran, not when the attempt died, so its
 * `elapsedMs` is none.
 *
 * **Example** (A green verify attempt)
 *
 * ```ts
 * import { EconomicsAttempt } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const attempt = EconomicsAttempt.make({
 *   attemptId: "attempt-1",
 *   mode: O.some("verify"),
 *   outcome: O.some("success"),
 *   failureKind: O.none(),
 *   elapsedMs: O.some(60000),
 *   terminationReason: O.none(),
 *   lanes: [],
 * })
 * console.log(attempt.attemptId) // "attempt-1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsAttempt extends S.Opaque<EconomicsAttempt, { readonly brand: unique symbol }>()(
  S.Struct({
    attemptId: S.String,
    mode: OptionalString,
    outcome: S.OptionFromNullOr(YeetOutcome),
    failureKind: S.OptionFromNullOr(YeetFailureKind),
    elapsedMs: S.OptionFromNullOr(S.Finite),
    terminationReason: S.OptionFromNullOr(YeetAttemptTerminationReason),
    lanes: S.Array(EconomicsLane),
  }).pipe(
    $I.annoteSchema("EconomicsAttempt", {
      description: "One terminal attempt with its resolved run mode, outcome, elapsed time and lanes.",
    })
  )
) {}

/**
 * The attempts one run directory's journal holds.
 *
 * **Example** (An empty journal)
 *
 * ```ts
 * import { EconomicsJournal } from "@beep/repo-cli/test/Yeet"
 *
 * const journal = EconomicsJournal.make({
 *   checkout: "beep-effect3",
 *   runId: "main-0123456789ab",
 *   attempts: [],
 * })
 * console.log(journal.attempts.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsJournal extends S.Opaque<EconomicsJournal, { readonly brand: unique symbol }>()(
  S.Struct({
    checkout: S.String,
    runId: S.String,
    attempts: S.Array(EconomicsAttempt),
  }).pipe(
    $I.annoteSchema("EconomicsJournal", {
      description: "One run directory's normalized terminal attempts, labelled by checkout.",
    })
  )
) {}

/**
 * What {@link YeetEconomicsReport} journals to read: the checkout root, an
 * optional branch narrowing, and whether to add the sibling fleet.
 *
 * **Example** (Request one branch's run)
 *
 * ```ts
 * import { EconomicsScopeRequest } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const request = EconomicsScopeRequest.make({ repoRoot: "/repo", branch: O.some("main"), fleet: false })
 * console.log(request.fleet) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsScopeRequest extends S.Opaque<EconomicsScopeRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    repoRoot: S.String,
    branch: OptionalString,
    fleet: S.Boolean,
  }).pipe(
    $I.annoteSchema("EconomicsScopeRequest", {
      description:
        "Checkout root, optional branch narrowing and fleet flag the economics source resolves journals from.",
    })
  )
) {}

/**
 * Why an attempt-journal read failed.
 *
 * **Details**
 *
 * - `no-runs-directory`: a non-fleet scope has no `.beep/yeet/runs`.
 * - `run-id`: deriving a branch's run id failed.
 * - `repo-root`: the working directory is not inside a git checkout.
 *
 * **Example** (Recognise the empty-scope cause)
 *
 * ```ts
 * import { YeetEconomicsErrorReason } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YeetEconomicsErrorReason.is["no-runs-directory"]("no-runs-directory")) // true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const YeetEconomicsErrorReason = LiteralKit(["no-runs-directory", "run-id", "repo-root"]).pipe(
  $I.annoteSchema("YeetEconomicsErrorReason", {
    description:
      "Economics failure cause: no runs directory in a non-fleet scope, run-id derivation or repo-root lookup.",
  })
);

/**
 * Why an attempt-journal read failed.
 *
 * @category errors
 * @since 0.0.0
 */
export type YeetEconomicsErrorReason = typeof YeetEconomicsErrorReason.Type;

/**
 * Raised by the economics source and collector; `reason` names the cause.
 *
 * **Details**
 *
 * The causes are a non-fleet scope with no `.beep/yeet/runs`
 * (`no-runs-directory`), a failed branch run-id derivation (`run-id`), and a
 * working directory outside a git checkout (`repo-root`). The collector turns
 * only `no-runs-directory` into an empty report. A bad journal never raises
 * it.
 *
 * **Example** (Construct the error)
 *
 * ```ts
 * import { YeetEconomicsError } from "@beep/repo-cli/test/Yeet"
 *
 * const error = YeetEconomicsError.make({ reason: "no-runs-directory", message: "no .beep/yeet/runs under /repo" })
 * console.log(error.reason) // "no-runs-directory"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class YeetEconomicsError extends S.TaggedError<YeetEconomicsError, { readonly brand: unique symbol }>(
  $I`YeetEconomicsError`
)(
  "YeetEconomicsError",
  {
    reason: YeetEconomicsErrorReason,
    message: S.String,
    cause: S.optionalKey(S.Defect({ includeStack: true })),
  },
  $I.annoteError<YeetEconomicsError>("YeetEconomicsError", {
    description:
      "Economics failure: a non-fleet scope with no runs directory, a failed run-id derivation or no repo root; only the first becomes an empty report.",
  })
) {
  override readonly [Runtime.errorExitCode] = 1;
}
