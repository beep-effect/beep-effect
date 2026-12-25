/**
 * Poll cycle proofs: the real pipeline over in-memory ports and an in-memory
 * file system. The test clock stands at the Unix epoch, so in the fixture time
 * zone today is 1969-12-31 and yesterday is 1969-12-30.
 */
import {
  DocketIntake,
  DocketIntakeError,
  DocketIntakeState,
  DocketIntakeStore,
  DocketModelAccessError,
} from "@beep/law-practice-use-cases/DocketIntake";
import { ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore";
import { addDays, LocalDate } from "@beep/schema/LocalDate";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Str from "effect/String";
import { DocketCycleDefect, docketLoopLabel, pollCycle, pollOnSchedule, seedCursor } from "@/docket/Cycle";
import { makeDocketLoopMonitorLayer } from "@/docket/Status";
import { fixtureConfig, STATE_DIRECTORY } from "./support/Config.ts";
import { FilesLayer, PipelineHarness, PipelineLayer } from "./support/Pipeline.ts";
import { readStatus } from "./support/StatusFile.ts";

const CycleLayer = makeDocketLoopMonitorLayer(O.some(STATE_DIRECTORY)).pipe(
  Layer.provideMerge(FilesLayer),
  Layer.provideMerge(PipelineLayer)
);
const START_AT = "2030-01-01T06:00:00.000Z";
const DIGESTS = `${STATE_DIRECTORY}/digests`;
const TODAY = LocalDate.make({ year: 1969, month: 12, day: 31 });
const DAY_ONE = addDays(TODAY, -3);
const onDayOne = Effect.succeed(DAY_ONE);

const setDigestedThrough = Effect.fnUntraced(function* (day: LocalDate) {
  const harness = yield* PipelineHarness;
  yield* Ref.update(harness.state, (state) =>
    DocketIntakeState.make({ cursor: state.cursor, digestedThrough: O.some(day), ledger: state.ledger })
  );
});

const iso = O.map((day: { readonly toISOString: () => string }) => day.toISOString());

describe("@beep/practice-service docket poll cycle", () => {
  it("labels each kind of failure, and names the model and the store once", () => {
    const failures = [
      DocketIntakeError.make({ cause: "transport", stage: "mailbox" }),
      DocketModelAccessError.make({ cause: "model:AuthenticationError", problem: "rejected" }),
      DocketModelAccessError.make({ cause: "no answer", problem: "unavailable" }),
      ReviewItemStoreError.make({ cause: O.none(), operation: "read", reason: "fixture reason" }),
      DocketCycleDefect.make({ cause: "fixture defect" }),
      "any other failure",
    ];

    expect(A.map(failures, docketLoopLabel)).toStrictEqual([
      "mailbox: transport",
      "model: AuthenticationError",
      "model: no answer",
      "store: fixture reason",
      "defect",
      "settings",
    ]);
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "seeds the cursor on a first run and leaves a saved cursor alone",
      Effect.fnUntraced(function* () {
        const store = yield* DocketIntakeStore;

        yield* seedCursor("2030-01-01T06:00:00.000Z");
        const seeded = yield* store.load;
        yield* seedCursor("2031-06-01T00:00:00.000Z");
        const again = yield* store.load;

        assertSome(seeded.cursor, "2030-01-01T06:00:00.000Z");
        assertSome(again.cursor, "2030-01-01T06:00:00.000Z");
      })
    );
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "keeps the digest day and the ledger when it seeds a cursor into existing state",
      Effect.fnUntraced(function* () {
        const store = yield* DocketIntakeStore;
        const harness = yield* PipelineHarness;
        yield* pollCycle(fixtureConfig);
        yield* setDigestedThrough(DAY_ONE);
        yield* Ref.update(harness.state, (state) =>
          DocketIntakeState.make({ digestedThrough: state.digestedThrough, ledger: state.ledger })
        );

        yield* seedCursor("2030-01-01T06:00:00.000Z");
        const seeded = yield* store.load;

        assertSome(seeded.cursor, "2030-01-01T06:00:00.000Z");
        assertSome(iso(seeded.digestedThrough), "1969-12-28");
        expect(R.keys(seeded.ledger)).toStrictEqual(["m1"]);
      })
    );
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "polls end to end and enters the message; nothing is owed a digest while today is the only day",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const store = yield* DocketIntakeStore;
        const harness = yield* PipelineHarness;

        const first = yield* pollCycle(fixtureConfig);
        const afterFirst = yield* store.load;
        const entries = (yield* Ref.get(harness.entries)).pipe(HashMap.values, A.fromIterable);
        const second = yield* pollCycle(fixtureConfig);

        expect([first.seen, first.processed, first.entered, first.failed]).toStrictEqual([1, 1, 1, 0]);
        expect(
          A.map(
            A.filter(entries, (entry) => entry.kind === "due"),
            (entry) => entry.date.toISOString()
          )
        ).toStrictEqual(["2030-04-08"]);
        expect(A.filter(entries, (entry) => entry.kind === "reminder")).toHaveLength(4);
        assertSome(afterFirst.cursor, "2030-01-09T10:00:00.000Z");
        assertNone(afterFirst.digestedThrough);
        const exists1 = yield* fs.exists(DIGESTS);
        expect(exists1).toBe(false);
        expect([second.seen, second.processed]).toStrictEqual([1, 0]);
        const got = yield* Ref.get(harness.listings);
        expect(got).toBe(2);
      })
    );
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "digests every day of a three-day gap in order, and the first day's digest lists its entry",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const intake = yield* DocketIntake;
        const store = yield* DocketIntakeStore;
        const harness = yield* PipelineHarness;

        yield* intake.pollOnce(onDayOne);
        yield* setDigestedThrough(addDays(DAY_ONE, -1));

        yield* pollCycle(fixtureConfig);
        const state = yield* store.load;
        const readDirectory2 = yield* fs.readDirectory(DIGESTS);
        const files = A.sort(readDirectory2, Str.Order);
        const dayOne = yield* fs.readFileString(`${DIGESTS}/1969-12-28.md`);
        const dayTwo = yield* fs.readFileString(`${DIGESTS}/1969-12-29.md`);
        const digestEntries = (yield* Ref.get(harness.entries)).pipe(
          HashMap.values,
          A.fromIterable,
          A.filter((entry) => entry.kind === "digest")
        );

        expect(files).toStrictEqual(["1969-12-28.md", "1969-12-29.md", "1969-12-30.md"]);
        assertSome(iso(state.digestedThrough), "1969-12-30");
        expect(dayOne).toContain("Docket intake digest for 1969-12-28.");
        expect(dayOne).toContain("Tentative entries created: 1.");
        expect(dayOne).toContain("2030-04-08 tentative entry");
        expect(dayTwo).toContain("Tentative entries created: 0.");

        expect(
          A.map(digestEntries, (entry) => entry.date.toISOString()),
          "Only days containing something to report get their own calendar digest entry."
        ).toStrictEqual(["1969-12-28"]);
      })
    );
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "writes at most 62 digests in one cycle and picks up the rest on the next",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const store = yield* DocketIntakeStore;
        yield* setDigestedThrough(addDays(TODAY, -71));

        yield* pollCycle(fixtureConfig);
        const afterFirst = yield* store.load;
        const written = yield* fs.readDirectory(DIGESTS);
        yield* pollCycle(fixtureConfig);
        const afterSecond = yield* store.load;

        expect(written).toHaveLength(62);
        assertSome(iso(afterFirst.digestedThrough), addDays(TODAY, -9).toISOString());
        assertSome(iso(afterSecond.digestedThrough), "1969-12-30");
        const readDirectory3 = yield* fs.readDirectory(DIGESTS);
        expect(readDirectory3).toHaveLength(70);
      })
    );
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "goes on after a failed cycle, and a good cycle resets the count of failures in a row",
      Effect.fnUntraced(function* () {
        const store = yield* DocketIntakeStore;
        const harness = yield* PipelineHarness;

        yield* Ref.set(harness.listingFailures, [true, false, true, false]);

        yield* pollOnSchedule({ config: fixtureConfig, schedule: Schedule.recurs(3), startAt: START_AT });
        const state = yield* store.load;
        const status = yield* readStatus;

        const got4 = yield* Ref.get(harness.listings);
        expect(got4).toBe(4);
        expect(status).toStrictEqual({
          consecutiveFailures: 0,
          label: "none",
          lastSuccessAt: "1970-01-01T00:00:00.000Z",
          state: "running",
        });
        expect(R.keys(state.ledger)).toStrictEqual(["m1"]);
        assertSome(state.cursor, "2030-01-09T10:00:00.000Z");
      })
    );
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "never ends by itself, however many cycles in a row fail",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        yield* Ref.set(harness.listingFailures, A.replicate(true, 20));

        yield* pollOnSchedule({ config: fixtureConfig, schedule: Schedule.recurs(19), startAt: START_AT });
        const status = yield* readStatus;
        const listings = yield* Ref.get(harness.listings);

        expect(listings).toBe(20);
        expect(status).toStrictEqual({
          consecutiveFailures: 20,
          label: "mailbox: transport",
          lastSuccessAt: "never",
          state: "running",
        });
      })
    );
  });

  it.layer(CycleLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "checks the model before the first cycle and after a bad one, not after a good one",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const pollTimes = (count: number) =>
          pollOnSchedule({ config: fixtureConfig, schedule: Schedule.recurs(count - 1), startAt: START_AT });

        yield* pollTimes(3);
        const withGoodFirstCycles = yield* Ref.get(harness.modelChecks);
        yield* Ref.set(harness.modelChecks, 0);
        yield* Ref.set(harness.listingFailures, [true, false, false]);
        yield* pollTimes(3);
        const withABadFirstCycle = yield* Ref.get(harness.modelChecks);

        expect([withGoodFirstCycles, withABadFirstCycle]).toStrictEqual([1, 2]);
      })
    );
  });
});
