/**
 * Log reading rules shared by the review envelope's append-only logs: which
 * row is an item's latest (for verdicts and for question answers), whether a
 * verdict is final, which revision comes next, and whether a verdict batch is
 * locked.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import { dual, flow, pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as Num from "effect/Number"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as S from "effect/Schema"

import type { ReviewBatchId, ReviewItemId, VerdictRow } from "@beep/law-practice-domain"
import { Verdict } from "@beep/law-practice-domain"

import { ReviewRevisionExhaustedError } from "./ReviewRevisionExhausted.errors.ts"

type LogRow = { readonly itemId: ReviewItemId; readonly recordedAt: DateTime.Utc; readonly revision: number }

const LogRowRecency: Order.Order<LogRow> = Order.mapInput(DateTime.Order, (row: LogRow) => row.recordedAt)

const isMoreRecent = Order.isGreaterThan(LogRowRecency)

const isJudgementRow = (row: VerdictRow): boolean => O.isNone(row.lockedAt)

const laterRow = <Row extends LogRow>(current: Row, next: Row): Row => (isMoreRecent(current, next) ? current : next)

const isRevision = S.is(S.Int)

const revisionAfter = (itemId: ReviewItemId, rows: ReadonlyArray<LogRow>) =>
  pipe(
    A.map(rows, (row) => row.revision),
    A.match({ onEmpty: () => 1, onNonEmpty: flow(A.max(Num.Order), Num.increment) }),
    O.liftPredicate(isRevision),
    (revision) => Effect.fromOption(revision, () => ReviewRevisionExhaustedError.make({ itemId }))
  )

/**
 * Each item's latest row, keyed by item id.
 *
 * **Details**
 *
 * Latest means the greatest `recordedAt`; ties go to the row appended last,
 * since rows are read in append order. Revisions never break ties. Works for
 * any envelope log whose rows carry `itemId`, `recordedAt` and `revision`.
 *
 * **Example** (Index an empty log)
 *
 * ```ts
 * import * as HashMap from "effect/HashMap"
 * import { latestRowByItem } from "./latestVerdict.ts"
 *
 * console.log(HashMap.size(latestRowByItem([]))) // 0
 * ```
 *
 * @category reading
 */
export const latestRowByItem = <Row extends LogRow>(rows: ReadonlyArray<Row>): HashMap.HashMap<ReviewItemId, Row> =>
  A.reduce(rows, HashMap.empty<ReviewItemId, Row>(), (latest, row) =>
    HashMap.set(
      latest,
      row.itemId,
      pipe(
        HashMap.get(latest, row.itemId),
        O.map((current) => laterRow(current, row)),
        O.getOrElse(() => row)
      )
    )
  )

/**
 * The revision the next row for an item carries in a log that numbers
 * revisions per item: one more than its highest stored revision, or 1.
 *
 * **Example** (Number the first answer)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { nextItemRevision } from "./latestVerdict.ts"
 *
 * console.log(Effect.runSync(nextItemRevision([], "question:1"))) // 1
 * ```
 *
 * @category reading
 */
export const nextItemRevision: {
  (itemId: ReviewItemId): (rows: ReadonlyArray<LogRow>) => Effect.Effect<number, ReviewRevisionExhaustedError>
  (rows: ReadonlyArray<LogRow>, itemId: ReviewItemId): Effect.Effect<number, ReviewRevisionExhaustedError>
} = dual(2, (rows: ReadonlyArray<LogRow>, itemId: ReviewItemId) =>
  revisionAfter(
    itemId,
    A.filter(rows, (row) => row.itemId === itemId)
  )
)

/**
 * Each item's latest verdict row across every batch, keyed by item id.
 *
 * **Details**
 *
 * Latest means the greatest `recordedAt`; ties go to the row appended last,
 * since rows are read in append order. Revisions never break ties: they count
 * per item within one batch, and a later revision is always appended later. Lock rows (rows with `lockedAt`) are skipped: they only
 * mark their batch closed, so locking never changes an item's verdict, even
 * when `recordedAt` ties across batches.
 *
 * **Example** (Index an empty log)
 *
 * ```ts
 * import * as HashMap from "effect/HashMap"
 * import { latestVerdictByItem } from "./latestVerdict.ts"
 *
 * console.log(HashMap.size(latestVerdictByItem([]))) // 0
 * ```
 *
 * @category reading
 */
export const latestVerdictByItem = (rows: ReadonlyArray<VerdictRow>): HashMap.HashMap<ReviewItemId, VerdictRow> =>
  latestRowByItem(A.filter(rows, isJudgementRow))

/**
 * Whether a verdict row closes its item: `right` and `wrong` are final;
 * `partly` and `withdrawn` return the item to the queue.
 *
 * **Example** (Check a partly verdict)
 *
 * ```ts
 * import { isFinalVerdict } from "./latestVerdict.ts"
 *
 * console.log(typeof isFinalVerdict) // "function"
 * ```
 *
 * @category reading
 */
export const isFinalVerdict = (row: VerdictRow): boolean =>
  Verdict.is.right(row.verdict) || Verdict.is.wrong(row.verdict)

/**
 * The batch's latest row (greatest `recordedAt`, then the row appended last),
 * or none when the batch has no rows.
 *
 * **Example** (Read an empty batch)
 *
 * ```ts
 * import { latestBatchRow } from "./latestVerdict.ts"
 *
 * console.log(latestBatchRow([], "sitting-1")._tag) // "None"
 * ```
 *
 * @category reading
 */
export const latestBatchRow: {
  (batchId: ReviewBatchId): (rows: ReadonlyArray<VerdictRow>) => O.Option<VerdictRow>
  (rows: ReadonlyArray<VerdictRow>, batchId: ReviewBatchId): O.Option<VerdictRow>
} = dual(2, (rows: ReadonlyArray<VerdictRow>, batchId: ReviewBatchId): O.Option<VerdictRow> =>
  pipe(
    A.filter(rows, (row) => row.batchId === batchId),
    A.match({
      onEmpty: O.none,
      onNonEmpty: (batch) => O.some(A.reduce(A.tailNonEmpty(batch), A.headNonEmpty(batch), laterRow))
    })
  )
)

/**
 * The revision the next row for an item in a batch carries: one more than the
 * highest stored revision of that item in that batch, or 1.
 *
 * **Example** (Number the first verdict)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { nextRevision } from "./latestVerdict.ts"
 *
 * console.log(Effect.runSync(nextRevision([], "claim-finding:1", "sitting-1"))) // 1
 * ```
 *
 * @category reading
 */
export const nextRevision: {
  (
    itemId: ReviewItemId,
    batchId: ReviewBatchId
  ): (rows: ReadonlyArray<VerdictRow>) => Effect.Effect<number, ReviewRevisionExhaustedError>
  (
    rows: ReadonlyArray<VerdictRow>,
    itemId: ReviewItemId,
    batchId: ReviewBatchId
  ): Effect.Effect<number, ReviewRevisionExhaustedError>
} = dual(3, (rows: ReadonlyArray<VerdictRow>, itemId: ReviewItemId, batchId: ReviewBatchId) =>
  revisionAfter(
    itemId,
    A.filter(rows, (row) => row.itemId === itemId && row.batchId === batchId)
  )
)

/**
 * When the batch was locked: the `lockedAt` of its first row that carries
 * one, or none while the batch is open.
 *
 * **Example** (Read an open batch)
 *
 * ```ts
 * import { batchLockedAt } from "./latestVerdict.ts"
 *
 * console.log(batchLockedAt([], "sitting-1")._tag) // "None"
 * ```
 *
 * @category reading
 */
export const batchLockedAt: {
  (batchId: ReviewBatchId): (rows: ReadonlyArray<VerdictRow>) => O.Option<DateTime.Utc>
  (rows: ReadonlyArray<VerdictRow>, batchId: ReviewBatchId): O.Option<DateTime.Utc>
} = dual(2, (rows: ReadonlyArray<VerdictRow>, batchId: ReviewBatchId): O.Option<DateTime.Utc> =>
  A.findFirst(rows, (row) => (row.batchId === batchId ? row.lockedAt : O.none()))
)
