/**
 * Docket intake pipeline proofs over in-memory ports.
 *
 * Every fixture is synthetic: invented ids, invented reference numbers and
 * placeholder text. No real mail, sender, matter or client appears here.
 */
import { DocketResponsePeriod } from "@beep/law-practice-domain/values/DocketDeadline";
import {
  compareReadings,
  DocketCalendar,
  DocketIntake,
  DocketIntakeConfig,
  DocketIntakeError,
  DocketIntakeOutcome,
  DocketIntakeState,
  DocketIntakeStore,
  DocketLedgerRecord,
  DocketMailbox,
  DocketMatterLookup,
  DocketMessage,
  DocketNeedsReview,
  DocketParalegal,
  DocketPollOptions,
  DocketReviewConfig,
  DocketReviewProgress,
  DocketSecretary,
  DocketSourceDocument,
  DocketTrackedDates,
  DocketWrittenEntry,
  ExtractorFieldResponse,
  IntakeFailed,
  MatterAmbiguous,
  MatterNotFound,
  MatterSuggested,
  MatterUnique,
  makeDocketIntakeLayer,
  NotDocketItem,
  ParalegalDocketEntry,
  ParalegalNotDocketItem,
  ParalegalRevision,
  ReviewFinding,
  ReviewRound,
  SecretaryReview,
  StoredDeterministicCheck,
  TrackedDate,
} from "@beep/law-practice-use-cases/DocketIntake";
import { addDays, isAfter, LocalDate, equals as sameDate } from "@beep/schema/LocalDate";
import { UnitInterval } from "@beep/schema/UnitInterval";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type {
  DocketCalendarEntry,
  DocketIntakeStage,
  DocketNeedsReviewReason,
  DocketParalegalShape,
  DocketSecretaryShape,
  DocketSourceFolder,
  MatterLookupResult,
  ParalegalEntry,
  ReviewRoundTrace,
} from "@beep/law-practice-use-cases/DocketIntake";

const TODAY = LocalDate.make({ year: 2030, month: 1, day: 10 });
const RECEIVED = LocalDate.make({ year: 2030, month: 1, day: 9 });
const onToday = Effect.succeed(TODAY);
const onTomorrow = Effect.succeed(addDays(TODAY, 1));

const TestCrypto = Digest.layerWebCrypto;

const CITED = "Mailed January 8, 2030. A response is due within three months";
const BODY = `Synthetic fixture body. ${CITED} of the mailing date. Also noted on January 9, 2030. Reference FIX-0001.`;

const message = (id: string, minute = 0): DocketMessage =>
  DocketMessage.make({
    bodyText: BODY,
    internetMessageId: O.some(`<${id}@fixture.invalid>`),
    messageId: id,
    receivedAt: `2030-01-09T10:${Str.padStart(2, "0")(`${minute}`)}:00Z`,
    receivedDate: RECEIVED,
    webLink: O.some(`https://outlook.fixture.invalid/mail/${id}`),
  });

const foundIn = (id: string, sourceFolder: DocketSourceFolder): DocketMessage =>
  DocketMessage.make({
    bodyText: BODY,
    messageId: id,
    receivedAt: "2030-01-09T10:00:00Z",
    receivedDate: RECEIVED,
    sourceFolder,
  });

const threeMonths = DocketResponsePeriod.make({ amount: 3, unit: "months" });
const mailDate = LocalDate.make({ year: 2030, month: 1, day: 8 });
const computedDue = LocalDate.make({ year: 2030, month: 4, day: 8 });

const docketEntry = (overrides: Partial<Parameters<typeof ParalegalDocketEntry.make>[0]> = {}) =>
  ParalegalDocketEntry.make({
    matterReferences: ["FIX-0001"],
    rationale: "States a response period.",
    title: "Fixture response due",
    ...overrides,
  });

const datedEntry = (overrides: Partial<Parameters<typeof ParalegalDocketEntry.make>[0]> = {}) =>
  docketEntry({
    citedText: O.some(CITED),
    mailDate: O.some(mailDate),
    responsePeriod: O.some(threeMonths),
    ...overrides,
  });

const undatedReview = SecretaryReview.make({
  isDocketItem: true,
  matterReferences: ["FIX-0001"],
  notes: "No date anywhere.",
});

const twoMonths = DocketResponsePeriod.make({ amount: 2, unit: "months" });
const fortySevenDays = DocketResponsePeriod.make({ amount: 47, unit: "days" });

const DISTINCT_CITED = "Mailed January 8, 2030. A response is due within 47 days";
const distinctMessage = DocketMessage.make({
  bodyText: `Synthetic fixture body. ${DISTINCT_CITED} of the mailing date. Reference FIX-0001.`,
  messageId: "m-distinct",
  receivedAt: "2030-01-09T10:00:00Z",
  receivedDate: RECEIVED,
});

const distinctReview = SecretaryReview.make({
  isDocketItem: true,
  mailDate: O.some(mailDate),
  matterReferences: ["FIX-0001"],
  notes: "Read the attached fixture action.",
  readFromSourceDocument: true,
  responsePeriod: O.some(fortySevenDays),
});

const STATED_CITED = "Your response is due April 15, 2030";
const statedDue = LocalDate.make({ year: 2030, month: 4, day: 15 });
const statedMessage = DocketMessage.make({
  bodyText: `Synthetic fixture body. ${STATED_CITED}. A later notice may say April 16, 2030. Reference FIX-0001.`,
  messageId: "m-stated",
  receivedAt: "2030-01-09T10:00:00Z",
  receivedDate: RECEIVED,
});
const statedEntry = () =>
  Effect.succeed(docketEntry({ citedText: O.some(STATED_CITED), statedDueDate: O.some(statedDue) }));
const statedReview = (overrides: Partial<Parameters<typeof SecretaryReview.make>[0]> = {}) =>
  SecretaryReview.make({
    citedText: O.some(STATED_CITED),
    isDocketItem: true,
    matterReferences: ["FIX-0001"],
    notes: "Read the due date in the attached fixture letter.",
    readFromSourceDocument: true,
    statedDueDate: O.some(statedDue),
    ...overrides,
  });
const inconsistentReview = statedReview({
  citedText: O.some(`${STATED_CITED}\n${CITED}`),
  mailDate: O.some(mailDate),
  responsePeriod: O.some(threeMonths),
});

const MAILED_LINE = "Mailed January 8, 2030.";
const STATED_LINE = "A response is due within three months, by April 8, 2030";
const statedNotice = DocketMessage.make({
  bodyText: `Synthetic fixture body. ${MAILED_LINE} ${STATED_LINE}. Also noted on January 9, 2030. Reference FIX-0001.`,
  messageId: "m-notice",
  receivedAt: "2030-01-09T10:00:00Z",
  receivedDate: RECEIVED,
});
const wrongMailEntry = {
  citedText: O.some(`Also noted on January 9, 2030\n${STATED_LINE}`),
  mailDate: O.some(addDays(mailDate, 1)),
  statedDueDate: O.some(computedDue),
};

const materialTitleFinding = ReviewFinding.make({
  field: "title",
  reason: "The title names a response that is not what is due.",
  severity: "P1",
});
const materialReferenceFinding = ReviewFinding.make({
  field: "matter-references",
  reason: "Names a matter the message does not mention.",
  severity: "P0",
});
const minorTitleFinding = ReviewFinding.make({ field: "title", reason: "Names no date type.", severity: "P3" });

const agreeingReview = SecretaryReview.make({
  isDocketItem: true,
  mailDate: O.some(mailDate),
  matterReferences: ["FIX-0001"],
  notes: "Read the attached fixture action.",
  readFromSourceDocument: true,
  responsePeriod: O.some(threeMonths),
});

type ReviseInput = Parameters<DocketParalegalShape["revise"]>[0];
type CritiqueInput = Parameters<DocketSecretaryShape["critique"]>[0];
type RereadInput = Parameters<DocketSecretaryShape["reread"]>[0];

type Script = {
  readonly ambiguousCreates: number;
  readonly ambiguousLost: boolean;
  readonly calendarDown: boolean;
  readonly entryLinks: boolean;
  readonly documents: boolean;
  readonly documentText: O.Option<string>;
  readonly critique: (input: CritiqueInput) => Effect.Effect<ReadonlyArray<ReviewFinding>, DocketIntakeError>;
  readonly enter: (messageId: string) => Effect.Effect<ParalegalEntry, DocketIntakeError>;
  readonly matter: Effect.Effect<MatterLookupResult, DocketIntakeError>;
  readonly messages: ReadonlyArray<DocketMessage>;
  readonly reread: (
    input: RereadInput,
    askedIncludingThis: number
  ) => Effect.Effect<SecretaryReview, DocketIntakeError>;
  readonly review: (messageId: string) => Effect.Effect<SecretaryReview, DocketIntakeError>;
  readonly revise: (input: ReviseInput) => Effect.Effect<ParalegalRevision, DocketIntakeError>;
  readonly sheet: boolean;
  readonly tracked: (dockets: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<TrackedDate>, DocketIntakeError>;
};

const defend = (input: ReviseInput) => Effect.succeed(ParalegalRevision.make({ entry: input.previous }));

const defaultScript: Script = {
  ambiguousCreates: 0,
  ambiguousLost: false,
  calendarDown: false,
  entryLinks: true,
  documents: true,
  documentText: O.none(),
  critique: () => Effect.succeed([]),
  enter: () => Effect.succeed(datedEntry()),
  matter: Effect.succeed(MatterUnique.make({ client: O.some("0000"), familyKey: "0000.0001", verified: true })),
  messages: [message("m1")],
  reread: () => Effect.succeed(agreeingReview),
  review: () => Effect.succeed(agreeingReview),
  revise: defend,
  sheet: false,
  tracked: () => Effect.succeed([]),
};

type HarnessShape = {
  readonly creates: Ref.Ref<number>;
  readonly critiques: Ref.Ref<number>;
  readonly enters: Ref.Ref<number>;
  readonly entries: Ref.Ref<HashMap.HashMap<string, DocketCalendarEntry>>;
  readonly marked: Ref.Ref<ReadonlyArray<string>>;
  readonly rereads: Ref.Ref<ReadonlyArray<RereadInput>>;
  readonly reviews: Ref.Ref<number>;
  readonly revises: Ref.Ref<ReadonlyArray<ReviseInput>>;
  readonly saves: Ref.Ref<ReadonlyArray<DocketIntakeState>>;
  readonly script: Ref.Ref<Script>;
  readonly sinceSeen: Ref.Ref<ReadonlyArray<O.Option<string>>>;
  readonly trackedAsked: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>;
};

class Harness extends Context.Service<Harness, HarnessShape>()(
  "@beep/law-practice-use-cases/test/DocketIntake.test/Harness"
) {}

const written = (key: string, withLink = true): DocketWrittenEntry =>
  DocketWrittenEntry.make({
    eventId: S.NonEmptyString.make(`event:${key}`),
    webLink: withLink ? O.some(`https://outlook.fixture.invalid/calendar/${key}`) : O.none(),
  });

const harnessLayer = (script: Script) =>
  Layer.effect(
    Harness,
    Effect.gen(function* () {
      return Harness.of({
        creates: yield* Ref.make(0),
        critiques: yield* Ref.make(0),
        enters: yield* Ref.make(0),
        entries: yield* Ref.make(HashMap.empty<string, DocketCalendarEntry>()),
        marked: yield* Ref.make<ReadonlyArray<string>>([]),
        rereads: yield* Ref.make<ReadonlyArray<RereadInput>>([]),
        reviews: yield* Ref.make(0),
        revises: yield* Ref.make<ReadonlyArray<ReviseInput>>([]),
        saves: yield* Ref.make<ReadonlyArray<DocketIntakeState>>([]),
        script: yield* Ref.make(script),
        sinceSeen: yield* Ref.make<ReadonlyArray<O.Option<string>>>([]),
        trackedAsked: yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]),
      });
    })
  );

const portsLayer = Layer.mergeAll(
  Layer.effect(
    DocketCalendar,
    Effect.gen(function* () {
      const harness = yield* Harness;
      return DocketCalendar.of({
        create: Effect.fn("FakeCalendar.create")(function* (entry) {
          const attempt = yield* Ref.updateAndGet(harness.creates, (count) => count + 1);
          const script = yield* Ref.get(harness.script);
          if (script.calendarDown) {
            return yield* DocketIntakeError.make({ cause: "unavailable", stage: "calendar" });
          }
          if (script.ambiguousLost) {
            return yield* DocketIntakeError.make({ ambiguousWrite: true, cause: "transport", stage: "calendar" });
          }
          yield* Ref.update(harness.entries, HashMap.set(entry.key, entry));
          if (attempt <= script.ambiguousCreates) {
            return yield* DocketIntakeError.make({ ambiguousWrite: true, cause: "transport", stage: "calendar" });
          }
          return written(entry.key, script.entryLinks);
        }),
        findByKey: Effect.fn("FakeCalendar.findByKey")(function* (key) {
          const entries = yield* Ref.get(harness.entries);
          return O.map(HashMap.get(entries, key), () => written(key));
        }),
      });
    })
  ),
  Layer.effect(
    DocketIntakeStore,
    Effect.gen(function* () {
      const harness = yield* Harness;
      return DocketIntakeStore.of({
        load: Ref.get(harness.saves).pipe(
          Effect.map((saves) => O.getOrElse(A.last(saves), () => DocketIntakeState.make({})))
        ),
        save: Effect.fn("FakeStore.save")(function* (state) {
          yield* Ref.update(harness.saves, A.append(state));
        }),
      });
    })
  ),
  Layer.effect(
    DocketMailbox,
    Effect.gen(function* () {
      const harness = yield* Harness;
      return DocketMailbox.of({
        markEntered: Effect.fn("FakeMailbox.markEntered")(function* (entered) {
          yield* Ref.update(harness.marked, A.append(entered.messageId));
        }),
        receivedSince: Effect.fn("FakeMailbox.receivedSince")(function* (since) {
          yield* Ref.update(harness.sinceSeen, A.append(since));
          return (yield* Ref.get(harness.script)).messages;
        }),
        sourceDocuments: Effect.fn("FakeMailbox.sourceDocuments")(function* () {
          const script = yield* Ref.get(harness.script);
          return script.documents
            ? [
                DocketSourceDocument.make({
                  bytes: new Uint8Array([1, 2, 3]),
                  contentType: "application/pdf",
                  text: script.documentText,
                }),
              ]
            : [];
        }),
      });
    })
  ),
  Layer.effect(
    DocketParalegal,
    Effect.gen(function* () {
      const harness = yield* Harness;
      return DocketParalegal.of({
        enter: Effect.fn("FakeParalegal.enter")(function* (entered) {
          yield* Ref.update(harness.enters, (count) => count + 1);
          const script = yield* Ref.get(harness.script);
          return yield* script.enter(entered.messageId);
        }),
        revise: Effect.fn("FakeParalegal.revise")(function* (input) {
          yield* Ref.update(harness.revises, A.append(input));
          return yield* (yield* Ref.get(harness.script)).revise(input);
        }),
      });
    })
  ),
  Layer.effect(
    DocketSecretary,
    Effect.gen(function* () {
      const harness = yield* Harness;
      return DocketSecretary.of({
        critique: Effect.fn("FakeSecretary.critique")(function* (input) {
          yield* Ref.update(harness.critiques, (count) => count + 1);
          return yield* (yield* Ref.get(harness.script)).critique(input);
        }),
        reread: Effect.fn("FakeSecretary.reread")(function* (input) {
          const asked = yield* Ref.updateAndGet(harness.rereads, A.append(input));
          return yield* (yield* Ref.get(harness.script)).reread(input, A.length(asked));
        }),
        review: Effect.fn("FakeSecretary.review")(function* (input) {
          yield* Ref.update(harness.reviews, (count) => count + 1);
          const script = yield* Ref.get(harness.script);
          return yield* script.review(input.message.messageId);
        }),
      });
    })
  ),
  Layer.effect(
    DocketMatterLookup,
    Effect.gen(function* () {
      const harness = yield* Harness;
      return DocketMatterLookup.of({
        lookup: Effect.fn("FakeMatterLookup.lookup")(function* () {
          return yield* (yield* Ref.get(harness.script)).matter;
        }),
      });
    })
  )
);

const trackedDatesLayer = Layer.effect(
  DocketTrackedDates,
  Effect.gen(function* () {
    const harness = yield* Harness;
    return DocketTrackedDates.of({
      forDockets: Effect.fn("FakeTrackedDates.forDockets")(function* (dockets) {
        yield* Ref.update(harness.trackedAsked, A.append(dockets));
        return yield* (yield* Ref.get(harness.script)).tracked(dockets);
      }),
    });
  })
);

const FailingCrypto = Layer.mock(Digest.Digest)({
  digest: () =>
    Effect.die(
      PlatformError.systemError({
        _tag: "Unknown",
        description: "digest unavailable",
        method: "digest",
        module: "Digest",
      })
    ),
});

const oldMessage = (id: string): DocketMessage =>
  DocketMessage.make({
    bodyText: "Synthetic fixture body. Due 2030-01-11.",
    messageId: id,
    receivedAt: "2029-12-20T09:00:00Z",
    receivedDate: LocalDate.make({ year: 2029, month: 12, day: 20 }),
  });

const messageAt = (id: string, receivedAt: string): DocketMessage =>
  DocketMessage.make({
    bodyText: BODY,
    messageId: id,
    receivedAt,
    receivedDate: RECEIVED,
  });

const testLayer = (
  script: Partial<Script> = {},
  config: Partial<Parameters<typeof DocketIntakeConfig.make>[0]> = {},
  crypto: Layer.Layer<Digest.Digest> = TestCrypto
) =>
  makeDocketIntakeLayer(DocketIntakeConfig.make({ mailbox: "fixture-mailbox", ...config })).pipe(
    Layer.provide(script.sheet === true ? Layer.merge(portsLayer, trackedDatesLayer) : portsLayer),
    Layer.provide(crypto),
    Layer.provideMerge(harnessLayer({ ...defaultScript, ...script }))
  );

const acceptsWithoutMaterialFinding = { review: DocketReviewConfig.make({ acceptThreshold: UnitInterval.make(0.5) }) };

const reviewOf = (outcome: DocketIntakeOutcome) =>
  outcome._tag === "DocketEntered" || outcome._tag === "DocketNeedsReview" ? outcome.review : O.none();

const reasonOf = (outcome: DocketIntakeOutcome): string =>
  outcome._tag === "DocketNeedsReview" ? outcome.reason : "unexpected";

const ledgerRecord = Effect.fnUntraced(function* (messageId: string) {
  const harness = yield* Harness;
  const got = yield* Ref.get(harness.saves);
  return O.flatMap(A.last(got), (state) => R.get(state.ledger, messageId));
});

const titled = (input: CritiqueInput, title: string): boolean =>
  input.entry._tag === "ParalegalDocketEntry" && input.entry.title === title;

const entriesOf = Effect.gen(function* () {
  const harness = yield* Harness;
  return (yield* Ref.get(harness.entries)).pipe(HashMap.values, A.fromIterable);
});

const kinds = (entries: ReadonlyArray<DocketCalendarEntry>, kind: DocketCalendarEntry["kind"]) =>
  A.filter(entries, (entry) => entry.kind === kind);

const tagOf = (outcome: DocketIntakeOutcome): string => outcome._tag;

const traceOf = (outcome: DocketIntakeOutcome) =>
  O.getOrElse(
    O.map(reviewOf(outcome), (review) => review.trace),
    A.empty
  );

const traceRow = (round: ReviewRoundTrace) => ({
  agreed: round.agreedFields,
  checks: A.map(round.failedChecks, (check) => `${check.side}:${check.check}`),
  critic: round.criticDocketItem,
  defended: round.defendedFields,
  disagreed: round.disagreedFields,
  extractor: round.extractorDocketItem,
  findings: A.map(round.findings, (finding) => `${finding.severity}:${finding.field}`),
  gate: round.gatePassed,
  index: round.index,
  revised: round.revisedFields,
  score: round.score,
});

const encodeOutcomeJson = S.encodeUnknownEffect(S.fromJsonString(DocketIntakeOutcome));

const DayOffset = S.Int.check(S.isBetween({ maximum: 900, minimum: 40 }));

describe("@beep/law-practice-use-cases DocketIntake", () => {
  it.layer(testLayer(), { timeout: "5 seconds" })((it) => {
    it.effect(
      "enters a dated item as one tentative entry with its full ladder",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entries = yield* entriesOf;
        const due = A.head(kinds(entries, "due"));

        expect(tagOf(outcome)).toBe("DocketEntered");
        expect(kinds(entries, "reminder")).toHaveLength(4);
        assertTrue(O.exists(due, (entry) => sameDate(entry.date, computedDue) && entry.tentative));
        assertSome(
          O.map(due, (entry) => entry.category),
          "Docket - unverified"
        );
        assertTrue(O.exists(due, (entry) => Str.startsWith("[UNVERIFIED] ")(entry.subject)));
        assertTrue(
          A.every(kinds(entries, "reminder"), (entry) => !entry.tentative && entry.category === "Docket - reminder")
        );
        expect(outcome._tag === "DocketEntered" ? outcome.flags : ["unexpected"]).toStrictEqual([]);
        const got1 = yield* Ref.get(harness.marked);
        expect(got1).toStrictEqual(["m1"]);
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.status, review.rounds, review.finalScore, review.maxRounds]),
          ["accepted", 1, 1, 3]
        );
        const got2 = yield* Ref.get(harness.revises);
        expect(got2, "accepted in the first round: one reading, one critique, nothing to revise").toHaveLength(0);

        const createsBefore = yield* Ref.get(harness.creates);
        const again = yield* intake.processMessage(message("m1"), TODAY);

        expect(tagOf(again)).toBe("DocketEntered");
        const got3 = yield* Ref.get(harness.creates);
        expect(got3, "processing the same message again finds every entry by key and creates nothing").toBe(
          createsBefore
        );
        const entriesOf4 = yield* entriesOf;
        expect(entriesOf4).toHaveLength(5);
        expect(
          [yield* Ref.get(harness.enters), yield* Ref.get(harness.reviews), yield* Ref.get(harness.critiques)],
          "the completed round is read back from the ledger instead of asking the agents again"
        ).toStrictEqual([1, 1, 1]);
      })
    );
  });

  it.layer(testLayer(), { timeout: "5 seconds" })((it) => {
    it.effect(
      "shares one due entry and reminder set for replies with the same thread and date",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const first = yield* intake.processMessage(
          DocketMessage.make({ ...message("thread-1"), conversationId: O.some("thread") }),
          TODAY
        );
        const second = yield* intake.processMessage(
          DocketMessage.make({ ...message("thread-2"), conversationId: O.some("thread") }),
          TODAY
        );
        const entriesOf5 = yield* entriesOf;
        expect(kinds(entriesOf5, "due")).toHaveLength(1);
        const entriesOf6 = yield* entriesOf;
        expect(kinds(entriesOf6, "reminder")).toHaveLength(4);
        assertTrue(
          first._tag === "DocketEntered" &&
            second._tag === "DocketEntered" &&
            first.entry.eventId === second.entry.eventId
        );
        if (first._tag === "DocketEntered" && second._tag === "DocketEntered") {
          expect(second.reminders).toStrictEqual(first.reminders);
        }
      })
    );
  });

  it.layer(testLayer(), { timeout: "5 seconds" })((it) => {
    it.effect(
      "preserves different dates within a thread",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;
        yield* intake.processMessage(
          DocketMessage.make({ ...message("dates-1"), conversationId: O.some("dates") }),
          TODAY
        );
        yield* Ref.update(harness.script, (script) => ({
          ...script,
          enter: statedEntry,
          review: () => Effect.succeed(statedReview()),
        }));
        yield* intake.processMessage(
          DocketMessage.make({ ...statedMessage, messageId: "dates-2", conversationId: O.some("dates") }),
          TODAY
        );
        const entriesOf7 = yield* entriesOf;
        expect(A.map(kinds(entriesOf7, "due"), (entry) => entry.date.toISOString())).toStrictEqual([
          "2030-04-08",
          "2030-04-15",
        ]);
        const entriesOf8 = yield* entriesOf;
        expect(kinds(entriesOf8, "reminder")).toHaveLength(8);
      })
    );
  });

  it.layer(testLayer(), { timeout: "5 seconds" })((it) => {
    it.effect(
      "keeps per-message keys when there is no conversation id",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* intake.processMessage(message("no-thread-1"), TODAY);
        yield* intake.processMessage(message("no-thread-2"), TODAY);
        const entriesOf9 = yield* entriesOf;
        expect(kinds(entriesOf9, "due")).toHaveLength(2);
        const entriesOf10 = yield* entriesOf;
        expect(kinds(entriesOf10, "reminder")).toHaveLength(8);
        const entriesOf11 = yield* entriesOf;
        assertTrue(A.every(entriesOf11, (entry) => Str.length(entry.key) === 47));
      })
    );
  });

  it.layer(testLayer(), { timeout: "5 seconds" })((it) => {
    it.effect(
      "routes an accepted past date to today once per thread, without reminders",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const afterDue = addDays(computedDue, 1);
        const first = yield* intake.processMessage(
          DocketMessage.make({ ...message("past-1"), conversationId: O.some("past") }),
          afterDue
        );
        const second = yield* intake.processMessage(
          DocketMessage.make({ ...message("past-2"), conversationId: O.some("past") }),
          addDays(afterDue, 1)
        );
        expect(reasonOf(first)).toBe("due-date-past");
        expect(reasonOf(second)).toBe("due-date-past");
        const entries = yield* entriesOf;
        expect(entries).toHaveLength(1);
        assertTrue(
          A.every(
            entries,
            (entry) =>
              entry.kind === "needs-review" &&
              sameDate(entry.date, afterDue) &&
              Str.startsWith("[PAST DUE 2030-04-08]")(entry.subject) &&
              Str.includes("Date recomputed by the reviewer")(entry.bodyText)
          )
        );
        expect(flagsOf(first)).toContain("due-date-past");
      })
    );
  });

  it.layer(testLayer({ enter: () => Effect.succeed(docketEntry()), review: () => Effect.succeed(undatedReview) }), {
    timeout: "5 seconds",
  })((it) => {
    it.effect(
      "keeps undated replies separate within one thread",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* intake.processMessage(
          DocketMessage.make({ ...message("undated-1"), conversationId: O.some("undated") }),
          TODAY
        );
        yield* intake.processMessage(
          DocketMessage.make({ ...message("undated-2"), conversationId: O.some("undated") }),
          TODAY
        );
        const entriesOf12 = yield* entriesOf;
        expect(entriesOf12).toHaveLength(2);
        const entriesOf13 = yield* entriesOf;
        assertTrue(A.every(entriesOf13, (entry) => Str.startsWith("[NO DUE DATE FOUND]")(entry.subject)));
      })
    );
  });

  it.layer(
    testLayer({ enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })) }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "deduplicates dated needs-review replies within one thread",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* intake.processMessage(
          DocketMessage.make({ ...message("flagged-1"), conversationId: O.some("flagged") }),
          TODAY
        );
        yield* intake.processMessage(
          DocketMessage.make({ ...message("flagged-2"), conversationId: O.some("flagged") }),
          TODAY
        );
        const entriesOf14 = yield* entriesOf;
        expect(entriesOf14).toHaveLength(1);
        const entriesOf15 = yield* entriesOf;
        assertTrue(A.every(entriesOf15, (entry) => entry.kind === "needs-review" && sameDate(entry.date, computedDue)));
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(docketEntry()),
      review: () => Effect.succeed(undatedReview),
      sheet: true,
      tracked: () =>
        Effect.succeed([
          TrackedDate.make({
            date: computedDue,
            dateType: "due-date",
            docket: "0000.00001US01",
            name: "Later sheet date",
          }),
        ]),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "labels fallback placement when a later sheet date did not move it",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const outcome = yield* intake.processMessage(message("later-sheet"), TODAY);
        expect(reasonOf(outcome)).toBe("no-usable-date");
        const entriesOf16 = yield* entriesOf;
        assertTrue(
          A.every(
            entriesOf16,
            (entry) => sameDate(entry.date, TODAY) && Str.startsWith("[NO DUE DATE FOUND]")(entry.subject)
          )
        );
      })
    );
  });

  it.layer(testLayer({ ambiguousCreates: 1 }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "reconciles an ambiguous create by key instead of creating twice",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);

        expect(tagOf(outcome)).toBe("DocketEntered");
        const entriesOf17 = yield* entriesOf;
        expect(kinds(entriesOf17, "due")).toHaveLength(1);
        const got18 = yield* Ref.get(harness.creates);
        expect(got18).toBe(5);
      })
    );
  });

  it.layer(testLayer({}, acceptsWithoutMaterialFinding), { timeout: "20 seconds" })((it) => {
    it.effect.prop(
      "puts the entry on the earlier date and flags the difference whenever the two dates differ",
      { periodDays: Arbitrary.schema(DayOffset), statedOffset: Arbitrary.schema(DayOffset) },
      Effect.fnUntraced(function* ({ periodDays, statedOffset }) {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;
        const stated = addDays(TODAY, statedOffset);
        const computed = addDays(mailDate, periodDays);
        const id = `prop-${statedOffset}-${periodDays}`;
        yield* Ref.set(harness.script, {
          ...defaultScript,
          enter: () =>
            Effect.succeed(
              docketEntry({ citedText: O.some(`Due ${stated.toISOString()}`), statedDueDate: O.some(stated) })
            ),
          review: () =>
            Effect.succeed(
              SecretaryReview.make({
                isDocketItem: true,
                mailDate: O.some(mailDate),
                notes: "Fixture review.",
                readFromSourceDocument: true,
                responsePeriod: DocketResponsePeriod.makeOption({ amount: periodDays, unit: "days" }),
              })
            ),
        });

        const outcome = yield* intake.processMessage(
          DocketMessage.make({
            bodyText: `Synthetic fixture body. Due ${stated.toISOString()}.`,
            messageId: id,
            receivedAt: "2030-01-09T10:00:00Z",
            receivedDate: RECEIVED,
            webLink: O.some(`https://outlook.fixture.invalid/mail/${id}`),
          }),
          TODAY
        );
        const entriesOf19 = yield* entriesOf;
        const due = A.findFirst(kinds(entriesOf19, "due"), (entry) => Str.includes(`/mail/${id}\n`)(entry.bodyText));

        assertTrue(O.exists(due, (entry) => !isAfter(entry.date, stated) && !isAfter(entry.date, computed)));
        assertTrue(O.exists(due, (entry) => sameDate(entry.date, stated) || sameDate(entry.date, computed)));
        assertTrue(
          O.exists(
            due,
            (entry) =>
              Str.includes(stated.toISOString())(entry.bodyText) && Str.includes(computed.toISOString())(entry.bodyText)
          )
        );
        expect(outcome._tag === "DocketEntered" && A.contains(outcome.flags, "dates-differ")).toBe(
          !sameDate(stated, computed)
        );
      }),
      { arbitrary: fcRuns(40) }
    );
  });

  it.layer(
    testLayer({
      documents: false,
      enter: () => Effect.succeed(docketEntry()),
      matter: Effect.succeed(MatterAmbiguous.make({ familyKeys: ["0000.0001", "0001.0001"] })),
      review: () => Effect.succeed(undatedReview),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "never guesses a date: an undated item gets one needs-review entry and no ladder",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entries = yield* entriesOf;

        expect(tagOf(outcome)).toBe("DocketNeedsReview");
        expect(reasonOf(outcome)).toBe("no-usable-date");
        assertSome(
          O.map(reviewOf(outcome), (review) => review.status),
          "accepted"
        );
        assertTrue(A.every(entries, (entry) => Str.startsWith("[NO DUE DATE FOUND] [NEEDS REVIEW] ")(entry.subject)));
        expect(outcome._tag === "DocketNeedsReview" ? outcome.flags : []).toStrictEqual([
          "matter-ambiguous",
          "source-document-missing",
        ]);
        expect(entries).toHaveLength(1);
        assertTrue(
          A.every(entries, (entry) =>
            Str.includes(
              "This is not a due date. It is placed on 2030-01-10 so you see it soon after the email arrived."
            )(entry.bodyText)
          )
        );
        assertTrue(
          A.every(
            entries,
            (entry) =>
              entry.kind === "needs-review" &&
              entry.category === "Docket - needs review" &&
              sameDate(entry.date, addDays(RECEIVED, 1))
          )
        );
      })
    );
  });

  it.layer(
    testLayer({ enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })) }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "flags a docket item the paralegal dismissed when the disagreement survives every round",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(kinds(entries, "needs-review"));

        expect(reasonOf(outcome)).toBe("flagged-max-rounds");
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.status, review.rounds, review.finalScore]),
          ["flagged-max-rounds", 3, 0.5]
        );
        expect(
          entries,
          "one entry on the earliest date either agent read, and nothing that looks accepted"
        ).toHaveLength(1);
        assertSome(
          O.map(flagged, (entry) => entry.subject),
          "[REVIEW LIMIT REACHED] Possible docket item"
        );
        assertTrue(O.exists(flagged, (entry) => sameDate(entry.date, computedDue)));
        for (const fragment of [
          "Reason: flagged-max-rounds",
          "Review score: 0.5; needed 0.85. Rounds used: 3 of 3.",
          "- the two readings differ on: classification",
          "Date from the email (paralegal entry): none found",
          "Date recomputed by the reviewer: 2030-04-08 (mail date 2030-01-08 + 3 months)",
        ]) {
          assertTrue(O.exists(flagged, (entry) => Str.includes(fragment)(entry.bodyText)));
        }
        const got20 = yield* Ref.get(harness.revises);
        const argument1 = A.length(got20);
        const got4 = yield* Ref.get(harness.rereads);
        expect(
          [argument1, A.length(got4), yield* Ref.get(harness.critiques)],
          "the same entry came back each round, so the critic was asked for findings only once"
        ).toStrictEqual([2, 2, 1]);
      })
    );
  });

  it.layer(
    testLayer(
      { enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })) },
      acceptsWithoutMaterialFinding
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "leaves the decision to the attorney when a round is accepted although the agents disagree on the classification",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf21 = yield* entriesOf;
        const entry = A.head(kinds(entriesOf21, "needs-review"));

        expect(reasonOf(outcome)).toBe("agents-disagree");
        assertSome(
          O.map(entry, (value) => value.subject),
          "[NO DUE DATE FOUND] [NEEDS REVIEW] Possible docket item"
        );
        assertTrue(O.exists(entry, (value) => sameDate(value.date, addDays(RECEIVED, 1))));
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })),
      review: () => Effect.succeed(SecretaryReview.make({ isDocketItem: false, notes: "Agreed." })),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "writes nothing when both agents find no docket item",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);

        expect(tagOf(outcome)).toBe("NotDocketItem");
        const entriesOf22 = yield* entriesOf;
        expect(entriesOf22).toHaveLength(0);
        const got23 = yield* Ref.get(harness.reviews);
        expect(got23).toBe(1);
        const got24 = yield* Ref.get(harness.critiques);
        expect(got24).toBe(0);
        const got25 = yield* Ref.get(harness.marked);
        expect(got25).toStrictEqual([]);
      })
    );
  });

  it.layer(
    testLayer(
      { enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })) },
      { reviewNegatives: false }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "skips the reviewer on negatives when that review is switched off",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const processMessage26 = yield* intake.processMessage(message("m1"), TODAY);
        expect(tagOf(processMessage26)).toBe("NotDocketItem");
        const got27 = yield* Ref.get(harness.reviews);
        expect(got27).toBe(0);
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.fail(DocketIntakeError.make({ cause: "unavailable", stage: "lookup" })),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps the entry and flags it when the matter lookup fails",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);

        expect(outcome._tag === "DocketEntered" ? outcome.flags : ["unexpected"]).toStrictEqual([
          "matter-lookup-failed",
        ]);
      })
    );
  });

  it.layer(testLayer({ messages: [message("m3", 3), message("m1", 1), message("m2", 2)] }), {
    timeout: "5 seconds",
  })((it) => {
    it.effect(
      "a bounded cycle processes the oldest pending messages and keeps the cursor before the rest",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;
        const bounded = DocketPollOptions.make({ maxMessages: O.some(2) });

        const first = yield* intake.pollOnce(onToday, bounded);
        const got28 = yield* Ref.get(harness.saves);
        const afterFirst = A.last(got28);
        const second = yield* intake.pollOnce(onToday, bounded);
        const got29 = yield* Ref.get(harness.saves);
        const afterSecond = A.last(got29);

        expect([first.processed, first.entered, first.seen]).toStrictEqual([2, 2, 3]);
        assertSome(
          O.map(afterFirst, (state) => A.sort(R.keys(state.ledger), Str.Order)),
          ["m1", "m2"]
        );
        assertSome(
          O.flatMap(afterFirst, (state) => state.cursor),
          "2030-01-09T10:02:00Z"
        );
        expect([second.processed, second.entered]).toStrictEqual([1, 1]);
        assertSome(
          O.flatMap(afterSecond, (state) => state.cursor),
          "2030-01-09T10:03:00Z"
        );
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.succeed(MatterNotFound.make({})),
      messages: [message("m1", 1), message("m2", 2), message("m3", 3)],
      review: (messageId) =>
        messageId === "m2"
          ? Effect.fail(DocketIntakeError.make({ cause: "timeout", stage: "review" }))
          : Effect.succeed(agreeingReview),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "holds the cursor at a failing message, settles it as needs-review after the budget, then digests the day",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const first = yield* intake.pollOnce(onToday);
        const got30 = yield* Ref.get(harness.saves);
        const afterFirst = O.flatMap(A.last(got30), (state) => state.cursor);
        const second = yield* intake.pollOnce(onToday);
        const third = yield* intake.pollOnce(onToday);
        const got31 = yield* Ref.get(harness.saves);
        const afterThird = O.flatMap(A.last(got31), (state) => state.cursor);
        const fourth = yield* intake.pollOnce(onToday);
        const sinceSeen = yield* Ref.get(harness.sinceSeen);

        expect([first.entered, first.failed, first.processed, first.seen]).toStrictEqual([2, 1, 3, 3]);
        assertSome(afterFirst, "2030-01-09T10:01:00Z");
        expect([second.processed, second.failed]).toStrictEqual([1, 1]);
        expect([third.processed, third.needsReview, third.failed]).toStrictEqual([1, 1, 0]);
        assertSome(afterThird, "2030-01-09T10:03:00Z");
        expect(fourth.processed).toBe(0);
        assertNone(pipe(A.head(sinceSeen), O.flatten));
        assertSome(pipe(A.get(sinceSeen, 1), O.flatten), "2030-01-09T08:01:00.000Z");
        const entriesOf32 = yield* entriesOf;
        expect(kinds(entriesOf32, "due")).toHaveLength(2);
        const entriesOf33 = yield* entriesOf;
        expect(kinds(entriesOf33, "needs-review")).toHaveLength(1);

        const digest = yield* intake.writeDigest(TODAY);
        const again = yield* intake.writeDigest(TODAY);
        const quiet = yield* intake.writeDigest(addDays(TODAY, 1));
        const got34 = yield* Ref.get(harness.saves);
        const state = A.last(got34);

        expect([digest.entered, digest.needsReview, digest.failed]).toStrictEqual([2, 1, 0]);
        expect(
          digest.written,
          "the day's digest is one entry, written once, with counts and links but no message text"
        ).toStrictEqual(again.written);
        const entriesOf35 = yield* entriesOf;
        expect(kinds(entriesOf35, "digest")).toHaveLength(1);
        assertTrue(!Str.includes("Synthetic fixture body")(digest.bodyText));
        assertNone(quiet.written);
        assertTrue(
          O.exists(
            O.flatMap(state, (value) => value.digestedThrough),
            (day) => sameDate(day, addDays(TODAY, 1))
          )
        );
      })
    );
  });
  it.layer(
    testLayer(
      {
        enter: () =>
          Effect.succeed(
            docketEntry({ citedText: O.some("Due 2030-01-11"), statedDueDate: O.some(addDays(TODAY, 1)) })
          ),
        matter: Effect.succeed(
          MatterUnique.make({
            applications: ["00/000,001"],
            client: O.some("0000"),
            dockets: ["0000.0001US01"],
            familyKey: "0000.0001",
            patents: ["0,000,001"],
            verified: false,
          })
        ),
        review: () => Effect.succeed(SecretaryReview.make({ isDocketItem: true, notes: "No period stated." })),
      },
      acceptsWithoutMaterialFinding
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "describes an unverified matter in full, notes a missing link, and places no reminder for a date that is tomorrow",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(oldMessage("m-old"), TODAY);
        const entriesOf36 = yield* entriesOf;
        const due = A.head(kinds(entriesOf36, "due"));

        expect(outcome._tag === "DocketEntered" ? outcome.flags : ["unexpected"]).toStrictEqual([
          "matter-unverified",
          "source-document-missing",
          "ladder-truncated",
        ]);
        const entriesOf37 = yield* entriesOf;
        expect(kinds(entriesOf37, "reminder")).toHaveLength(0);
        for (const fragment of [
          "family 0000.0001 (unverified; needs attorney)",
          "client 0000",
          "dockets 0000.0001US01",
          "applications 00/000,001",
          "patents 0,000,001",
          "Source email: link unavailable",
          "Reminders: none ahead",
        ]) {
          assertTrue(O.exists(due, (entry) => Str.includes(fragment)(entry.bodyText)));
        }
      })
    );
  });

  it.layer(
    testLayer(
      {
        enter: () => Effect.succeed(docketEntry()),
        review: () => Effect.succeed(SecretaryReview.make({ isDocketItem: false, notes: "No deadline here." })),
      },
      acceptsWithoutMaterialFinding
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "escalates when the reviewer dismisses the paralegal's entry, dated today for a message from a past day",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(oldMessage("m-old"), TODAY);
        const entriesOf38 = yield* entriesOf;
        const entry = A.head(kinds(entriesOf38, "needs-review"));

        expect(reasonOf(outcome)).toBe("agents-disagree");
        assertTrue(O.exists(entry, (value) => sameDate(value.date, TODAY)));
        assertTrue(O.exists(entry, (value) => Str.includes("Fixture response due")(value.subject)));
      })
    );
  });

  it.layer(testLayer({ ambiguousLost: true }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "fails the message when an ambiguous create cannot be found afterwards",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);

        expect(outcome._tag === "IntakeFailed" ? outcome.stage : "unexpected").toBe("calendar");
        const entriesOf39 = yield* entriesOf;
        expect(entriesOf39).toHaveLength(0);
      })
    );
  });

  it.layer(testLayer({}, {}, FailingCrypto), { timeout: "5 seconds" })((it) => {
    it.effect(
      "dies without creating an entry when no idempotency key can be derived",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const exit = yield* Effect.exit(intake.processMessage(message("m1"), TODAY));

        assertTrue(Exit.isFailure(exit) && Exit.hasDies(exit));
        const got40 = yield* Ref.get(harness.creates);
        expect(got40).toBe(0);
      })
    );
  });

  it.layer(
    testLayer(
      {
        calendarDown: true,
        enter: (messageId) =>
          messageId === "m-news"
            ? Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." }))
            : Effect.succeed(docketEntry()),
        messages: [messageAt("m-news", "0-not-a-timestamp"), messageAt("m-broken", "2030-01-09T10:01:00Z")],
        review: (messageId) =>
          messageId === "m-news"
            ? Effect.succeed(SecretaryReview.make({ isDocketItem: false, notes: "Agreed." }))
            : Effect.fail(DocketIntakeError.make({ cause: "timeout", stage: "review" })),
      },
      { maxAttempts: 1 }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps a message failing when even its needs-review entry cannot be written, and says so in the digest",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const first = yield* intake.pollOnce(onToday);
        const second = yield* intake.pollOnce(onToday);
        const digest = yield* intake.writeDigest(TODAY).pipe(Effect.flip);
        const sinceSeen = yield* Ref.get(harness.sinceSeen);

        expect([first.notDocket, first.failed, first.needsReview]).toStrictEqual([1, 1, 0]);
        expect([second.processed, second.failed]).toStrictEqual([1, 1]);
        expect(digest.stage).toBe("calendar");
        const nonTimestampCursorKept = pipe(A.get(sinceSeen, 1), O.flatten);
        assertSome(nonTimestampCursorKept, "0-not-a-timestamp");
      })
    );
  });

  it.layer(testLayer({ entryLinks: false, matter: Effect.succeed(MatterNotFound.make({})) }), {
    timeout: "5 seconds",
  })((it) => {
    it.effect(
      "drops a digested ledger record once its message is behind the poll window, and digests entries without links by id",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        yield* intake.pollOnce(onToday);
        const digest = yield* intake.writeDigest(TODAY);
        yield* Ref.update(harness.script, (script) => ({
          ...script,
          messages: [messageAt("m-later", "2030-01-10T15:00:00Z")],
        }));
        yield* intake.pollOnce(onTomorrow);
        const got41 = yield* Ref.get(harness.saves);
        const ledger = O.map(A.last(got41), (state) => R.keys(state.ledger));

        assertTrue(Str.includes("event event:docket:")(digest.bodyText));
        assertSome(ledger, ["m-later"]);
      })
    );
  });

  it.layer(testLayer({ matter: Effect.succeed(MatterUnique.make({ familyKey: "0000.0002", verified: true })) }), {
    timeout: "5 seconds",
  })((it) => {
    it.effect(
      "names a verified matter that has no client number by its family alone",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf42 = yield* entriesOf;
        const due = A.head(kinds(entriesOf42, "due"));

        expect(outcome._tag === "DocketEntered" ? outcome.flags : ["unexpected"]).toStrictEqual([]);
        assertTrue(O.exists(due, (entry) => Str.includes("Matter: family 0000.0002\n")(entry.bodyText)));
      })
    );
  });

  it.layer(testLayer(), { timeout: "5 seconds" })((it) => {
    it.effect(
      "enters a message found in Junk Email like any other and says on the entry where it was found",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(foundIn("m1", "junk"), TODAY);
        const entriesOf43 = yield* entriesOf;
        const due = A.head(kinds(entriesOf43, "due"));

        expect(tagOf(outcome)).toBe("DocketEntered");
        expect(outcome._tag === "DocketEntered" ? outcome.flags : ["unexpected"]).toStrictEqual(["junk-folder"]);
        assertTrue(O.exists(due, (entry) => Str.includes("Found in the Junk Email folder.")(entry.bodyText)));
        const entriesOf44 = yield* entriesOf;
        expect(kinds(entriesOf44, "reminder")).toHaveLength(4);
        const entriesOf45 = yield* entriesOf;
        assertTrue(
          A.every(kinds(entriesOf45, "reminder"), (entry) =>
            Str.includes("Found in the Junk Email folder.\n")(entry.bodyText)
          ),
          "every reminder says where the message was found too"
        );
        assertTrue(O.exists(due, (entry) => Str.includes("Check: junk-folder")(entry.bodyText)));
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(docketEntry()),
      review: () => Effect.succeed(undatedReview),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "flags a needs-review entry for a message found in Deleted Items",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(foundIn("m1", "deleted"), TODAY);
        const entriesOf46 = yield* entriesOf;
        const review = A.head(kinds(entriesOf46, "needs-review"));

        expect(outcome._tag === "DocketNeedsReview" ? outcome.flags : ["unexpected"]).toStrictEqual([
          "source-document-missing",
          "deleted-folder",
        ]);
        assertTrue(O.exists(review, (entry) => Str.includes("Found in the Deleted Items folder.")(entry.bodyText)));
        assertTrue(
          O.exists(review, (entry) => Str.includes("Check: source-document-missing, deleted-folder")(entry.bodyText))
        );
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })),
      review: () => Effect.succeed(SecretaryReview.make({ isDocketItem: false, notes: "Agreed." })),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "stays silent about a Junk Email message that is not a docket item",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(foundIn("m1", "junk"), TODAY);

        expect(tagOf(outcome)).toBe("NotDocketItem");
        const entriesOf47 = yield* entriesOf;
        expect(entriesOf47).toHaveLength(0);
      })
    );
  });
  it.layer(
    testLayer({
      enter: () => Effect.succeed(datedEntry({ responsePeriod: O.some(twoMonths) })),
      reread: () => Effect.succeed(distinctReview),
      review: () => Effect.succeed(distinctReview),
      revise: () =>
        Effect.succeed(
          ParalegalRevision.make({
            entry: datedEntry({ citedText: O.some(DISTINCT_CITED), responsePeriod: O.some(fortySevenDays) }),
            responses: [
              ExtractorFieldResponse.make({
                action: "revised",
                citedText: O.some(DISTINCT_CITED),
                field: "response-period",
              }),
            ],
            selfReportedConfidence: UnitInterval.makeOption(0.9),
          })
        ),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "accepts in the second round after a revision, and never shows the extractor what the critic read",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(distinctMessage, TODAY);
        const revises = yield* Ref.get(harness.revises);
        const rereads = yield* Ref.get(harness.rereads);
        const reasons = A.join(
          A.flatMap(revises, (input) => A.flatMap(input.disputes, (dispute) => dispute.reasons)),
          " "
        );

        expect(tagOf(outcome), "the first entry misreads the period; the revision corrects it and cites the text").toBe(
          "DocketEntered"
        );
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.status, review.rounds, review.finalScore]),
          ["accepted", 2, 1]
        );
        expect(A.map(revises, (input) => R.keys(input))).toStrictEqual([["disputes", "message", "previous"]]);
        expect(A.flatMap(revises, (input) => A.map(input.disputes, (dispute) => dispute.field))).toStrictEqual([
          "response-period",
          "due-date",
          "source-document",
        ]);
        assertTrue(
          A.every(revises, (input) => A.every(input.disputes, (dispute) => R.keys(dispute).length === 2)),
          "the disputes carry only the fields and the reasons"
        );
        assertTrue(
          !Str.includes("47")(reasons) && !Str.includes("days")(reasons),
          "the distinctive 47-day period the critic read leaks into none of the dispute reasons"
        );
        expect(
          A.map(rereads, (input) => input.fields),
          "the critic re-read only the disputed fields it can read, against the extractor's cited text"
        ).toStrictEqual([["response-period", "due-date"]]);
        expect(
          A.flatMap(rereads, (input) => A.map(input.extractorResponses, (response) => response.action))
        ).toStrictEqual(["revised"]);
        const got48 = yield* Ref.get(harness.critiques);
        expect(
          got48,
          "what the critic is shown of the entry did not change, so it was not asked for findings again"
        ).toBe(1);
        const entriesOf49 = yield* entriesOf;
        expect(kinds(entriesOf49, "due")).toHaveLength(1);
        expect(
          A.map(traceOf(outcome), traceRow),
          "both rounds are kept on the outcome in ids and enums only"
        ).toStrictEqual([
          {
            agreed: ["classification", "mail-date", "matter-references"],
            checks: ["extractor:values-appear-in-cited-text", "extractor:cited-span-exists"],
            critic: true,
            defended: [],
            disagreed: ["response-period", "due-date"],
            extractor: true,
            findings: [],
            gate: false,
            index: 1,
            revised: [],
            score: 0.8,
          },
          {
            agreed: ["classification", "mail-date", "response-period", "due-date", "matter-references"],
            checks: [],
            critic: true,
            defended: [],
            disagreed: [],
            extractor: true,
            findings: [],
            gate: true,
            index: 2,
            revised: ["response-period"],
            score: 1,
          },
        ]);
        const encoded = yield* encodeOutcomeJson(outcome);
        assertTrue(!Str.includes(DISTINCT_CITED)(encoded) && !Str.includes("Fixture response due")(encoded));
      })
    );
  });

  it.layer(
    testLayer(
      {
        critique: (input) => Effect.succeed(titled(input, "Fixture response due") ? [materialTitleFinding] : []),
        revise: () =>
          Effect.succeed(
            ParalegalRevision.make({
              entry: datedEntry({
                citedText: O.some("Also noted on January 9, 2030\nA response is due within three months"),
                mailDate: O.some(addDays(mailDate, 1)),
                title: "Due Date: fixture response",
              }),
              selfReportedConfidence: UnitInterval.makeOption(0.95),
            })
          ),
      },
      { review: DocketReviewConfig.make({ maxRounds: 2 }) }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "flags an item as low confidence when the round limit is reached with the score under the threshold",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(entries);

        expect(tagOf(outcome)).toBe("DocketNeedsReview");
        expect(reasonOf(outcome)).toBe("flagged-low-confidence");
        expect(
          A.map(traceOf(outcome), (round) => traceRow(round).findings),
          "the revision fixes the disputed title but reads another mail date, so the limit is reached with nothing material"
        ).toStrictEqual([["P1:title"], []]);
        expect(
          outcome._tag === "DocketNeedsReview" ? outcome.flags : ["unexpected"],
          "the two candidate dates differ, and the entry says so"
        ).toStrictEqual(["dates-differ"]);
        expect(entries, "exactly one entry: no due-date entry and no reminder ladder").toHaveLength(1);
        assertSome(
          O.map(flagged, (entry) => [entry.kind, entry.category, entry.subject, entry.tentative]),
          ["needs-review", "Docket - needs review", "[LOW CONFIDENCE] Due Date: fixture response", true]
        );
        assertTrue(
          O.exists(flagged, (entry) => sameDate(entry.date, computedDue)),
          "the earliest candidate date: the critic's 8 April, not the extractor's 9 April"
        );
        for (const fragment of [
          "the automatic review did not accept it",
          "Review score: 0.8; needed 0.85. Rounds used: 2 of 2.",
          "Paralegal's own confidence (not part of the score): 0.95",
          "- the two readings differ on: mail-date",
          "- the two readings differ on: due-date",
        ]) {
          assertTrue(O.exists(flagged, (entry) => Str.includes(fragment)(entry.bodyText)));
        }
        const got50 = yield* Ref.get(harness.rereads);
        expect(got50, "a disputed title is nothing the critic can read again").toHaveLength(0);
        const got51 = yield* Ref.get(harness.critiques);
        expect(got51, "the critic does look at the new entry").toBe(2);
        const got52 = yield* Ref.get(harness.marked);
        expect(got52).toStrictEqual(["m1"]);
      })
    );
  });

  it.layer(
    testLayer({
      critique: () => Effect.succeed([materialReferenceFinding, minorTitleFinding]),
      messages: [message("m1")],
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "flags an item at the round limit when a material finding is never cleared, and names the status in the digest",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const report = yield* intake.pollOnce(onToday);
        const digest = yield* intake.writeDigest(TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(kinds(entries, "needs-review"));
        const record = yield* ledgerRecord("m1");

        expect([report.entered, report.needsReview, report.failed]).toStrictEqual([0, 1, 0]);
        expect(kinds(entries, "due")).toHaveLength(0);
        expect(kinds(entries, "reminder")).toHaveLength(0);
        assertTrue(O.exists(flagged, (entry) => Str.startsWith("[REVIEW LIMIT REACHED] ")(entry.subject)));
        for (const fragment of [
          "Review score: 0.5; needed 0.85. Rounds used: 3 of 3.",
          "- P0 matter-references: Names a matter the message does not mention.",
          "- P3 title: Names no date type.",
        ]) {
          assertTrue(O.exists(flagged, (entry) => Str.includes(fragment)(entry.bodyText)));
        }
        const got53 = yield* Ref.get(harness.revises);
        expect(
          A.map(got53, (input) => A.map(input.disputes, (dispute) => dispute.field)),
          "only the material finding was put to the extractor, and only with its reason"
        ).toStrictEqual([["matter-references"], ["matter-references"]]);
        assertTrue(Str.includes("- NEEDS REVIEW (flagged-max-rounds)")(digest.bodyText));
        expect([digest.entered, digest.needsReview]).toStrictEqual([0, 1]);
        assertTrue(
          O.exists(record, (value) => O.isNone(value.review)),
          "the settled record keeps the verdict and drops the rounds"
        );
        assertSome(
          O.map(record, (value) => reasonOf(value.outcome)),
          "flagged-max-rounds"
        );
      })
    );
  });

  it.layer(
    testLayer(
      {
        documents: false,
        enter: () =>
          Effect.succeed(datedEntry({ citedText: O.some("Mailed January 8, 2030; three months, as invented.") })),
      },
      { review: DocketReviewConfig.make({ maxRounds: 1 }) }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "flags an item whose cited text is not in the source as a failed check, whatever its score",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(oldMessage("m-old"), TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(entries);

        expect(reasonOf(outcome)).toBe("deterministic-failure");
        expect(A.map(traceOf(outcome), (round) => [round.gatePassed, traceRow(round).checks])).toStrictEqual([
          [false, ["extractor:cited-span-exists"]],
        ]);
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.status, review.rounds, review.finalScore, review.maxRounds]),
          ["deterministic-failure", 1, 1, 1]
        );
        expect(outcome._tag === "DocketNeedsReview" ? outcome.flags : ["unexpected"]).toStrictEqual([
          "source-document-missing",
        ]);
        expect(entries).toHaveLength(1);
        assertTrue(O.exists(flagged, (entry) => Str.startsWith("[CHECK FAILED] ")(entry.subject)));
        assertTrue(
          O.exists(flagged, (entry) => Str.includes("- failed check (extractor): cited-span-exists")(entry.bodyText))
        );
        const got54 = yield* Ref.get(harness.revises);
        expect(got54).toHaveLength(0);
      })
    );
  });

  it.layer(
    testLayer({
      enter: () =>
        Effect.succeed(datedEntry({ statedDueDate: LocalDate.makeOption({ year: 2030, month: 1, day: 2 }) })),
      review: () => Effect.succeed(undatedReview),
      reread: () => Effect.succeed(undatedReview),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "marks a flagged entry whose earliest candidate date has already passed",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf55 = yield* entriesOf;
        const flagged = A.head(entriesOf55);

        expect(reasonOf(outcome)).toBe("due-date-past");
        expect(outcome._tag === "DocketNeedsReview" ? outcome.flags : ["unexpected"]).toStrictEqual([
          "source-document-missing",
          "due-date-past",
        ]);
        assertTrue(
          O.exists(
            flagged,
            (entry) => sameDate(entry.date, TODAY) && Str.startsWith("[PAST DUE 2030-01-02]")(entry.subject)
          )
        );
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(docketEntry()),
      reread: () => Effect.succeed(SecretaryReview.make({ isDocketItem: false, notes: "Still no deadline." })),
      review: () => Effect.succeed(SecretaryReview.make({ isDocketItem: false, notes: "No deadline here." })),
      revise: () =>
        Effect.succeed(
          ParalegalRevision.make({
            entry: ParalegalNotDocketItem.make({ rationale: "On a second look, a newsletter." }),
          })
        ),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "ends as not a docket item when the extractor concedes in a later round",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);

        expect(tagOf(outcome)).toBe("NotDocketItem");
        const entriesOf56 = yield* entriesOf;
        expect(entriesOf56).toHaveLength(0);
        const got57 = yield* Ref.get(harness.rereads);
        expect(A.map(got57, (input) => input.fields)).toStrictEqual([["classification", "matter-references"]]);
        const got58 = yield* Ref.get(harness.critiques);
        expect(got58, "once both dismiss the message there is no entry to find fault with").toBe(1);
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(datedEntry({ responsePeriod: O.some(twoMonths) })),
      messages: [message("m1")],
      reread: (_input, asked) =>
        asked === 1
          ? Effect.fail(DocketIntakeError.make({ cause: "killed", stage: "review" }))
          : Effect.succeed(agreeingReview),
      revise: () => Effect.succeed(ParalegalRevision.make({ entry: datedEntry() })),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "resumes at the next round after a crash between rounds, without asking for the first round again",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const first = yield* intake.pollOnce(onToday);
        const interrupted = yield* ledgerRecord("m1");
        const second = yield* intake.pollOnce(onToday);
        const settled = yield* ledgerRecord("m1");

        expect(
          [first.failed, first.entered],
          "the process dies between rounds: the first re-reading never returns"
        ).toStrictEqual([1, 0]);
        assertSome(
          O.map(interrupted, (record) => [
            tagOf(record.outcome),
            record.attempts,
            O.getOrElse(
              O.map(record.review, (review) => A.map(review.rounds, (round) => round.index)),
              () => []
            ),
          ]),
          ["IntakeFailed", 1, [1]]
        );
        expect(
          [second.processed, second.entered],
          "round 1 is in the ledger but the record is not settled, so the cursor stays behind it"
        ).toStrictEqual([1, 1]);
        const argument2 = yield* Ref.get(harness.enters);
        const argument3 = yield* Ref.get(harness.reviews);
        const argument4 = yield* Ref.get(harness.critiques);
        const got5 = yield* Ref.get(harness.revises);
        const argument5 = A.length(got5);
        const got6 = yield* Ref.get(harness.rereads);
        expect([argument2, argument3, argument4, argument5, A.length(got6)]).toStrictEqual([1, 1, 1, 2, 2]);
        assertSome(
          O.map(settled, (record) => [tagOf(record.outcome), record.attempts, O.isNone(record.review)]),
          ["DocketEntered", 2, true]
        );
        assertSome(
          O.map(
            O.flatMap(settled, (record) => reviewOf(record.outcome)),
            (review) => [review.status, review.rounds]
          ),
          ["accepted", 2]
        );
        const entriesOf59 = yield* entriesOf;
        expect(kinds(entriesOf59, "due")).toHaveLength(1);
      })
    );
  });

  it.layer(testLayer({ messages: [message("m1")] }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "does not treat a record that still holds review rounds as settled",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;
        yield* Ref.set(harness.saves, [
          DocketIntakeState.make({
            ledger: {
              m1: DocketLedgerRecord.make({
                attempts: 1,
                outcome: NotDocketItem.make({ messageId: "m1" }),
                processedOn: TODAY,
                receivedAt: "2030-01-09T10:00:00Z",
                review: DocketReviewProgress.makeOption({ rounds: [] }),
              }),
            },
          }),
        ]);

        const report = yield* intake.pollOnce(onToday);
        const again = yield* intake.pollOnce(onToday);

        expect([report.processed, report.entered]).toStrictEqual([1, 1]);
        expect(again.processed).toBe(0);
      })
    );
  });
  it.layer(testLayer({ enter: statedEntry, review: () => Effect.succeed(statedReview()) }), {
    timeout: "5 seconds",
  })((it) => {
    it.effect(
      "accepts a stated-date-only item in the first round when the critic reads and cites the same stated date",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(statedMessage, TODAY);
        const entriesOf60 = yield* entriesOf;
        const due = A.head(kinds(entriesOf60, "due"));

        expect(tagOf(outcome)).toBe("DocketEntered");
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.status, review.rounds, review.finalScore]),
          ["accepted", 1, 1]
        );
        expect(outcome._tag === "DocketEntered" ? [outcome.dueDate.basis, outcome.flags] : []).toStrictEqual([
          "agreed",
          [],
        ]);
        assertTrue(O.exists(due, (entry) => sameDate(entry.date, statedDue)));
        assertTrue(
          O.exists(due, (entry) =>
            Str.includes("Due date the reviewer read stated in the source: 2030-04-15")(entry.bodyText)
          )
        );
        const got61 = yield* Ref.get(harness.revises);
        expect(got61).toHaveLength(0);
      })
    );
  });

  it.layer(
    testLayer({
      enter: statedEntry,
      reread: () => Effect.succeed(statedReview({ citedText: O.none(), statedDueDate: O.some(addDays(statedDue, 1)) })),
      review: () => Effect.succeed(statedReview({ citedText: O.none(), statedDueDate: O.some(addDays(statedDue, 1)) })),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "flags a stated-date-only item when the critic reads a different stated date, on the earlier of the two",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(statedMessage, TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(entries);

        expect(reasonOf(outcome)).toBe("flagged-max-rounds");
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.rounds, review.finalScore]),
          [3, 0.75]
        );
        expect(outcome._tag === "DocketNeedsReview" ? outcome.flags : ["unexpected"]).toStrictEqual(["dates-differ"]);
        expect(entries).toHaveLength(1);
        assertTrue(O.exists(flagged, (entry) => sameDate(entry.date, statedDue)));
        for (const fragment of [
          "- the two readings differ on: stated-due-date",
          "- the two readings differ on: due-date",
          "Due date the reviewer read stated in the source: 2030-04-16",
        ]) {
          assertTrue(O.exists(flagged, (entry) => Str.includes(fragment)(entry.bodyText)));
        }
        const got62 = yield* Ref.get(harness.rereads);
        expect(
          A.map(got62, (input) => input.fields),
          "the critic read its stated date again each round"
        ).toStrictEqual([
          ["stated-due-date", "due-date"],
          ["stated-due-date", "due-date"],
        ]);
        const got63 = yield* Ref.get(harness.revises);
        assertTrue(
          A.every(got63, (input) =>
            A.every(input.disputes, (dispute) => A.every(dispute.reasons, (reason) => !Str.includes("16")(reason)))
          ),
          "the extractor was never shown the critic's stated date"
        );
      })
    );
  });

  it.layer(
    testLayer(
      { documentText: O.some(CITED), enter: statedEntry, review: () => Effect.succeed(inconsistentReview) },
      { review: DocketReviewConfig.make({ maxRounds: 1 }) }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "raises a material finding when the source's stated date and its mail date plus period differ, and uses the earlier date",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(statedMessage, TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(entries);

        expect(reasonOf(outcome)).toBe("flagged-max-rounds");
        expect(outcome._tag === "DocketNeedsReview" ? outcome.flags : ["unexpected"]).toStrictEqual(["dates-differ"]);
        expect(entries).toHaveLength(1);
        assertTrue(
          O.exists(flagged, (entry) => sameDate(entry.date, computedDue)),
          "8 April (mail date plus period) is earlier than the 15 April the source states and both sides read"
        );
        for (const fragment of [
          "- P1 due-date: The due date the source states and the reviewer's mail date plus response period differ.",
          "Date from the email (paralegal entry): 2030-04-15",
          "Due date the reviewer read stated in the source: 2030-04-15",
          "Date recomputed by the reviewer: 2030-04-08 (mail date 2030-01-08 + 3 months)",
        ]) {
          assertTrue(O.exists(flagged, (entry) => Str.includes(fragment)(entry.bodyText)));
        }
      })
    );
  });

  it.layer(
    testLayer(
      { documentText: O.some(CITED), enter: statedEntry, review: () => Effect.succeed(inconsistentReview) },
      { review: DocketReviewConfig.make({ acceptThreshold: UnitInterval.make(0.3), maxRounds: 1 }) }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "puts even an accepted entry on the earlier date when the source's two dates differ",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(statedMessage, TODAY);
        const entriesOf64 = yield* entriesOf;
        const due = A.head(kinds(entriesOf64, "due"));

        expect(tagOf(outcome)).toBe("DocketEntered");
        expect(outcome._tag === "DocketEntered" ? [outcome.dueDate.basis, outcome.flags] : []).toStrictEqual([
          "earlier-of-differing",
          ["dates-differ"],
        ]);
        assertTrue(O.exists(due, (entry) => sameDate(entry.date, computedDue)));
      })
    );
  });

  it.layer(
    testLayer(
      {
        enter: () => Effect.succeed(datedEntry({ responsePeriod: O.some(twoMonths) })),
        messages: [message("m1")],
        reread: (_input, asked) => (asked === 1 ? Effect.die("killed") : Effect.succeed(agreeingReview)),
        revise: () => Effect.succeed(ParalegalRevision.make({ entry: datedEntry() })),
      },
      { maxAttempts: 1 }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "does not spend the retry budget on a loop that was interrupted, only on steps that failed",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const killed = yield* Effect.exit(intake.pollOnce(onToday));
        const interrupted = yield* ledgerRecord("m1");
        const resumed = yield* intake.pollOnce(onToday);
        const settled = yield* ledgerRecord("m1");

        killed.pipe(Exit.isFailure, assertTrue);
        const keptRoundWithoutSpentAttempt = O.map(interrupted, (record) => [
          tagOf(record.outcome),
          record.attempts,
          O.isSome(record.review),
        ]);
        assertSome(keptRoundWithoutSpentAttempt, ["IntakeFailed", 0, true]);
        expect(
          [resumed.entered, resumed.needsReview, resumed.failed],
          "with a budget of one attempt, the resumed loop still finishes instead of being given up on"
        ).toStrictEqual([1, 0, 0]);
        assertSome(
          O.map(settled, (record) => [tagOf(record.outcome), record.attempts]),
          ["DocketEntered", 1]
        );
      })
    );
  });
  it.layer(
    testLayer({
      enter: () => Effect.succeed(datedEntry(wrongMailEntry)),
      reread: () =>
        Effect.succeed(
          SecretaryReview.make({
            citedText: O.some(`${MAILED_LINE}\nby April 8, 2030`),
            isDocketItem: true,
            mailDate: O.some(mailDate),
            notes: "Re-read the mail date.",
            statedDueDate: O.some(computedDue),
          })
        ),
      review: () =>
        Effect.succeed(
          SecretaryReview.make({
            citedText: O.some(`${MAILED_LINE}\n${STATED_LINE}`),
            isDocketItem: true,
            mailDate: O.some(mailDate),
            matterReferences: ["FIX-0001"],
            notes: "Read the fixture notice.",
            responsePeriod: O.some(threeMonths),
            statedDueDate: O.some(computedDue),
          })
        ),
      revise: () =>
        Effect.succeed(
          ParalegalRevision.make({
            entry: datedEntry({
              ...wrongMailEntry,
              citedText: O.some(`${MAILED_LINE}\n${STATED_LINE}`),
              mailDate: O.some(mailDate),
            }),
            responses: [
              ExtractorFieldResponse.make({ action: "revised", citedText: O.some(MAILED_LINE), field: "mail-date" }),
              ExtractorFieldResponse.make({
                action: "defended",
                citedText: O.some("by April 8, 2030"),
                field: "stated-due-date",
              }),
            ],
          })
        ),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "accepts in round 2 after a partial re-read, keeping the critic's earlier citation for the kept period",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(statedNotice, TODAY);

        expect(tagOf(outcome)).toBe("DocketEntered");
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.status, review.rounds, review.finalScore]),
          ["accepted", 2, 1]
        );
        const got65 = yield* Ref.get(harness.rereads);
        expect(A.map(got65, (input) => input.fields)).toStrictEqual([["mail-date", "stated-due-date"]]);
      })
    );
  });

  it.layer(
    testLayer(
      {
        documents: false,
        enter: () => Effect.succeed(datedEntry(wrongMailEntry)),
        review: () => Effect.succeed(agreeingReview),
        revise: () =>
          Effect.succeed(
            ParalegalRevision.make({
              entry: datedEntry(),
              responses: [
                ExtractorFieldResponse.make({
                  action: "revised",
                  citedText: O.some("Mailed January 8, 2030, by an invented courier"),
                  field: "mail-date",
                }),
              ],
            })
          ),
      },
      { review: DocketReviewConfig.make({ maxRounds: 2 }) }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "fails the gate when a revision quotes text for a field that is not in the source",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf66 = yield* entriesOf;
        const flagged = A.head(entriesOf66);

        expect(reasonOf(outcome)).toBe("deterministic-failure");
        assertTrue(
          O.exists(flagged, (entry) =>
            Str.includes("- failed check (extractor): cited-span-exists for mail-date")(entry.bodyText)
          )
        );
      })
    );
  });
});

const sheetMatter = MatterUnique.make({
  client: O.some("0000"),
  clientName: O.some("Fixture Client"),
  dockets: ["0000.00001US01", "0000.00001EP02"],
  familyKey: "0000.00001",
  verified: true,
});

const tracked = (date: LocalDate, dateType: TrackedDate["dateType"], name = "Fixture response") =>
  TrackedDate.make({ date, dateType, docket: "0000.00001US01", name });

const sheetRows =
  (...rows: ReadonlyArray<TrackedDate>) =>
  () =>
    Effect.succeed(rows);

const flagsOf = (outcome: DocketIntakeOutcome): ReadonlyArray<string> =>
  outcome._tag === "DocketEntered" || outcome._tag === "DocketNeedsReview" ? outcome.flags : ["unexpected"];

const bodyIncludes = (entry: O.Option<DocketCalendarEntry>, fragment: string): boolean =>
  O.exists(entry, (value) => Str.includes(fragment)(value.bodyText));

const earlierSheetDate = LocalDate.make({ year: 2030, month: 4, day: 1 });

describe("@beep/law-practice-use-cases DocketIntake docket sheet cross-check", () => {
  it.layer(
    testLayer({
      matter: Effect.succeed(sheetMatter),
      sheet: true,
      tracked: sheetRows(
        tracked(addDays(earlierSheetDate, 30), "final-date"),
        tracked(earlierSheetDate, "due-date"),
        tracked(addDays(earlierSheetDate, -10), "reminder"),
        tracked(addDays(earlierSheetDate, -5), "other"),
        tracked(addDays(RECEIVED, -8), "due-date")
      ),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "moves the entry to an earlier tracked due date, flags it, and asks about every docket of a family-level match",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entries = yield* entriesOf;
        const due = A.head(kinds(entries, "due"));

        expect(tagOf(outcome)).toBe("DocketEntered");
        expect(flagsOf(outcome)).toStrictEqual(["tracked-date-differs"]);
        assertTrue(
          O.exists(due, (entry) => sameDate(entry.date, earlierSheetDate)),
          "a sheet due date more than a week before receipt is an earlier step of the matter and is not compared"
        );
        expect(outcome._tag === "DocketEntered" ? outcome.dueDate.date.toISOString() : "").toBe("2030-04-01");
        expect(kinds(entries, "reminder")).toHaveLength(4);
        for (const fragment of [
          "Date used: 2030-04-01 (the docket sheet's date, earlier than the email's)",
          "Docket sheet: 2030-04-01 (Due Date: Fixture response)",
          "Matter: family 0000.00001 · client 0000 · Fixture Client · dockets 0000.00001US01, 0000.00001EP02",
        ]) {
          assertTrue(bodyIncludes(due, fragment));
        }
        const got67 = yield* Ref.get(harness.trackedAsked);
        expect(got67).toStrictEqual([["0000.00001US01", "0000.00001EP02"]]);
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.succeed(
        MatterUnique.make({
          dockets: ["0000.00001US01", "0000.00001EP02"],
          familyKey: "0000.00001",
          matchedDockets: ["0000.00001US01"],
          verified: true,
        })
      ),
      sheet: true,
      tracked: sheetRows(tracked(LocalDate.make({ year: 2030, month: 4, day: 20 }), "final-date", "Final response")),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps the entry on an earlier email date and only flags a later tracked date, asking about the named docket only",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf68 = yield* entriesOf;
        const due = A.head(kinds(entriesOf68, "due"));

        expect(flagsOf(outcome)).toStrictEqual(["tracked-date-differs"]);
        assertTrue(O.exists(due, (entry) => sameDate(entry.date, computedDue)));
        assertTrue(bodyIncludes(due, "Docket sheet: 2030-04-20 (Final Date: Final response)"));
        assertTrue(!bodyIncludes(due, "the docket sheet's date"));
        const got69 = yield* Ref.get(harness.trackedAsked);
        expect(got69).toStrictEqual([["0000.00001US01"]]);
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.succeed(sheetMatter),
      sheet: true,
      tracked: sheetRows(tracked(computedDue, "due-date")),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "shows a tracked date that agrees with the email and flags nothing",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf70 = yield* entriesOf;
        const due = A.head(kinds(entriesOf70, "due"));

        expect(flagsOf(outcome)).toStrictEqual([]);
        assertTrue(bodyIncludes(due, "Docket sheet: 2030-04-08 (Due Date: Fixture response)"));
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.succeed(sheetMatter),
      sheet: true,
      tracked: sheetRows(tracked(earlierSheetDate, "reminder"), tracked(addDays(RECEIVED, -30), "final-date")),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "changes nothing when the sheet tracks no due or final date for the docket in the window",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf71 = yield* entriesOf;
        const due = A.head(kinds(entriesOf71, "due"));

        expect(flagsOf(outcome)).toStrictEqual([]);
        assertTrue(O.exists(due, (entry) => sameDate(entry.date, computedDue)));
        assertTrue(!bodyIncludes(due, "Docket sheet:"));
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.succeed(sheetMatter),
      sheet: true,
      tracked: () => Effect.fail(DocketIntakeError.make({ cause: "docket-sheet-unreadable", stage: "tracked-dates" })),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "flags an entry whose docket sheet cannot be read and still writes it",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf72 = yield* entriesOf;
        const due = A.head(kinds(entriesOf72, "due"));

        expect(tagOf(outcome)).toBe("DocketEntered");
        expect(flagsOf(outcome)).toStrictEqual(["tracked-dates-unavailable"]);
        assertTrue(O.exists(due, (entry) => sameDate(entry.date, computedDue)));
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })),
      matter: Effect.succeed(sheetMatter),
      sheet: true,
      tracked: sheetRows(tracked(earlierSheetDate, "due-date")),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps a flagged item flagged: the sheet only moves it earlier and adds its flag",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(entries);

        expect(reasonOf(outcome)).toBe("flagged-max-rounds");
        expect(flagsOf(outcome)).toStrictEqual(["tracked-date-differs"]);
        expect(entries).toHaveLength(1);
        assertSome(
          O.map(flagged, (entry) => [entry.kind, entry.category]),
          ["needs-review", "Docket - needs review"]
        );
        assertTrue(O.exists(flagged, (entry) => sameDate(entry.date, earlierSheetDate)));
        assertTrue(bodyIncludes(flagged, "Docket sheet: 2030-04-01 (Due Date: Fixture response)"));
      })
    );
  });

  it.layer(
    testLayer(
      {
        documents: false,
        enter: () =>
          Effect.succeed(docketEntry({ matterReferences: ["FA-77 / 0000.00001WO01-CA1", "00/000,001", "FIX-0001"] })),
        matter: Effect.succeed(MatterNotFound.make({})),
        review: () => Effect.succeed(undatedReview),
        sheet: true,
        tracked: sheetRows(tracked(RECEIVED, "due-date")),
      },
      acceptsWithoutMaterialFinding
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "asks about the dockets the references name when no matter is known, and moves an undated item onto the sheet's date",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf73 = yield* entriesOf;
        const review = A.head(kinds(entriesOf73, "needs-review"));

        expect(reasonOf(outcome)).toBe("due-date-past");
        expect(flagsOf(outcome)).toStrictEqual([
          "tracked-date-differs",
          "matter-not-found",
          "source-document-missing",
          "due-date-past",
        ]);
        assertTrue(O.exists(review, (entry) => sameDate(entry.date, TODAY)));
        const got74 = yield* Ref.get(harness.trackedAsked);
        expect(got74).toStrictEqual([["0000.00001WO01-CA1"]]);
      })
    );
  });

  it.layer(
    testLayer({
      enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })),
      matter: Effect.succeed(sheetMatter),
      review: () => Effect.succeed(undatedReview),
      sheet: true,
      tracked: sheetRows(tracked(RECEIVED, "due-date")),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "moves a flagged item no agent dated from the day after receipt onto an earlier tracked date",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf75 = yield* entriesOf;
        const flagged = A.head(entriesOf75);

        expect(reasonOf(outcome)).toBe("due-date-past");
        expect(flagsOf(outcome)).toStrictEqual(["tracked-date-differs", "source-document-missing", "due-date-past"]);
        assertTrue(O.exists(flagged, (entry) => sameDate(entry.date, TODAY)));
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.succeed(MatterSuggested.make({ familyKeys: ["0000.00001", "0001.00001"] })),
      sheet: true,
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "offers the matters whose documents mention a number as candidates, and asks the sheet nothing without a docket",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;

        const outcome = yield* intake.processMessage(message("m1"), TODAY);
        const entriesOf76 = yield* entriesOf;
        const due = A.head(kinds(entriesOf76, "due"));

        expect(flagsOf(outcome)).toStrictEqual(["matter-suggested"]);
        assertTrue(
          bodyIncludes(
            due,
            "Matter: not attached in the records; suggested candidates: 0000.00001, 0001.00001; needs attorney"
          )
        );
        const got77 = yield* Ref.get(harness.trackedAsked);
        expect(got77).toStrictEqual([]);
      })
    );
  });
});

const NAMED_SUBJECT = "Office action response";
const NAMED_SENDER = "examiner@example.com";
const namedMessage = DocketMessage.make({
  bodyText: BODY,
  conversationId: O.some("AAQkADsynthetic-thread"),
  messageId: "m-named",
  receivedAt: "2030-01-09T10:00:00Z",
  receivedDate: RECEIVED,
  sender: O.some(NAMED_SENDER),
  subject: O.some(NAMED_SUBJECT),
  webLink: O.some("https://outlook.fixture.invalid/mail/m-named"),
});

const PRE_IDENTITY_LEDGER_STATE = `{"ledger":{"m-old":{"attempts":1,"outcome":{"_tag":"DocketNeedsReview","entry":{"eventId":"event-old"},"flags":["dates-differ"],"messageId":"m-old","reason":"no-usable-date"},"processedOn":"2030-01-09","receivedAt":"2030-01-09T10:00:00Z"}}}`;

const decodeStateJson = S.decodeUnknownEffect(S.fromJsonString(DocketIntakeState));
const encodeStateJson = S.encodeEffect(S.fromJsonString(DocketIntakeState));

describe("@beep/law-practice-use-cases DocketIntake needs-review identity", () => {
  it.effect(
    "still decodes a ledger row written before the identity keys, with none of them",
    Effect.fnUntraced(function* () {
      const state = yield* decodeStateJson(PRE_IDENTITY_LEDGER_STATE);
      const outcome = yield* Effect.fromOption(
        O.flatMap(R.get(state.ledger, "m-old"), (record) =>
          O.liftPredicate(record.outcome, DocketIntakeOutcome.guards.DocketNeedsReview)
        )
      );

      expect(outcome.candidateDates).toStrictEqual([]);
      for (const absent of [
        outcome.conversationId,
        outcome.docket,
        outcome.matter,
        outcome.messageLink,
        outcome.sender,
        outcome.subject,
        outcome.title,
      ]) {
        assertNone(absent);
      }
      assertNone(outcome.receivedDate);
      const encodedStateJson = yield* encodeStateJson(state);
      const decodedStateJson = yield* decodeStateJson(encodedStateJson);
      expect(decodedStateJson).toStrictEqual(state);
    })
  );

  it.layer(
    testLayer(
      {
        critique: (input) => Effect.succeed(titled(input, "Fixture response due") ? [materialTitleFinding] : []),
        matter: Effect.succeed(
          MatterUnique.make({
            client: O.some("0000"),
            dockets: ["0000.00001US01", "0000.00001EP02"],
            familyKey: "0000.00001",
            matchedDockets: ["0000.00001US01"],
            verified: true,
          })
        ),
        messages: [namedMessage],
        revise: () =>
          Effect.succeed(
            ParalegalRevision.make({
              entry: datedEntry({
                citedText: O.some("Also noted on January 9, 2030\nA response is due within three months"),
                mailDate: O.some(addDays(mailDate, 1)),
                title: "Due Date: fixture response",
              }),
            })
          ),
      },
      { review: DocketReviewConfig.make({ maxRounds: 2 }) }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps the email, the candidate dates and the matter on a flagged item, and none of it in the digest",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const report = yield* intake.pollOnce(onToday);
        const ledgerRecord78 = yield* ledgerRecord("m-named");
        const record = yield* Effect.fromOption(ledgerRecord78);
        const outcome = yield* Effect.fromOption(
          O.liftPredicate(record.outcome, DocketIntakeOutcome.guards.DocketNeedsReview)
        );
        const digest = yield* intake.writeDigest(TODAY);

        expect(report.needsReview).toBe(1);
        expect(outcome.reason).toBe("flagged-low-confidence");
        assertSome(outcome.subject, NAMED_SUBJECT);
        assertSome(outcome.sender, NAMED_SENDER);
        assertSome(outcome.messageLink, "https://outlook.fixture.invalid/mail/m-named");
        assertSome(outcome.conversationId, "AAQkADsynthetic-thread");
        assertSome(
          O.map(outcome.receivedDate, (date) => date.toISOString()),
          "2030-01-09"
        );
        expect(
          A.map(outcome.candidateDates, ({ date, source }) => [date.toISOString(), source]),
          "as in the low-confidence case: the first reader ends on 9 April, the second on 8 April"
        ).toStrictEqual([
          ["2030-04-09", "extractor"],
          ["2030-04-08", "reviewer"],
        ]);
        assertSome(outcome.matter, "family 0000.00001 · client 0000 · dockets 0000.00001US01, 0000.00001EP02");
        assertSome(outcome.docket, "0000.00001US01");
        assertSome(outcome.title, "Due Date: fixture response");
        for (const content of [NAMED_SUBJECT, NAMED_SENDER, "0000.00001"]) {
          assertTrue(!Str.includes(content)(digest.bodyText));
        }
      })
    );
  });

  it.layer(
    testLayer(
      {
        enter: () => Effect.succeed(ParalegalNotDocketItem.make({ rationale: "Fixture newsletter." })),
        messages: [namedMessage],
      },
      acceptsWithoutMaterialFinding
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps the email on an escalated disagreement, with no dates and no matter",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(namedMessage, TODAY);

        expect(reasonOf(outcome)).toBe("agents-disagree");
        const needsReview = yield* Effect.fromOption(
          O.liftPredicate(outcome, DocketIntakeOutcome.guards.DocketNeedsReview)
        );
        assertSome(needsReview.subject, NAMED_SUBJECT);
        expect(needsReview.candidateDates).toStrictEqual([]);
        assertNone(needsReview.matter);
        assertNone(needsReview.docket);
      })
    );
  });

  it.layer(
    testLayer({
      matter: Effect.succeed(
        MatterUnique.make({
          client: O.some("0000"),
          dockets: ["0000.00001US01", "0000.00001EP02"],
          familyKey: "0000.00001",
          matchedDockets: ["0000.00001US01"],
          verified: true,
        })
      ),
      messages: [namedMessage],
      sheet: true,
      tracked: sheetRows(tracked(RECEIVED, "due-date")),
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps the email, both readers' dates, the sheet's date, the matter and the title on an entered item now past due",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(namedMessage, TODAY);
        const needsReview = yield* Effect.fromOption(
          O.liftPredicate(outcome, DocketIntakeOutcome.guards.DocketNeedsReview)
        );

        expect(
          needsReview.reason,
          "both readers agree on 8 April; the docket sheet's earlier 9 January moves the item past due"
        ).toBe("due-date-past");
        assertSome(needsReview.subject, NAMED_SUBJECT);
        assertSome(needsReview.sender, NAMED_SENDER);
        assertSome(needsReview.messageLink, "https://outlook.fixture.invalid/mail/m-named");
        assertSome(
          O.map(needsReview.receivedDate, (date) => date.toISOString()),
          "2030-01-09"
        );
        expect(A.map(needsReview.candidateDates, ({ date, source }) => [date.toISOString(), source])).toStrictEqual([
          ["2030-04-08", "extractor"],
          ["2030-04-08", "reviewer"],
          ["2030-01-09", "tracked"],
        ]);
        assertSome(needsReview.matter, "family 0000.00001 · client 0000 · dockets 0000.00001US01, 0000.00001EP02");
        assertSome(needsReview.docket, "0000.00001US01");
        assertSome(needsReview.title, "Fixture response due");
      })
    );
  });

  it.layer(
    testLayer(
      {
        messages: [namedMessage],
        review: () => Effect.fail(DocketIntakeError.make({ cause: "timeout", stage: "review" })),
      },
      { maxAttempts: 1 }
    ),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "keeps the email on a message that could not be processed, with no dates and no matter",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const report = yield* intake.pollOnce(onToday);
        const ledgerRecord79 = yield* ledgerRecord("m-named");
        const record = yield* Effect.fromOption(ledgerRecord79);
        const outcome = yield* Effect.fromOption(
          O.liftPredicate(record.outcome, DocketIntakeOutcome.guards.DocketNeedsReview)
        );

        expect(report.needsReview).toBe(1);
        expect(outcome.reason).toBe("processing-failed");
        assertSome(outcome.subject, NAMED_SUBJECT);
        assertSome(outcome.messageLink, "https://outlook.fixture.invalid/mail/m-named");
        assertSome(
          O.map(outcome.receivedDate, (date) => date.toISOString()),
          "2030-01-09"
        );
        expect(outcome.candidateDates).toStrictEqual([]);
        assertNone(outcome.matter);
        assertNone(outcome.docket);
      })
    );
  });
  it.layer(testLayer({}, { review: DocketReviewConfig.make({ maxRounds: 1 }) }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "keeps a citation it cannot check against an unreadable attachment unknown on the urgent tentative entry",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;

        const outcome = yield* intake.processMessage(oldMessage("m-unknown"), TODAY);
        const entries = yield* entriesOf;
        const flagged = A.head(entries);

        expect(reasonOf(outcome)).toBe("deterministic-failure");
        expect(
          A.map(traceOf(outcome), (round) => [
            round.gatePassed,
            A.map(round.failedChecks, (check) => `${check.side}:${check.check}:${check.result._tag}`),
          ])
        ).toStrictEqual([[false, ["extractor:cited-span-exists:Unknown"]]]);
        expect(A.map(entries, (entry) => [entry.kind, entry.tentative])).toStrictEqual([["needs-review", true]]);
        assertTrue(
          O.exists(flagged, (entry) =>
            Str.includes("- unknown check (extractor): cited-span-exists: document-text-unavailable")(entry.bodyText)
          )
        );
        assertTrue(O.exists(flagged, (entry) => !Str.includes("- failed check")(entry.bodyText)));
      })
    );
  });

  it.layer(testLayer({ documents: false }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "runs the checks of a resumed round again instead of trusting a stored docket-check/v1 Boolean",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;
        const resumed = message("m-resumed");
        const historical = yield* S.decodeEffect(StoredDeterministicCheck)({
          check: "cited-span-exists",
          passed: false,
        });
        const storedRound = ReviewRound.make({
          agreement: compareReadings(datedEntry(), agreeingReview),
          checks: [historical],
          entry: datedEntry(),
          findings: [],
          index: 1,
          reading: agreeingReview,
          score: UnitInterval.make(1),
        });
        yield* Ref.update(
          harness.saves,
          A.append(
            DocketIntakeState.make({
              ledger: {
                [resumed.messageId]: DocketLedgerRecord.make({
                  attempts: 0,
                  outcome: IntakeFailed.make({ messageId: resumed.messageId, stage: "review" }),
                  processedOn: TODAY,
                  receivedAt: resumed.receivedAt,
                  review: DocketReviewProgress.makeOption({ rounds: [storedRound] }),
                }),
              },
            })
          )
        );

        const outcome = yield* intake.processMessage(resumed, TODAY);
        const revises = yield* Ref.get(harness.revises);

        expect(tagOf(outcome)).toBe("DocketEntered");
        expect(revises).toHaveLength(0);
        assertSome(
          O.map(reviewOf(outcome), (review) => [review.status, review.rounds]),
          ["accepted", 1]
        );
      })
    );
  });
});

describe("DocketMessage JSON Schema key annotations", () => {
  it("emits the attachments key annotation in toJsonSchemaDocument because annotateKey runs before withDecodingDefaultTypeKey", () => {
    expect(S.toJsonSchemaDocument(DocketMessage).definitions).toMatchObject({
      "@beep/law-practice-use-cases/DocketIntake/DocketIntake.schemas/DocketMessage": {
        properties: {
          attachments: { allOf: expect.arrayContaining([{ description: "Attachment references, without bytes." }]) },
        },
      },
    });
  });
});

const failing = (scope: DocketIntakeError["scope"], stage: DocketIntakeStage = "review") =>
  Effect.fail(DocketIntakeError.make({ cause: "timeout", scope, stage }));

const switchTo = Effect.fnUntraced(function* (changes: Partial<Script>) {
  const harness = yield* Harness;
  yield* Ref.update(harness.script, (script) => ({ ...script, ...changes }));
});

const YESTERDAY = addDays(TODAY, -1);
const TOMORROW = addDays(TODAY, 1);

const stillFailing = (
  failed: DocketMessage,
  attempts: number,
  {
    processedOn = YESTERDAY,
    stage = "review",
  }: { readonly processedOn?: LocalDate; readonly stage?: DocketIntakeStage } = {}
) =>
  DocketLedgerRecord.make({
    attempts,
    outcome: IntakeFailed.make({ messageId: failed.messageId, stage }),
    processedOn,
    receivedAt: failed.receivedAt,
  });

const tenReviewEntries = ({
  processedOn = TODAY,
  reason = "processing-failed",
}: {
  readonly processedOn?: LocalDate;
  readonly reason?: DocketNeedsReviewReason;
} = {}) =>
  A.makeBy(10, (index) =>
    DocketLedgerRecord.make({
      attempts: 3,
      outcome: DocketNeedsReview.make({ entry: written(`e${index}`), flags: [], messageId: `e${index}`, reason }),
      processedOn,
      receivedAt: "2030-01-09T10:00:00Z",
    })
  );

const startFrom = Effect.fnUntraced(function* (records: ReadonlyArray<DocketLedgerRecord>) {
  const harness = yield* Harness;
  const ledger = R.fromIterableWith(records, (record) => [record.outcome.messageId, record]);
  yield* Ref.update(harness.saves, A.append(DocketIntakeState.make({ ledger })));
});

const rowOf = Effect.fnUntraced(function* (messageId: string) {
  const record = yield* ledgerRecord(messageId);
  return O.map(record, (row) => `${row.outcome._tag} after ${row.attempts}`);
});

const cursorNow = Effect.gen(function* () {
  const harness = yield* Harness;
  const saves = yield* Ref.get(harness.saves);
  return O.flatMap(A.last(saves), (state) => state.cursor);
});

type BudgetCase = {
  readonly attempt: number;
  readonly scope: DocketIntakeError["scope"];
  readonly settles: boolean;
  readonly stage?: DocketIntakeStage;
};

const budgets: ReadonlyArray<BudgetCase> = [
  { attempt: 2, scope: "message", settles: false },
  { attempt: 3, scope: "message", settles: true },
  { attempt: 3, scope: "service", settles: false },
  { attempt: 71, scope: "service", settles: false },
  { attempt: 72, scope: "service", settles: true },
  { attempt: 500, scope: "message", settles: false, stage: "calendar" },
  { attempt: 500, scope: "service", settles: false, stage: "calendar" },
];

describe("the retry budget of a docket message", () => {
  it("takes a port error to be about the message unless the adapter says otherwise", () => {
    expect(DocketIntakeError.make({ cause: "timeout", stage: "review" }).scope).toBe("message");
  });

  for (const { attempt, scope, settles, stage = "review" } of budgets) {
    it.layer(testLayer({ review: () => failing(scope, stage) }), { timeout: "5 seconds" })((it) => {
      it.effect(
        `${settles ? "asks for a review" : "keeps trying"} at attempt ${attempt} when stage ${stage} fails with a ${scope} fault`,
        Effect.fnUntraced(function* () {
          const intake = yield* DocketIntake;
          yield* startFrom([stillFailing(message("m1"), attempt - 1, { stage })]);

          const report = yield* intake.pollOnce(onToday);
          const row = yield* rowOf("m1");
          const entries = yield* entriesOf;

          expect([report.processed, report.needsReview, report.failed]).toStrictEqual(settles ? [1, 1, 0] : [1, 0, 1]);
          assertSome(row, `${settles ? "DocketNeedsReview" : "IntakeFailed"} after ${attempt}`);
          expect(A.map(entries, (entry) => entry.kind)).toStrictEqual(settles ? ["needs-review"] : []);
        })
      );
    });
  }

  it.layer(testLayer({ review: () => failing("service") }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "asks for a review at the first fault about the message once service faults have used up the smaller budget",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const cycles = A.range(1, 4);

        const during = yield* Effect.forEach(cycles, () => intake.pollOnce(onToday), { concurrency: 1 });
        const entriesDuring = yield* entriesOf;
        yield* switchTo({ review: () => failing("message") });
        const after = yield* intake.pollOnce(onToday);
        const row = yield* rowOf("m1");

        expect(A.map(during, (report) => report.failed)).toStrictEqual([1, 1, 1, 1]);
        expect(entriesDuring).toStrictEqual([]);
        expect([after.needsReview, after.failed]).toStrictEqual([1, 0]);
        assertSome(row, "DocketNeedsReview after 5");
      })
    );
  });

  it.layer(testLayer({ calendarDown: true, review: () => failing("service") }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "keeps a message failing at its own stage when the entry of the last attempt cannot be written, and writes it later",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* startFrom([stillFailing(message("m1"), 71)]);

        const down = yield* intake.pollOnce(onToday);
        const during = yield* ledgerRecord("m1");
        yield* switchTo({ calendarDown: false });
        const up = yield* intake.pollOnce(onToday);
        const row = yield* rowOf("m1");

        expect([down.needsReview, down.failed]).toStrictEqual([0, 1]);
        assertSome(
          O.map(during, (record) => (record.outcome._tag === "IntakeFailed" ? record.outcome.stage : "unexpected")),
          "review"
        );
        expect([up.needsReview, up.failed]).toStrictEqual([1, 0]);
        assertSome(row, "DocketNeedsReview after 73");
      })
    );
  });
});

const elevenFailing = A.makeBy(11, (index) => message(`f${index + 1}`, index + 1));
const olderFailing = A.makeBy(21, (index) => message(`f${index + 1}`, index + 1));
const reviewFailsForF: Script["review"] = (messageId) =>
  Str.startsWith("f")(messageId) ? failing("message") : Effect.succeed(agreeingReview);

describe("the daily limit of processing-failed entries", () => {
  it.layer(testLayer({ messages: olderFailing, review: reviewFailsForF }), { timeout: "5 seconds" })((it) => {
    it.effect(
      "counts an entry written after midnight on the new practice day when one cycle runs past it",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;
        yield* startFrom(A.map(olderFailing, (failed) => stillFailing(failed, 3)));
        const midnightInTheFifthReview = Effect.map(Ref.get(harness.reviews), (reviews) =>
          reviews < 5 ? TODAY : TOMORROW
        );

        const overnight = yield* intake.pollOnce(midnightInTheFifthReview);
        const records = yield* Effect.forEach(olderFailing, (failed) => ledgerRecord(failed.messageId), {
          concurrency: 1,
        });
        const nextDay = yield* intake.pollOnce(onTomorrow);
        const outcomesOn = (day: LocalDate) =>
          A.map(
            A.filter(A.getSomes(records), (record) => sameDate(record.processedOn, day)),
            (record) => record.outcome._tag
          );

        expect([overnight.processed, overnight.needsReview, overnight.failed]).toStrictEqual([21, 14, 7]);
        expect(outcomesOn(TODAY)).toStrictEqual(A.replicate("DocketNeedsReview", 4));
        expect(outcomesOn(TOMORROW)).toStrictEqual([
          ...A.replicate("DocketNeedsReview", 10),
          ...A.replicate("IntakeFailed", 7),
        ]);
        expect([nextDay.processed, nextDay.needsReview, nextDay.failed]).toStrictEqual([0, 0, 7]);
      })
    );
  });

  it.layer(testLayer({ messages: [...elevenFailing, message("m12", 12)], review: reviewFailsForF }), {
    timeout: "5 seconds",
  })((it) => {
    it.effect(
      "writes ten entries, takes other mail in between, and writes the eleventh on the next practice day",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        const harness = yield* Harness;
        yield* startFrom(A.map(elevenFailing, (failed) => stillFailing(failed, 2)));

        const first = yield* intake.pollOnce(onToday);
        const eleventhAfterFirst = yield* rowOf("f11");
        const cursorAfterFirst = yield* cursorNow;
        const reviewsAfterFirst = yield* Ref.get(harness.reviews);
        yield* switchTo({ messages: [...elevenFailing, message("m12", 12), message("m13", 13)] });
        const second = yield* intake.pollOnce(onToday);
        const eleventhAfterSecond = yield* rowOf("f11");
        const cursorAfterSecond = yield* cursorNow;
        const reviewsAfterSecond = yield* Ref.get(harness.reviews);
        const digest = yield* intake.writeDigest(TODAY);
        const nextDay = yield* intake.pollOnce(onTomorrow);
        const eleventhNextDay = yield* rowOf("f11");
        const cursorNextDay = yield* cursorNow;
        const entries = yield* entriesOf;

        expect([first.processed, first.entered, first.needsReview, first.failed]).toStrictEqual([12, 1, 10, 1]);
        assertSome(eleventhAfterFirst, "IntakeFailed after 3");
        assertSome(cursorAfterFirst, "2030-01-09T10:10:00Z");
        expect(
          [second.seen, second.processed, second.entered, second.needsReview, second.failed],
          "the waiting message is not attempted, yet it still counts as failing"
        ).toStrictEqual([13, 1, 1, 0, 1]);
        expect(reviewsAfterSecond - reviewsAfterFirst).toBe(1);
        assertSome(eleventhAfterSecond, "IntakeFailed after 3");
        assertSome(cursorAfterSecond, "2030-01-09T10:10:00Z");
        expect([digest.entered, digest.needsReview, digest.failed]).toStrictEqual([2, 10, 1]);
        assertTrue(Str.includes("- still failing at stage review; will be retried")(digest.bodyText));
        expect([nextDay.processed, nextDay.needsReview, nextDay.failed]).toStrictEqual([1, 1, 0]);
        assertSome(eleventhNextDay, "DocketNeedsReview after 4");
        assertSome(cursorNextDay, "2030-01-09T10:13:00Z");
        expect(kinds(entries, "needs-review")).toHaveLength(11);
      })
    );
  });

  it.layer(testLayer({ messages: [...olderFailing, message("m22", 22)], review: reviewFailsForF }), {
    timeout: "5 seconds",
  })((it) => {
    it.effect(
      "tries every waiting message once on a new practice day, so older failing mail never hides one that would succeed",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* startFrom(A.map([...olderFailing, message("m22", 22)], (waiting) => stillFailing(waiting, 3)));

        const first = yield* intake.pollOnce(onToday);
        const second = yield* intake.pollOnce(onToday);
        const tenth = yield* rowOf("f10");
        const lastOlder = yield* rowOf("f21");
        const newer = yield* rowOf("m22");
        const entries = yield* entriesOf;
        const digest = yield* intake.writeDigest(YESTERDAY);

        expect([first.processed, first.entered, first.needsReview, first.failed]).toStrictEqual([22, 1, 10, 11]);
        expect([second.processed, second.failed], "none is tried twice on a full day").toStrictEqual([0, 11]);
        assertSome(tenth, "DocketNeedsReview after 4");
        assertSome(lastOlder, "IntakeFailed after 4");
        assertSome(newer, "DocketEntered after 4");
        expect(kinds(entries, "needs-review")).toHaveLength(10);
        expect(
          [digest.entered, digest.needsReview, digest.failed],
          "the digest of the day before still lists the waiting messages, although they were tried again since"
        ).toStrictEqual([0, 0, 11]);
      })
    );
  });

  it.layer(
    testLayer({
      messages: [message("f1", 1), message("f2", 2), message("m3", 3), message("m4", 4)],
      review: reviewFailsForF,
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "leaves alone on a full day only the messages that would get such an entry",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* startFrom([
          ...tenReviewEntries(),
          stillFailing(message("f1", 1), 3, { processedOn: TODAY }),
          stillFailing(message("f2", 2), 1),
          stillFailing(message("m3", 3), 3, { stage: "calendar" }),
        ]);

        const first = yield* intake.pollOnce(onToday);
        const second = yield* intake.pollOnce(onToday);
        const third = yield* intake.pollOnce(onToday);
        const waiting = yield* rowOf("f1");
        const reachedItsBudget = yield* rowOf("f2");
        const calendarWasDown = yield* rowOf("m3");
        const cursor = yield* cursorNow;

        expect([first.processed, first.entered, first.failed]).toStrictEqual([3, 2, 2]);
        expect([second.processed, second.needsReview, second.failed]).toStrictEqual([1, 0, 2]);
        expect([third.processed, third.failed]).toStrictEqual([0, 2]);
        assertSome(waiting, "IntakeFailed after 3");
        assertSome(reachedItsBudget, "IntakeFailed after 3");
        assertSome(calendarWasDown, "DocketEntered after 4");
        assertNone(cursor);
      })
    );
  });

  const daysWithRoom: ReadonlyArray<readonly [title: string, records: ReadonlyArray<DocketLedgerRecord>]> = [
    ["nine entries were written today", A.take(tenReviewEntries(), 9)],
    ["ten entries were written yesterday", tenReviewEntries({ processedOn: YESTERDAY })],
    ["ten entries of today have another reason", tenReviewEntries({ reason: "no-usable-date" })],
  ];
  for (const [title, entriesBefore] of daysWithRoom) {
    it.layer(testLayer({ review: () => failing("message") }), { timeout: "5 seconds" })((it) => {
      it.effect(
        `still writes an entry when ${title}`,
        Effect.fnUntraced(function* () {
          const intake = yield* DocketIntake;
          yield* startFrom([...entriesBefore, stillFailing(message("m1"), 3)]);

          const report = yield* intake.pollOnce(onToday);

          expect([report.processed, report.needsReview, report.failed]).toStrictEqual([1, 1, 0]);
        })
      );
    });
  }

  it.layer(
    testLayer({
      messages: [message("f1", 1), message("f2", 2), message("f3", 3), message("m4", 4)],
      review: reviewFailsForF,
    }),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(
      "does not let a waiting message use up maxMessages, and counts the failing ones behind the limit",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* startFrom([
          ...tenReviewEntries(),
          stillFailing(message("f1", 1), 3, { processedOn: TODAY }),
          stillFailing(message("f2", 2), 1),
          stillFailing(message("f3", 3), 1),
        ]);

        const report = yield* intake.pollOnce(onToday, DocketPollOptions.make({ maxMessages: O.some(1) }));
        const attempted = yield* rowOf("f2");
        const behindTheLimit = yield* rowOf("f3");
        const notReached = yield* rowOf("m4");

        expect([report.seen, report.processed, report.failed]).toStrictEqual([4, 1, 3]);
        assertSome(attempted, "IntakeFailed after 2");
        assertSome(behindTheLimit, "IntakeFailed after 1");
        assertNone(notReached);
      })
    );
  });

  it.layer(testLayer(), { timeout: "5 seconds" })((it) => {
    it.effect(
      "lists every message that has used up its attempts in the digest, and no other row of another day",
      Effect.fnUntraced(function* () {
        const intake = yield* DocketIntake;
        yield* startFrom([
          ...tenReviewEntries(),
          stillFailing(message("waiting"), 3),
          stillFailing(message("within-budget"), 2),
          stillFailing(message("calendar-down"), 3, { stage: "calendar" }),
          stillFailing(message("later-day"), 3, { processedOn: TOMORROW }),
        ]);

        const digest = yield* intake.writeDigest(TODAY);

        expect([digest.entered, digest.needsReview, digest.failed]).toStrictEqual([0, 10, 2]);
        assertTrue(Str.includes("Still failing: 2.")(digest.bodyText));
        assertTrue(Str.includes("- still failing at stage review; will be retried")(digest.bodyText));
      })
    );
  });
});
