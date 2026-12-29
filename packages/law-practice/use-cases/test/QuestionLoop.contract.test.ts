import { AnswerState } from "@beep/law-practice-domain/values/AnswerRow";
import {
  AnswerLogError,
  DigestSelection,
  QuestionNotFoundError,
  RecordAnswerInput,
  UnknownQuestionOptionError,
} from "@beep/law-practice-use-cases/QuestionQueue";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const itemId = "question:docket-intake:1";

const encodedAnswers = [
  { state: "decided", itemId, optionId: "keep-date" },
  { state: "pending-on-client", itemId, resurfaceOn: "2026-11-02", note: "Waiting on the client." },
  { state: "keep-reminding", itemId },
  { state: "withdrawn", itemId },
];

const question = {
  kind: "question",
  itemId,
  text: "Is the response date November 2 or October 2?",
  sourceRefs: [],
  facts: [],
  options: [
    { optionId: "keep-date", label: "Keep the current date" },
    {
      optionId: "move-to-2026-11-02",
      label: "Move the date",
      write: { kind: "calendar-date", title: "Response due", dueOn: "2026-11-02", eventId: "evt-0001" },
    },
  ],
};

const roundTrips = Effect.fn("roundTrips")(function* <A, I>(schema: S.Codec<A, I>, input: unknown) {
  const decoded = yield* S.decodeUnknownEffect(schema)(input);
  const value = yield* S.encodeEffect(schema)(decoded);
  expect(value).toStrictEqual(input);
  return decoded;
});

describe("@beep/law-practice-use-cases QuestionQueue schemas", () => {
  it.effect(
    "decodes and round-trips a submitted answer in every state",
    Effect.fnUntraced(function* () {
      const answers = yield* Effect.forEach(encodedAnswers, (answer) => roundTrips(RecordAnswerInput, answer), {
        concurrency: 1,
      });

      expect(A.map(answers, ({ state }) => state)).toStrictEqual(AnswerState.literals);
      assertTrue(A.every(answers, ({ itemId: answered }) => answered === itemId));
    })
  );

  it.effect(
    "requires each state's own field and leaves revision and timestamp to the queue",
    Effect.fnUntraced(function* () {
      const decode = S.decodeUnknownEffect(RecordAnswerInput);
      const failures = yield* Effect.all(
        [
          Effect.flip(decode({ state: "decided", itemId })),
          Effect.flip(decode({ state: "pending-on-client", itemId })),
          Effect.flip(decode({ state: "snoozed", itemId })),
        ],
        { concurrency: 1 }
      );
      expect(A.map(failures, ({ _tag }) => _tag)).toStrictEqual(A.replicate("SchemaError", 3));

      const decided = yield* decode({ state: "decided", itemId, optionId: "keep-date", revision: 1, recordedAt: 0 });
      const value1 = yield* S.encodeEffect(RecordAnswerInput)(decided);
      expect(value1).toStrictEqual({
        state: "decided",
        itemId,
        optionId: "keep-date",
      });
      assertNone(decided.note);
    })
  );

  it.effect(
    "round-trips a digest selection",
    Effect.fnUntraced(function* () {
      const selection = yield* roundTrips(DigestSelection, { today: "2026-11-02", items: [question] });

      expect(
        selection.items,
        "a fixed example, not a property: the LocalDateFromString arbitrary can name a day the month lacks"
      ).toHaveLength(1);
    })
  );
});

describe("@beep/law-practice-use-cases question-loop errors", () => {
  it.effect(
    "constructs each error with its fields",
    Effect.fnUntraced(function* () {
      const unknownOption = UnknownQuestionOptionError.make({ itemId, optionId: "move-date" });
      const notFound = QuestionNotFoundError.make({ itemId });
      const logError = AnswerLogError.make({ operation: "append" });

      expect([unknownOption.itemId, unknownOption.optionId]).toStrictEqual([itemId, "move-date"]);
      expect(notFound.itemId).toBe(itemId);
      expect(logError.operation).toBe("append");
      assertNone(logError.cause);
      expect(A.map([unknownOption, notFound, logError], ({ _tag }) => _tag)).toStrictEqual([
        "UnknownQuestionOptionError",
        "QuestionNotFoundError",
        "AnswerLogError",
      ]);
    })
  );
});

describe("@beep/law-practice-use-cases question-loop schema properties over calendar-checked dates", () => {
  it.effect.prop(
    "round-trips schema-derived answer submissions",
    { answer: Arbitrary.schema(RecordAnswerInput) },
    ({ answer }) =>
      Effect.gen(function* () {
        const argument = S.decodeEffect(RecordAnswerInput);
        const value2 = yield* S.encodeEffect(RecordAnswerInput)(answer);
        const decoded = yield* argument(value2);
        expect(S.toEquivalence(RecordAnswerInput)(decoded, answer)).toBe(true);
      }),
    { arbitrary: fcRuns(25) }
  );
});
