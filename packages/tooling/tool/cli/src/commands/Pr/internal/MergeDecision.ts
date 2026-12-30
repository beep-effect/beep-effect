/**
 * The merge decision: one pull request, read at a pinned head, merges or is
 * held on its first unmet criterion of AGENTS.md "Mergeable".
 *
 * **Details**
 *
 * The decision is a pure function of a {@link MergeGateRead}, so it can be
 * tested from recorded GitHub payloads. Every unknown fails closed: an
 * unreadable ruleset, a thread count that did not come back, an unknown review
 * window, a commitlint run that gave no verdict, and a
 * required context with no check run.
 *
 * The read also lists the head's workflow runs, because the base ruleset reads
 * only the newest run's check suite per workflow file and event: a check run in
 * an older run's suite does not count there, however new its id (#3133,
 * 2026-11-12). The gate drops a required context's runs there before it takes
 * the newest run per name, so red, pending and green are judged on the run
 * GitHub reads; an optional check, which the ruleset does not read, keeps its
 * newest run across suites.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { $RepoCliId } from "@beep/identity/packages"
import { LiteralKit } from "@beep/schema"

import type { GithubCheckRunRecord } from "../../../internal/github/GithubRest.ts"
import { GATE_CHECK, withChecksBehindGate } from "./BehindGate.ts"
import { MergeGateCheckRun, mergeGateGoodConclusion } from "./MergeGate.schemas.ts"
import { YeetReviewWindow, renderYeetReviewWindow } from "./ReviewWindow.ts"
import { SquashCommitlintReport, renderSquashCommitlintVerdict } from "./SquashCommitlint.ts"
import type { HeadCheckVerdict, HiddenRequiredCheck, HiddenRequiredState } from "./SuiteShadow.ts"
import {
  HeadWorkflowSuitesField,
  SHADOWED_REQUIRED_REMEDY,
  gateCountsCheck,
  hiddenRequiredChecksOf,
  renderHiddenRequiredChecks
} from "./SuiteShadow.ts"

const $I = $RepoCliId.create("commands/Pr/internal/MergeDecision")

/**
 * A check the orchestrator tolerates red or pending, with the reason.
 *
 * **Example** (Tolerate a rate-limited preview)
 *
 * ```ts
 * import { MergeGateTolerance } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 *
 * const tolerance = MergeGateTolerance.make({
 *   check: "Vercel - preview",
 *   attribution: "deployment rate limited",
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
      description: "A check tolerated red or pending with its attribution: only for non-required checks."
    })
  )
) {}

/**
 * Build a parser for one `"<check>=<attribution>"` flag value: split on the
 * first `=`, trim both sides, refuse an empty side. `--allow-red` and
 * `pr ready --inherited` share this form.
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
        attribution: Str.trim(Str.slice(separator + 1)(value))
      })),
      O.filter(({ check, attribution }) => Str.isNonEmpty(check) && Str.isNonEmpty(attribution)),
      O.map(make)
    )

/**
 * Parse one `--allow-red "<check>=<attribution>"` argument.
 *
 * **Example** (Parse a tolerance)
 *
 * ```ts
 * import { parseMergeGateTolerance } from "@beep/repo-cli/commands/Pr/internal/MergeDecision"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(parseMergeGateTolerance("Vercel - preview=inherited from main"))) // true
 * console.log(O.isNone(parseMergeGateTolerance("Vercel - preview"))) // true
 * ```
 *
 * @param value - One `--allow-red` argument.
 * @returns The tolerance, or none when the form is wrong.
 * @category models
 * @since 0.0.0
 */
export const parseMergeGateTolerance = parseAttributedCheck((fields) => MergeGateTolerance.make(fields))

/**
 * The label an owner puts on a pull request it will merge itself: the gate
 * holds it as `owner-hold`, and the gate table never offers it.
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
export const MERGE_GATE_OWNER_HOLD_LABEL = "owner-merge-hold"

/**
 * Everything the gate decides on, read once from GitHub at a point in time.
 *
 * **Details**
 *
 * `requiredContexts` is `None` when the base ruleset could not be read;
 * `unresolvedThreads` is `None` when the GraphQL thread read failed or was
 * truncated; `window` is `unknown` when the review-window reads failed;
 * `squashCommitlint` carries an `unavailable` verdict when commitlint could not
 * judge the squash message. `workflowSuites` lists workflow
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
 *   requiredContexts: O.some(["Lint"]),
 *   checkRuns: [],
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
    requiredContexts: S.NonEmptyString.pipe(S.Array, S.Option),
    checkRuns: S.Array(MergeGateCheckRun),
    window: YeetReviewWindow,
    queue: S.optional(S.Struct({ reviewedHead: S.Option(S.NonEmptyString) })),
    unresolvedThreads: S.Option(S.Finite),
    squashCommitlint: SquashCommitlintReport,
    readAt: S.DateTimeUtcFromString,
    workflowSuites: HeadWorkflowSuitesField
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
  "stack-out-of-date"
]).pipe($I.annoteSchema("MergeGateHoldReason", { description: "An unmet merge-gate criterion." }))

/**
 * @category models
 * @since 0.0.0
 */
export type MergeGateHoldReason = typeof MergeGateHoldReason.Type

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
    tolerated: S.Array(MergeGateTolerance)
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
)

/**
 * @category models
 * @since 0.0.0
 */
export type MergeGateDecision = typeof MergeGateDecision.Type

/**
 * What the caller asserts about the merge: the head it saw, the time and optional check tolerances.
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
 * })
 * console.log(options.wantSha) // abc
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MergeGateOptions extends S.Opaque<MergeGateOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    wantSha: S.NonEmptyString,
    now: S.DateTimeUtcFromString,
    tolerate: S.Array(MergeGateTolerance)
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
  )

const hold = (prNumber: number, reason: MergeGateHoldReason, detail: string): MergeGateHold =>
  MergeGateHold.make({ prNumber, reason, detail })

const holdWhen = (
  condition: boolean,
  prNumber: number,
  reason: MergeGateHoldReason,
  detail: string
): O.Option<MergeGateHold> => (condition ? O.some(hold(prNumber, reason, detail)) : O.none())

const names = (runs: ReadonlyArray<MergeGateCheckRun>): string =>
  A.join(
    A.map(runs, (run) => run.name),
    ", "
  )

const sameHead = (want: string, head: string): boolean => Str.startsWith(want)(head) || want === head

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
    A.some(read.labels, (label) => Str.toLowerCase(label) === MERGE_GATE_OWNER_HOLD_LABEL),
    read.prNumber,
    "owner-hold",
    `labelled ${MERGE_GATE_OWNER_HOLD_LABEL}. Remove the label before admission.`
  ),
  holdWhen(read.mergeableState === "dirty", read.prNumber, "conflicting", "conflicts with the base; owner merges main")
]

const squashCommitlintHold = (read: MergeGateRead): O.Option<MergeGateHold> =>
  holdWhen(
    read.squashCommitlint.verdict._tag !== "pass",
    read.prNumber,
    "squash-commitlint",
    renderSquashCommitlintVerdict(read.squashCommitlint.verdict)
  )

const runsHold = (
  runs: ReadonlyArray<MergeGateCheckRun>,
  prNumber: number,
  reason: MergeGateHoldReason,
  prefix: string
): O.Option<MergeGateHold> => holdWhen(A.isReadonlyArrayNonEmpty(runs), prNumber, reason, `${prefix}: ${names(runs)}`)

const isPending = (run: MergeGateCheckRun): boolean => run.status !== "completed"
const isRed = ({ conclusion, name }: MergeGateCheckRun): boolean =>
  name === GATE_CHECK ? conclusion !== "success" : !mergeGateGoodConclusion(conclusion)
const isFinishedRed = (run: MergeGateCheckRun): boolean => !isPending(run) && isRed(run)

// The check runs the gate counts: a required context's only in a suite the
// base ruleset reads (none a newer run of the same workflow and event
// replaced), every other check's wherever it reported.
const countedRuns = (read: MergeGateRead, contexts: ReadonlyArray<string>): ReadonlyArray<MergeGateCheckRun> => {
  const counts = gateCountsCheck(read.workflowSuites, contexts)
  return A.filter(read.checkRuns, (run) => counts(run.name, run.checkSuiteId))
}

const verdictOf = (run: MergeGateCheckRun): HeadCheckVerdict =>
  isPending(run) ? "pending" : isRed(run) ? "red" : "green"

// Required contexts with no run the ruleset reads, each judged by its newest
// copy in a suite a newer run of the same workflow and event replaced.
const hiddenOf = (read: MergeGateRead, contexts: ReadonlyArray<string>): ReadonlyArray<HiddenRequiredCheck> =>
  hiddenRequiredChecksOf({ requiredContexts: contexts, runs: read.checkRuns, suites: read.workflowSuites, verdictOf })

const hiddenIn = (
  hidden: ReadonlyArray<HiddenRequiredCheck>,
  state: HiddenRequiredState
): ReadonlyArray<HiddenRequiredCheck> => A.filter(hidden, (entry) => entry.state === state)

const isHidden = (hidden: ReadonlyArray<HiddenRequiredCheck>, context: string): boolean =>
  A.some(hidden, (entry) => entry.context === context)

// A hidden red holds as a red; a passing copy whose replacing run finished
// needs a person; a copy or replacing run still going may yet report it.
const hiddenHolds = (
  read: MergeGateRead,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): ReadonlyArray<O.Option<MergeGateHold>> => {
  const red = hiddenIn(hidden, "red")
  const shadowed = hiddenIn(hidden, "shadowed")
  const pending = hiddenIn(hidden, "pending")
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
    )
  ]
}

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
          )
  })

const checksHolds = (
  { read, options }: MergeGateInput,
  latest: HashMap.HashMap<string, MergeGateCheckRun>,
  contexts: ReadonlyArray<string>,
  hidden: ReadonlyArray<HiddenRequiredCheck>
): ReadonlyArray<O.Option<MergeGateHold>> => {
  const required = HashSet.fromIterable(contexts)
  const tolerated = HashSet.fromIterable(A.map(options.tolerate, (tolerance) => tolerance.check))
  const runs = latest.pipe(HashMap.values, A.fromIterable)
  const requiredRuns = A.filter(runs, (run) => HashSet.has(required, run.name))
  const optionalRuns = A.filter(runs, (run) => !HashSet.has(required, run.name) && !HashSet.has(tolerated, run.name))
  const missing = A.filter(contexts, (context) => !HashMap.has(latest, context) && !isHidden(hidden, context))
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
    runsHold(A.filter(optionalRuns, isFinishedRed), read.prNumber, "red", "red, attribute it before tolerating")
  ]
}

const windowStep = ({ read, options }: MergeGateInput): Result.Result<number, MergeGateHold> => {
  const window = read.window
  if (window._tag === "unknown") {
    return Result.fail(hold(read.prNumber, "review-window-unknown", renderYeetReviewWindow(window)))
  }
  if (window._tag === "open" && !(read.queue !== undefined && O.contains(read.queue.reviewedHead, read.headSha))) {
    return Result.fail(hold(read.prNumber, "review-window-open", renderYeetReviewWindow(window)))
  }
  return Result.succeed(
    DateTime.make(window.anchoredAt).pipe(
      O.map((anchored) => Math.floor((DateTime.toEpochMillis(options.now) - DateTime.toEpochMillis(anchored)) / 1000)),
      O.getOrElse(() => 0)
    )
  )
}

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
    onSome: (count) => holdWhen(count > 0, read.prNumber, "threads-unresolved", `${count} unresolved thread(s)`)
  })

const judge = (input: MergeGateInput) => {
  const { read } = input
  const contexts = Result.map(requiredContextsStep(read), (names) =>
    withChecksBehindGate(
      names,
      A.map(read.checkRuns, (run) => run.name)
    )
  )
  const ruleset = Result.getOrElse(contexts, A.empty<string>)
  const live = mergeGateLatestRunPerName(countedRuns(read, ruleset))
  const hidden = hiddenOf(read, ruleset)
  const window = windowStep(input)
  const holds = A.getSomes([
    ...structuralHolds(input),
    squashCommitlintHold(read),
    ...Result.match(contexts, {
      onFailure: (held): ReadonlyArray<O.Option<MergeGateHold>> => [O.some(held)],
      onSuccess: (required) => checksHolds(input, live, required, hidden)
    }),
    Result.getFailure(window),
    threadsHold(read)
  ])
  return { holds, live, window }
}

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
 *   requiredContexts: O.some(["Lint"]),
 *   checkRuns: [{ id: 1, name: "Lint", status: "completed", conclusion: "success" }],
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
 *   options: { wantSha: "abc", now: DateTime.makeUnsafe(0), tolerate: [] },
 * })
 * holds.map((hold) => hold.reason) // => ["draft", "review-window-unknown"]
 * ```
 *
 * @param input - The read and the caller's assertions.
 * @returns Every hold, empty when the gate is met.
 * @category workflows
 * @since 0.0.0
 */
export const mergeGateHolds = (input: MergeGateInput): ReadonlyArray<MergeGateHold> => judge(input).holds

/**
 * Decide the gate from one read. Pure, so recorded payloads prove every branch.
 *
 * **Details**
 *
 * Every criterion judges a required context on the check runs the base
 * ruleset reads: its run in a check suite a newer run of the same workflow and
 * event replaced is dropped before the newest run per name is taken, so a live
 * red stays red however green an older suite's copy is. An optional check is
 * judged on its newest run over every suite, as before #3133, so its red in a replaced suite still holds.
 *
 * Criteria in order, first failure wins: head unchanged since the caller
 * looked; not draft; not labelled `owner-merge-hold`; not conflicting; the predicted squash commit message
 * passes commitlint; base ruleset readable; every required
 * context registered, complete and green; no hidden required context
 * (`required-red` for a red copy, `required-shadowed` for a green one whose
 * replacing run finished, `required-pending` otherwise); every other
 * check complete and
 * green unless tolerated with an attribution; review window known and
 * elapsed or an exact-head Greptile review for a queued branch; thread count known and zero. The order puts
 * the cheap structural refusals first and the two judgment calls (window,
 * threads) last, matching the hand-run gate.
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
 *   requiredContexts: O.some([]),
 *   checkRuns: [],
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
 *   options: { wantSha: "abc", now: DateTime.makeUnsafe(0), tolerate: [] },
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
  const { read, options } = input
  const { holds, live, window } = judge(input)
  return O.getOrElse(A.head(holds), (): MergeGateDecision =>
    MergeGateMerge.make({
      prNumber: read.prNumber,
      headSha: read.headSha,
      commitTitle: read.squashCommitlint.message.header,
      commitMessage: read.squashCommitlint.message.body,
      // Every hold above is None here, so the ruleset and window steps succeeded.
      windowAgeSeconds: Result.getOrThrow(window),
      tolerated: A.filter(options.tolerate, (tolerance) => HashMap.has(live, tolerance.check))
    })
  )
}

const attributedList = (label: string, entries: ReadonlyArray<MergeGateTolerance>): O.Option<string> =>
  A.isReadonlyArrayNonEmpty(entries)
    ? O.some(
        `${label}: ${A.join(
          A.map(entries, (entry) => `${entry.check} [${entry.attribution}]`),
          "; "
        )}`
      )
    : O.none()

const suffixed = (lists: ReadonlyArray<string>): string =>
  A.join(
    A.map(lists, (list) => ` ${list}`),
    ""
  )

const renderMerge = (decision: MergeGateMerge): string => {
  const met = `at ${Str.slice(0, 10)(decision.headSha)} (window ${decision.windowAgeSeconds}s)`
  return `#${decision.prNumber} GATE-MET ${met}${suffixed(A.getSomes([attributedList("tolerated", decision.tolerated)]))}`
}

/**
 * Render a decision as the one line the hand-off log keeps.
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
  decision._tag === "hold" ? `#${decision.prNumber} HOLD ${decision.reason}: ${decision.detail}` : renderMerge(decision)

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
    checkSuiteId: run.checkSuiteId
  })
