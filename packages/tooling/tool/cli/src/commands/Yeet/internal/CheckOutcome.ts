/**
 * Closed literal domains shared by the watch stream and the settle rule.
 *
 * **Details**
 *
 * `WatchStream.ts` classifies GitHub's raw check vocabulary into
 * {@link YeetCheckOutcome}, and `Settle.ts` folds those outcomes into a settle
 * verdict whose wait reason is {@link YeetSettleReason}. The watch snapshot
 * carries the verdict, so the two modules would otherwise import each other;
 * this leaf holds the vocabulary both speak and imports nothing from either.
 *
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import { BEHIND_GATE } from "../../Pr/internal/BehindGate.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/CheckOutcome");

/**
 * Closed outcome domain a check occupies from the watch's point of view.
 *
 * **Details**
 *
 * This is the internal vocabulary events speak. The boundary keeps GitHub's
 * raw `bucket`/`state` strings; `classifyYeetCheckOutcome` in `WatchStream.ts`
 * maps them here totally, so downstream code matches on four cases instead of
 * an open-ended string set.
 *
 * **Example** (Check an outcome)
 *
 * ```ts
 * import { YeetCheckOutcome } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YeetCheckOutcome.is.fail("fail")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const YeetCheckOutcome = LiteralKit(["pending", "pass", "fail", "skip"]).pipe(
  $I.annoteSchema("YeetCheckOutcome", {
    title: "Yeet Check Outcome",
    description: "Closed classification of one PR check's state within a watch snapshot.",
  })
);

/**
 * Closed outcome domain a check occupies from the watch's point of view.
 *
 * @category type-level
 * @since 0.0.0
 */
export type YeetCheckOutcome = typeof YeetCheckOutcome.Type;

/**
 * Why a merge loop is still waiting on a head, as the gate line names it.
 *
 * **Details**
 *
 * `base-conflict`: the pull request no longer merges cleanly into its base
 * (`mergeable: CONFLICTING` / `mergeStateStatus: DIRTY`); GitHub empties the
 * check rollup in that state, so every context looks missing — the wait is
 * named, never counted toward the settle budget, and clears when the woken
 * agent merges the base and pushes. Under `--until-ready` the same literal
 * names the P0 `base-conflict` inbox row that wakes that agent: the wait
 * clears by re-reading the pull request, the row by the push superseding its
 * wave, or by a `cleared` ack the loop writes when the same head turns
 * mergeable again. `registration`: no checks have reported for the
 * head yet (GitHub's post-push registration window). `required-pending`: expected required
 * contexts are missing or still pending. `heavy-not-admitted`: the only open
 * contexts belong to a gated family (`Heavy / *`) whose admission verdict is
 * `hold` — absent by design until a draft becomes ready, so the wait is
 * named and never counted toward the settle timeout (ttc B8).
 * `closeout-pending`: the required census settled and the read-first closeout
 * has not yet bound this head. `settle-timeout`: the census never settled
 * within `--settle-timeout`; the only terminal reason. The settle rule itself
 * lives in `Settle.ts`; the `settle-changed` watch event streams the reason.
 *
 * **Example** (Check a reason)
 *
 * ```ts
 * import { YeetSettleReason } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YeetSettleReason.is["settle-timeout"]("settle-timeout")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const YeetSettleReason = LiteralKit([
  "base-conflict",
  "registration",
  "required-pending",
  "heavy-not-admitted",
  "closeout-pending",
  "settle-timeout",
]).pipe(
  $I.annoteSchema("YeetSettleReason", {
    title: "Yeet Settle Reason",
    description: "Why a merge loop is still waiting on a pull request head.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type YeetSettleReason = typeof YeetSettleReason.Type;

/**
 * Reads the check `Gate` of a draft as skipped.
 *
 * **Details**
 *
 * `Gate` is red on every draft, because a draft runs no heavy lane. That red
 * says nothing about the content, so it must not stop the step that makes the
 * draft ready. Every other check, and `Gate` itself once the pull request is
 * ready, keeps its result.
 *
 * **Example** (A draft with a red Gate)
 *
 * ```ts
 * import { skipDraftGate } from "@beep/repo-cli/test/Yeet"
 *
 * const rows = [{ name: "Gate", bucket: "fail", state: "FAILURE" }]
 * console.log(skipDraftGate(true)(rows)[0]?.bucket) // "skipping"
 * console.log(skipDraftGate(false)(rows)[0]?.bucket) // "fail"
 * ```
 *
 * @param draft - Whether the pull request is a draft.
 * @returns A function that maps the check rows GitHub reports.
 * @category utilities
 * @since 0.0.0
 */
export const skipDraftGate =
  (draft: boolean) =>
  <Row extends { readonly bucket: string; readonly name: string; readonly state: string }>(
    rows: ReadonlyArray<Row>
  ): ReadonlyArray<Row> =>
    draft ? A.map(rows, (row) => (row.name === "Gate" ? { ...row, bucket: "skipping", state: "SKIPPED" } : row)) : rows;

/**
 * The required check rows of a pull request, with the checks behind `Gate` on a draft.
 *
 * **Details**
 *
 * {@link skipDraftGate} hides the red `Gate` of a draft. When the ruleset
 * requires `Gate` in place of the checks it judges, a red one among them would
 * be hidden too. So a draft counts each of them as required.
 *
 * **Example** (A red SAST on a draft)
 *
 * ```ts
 * import { draftRequiredRows } from "@beep/repo-cli/test/Yeet"
 *
 * const checks = [{ name: "SAST" }, { name: "Property Laws" }]
 * console.log(draftRequiredRows(true)(checks, [])) // [{ name: "SAST" }]
 * console.log(draftRequiredRows(false)(checks, [])) // []
 * ```
 *
 * @param draft - Whether the pull request is a draft.
 * @returns A function from all check rows and the required ones to the rows that count as required.
 * @category utilities
 * @since 0.0.0
 */
export const draftRequiredRows =
  (draft: boolean) =>
  <Row extends { readonly name: string }>(
    checks: ReadonlyArray<Row>,
    required: ReadonlyArray<Row>
  ): ReadonlyArray<Row> =>
    draft
      ? A.appendAll(
          required,
          A.filter(checks, ({ name }) => A.contains(BEHIND_GATE, name) && !A.some(required, (row) => row.name === name))
        )
      : required;
