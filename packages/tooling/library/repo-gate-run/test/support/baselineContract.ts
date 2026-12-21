import { GateReport, Unit } from "@beep/gate-report/GateReport";
import { BaselineCoordinates, HistoryRunsQuery, HistoryScope } from "@beep/repo-gate-run/GateHistoryRecord";
import { GateHistoryStore } from "@beep/repo-gate-run/GateHistoryStore";
import { assert, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as R from "effect/Record";
import { keyOf, reportOf, testItem } from "./historyContract.ts";
import type * as Layer from "effect/Layer";

export const baselineContract = (layerFor: () => Layer.Layer<GateHistoryStore>) => {
  const coordinates = BaselineCoordinates.make({ mergeBase: "base", head: "hosted-head", distance: 3 });
  const scope = HistoryScope.make({ branch: "feature/a", mergeBase: O.some("base") });
  const red = testItem({ name: "adds", outcome: "failed" });
  const label = (answer: { readonly labels: Readonly<Record<string, string>> }) => R.get(answer.labels, keyOf("adds"));
  const current = reportOf({ runId: "lane", at: 2000, items: [red] });

  it.layer(layerFor())("AC-H7 boundaries and replay", (it) => {
    it.effect("selects hosted main at the merge base and excludes other series", () =>
      Effect.gen(function* () {
        const store = yield* GateHistoryStore;
        yield* store.ingest(
          reportOf({ runId: "local-main", at: 1000, items: [red], branch: "main" }),
          HistoryScope.make({ branch: "main" })
        );
        const before = yield* store.answer(current, scope);
        assertNone(label(before));
        yield* store.importBaseline(
          reportOf({ runId: "hosted", at: 1000, items: [red], branch: "cached-feature" }),
          coordinates
        );
        const own = yield* store.answer(GateReport.make({ ...current, runId: "hosted" }), scope);
        assertNone(label(own));
        const answer = yield* store.answer(current, scope);
        assertSome(label(answer), "red-on-main");
        assertNone(answer.baseline);
        assertSome(answer.baselineDistance, 3);
        assertNone(answer.delta);
        for (const other of [
          GateReport.make({ ...current, runId: "wrong-gate", gate: "check" }),
          GateReport.make({ ...current, runId: "wrong-subject", subject: "other" }),
        ]) {
          const found = yield* store.answer(other, scope);
          assertNone(label(found));
        }
        const wrongBase = yield* store.answer(
          GateReport.make({ ...current, runId: "wrong-base" }),
          HistoryScope.make({ branch: "feature/b", mergeBase: O.some("other-base") })
        );
        assertNone(label(wrongBase));
        const otherKey = yield* store.answer(
          GateReport.make({ ...current, runId: "wrong-key", items: [testItem({ name: "other", outcome: "failed" })] }),
          scope
        );
        assertNone(R.get(otherKey.labels, keyOf("other")));
        assertSome(otherKey.baseline, "no observation for one or more failed items at base");
        assertNone(otherKey.baselineDistance);
        yield* store.ingest(current, scope);
        yield* store.importBaseline(
          reportOf({ runId: "green-hosted", at: 3000, items: [testItem({ name: "adds", outcome: "passed" })] }),
          BaselineCoordinates.make({ ...coordinates, distance: 0 })
        );
        const replay = yield* store.answer(current, scope);
        assert.deepStrictEqual(replay, answer);
        const later = yield* store.answer(GateReport.make({ ...current, runId: "later" }), scope);
        assertSome(label(later), "introduced-on-lane");
        assertNone(later.baseline);
        assertNone(later.baselineDistance);
        const runs = yield* store.runs(
          HistoryRunsQuery.make({ gate: "test", subject: "@beep/glob", branch: O.some("main") })
        );
        assert.isTrue(
          A.some(
            runs,
            (run) => run.runId === "hosted" && run.origin === "hosted" && O.contains(run.head, "hosted-head")
          )
        );
      })
    );
  });

  it.layer(layerFor())("AC-H7 duplicate hosted report coordinates", (it) => {
    it.effect("keeps the closest snapshot independently of import order", () =>
      Effect.gen(function* () {
        const store = yield* GateHistoryStore;
        const cached = reportOf({ runId: "cached", at: 1000, items: [red] });
        const exact = BaselineCoordinates.make({ mergeBase: "base", head: "base", distance: 0 });
        yield* store.importBaseline(cached, coordinates);
        yield* store.importBaseline(cached, exact);
        yield* store.importBaseline(cached, coordinates);
        const answer = yield* store.answer(current, scope);
        assertSome(label(answer), "red-on-main");
        assertNone(answer.baselineDistance);
        assertNone(answer.baseline);
      })
    );
  });

  it.layer(layerFor())("AC-H7 hosted retries", (it) => {
    it.effect("applies the one flaky rule and imports idempotently", () =>
      Effect.gen(function* () {
        const store = yield* GateHistoryStore;
        yield* store.importBaseline(reportOf({ runId: "red", at: 1000, input: "same", items: [red] }), coordinates);
        const green = reportOf({
          runId: "retry",
          at: 1500,
          input: "same",
          items: [testItem({ name: "adds", outcome: "passed" })],
        });
        yield* store.importBaseline(green, coordinates);
        const answer = yield* store.answer(current, scope);
        assertSome(label(answer), "flaky");
        const repeated = yield* store.importBaseline(green, coordinates);
        assert.isFalse(repeated.inserted);
      })
    );
  });

  it.layer(layerFor())("AC-H7 diagnostic scopes", (it) => {
    it.effect("proves absence only within checked units and keeps other inputs separate", () =>
      Effect.gen(function* () {
        const store = yield* GateHistoryStore;
        const diagnostic = GateReport.make({ ...current, gate: "check", itemKind: "diagnostic" });
        const green = GateReport.make({ ...diagnostic, runId: "green", inputFingerprint: "green-input", items: [] });
        yield* store.importBaseline(green, coordinates);
        const answer = yield* store.answer(diagnostic, scope);
        assertSome(label(answer), "introduced-on-lane");
        const outside = GateReport.make({
          ...green,
          runId: "outside",
          inputFingerprint: "outside-input",
          startedAt: DateTime.makeUnsafe(3000),
          units: [Unit.make({ id: "other.ts", kind: "file" })],
        });
        yield* store.importBaseline(outside, coordinates);
        const noEvidence = yield* store.answer(GateReport.make({ ...diagnostic, runId: "outside-answer" }), scope);
        assertNone(label(noEvidence));
        assertSome(noEvidence.baseline, "no observation for one or more failed items at base");
        assertNone(noEvidence.baselineDistance);
      })
    );
  });
};
