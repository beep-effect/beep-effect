import {
  AdmissionBackpressure,
  AdmissionBackpressureLive,
  AdmissionBackpressurePolicy,
  AdmissionJournalAdmitted,
  AdmissionJournalEnqueued,
  AdmissionJournalLeaseEvicted,
  AdmissionJournalReleased,
  AdmissionJournalRouted,
  AdmissionJournalTicketEvicted,
  AdmissionJournalWithdrawn,
} from "@beep/repo-cli/test/RepoRun";
import { it } from "@beep/test-runner";
import { expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import type { AdmissionJournalEvent } from "@beep/repo-cli/test/RepoRun";

const ticket = { nonce: "queued-proof", pid: 42 };
const startedAtMillis = 15_000;
const pressure = { activeTokens: 4, capacityTokens: 4, memAvailableGib: 32 };
const queueIdentity = {
  ...ticket,
  procStart: "1234",
  kind: "full-proof",
  priority: "verify",
  originKey: "origin",
  checkoutRoot: "/repo/checkout",
  branch: "feat/proof",
  enqueuedAtMillis: 1_000,
  weightTokens: 3,
} satisfies Parameters<typeof AdmissionJournalEnqueued.make>[0];

const enqueued = AdmissionJournalEnqueued.make(queueIdentity);
const admitted = AdmissionJournalAdmitted.make({
  ...queueIdentity,
  admittedAtMillis: 20_000,
});
const withdrawn = AdmissionJournalWithdrawn.make({ ...queueIdentity, withdrawnAtMillis: 21_000 });
const released = AdmissionJournalReleased.make({ ...ticket, releasedAtMillis: 22_000 });
const ticketEvicted = AdmissionJournalTicketEvicted.make({
  ...ticket,
  evictedAtMillis: 23_000,
  reason: "queued-submitter-death",
});
const leaseEvicted = AdmissionJournalLeaseEvicted.make({
  ...ticket,
  evictedAtMillis: 24_000,
  reason: "owner-dead-or-reused",
});
const routed = AdmissionJournalRouted.make({
  ...ticket,
  procStart: queueIdentity.procStart,
  checkoutRoot: queueIdentity.checkoutRoot,
  branch: queueIdentity.branch,
  command: "yeet verify",
  routedAtMillis: 25_000,
  computeProfile: "worker",
  outcome: "bypass",
});

const evaluate = Effect.fn("AdmissionBackpressureTest.evaluate")(
  (waitedMillis: number, events: ReadonlyArray<AdmissionJournalEvent>, currentPressure = pressure) =>
    AdmissionBackpressurePolicy.useSync((policy) =>
      policy.evaluate(
        { ticket, startedAtMillis, nowMillis: startedAtMillis + waitedMillis, pressure: currentPressure },
        events
      )
    )
);

it.layer(AdmissionBackpressureLive)("admission backpressure", (it) => {
  it.effect.each([
    { elapsed: -1_000, expected: "Waiting" },
    { elapsed: 0, expected: "Waiting" },
    { elapsed: 119_999, expected: "Waiting" },
    { elapsed: 120_000, expected: "InspectHolders" },
    { elapsed: 599_999, expected: "InspectHolders" },
    { elapsed: 600_000, expected: "PushToHosted" },
    { elapsed: 660_000, expected: "PushToHosted" },
  ])("returns $expected after $elapsed ms of the local wait", ({ elapsed, expected }) =>
    Effect.gen(function* () {
      const verdict = yield* evaluate(elapsed, [enqueued]);
      expect(verdict).toEqual({ _tag: expected, ...pressure, waitedMillis: Math.max(0, elapsed) });
    })
  );

  it.effect.each([
    { event: admitted },
    { event: withdrawn },
    { event: released },
    { event: ticketEvicted },
    { event: leaseEvicted },
  ])("suppresses the deadline after a retained $event._tag row for this ticket", ({ event }) =>
    Effect.gen(function* () {
      const settled = yield* evaluate(600_000, [event]);
      const future = yield* evaluate(0, [event]);
      expect(settled).toEqual(AdmissionBackpressure.cases.Settled.make({}));
      expect(future._tag).toBe("Waiting");
    })
  );

  it.effect("ignores routed rows and transitions from other ticket identities", () =>
    Effect.gen(function* () {
      const otherNonce = AdmissionJournalAdmitted.make({ ...admitted, nonce: "other-ticket" });
      const otherPid = AdmissionJournalAdmitted.make({ ...admitted, pid: 43 });
      const verdict = yield* evaluate(600_000, [routed, otherNonce, otherPid]);
      expect(verdict._tag).toBe("PushToHosted");
    })
  );

  it.effect("keeps the deadline with no journal and uses the supplied capacity snapshot", () =>
    Effect.gen(function* () {
      const idlePressure = { activeTokens: 0, capacityTokens: 8, memAvailableGib: 64 };
      const beforeDeadline = yield* evaluate(599_999, [], idlePressure);
      const atDeadline = yield* evaluate(600_000, [], idlePressure);
      expect(beforeDeadline).toEqual({
        _tag: "InspectHolders",
        ...idlePressure,
        waitedMillis: 599_999,
      });
      expect(atDeadline).toEqual({
        _tag: "PushToHosted",
        ...idlePressure,
        waitedMillis: 600_000,
      });
    })
  );

  it("rejects an early hosted recommendation at the schema boundary", () => {
    const isBackpressure = S.is(AdmissionBackpressure);
    expect(isBackpressure({ _tag: "PushToHosted", ...pressure, waitedMillis: 599_999 })).toBe(false);
    expect(isBackpressure({ _tag: "PushToHosted", ...pressure, waitedMillis: 600_000 })).toBe(true);
  });
});
