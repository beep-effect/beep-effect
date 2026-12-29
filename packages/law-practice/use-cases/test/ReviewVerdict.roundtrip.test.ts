import { ReviewItem } from "@beep/law-practice-domain/values/ReviewItem";
import {
  RecordVerdictInput,
  ReviewQueue,
  ReviewQueueLive,
  VerdictBatchLockedError,
} from "@beep/law-practice-use-cases/ReviewQueue";
import { VerdictLogMemory } from "@beep/law-practice-use-cases/test";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

const decodeItem = S.decodeUnknownEffect(ReviewItem);
const decodeClaimFinding = S.decodeUnknownEffect(ReviewItem.cases["claim-finding"]);
const isLockedError = S.is(VerdictBatchLockedError);

const TestLayer = ReviewQueueLive.pipe(Layer.provide(VerdictLogMemory));

const BATCH_A = "sitting-2026-10-14-a";
const BATCH_B = "sitting-2026-10-14-b";
const FINDING_ID = "claim-finding:1";
const CLAIM_ID = 7;
const NOTE = "The reference shows a latch, not a hinge.";

const T_WRONG = 1_760_400_000_000;
const T_RIGHT = 1_760_400_060_000;
const T_LOCK = 1_760_400_120_000;
const T_BATCH_B = 1_760_400_180_000;

const encodedItem = (kind: string, itemId: string) => ({
  kind,
  itemId,
  text: "Claim 1 element (b) is disclosed by the cited reference.",
  sourceRefs: [{ boxFileId: "1234567890", quote: { _tag: "Quote", exact: "a hinge coupling the lid to the base" } }],
  ...(kind === "claim-finding" ? { claimId: CLAIM_ID } : {}),
});

const claimFinding = decodeClaimFinding(encodedItem("claim-finding", FINDING_ID));

const verdictAt = Effect.fnUntraced(function* (at: number, input: RecordVerdictInput) {
  yield* TestClock.setTime(at);
  const queue = yield* ReviewQueue;
  return yield* queue.recordVerdict(input);
});

const finding = (
  batchId: string,
  verdict: "right" | "wrong" | "partly" | "withdrawn",
  note: O.Option<string> = O.none()
) => RecordVerdictInput.make({ itemId: FINDING_ID, batchId, verdict, note });

describe("@beep/law-practice-use-cases review verdict round trip", () => {
  it.effect.prop(
    "round-trips review queue verdict submissions",
    [Arbitrary.schema(RecordVerdictInput)],
    ([value]) =>
      Effect.gen(function* () {
        const wire = yield* S.encodeEffect(RecordVerdictInput)(value);
        const decoded = yield* S.decodeEffect(RecordVerdictInput)(wire);
        assertTrue(S.toEquivalence(RecordVerdictInput)(decoded, value));
      }),
    { arbitrary: fcRuns(25) }
  );
  it.layer(TestLayer, { timeout: "10 seconds" })("superseded and locked batch", (it) => {
    it.effect(
      "records, supersedes and locks a verdict",
      Effect.fnUntraced(function* () {
        const queue = yield* ReviewQueue;
        const item = yield* claimFinding;
        const decodedItem = yield* decodeItem(encodedItem("claim-finding", FINDING_ID));
        expect(decodedItem).toStrictEqual(item);
        const other = yield* decodeItem(encodedItem("kg-answer", "kg-answer:1"));

        const openItems1 = yield* queue.openItems([item, other]);
        expect(openItems1).toStrictEqual([item, other]);

        const wrong = yield* verdictAt(T_WRONG, finding(BATCH_A, "wrong", O.some(NOTE)));
        expect(wrong.revision).toBe(1);
        const openItems2 = yield* queue.openItems([item]);
        expect(openItems2).toStrictEqual([]);

        const right = yield* verdictAt(T_RIGHT, finding(BATCH_A, "right"));
        expect(right.revision).toBe(2);
        expect(DateTime.toEpochMillis(right.recordedAt)).toBe(T_RIGHT);

        const afterUndo = yield* queue.readLog;
        expect(afterUndo).toHaveLength(2);
        expect(afterUndo[0]).toStrictEqual(wrong);
        assertSome(
          O.flatMap(A.get(afterUndo, 0), (row) => row.note),
          NOTE
        );

        yield* TestClock.setTime(T_LOCK);
        const lock = yield* queue.lockBatch(BATCH_A);
        expect(lock.revision).toBe(3);
        expect(lock.verdict).toBe("right");
        expect(DateTime.toEpochMillis(lock.recordedAt)).toBe(T_RIGHT);
        assertSome(O.map(lock.lockedAt, DateTime.toEpochMillis), T_LOCK);

        const rejected = yield* Effect.flip(verdictAt(T_BATCH_B, finding(BATCH_A, "wrong")));
        const lockedError = yield* rejected.pipe(O.liftPredicate(isLockedError), Effect.fromOption);
        expect(lockedError.batchId).toBe(BATCH_A);
        expect(DateTime.toEpochMillis(lockedError.lockedAt)).toBe(T_LOCK);

        const relock = yield* Effect.flip(queue.lockBatch(BATCH_A));
        expect(relock._tag).toBe("VerdictBatchLockedError");

        const emptyLock = yield* Effect.flip(queue.lockBatch("sitting-2026-10-14-empty"));
        expect(emptyLock._tag).toBe("VerdictBatchEmptyError");

        const inB = yield* verdictAt(
          T_BATCH_B,
          RecordVerdictInput.make({ itemId: "kg-answer:1", batchId: BATCH_B, verdict: "right" })
        );
        expect(inB.revision).toBe(1);
        assertNone(inB.lockedAt);

        const sameItemInB = yield* verdictAt(T_BATCH_B, finding(BATCH_B, "right"));
        expect(sameItemInB.revision).toBe(1);
        expect(sameItemInB.batchId).toBe(BATCH_B);

        const rows = yield* queue.readLog;
        expect(rows).toHaveLength(5);
      })
    );
  });

  it.layer(TestLayer, { timeout: "10 seconds" })("final partly", (it) => {
    it.effect(
      "a final partly verdict returns the item to the queue",
      Effect.fnUntraced(function* () {
        const queue = yield* ReviewQueue;
        const item = yield* claimFinding;

        yield* verdictAt(T_WRONG, finding(BATCH_A, "right"));
        const openItems3 = yield* queue.openItems([item]);
        expect(openItems3).toStrictEqual([]);

        yield* verdictAt(T_RIGHT, finding(BATCH_B, "partly"));
        const openItems4 = yield* queue.openItems([item]);
        expect(openItems4).toStrictEqual([item]);
      })
    );
  });

  it.layer(TestLayer, { timeout: "10 seconds" })("verdicts recorded out of date order", (it) => {
    it.effect(
      "keeps the later-dated final verdict over an earlier-dated row recorded after it",
      Effect.fnUntraced(function* () {
        const queue = yield* ReviewQueue;
        const item = yield* claimFinding;

        yield* verdictAt(T_RIGHT, finding(BATCH_A, "right"));
        yield* verdictAt(T_WRONG, finding(BATCH_B, "partly"));
        const openItems = yield* queue.openItems([item]);
        expect(openItems).toStrictEqual([]);
      })
    );
  });

  it.layer(TestLayer, { timeout: "10 seconds" })("question items", (it) => {
    it.effect(
      "never lists a question item as open, even with no verdict rows",
      Effect.fnUntraced(function* () {
        const queue = yield* ReviewQueue;
        const item = yield* claimFinding;
        const question = yield* S.decodeEffect(ReviewItem.cases.question)({
          kind: "question",
          itemId: "question:1",
          text: "Which due date should be docketed?",
          sourceRefs: [],
          facts: [],
          options: [
            { optionId: "use-stated", label: "Use the stated date" },
            { optionId: "handle-myself", label: "I'll handle it" },
          ],
        });

        const openItems5 = yield* queue.openItems([question, item]);
        expect(openItems5).toStrictEqual([item]);
      })
    );
  });

  it.layer(TestLayer, { timeout: "10 seconds" })("withdrawn verdict", (it) => {
    it.effect(
      "withdraws an accidental wrong in the same batch, keeps both rows, and reopens the item",
      Effect.fnUntraced(function* () {
        const queue = yield* ReviewQueue;
        const item = yield* claimFinding;

        yield* verdictAt(T_WRONG, finding(BATCH_A, "wrong"));
        const openItems6 = yield* queue.openItems([item]);
        expect(openItems6).toStrictEqual([]);

        yield* verdictAt(T_RIGHT, finding(BATCH_A, "withdrawn"));
        const rows = yield* queue.readLog;

        expect(A.map(rows, (row) => [row.verdict, row.revision])).toStrictEqual([
          ["wrong", 1],
          ["withdrawn", 2],
        ]);
        const openItems7 = yield* queue.openItems([item]);
        expect(openItems7).toStrictEqual([item]);
      })
    );
  });

  it.layer(TestLayer, { timeout: "10 seconds" })("lock row on a timestamp tie", (it) => {
    it.effect(
      "keeps the later batch's verdict when an earlier batch is locked at the same recordedAt",
      Effect.fnUntraced(function* () {
        const queue = yield* ReviewQueue;
        const item = yield* claimFinding;

        yield* verdictAt(T_WRONG, finding(BATCH_A, "right"));
        yield* verdictAt(T_WRONG, finding(BATCH_B, "wrong"));
        yield* TestClock.setTime(T_LOCK);
        yield* queue.lockBatch(BATCH_A);
        const openItems8 = yield* queue.openItems([item]);
        expect(openItems8).toStrictEqual([]);
      })
    );
  });

  it.layer(TestLayer, { timeout: "10 seconds" })("cross-batch tie", (it) => {
    it.effect(
      "gives a tie on recordedAt to the row appended last",
      Effect.fnUntraced(function* () {
        const queue = yield* ReviewQueue;
        const item = yield* claimFinding;

        const first = yield* verdictAt(T_WRONG, finding(BATCH_A, "right"));
        const second = yield* verdictAt(T_WRONG, finding(BATCH_B, "partly"));
        expect([first.revision, second.revision]).toStrictEqual([1, 1]);
        assertTrue(DateTime.Equivalence(first.recordedAt, second.recordedAt));

        const openItems9 = yield* queue.openItems([item]);
        expect(openItems9).toStrictEqual([item]);
      })
    );
  });

  it.layer(TestLayer, { timeout: "10 seconds" })("revision tie across batches", (it) => {
    it.effect(
      "numbers revisions independently across batches at the same timestamp",
      Effect.fnUntraced(function* () {
        yield* verdictAt(T_WRONG, finding(BATCH_A, "wrong"));
        const revised = yield* verdictAt(T_WRONG, finding(BATCH_A, "right"));
        const other = yield* verdictAt(T_WRONG, finding(BATCH_B, "wrong"));
        expect([revised.revision, other.revision]).toStrictEqual([2, 1]);
      })
    );
  });
});
