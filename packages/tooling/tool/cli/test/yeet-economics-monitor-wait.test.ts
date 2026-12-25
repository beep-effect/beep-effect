// PERIL-11 slice 2 admission gate: monitor waiting is reported apart from local
// work. Every attempt below is classified by hand, with the class the v3 fold
// recorded and the reason the v4 class differs, then folded by the live fold.
// The lane ids, labels and failure kinds are the shapes live verdicts carry: a
// `yeet monitor` run (`monitor:01-pr-context`, `monitor:02-pr-checks-watch`), a
// publish that ran the readiness loop attached (`monitor:00-until-ready-submit`
// labelled `monitor:until-ready:attached`) or only submitted the detached job
// (labelled `monitor:until-ready:submit`), and a publish that watched inline.
import {
  buildYeetEconomicsReport,
  EconomicsAttempt,
  EconomicsJournal,
  EconomicsLane,
  economicsAttemptClass,
} from "@beep/repo-cli/test/Yeet";
import { describe, expect, it } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as O from "effect/Option";
import type { EconomicsAttemptClass } from "@beep/repo-cli/test/Yeet";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const CONTEXT = "monitor:01-pr-context";
const WATCH = "monitor:02-pr-checks-watch";
const READY = "monitor:00-until-ready-submit";

const lane = (
  id: string,
  label: string,
  status: EconomicsLane["status"],
  durationMs: O.Option<number>
): EconomicsLane => EconomicsLane.make({ id, label, status, durationMs });

const context = (status: EconomicsLane["status"] = "passed", ms = 400) =>
  lane(CONTEXT, "monitor:pr-context", status, O.some(ms));
const watch = (status: EconomicsLane["status"], ms: O.Option<number>) =>
  lane(WATCH, "monitor:pr-checks:watch", status, ms);
const attached = (status: EconomicsLane["status"], ms: number) =>
  lane(READY, "monitor:until-ready:attached", status, O.some(ms));
const cheapGates = (ms: number) => lane("full:00-cheap-gates", "full:00-cheap-gates", "passed", O.some(ms));
const push = lane("publish:01-git-push", "publish:pr-push", "passed", O.some(10 * SECOND));

interface Adjudicated {
  readonly attempt: EconomicsAttempt;
  readonly attemptClass: EconomicsAttemptClass;
  readonly recorded: EconomicsAttemptClass;
  readonly why: string;
}

const attempt = (
  attemptId: string,
  elapsedMs: number,
  overrides: Partial<Parameters<typeof EconomicsAttempt.make>[0]>
): EconomicsAttempt =>
  EconomicsAttempt.make({
    attemptId,
    mode: O.some("publish"),
    outcome: O.some("failure"),
    failureKind: O.some("step-exit"),
    elapsedMs: O.some(elapsedMs),
    terminationReason: O.none(),
    lanes: [],
    ...overrides,
  });

const terminatedAttempt = (
  attemptId: string,
  mode: string,
  reason: EconomicsAttempt["terminationReason"],
  elapsedMs: number
): EconomicsAttempt =>
  attempt(attemptId, elapsedMs, {
    mode: O.some(mode),
    outcome: O.none(),
    failureKind: O.none(),
    terminationReason: reason,
  });

const adjudicate = (
  entry: EconomicsAttempt,
  recorded: EconomicsAttemptClass,
  attemptClass: EconomicsAttemptClass,
  why: string
): Adjudicated => ({ attempt: entry, recorded, attemptClass, why });

const MONITOR_RUNS: ReadonlyArray<Adjudicated> = [
  adjudicate(
    attempt("monitor-green", 1_202 * SECOND, {
      mode: O.some("monitor"),
      outcome: O.some("success"),
      failureKind: O.none(),
      lanes: [context(), watch("passed", O.some(1_200 * SECOND))],
    }),
    "green",
    "monitor",
    "a monitor run's green is hosted CI's, not local work"
  ),
  adjudicate(
    attempt("monitor-red-check", 902 * SECOND, {
      mode: O.some("monitor"),
      lanes: [context(), watch("failed", O.some(900 * SECOND))],
    }),
    "red",
    "monitor",
    "the checks watch saw a red check: the wait's, not a local red"
  ),
  adjudicate(
    attempt("monitor-poll-failed", 601 * SECOND, {
      mode: O.some("monitor"),
      failureKind: O.some("handler-error"),
      lanes: [context(), watch("passed", O.some(600 * SECOND))],
    }),
    "red",
    "red",
    "a handler error: the monitor's own GitHub poll failed, located since MEAS-03 slice 2"
  ),
  adjudicate(
    terminatedAttempt("monitor-unrecorded", "monitor", O.some("unrecorded-failure"), 30 * SECOND),
    "red",
    "red",
    "the monitor run died without a verdict: the monitor itself failed"
  ),
  adjudicate(
    terminatedAttempt("monitor-interrupted", "monitor", O.some("interrupted"), 1_800 * SECOND),
    "terminated",
    "monitor",
    "a wait cut off before its verdict is not a local termination"
  ),
  adjudicate(
    attempt("monitor-context-failed", 2 * SECOND, {
      mode: O.some("monitor"),
      lanes: [context("failed", 300), watch("not-run", O.none())],
    }),
    "red",
    "red",
    "the pull-request lookup failed before any wait: the monitor itself failed"
  ),
];

const PUBLISH_ATTACHED: ReadonlyArray<Adjudicated> = [
  adjudicate(
    attempt("publish-attached-red", 2_590 * SECOND, {
      lanes: [cheapGates(180 * SECOND), push, attached("failed", 2_400 * SECOND)],
    }),
    "red",
    "monitor",
    "the publish's local work passed; the attached readiness loop reported the red"
  ),
  adjudicate(
    attempt("publish-attached-green", 2_050 * SECOND, {
      outcome: O.some("success"),
      failureKind: O.none(),
      lanes: [cheapGates(240 * SECOND), push, attached("passed", 1_800 * SECOND)],
    }),
    "green",
    "green",
    "a green publish stays green; only its wait leaves its local work"
  ),
];

const PUBLISH_OPEN: ReadonlyArray<Adjudicated> = [
  adjudicate(
    attempt("publish-submit-failed", 301 * SECOND, {
      lanes: [cheapGates(300 * SECOND), lane(READY, "monitor:until-ready:submit", "failed", O.some(SECOND))],
    }),
    "red",
    "red",
    "the detached submit only launches the job: a failed submit is local work"
  ),
  adjudicate(
    attempt("publish-inline-watch-red", 1_620_400, {
      lanes: [cheapGates(120 * SECOND), context(), watch("failed", O.some(1_500 * SECOND))],
    }),
    "red",
    "monitor",
    "the publish watched inline and the watch saw the red"
  ),
  adjudicate(
    attempt("publish-provenance-failed", 422 * SECOND, {
      lanes: [
        cheapGates(120 * SECOND),
        lane("publish:03-pr-provenance-stamp", "publish:pr-provenance-stamp", "failed", O.some(2 * SECOND)),
        attached("failed", 300 * SECOND),
      ],
    }),
    "red",
    "red",
    "a lane that is not a wait failed too: a local red"
  ),
];

// Verify controls with no monitor lane: red, interrupted, then green.
const VERIFY: ReadonlyArray<Adjudicated> = [
  adjudicate(
    attempt("verify-red", 600 * SECOND, {
      mode: O.some("verify"),
      lanes: [
        lane("full:01-pre-push", "full:01-pre-push", "failed", O.some(600 * SECOND)),
        lane("quality:coverage", "quality:coverage", "failed", O.some(90 * SECOND)),
      ],
    }),
    "red",
    "red",
    "a failed inner lane, unchanged"
  ),
  adjudicate(
    terminatedAttempt("verify-interrupted", "verify", O.some("interrupted"), 120 * SECOND),
    "terminated",
    "terminated",
    "a local termination, unchanged"
  ),
  adjudicate(
    attempt("verify-green", 500 * SECOND, {
      mode: O.some("verify"),
      outcome: O.some("success"),
      failureKind: O.none(),
      lanes: [lane("full:01-pre-push", "full:01-pre-push", "passed", O.some(500 * SECOND))],
    }),
    "green",
    "green",
    "a green, unchanged"
  ),
];

// A step exit with no recorded lane (an older verdict) cannot be the wait's.
const REPAIR: ReadonlyArray<Adjudicated> = [
  adjudicate(
    attempt("repair-unlaned-step-exit", MINUTE, {
      mode: O.some("repair"),
    }),
    "red",
    "red",
    "a step exit with no failed lane recorded stays red"
  ),
];

const ADJUDICATED = [...MONITOR_RUNS, ...PUBLISH_ATTACHED, ...PUBLISH_OPEN, ...VERIFY, ...REPAIR];

const report = buildYeetEconomicsReport([
  EconomicsJournal.make({
    checkout: "beep-effect",
    runId: "run",
    attempts: A.map(ADJUDICATED, (entry) => entry.attempt),
  }),
]);

describe("yeet economics monitor wait", () => {
  it("classes every adjudicated attempt, and only ever moves a recorded class to monitor", () => {
    deepStrictEqual(
      A.map(ADJUDICATED, (entry) => [entry.attempt.attemptId, economicsAttemptClass(entry.attempt)]),
      A.map(ADJUDICATED, (entry) => [entry.attempt.attemptId, entry.attemptClass])
    );
    expect(
      A.filter(ADJUDICATED, (entry) => entry.attemptClass !== entry.recorded && entry.attemptClass !== "monitor")
    ).toEqual([]);
  });

  it("measures each mode's local work: elapsed less the monitor wait, cut-off attempts beside it", () => {
    deepStrictEqual(
      A.map(report.modeDurations, (row) => [
        row.mode,
        row.attempts,
        row.redAttempts,
        row.terminatedAttempts,
        row.monitorAttempts,
        row.measuredAttempts,
        row.p50ElapsedMs,
        row.p95ElapsedMs,
      ]),
      [
        // Monitor runs: the overhead around the watch (1, 2, 2 and 2 s) and the 30 s
        // unrecorded red; the interrupted wait is counted beside the sample.
        ["monitor", 6, 3, 0, 3, 5, O.some(2 * SECOND), O.some(30 * SECOND)],
        // Publishes: 120.4, 122, 190, 250 and 301 s, never the 5 to 40 minutes waited.
        ["publish", 5, 2, 0, 2, 5, O.some(190 * SECOND), O.some(301 * SECOND)],
        ["verify", 3, 1, 1, 0, 2, O.some(500 * SECOND), O.some(600 * SECOND)],
        ["repair", 1, 1, 0, 0, 1, O.some(MINUTE), O.some(MINUTE)],
      ]
    );
    const greenOf = (mode: string): number =>
      A.countBy(ADJUDICATED, (entry) => O.contains(entry.attempt.mode, mode) && entry.attemptClass === "green");
    deepStrictEqual(
      A.map(
        report.modeDurations,
        (row) => row.redAttempts + row.terminatedAttempts + row.monitorAttempts + greenOf(row.mode)
      ),
      A.map(report.modeDurations, (row) => row.attempts)
    );
  });

  it("drops a negative local-work sample but still counts its attempt", () => {
    const skewed = attempt("skewed", SECOND, {
      outcome: O.some("success"),
      failureKind: O.none(),
      lanes: [attached("passed", 2 * SECOND)],
    });
    deepStrictEqual(
      A.map(
        buildYeetEconomicsReport([EconomicsJournal.make({ checkout: "beep-effect", runId: "run", attempts: [skewed] })])
          .modeDurations,
        (row) => [row.mode, row.attempts, row.measuredAttempts, row.p50ElapsedMs]
      ),
      [["publish", 1, 0, O.none()]]
    );
  });
});
