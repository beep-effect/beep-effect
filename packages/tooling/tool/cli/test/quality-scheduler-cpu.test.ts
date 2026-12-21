import * as NodeOS from "node:os";
import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { ScopedPackageName } from "@beep/package-json/PackageName";
import { QualityHostBudgetFile } from "@beep/repo-cli/commands/Quality";
import {
  AdmissionAttemptVerdict,
  AdmissionBackfillContext,
  AdmissionBackfillPolicy,
  AdmissionBackfillView,
  AdmissionConfig,
  AdmissionCpuPolicy,
  AdmissionJournalAdmitted,
  AdmissionProtocol,
  AdmissionRequest,
  AdmissionUnit,
  admissionAttemptVerdict,
  admissionCpuSlotsForPlan,
  admissionTokenWeight,
  currentEffectiveUserIdOption,
  isOvershootLoserForTesting,
  MemoryStats,
  noAdmissionOriginGate,
  provideRuntimeRootForTesting,
  QualityScheduler,
  QualitySchedulerLive,
  RuntimeRootChoice,
  readAdmissionJournalHistory,
  selfMayAttemptForTesting,
  YeetAdmissionLease,
  YeetAdmissionTicket,
} from "@beep/repo-cli/test/RepoRun";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";
import * as TestClock from "effect/testing/TestClock";

const cpu = AdmissionCpuPolicy.make({ poolCpus: 10 });
const encodeCpuPolicy = S.encodeEffect(AdmissionCpuPolicy);
const decodeCpuPolicy = S.decodeEffect(AdmissionCpuPolicy);
const cpuPolicyEquivalence = S.toEquivalence(AdmissionCpuPolicy);
const encodeAdmissionLeaseJson = S.encodeEffect(S.fromJsonString(YeetAdmissionLease));
const decodeAdmissionLeaseJson = S.decodeEffect(S.fromJsonString(YeetAdmissionLease));
const ticketOf = (nonce: string, slots: 0 | 1 = 1, weightTokens = 3) =>
  YeetAdmissionTicket.make({
    pid: 1,
    procStart: "1",
    kind: "quality-task",
    weightTokens,
    priority: "verify",
    originKey: "origin",
    checkoutRoot: `/repo/${nonce}`,
    branch: "feat/cpu",
    enqueuedAtMillis: 0,
    heartbeatAtMillis: 0,
    nonce,
    unit: AdmissionUnit.cases.tier.makeOption({ cpuSlots: slots }),
  });
const leaseOf = (nonce: string, fields: Partial<Parameters<typeof YeetAdmissionLease.make>[0]> = {}) =>
  YeetAdmissionLease.make({
    ...Struct.omit(ticketOf(nonce), ["schemaVersion"]),
    command: "check",
    startedAt: "1970-01-01T00:00:00.000Z",
    admittedAtMillis: 0,
    ...fields,
  });
const holds = [leaseOf("one"), leaseOf("two")];
const policyOf = (backfill: "off" | "easy" = "off") =>
  AdmissionBackfillPolicy.make({
    capacityTokens: 20,
    cpu: O.some(cpu),
    publishAgingMillis: 120_000,
    protectAfterMillis: 120_000,
    fairnessWindowMillis: 1_800_000,
    promotionOverheadMillis: 5_000,
    backfill,
    fairness: "origin-checkout",
  });
const mayAttempt = (
  self: YeetAdmissionTicket,
  tickets: ReadonlyArray<YeetAdmissionTicket>,
  leases = holds,
  capacityTokens = 20,
  enabled = true,
  context = O.none<AdmissionBackfillContext>()
) =>
  selfMayAttemptForTesting({
    self,
    tickets,
    leases,
    capacityTokens,
    config: AdmissionConfig.make({}),
    nowMillis: 1_000,
    context,
    cpu: enabled ? O.some(cpu) : O.none(),
  });

describe("SCHE-02 default-off CPU policy", () => {
  it.effect.prop(
    "round-trips schema-derived CPU policies and preserves the minimum-width admission boundary",
    [Arbitrary.schema(AdmissionCpuPolicy)],
    Effect.fnUntraced(function* ([policy]) {
      const encoded = yield* encodeCpuPolicy(policy);
      const decoded = yield* decodeCpuPolicy(encoded);
      expect(cpuPolicyEquivalence(decoded, policy)).toBe(true);
      expect(Number.isInteger(decoded.slots)).toBe(true);
      expect(decoded.slots).toBeGreaterThanOrEqual(1);
      expect(admissionCpuSlotsForPlan("quality-task", decoded.minRunCpus, 1, decoded)).toBe(1);
      if (decoded.minRunCpus > 1) {
        expect(admissionCpuSlotsForPlan("quality-task", decoded.minRunCpus - 1, 1, decoded)).toBe(0);
      }
      expect(admissionCpuSlotsForPlan("cache", decoded.minRunCpus, 1, decoded)).toBe(0);
    }),
    { arbitrary: fcRuns(32) }
  );

  it("derives slot boundaries and classifies the unshared plan before peer widths shrink", () => {
    for (const { poolCpus, slots } of [
      { poolCpus: 1, slots: 1 },
      { poolCpus: 2, slots: 1 },
      { poolCpus: 3, slots: 1 },
      { poolCpus: 4, slots: 1 },
      { poolCpus: 5, slots: 1 },
      { poolCpus: 7, slots: 1 },
      { poolCpus: 8, slots: 2 },
      { poolCpus: 10, slots: 2 },
      { poolCpus: 48, slots: 12 },
    ]) {
      expect(AdmissionCpuPolicy.make({ poolCpus }).slots).toBe(slots);
    }
    expect(cpu.minRunCpus).toBe(4);
    expect(admissionTokenWeight("quality-task")).toBe(3);
    expect(admissionTokenWeight("final-check-gate")).toBe(3);
    expect(admissionCpuSlotsForPlan("quality-task", 3, 3, cpu)).toBe(1);
    expect(admissionCpuSlotsForPlan("quality-task", 2, 1, cpu)).toBe(0);
    expect(admissionCpuSlotsForPlan("quality-task", 2, 2, cpu)).toBe(1);
    expect(admissionCpuSlotsForPlan("final-check-gate", 1, 3, cpu)).toBe(0);
    expect(admissionCpuSlotsForPlan("full-proof", 1, 1, cpu)).toBe(1);
    for (const kind of ["publish", "review-fix", "cache", "merged-preview"] as const) {
      expect(admissionCpuSlotsForPlan(kind, 8, 8, cpu)).toBe(0);
    }
    assertNone(S.decodeOption(AdmissionCpuPolicy)({ poolCpus: 0 }));
  });

  it("admits two unshared checks on a ten-CPU pool and keeps memory independently binding", () => {
    const third = ticketOf("third", admissionCpuSlotsForPlan("quality-task", 3, 3, cpu));
    expect(mayAttempt(third, [third], [])).toBe(true);
    expect(mayAttempt(third, [third], A.take(holds, 1))).toBe(true);
    expect(mayAttempt(third, [third])).toBe(false);
    const unspecified = YeetAdmissionTicket.make({ ...third, unit: O.none() });
    expect(mayAttempt(unspecified, [unspecified])).toBe(false);
    expect(mayAttempt(third, [third], holds, 20, false)).toBe(true);
    expect(mayAttempt(third, [third], [], 2)).toBe(false);
  });

  it("lets light work pass CPU-blocked heads only while reserving all passed memory", () => {
    const head = ticketOf("a-head");
    const second = ticketOf("b-head");
    const light = ticketOf("c-light", 0, 1);
    expect(mayAttempt(light, [head, light])).toBe(true);
    expect(mayAttempt(light, [head, light], holds, 9)).toBe(false);
    expect(mayAttempt(light, [head, light], holds, 10)).toBe(true);
    expect(mayAttempt(light, [head, second, light], holds, 12)).toBe(false);
    expect(mayAttempt(light, [head, second, light], holds, 13)).toBe(true);
    expect(mayAttempt(light, [head, light], holds, 8)).toBe(false);
    expect(mayAttempt(light, [head, light], [], 20)).toBe(false);
    expect(mayAttempt(light, [head, light], holds, 20, false)).toBe(false);
  });

  it("applies slots to fairness and EASY reservations without weakening either resource", () => {
    const head = ticketOf("a-head");
    const light = YeetAdmissionTicket.make({ ...ticketOf("b-light", 0, 1), etaMillis: O.some(500) });
    const leases = A.map(holds, (lease) => YeetAdmissionLease.make({ ...lease, etaMillis: O.some(2_000) }));
    const view = AdmissionBackfillView.make({ nowMillis: 1_000, tickets: [head, light], leases, finished: [] });
    expect(AdmissionAttemptVerdict.guards.Wait(admissionAttemptVerdict(view, policyOf(), head.nonce))).toBe(true);
    expect(AdmissionAttemptVerdict.guards.Attempt(admissionAttemptVerdict(view, policyOf(), light.nonce))).toBe(true);
    expect(AdmissionAttemptVerdict.guards.Attempt(admissionAttemptVerdict(view, policyOf("easy"), light.nonce))).toBe(
      true
    );
    const late = YeetAdmissionTicket.make({ ...light, etaMillis: O.some(2_000) });
    expect(
      AdmissionAttemptVerdict.guards.Wait(
        admissionAttemptVerdict(
          AdmissionBackfillView.make({ ...view, tickets: [head, late] }),
          policyOf("easy"),
          late.nonce
        )
      )
    ).toBe(true);
    expect(
      mayAttempt(
        head,
        [head],
        holds,
        20,
        true,
        AdmissionBackfillContext.makeOption({ policy: policyOf(), finished: [] })
      )
    ).toBe(false);
  });

  it("rolls back the deterministic CPU overshoot loser before use without preempting holders", () => {
    const leases = A.makeBy(3, (index) =>
      leaseOf(`lease-${index}`, { pid: index + 10, admittedAtMillis: index, heartbeatAtMillis: 100 - index })
    );
    const state = {
      leases: A.map(leases, (lease) => ({ path: lease.nonce, lease })),
      tickets: [],
      dead: [],
      deadLeases: [],
      deadTickets: [],
      quarantined: [],
    };
    expect(isOvershootLoserForTesting(state, 20, A.getUnsafe(leases, 0), O.some(cpu))).toBe(false);
    expect(isOvershootLoserForTesting(state, 20, A.getUnsafe(leases, 1), O.some(cpu))).toBe(false);
    expect(isOvershootLoserForTesting(state, 20, A.getUnsafe(leases, 2), O.some(cpu))).toBe(true);
    expect(isOvershootLoserForTesting(20, A.getUnsafe(leases, 2), O.some(cpu))(state)).toBe(true);
    expect(isOvershootLoserForTesting(state, 20, A.getUnsafe(leases, 2))).toBe(false);
    expect(isOvershootLoserForTesting(state, 2, A.getUnsafe(leases, 0), O.some(cpu))).toBe(true);
  });

  it("keeps zero-slot work eligible in an overfull pool while preserving memory, ordering and checkout constraints", () => {
    const legacy = A.makeBy(3, (index) =>
      leaseOf(`legacy-${index}`, {
        pid: index + 10,
        admittedAtMillis: index,
        kind: "full-proof",
        unit: O.none(),
        etaMillis: O.some(20_000),
      })
    );
    const heavy = ticketOf("a-heavy");
    A.forEach(["quality-task", "publish", "review-fix", "cache"] as const, (kind) => {
      const light = YeetAdmissionTicket.make({ ...ticketOf("b-light", 0, 1), kind, etaMillis: O.some(1_000) });
      expect(mayAttempt(light, [light], legacy, 20)).toBe(true);
      expect(mayAttempt(light, [light], legacy, 9)).toBe(false);
      expect(mayAttempt(light, [heavy, light], legacy, 20)).toBe(true);
      expect(mayAttempt(light, [heavy, light], legacy, 12)).toBe(false);
      const sameCheckout = YeetAdmissionTicket.make({ ...light, checkoutRoot: A.getUnsafe(legacy, 0).checkoutRoot });
      expect(mayAttempt(sameCheckout, [sameCheckout], legacy, 20)).toBe(false);
      A.forEach(["off", "easy"] as const, (backfill) => {
        const view = AdmissionBackfillView.make({ nowMillis: 1_000, tickets: [light], leases: legacy, finished: [] });
        expect(
          AdmissionAttemptVerdict.guards.Attempt(admissionAttemptVerdict(view, policyOf(backfill), light.nonce))
        ).toBe(true);
        expect(
          AdmissionAttemptVerdict.guards.Wait(
            admissionAttemptVerdict(
              view,
              AdmissionBackfillPolicy.make({ ...policyOf(backfill), capacityTokens: 9 }),
              light.nonce
            )
          )
        ).toBe(true);
        const behind = AdmissionBackfillView.make({ ...view, tickets: [heavy, light] });
        expect(
          AdmissionAttemptVerdict.guards.Attempt(admissionAttemptVerdict(behind, policyOf(backfill), light.nonce))
        ).toBe(true);
      });
      const own = leaseOf("own", { ...Struct.omit(light, ["schemaVersion"]), pid: 30, admittedAtMillis: 10 });
      const leases = A.append(legacy, own);
      const state = {
        leases: A.map(leases, (lease) => ({ path: lease.nonce, lease })),
        tickets: [],
        dead: [],
        deadLeases: [],
        deadTickets: [],
        quarantined: [],
      };
      expect(isOvershootLoserForTesting(state, 20, own, O.some(cpu))).toBe(false);
      expect(isOvershootLoserForTesting(state, 9, own, O.some(cpu))).toBe(true);
    });
    expect(mayAttempt(heavy, [heavy], legacy, 20)).toBe(false);
    const light = ticketOf("b-light", 0, 1);
    const fairView = AdmissionBackfillView.make({
      nowMillis: 1_000,
      tickets: [heavy, light],
      leases: legacy,
      finished: [],
    });
    const tight = AdmissionBackfillPolicy.make({ ...policyOf(), capacityTokens: 12 });
    expect(AdmissionAttemptVerdict.guards.Wait(admissionAttemptVerdict(fairView, tight, light.nonce))).toBe(true);
    const unblocked = AdmissionBackfillView.make({ ...fairView, leases: [] });
    expect(AdmissionAttemptVerdict.guards.Wait(admissionAttemptVerdict(unblocked, policyOf(), light.nonce))).toBe(true);
    const nextHeavy = ticketOf("b-heavy");
    const positive = AdmissionBackfillView.make({ ...fairView, tickets: [heavy, nextHeavy] });
    expect(AdmissionAttemptVerdict.guards.Wait(admissionAttemptVerdict(positive, policyOf(), nextHeavy.nonce))).toBe(
      true
    );
    const memoryHead = ticketOf("a-zero", 0, 5);
    const longLight = YeetAdmissionTicket.make({ ...ticketOf("b-zero", 0, 1), etaMillis: O.some(7_000) });
    const memoryHolder = leaseOf("memory-only", {
      weightTokens: 3,
      etaMillis: O.some(5_000),
      unit: AdmissionUnit.cases.tier.makeOption({ cpuSlots: 0 }),
    });
    const reservationView = AdmissionBackfillView.make({
      nowMillis: 1_000,
      tickets: [memoryHead, longLight],
      leases: A.append(legacy, memoryHolder),
      finished: [],
    });
    const reservationPolicy = AdmissionBackfillPolicy.make({ ...policyOf("easy"), capacityTokens: 14 });
    const longVerdict = admissionAttemptVerdict(reservationView, reservationPolicy, longLight.nonce);
    expect(AdmissionAttemptVerdict.match(longVerdict, { Attempt: () => "attempt", Wait: ({ reason }) => reason })).toBe(
      "ends-after-head-start"
    );
    const shortLight = YeetAdmissionTicket.make({ ...longLight, etaMillis: O.some(3_000) });
    const shortView = AdmissionBackfillView.make({ ...reservationView, tickets: [memoryHead, shortLight] });
    expect(
      AdmissionAttemptVerdict.guards.Attempt(admissionAttemptVerdict(shortView, reservationPolicy, shortLight.nonce))
    ).toBe(true);
  });

  it.effect("keeps old markers default-off and old full-proof leases charged with the key on", () =>
    Effect.gen(function* () {
      const old = yield* S.decodeEffect(AdmissionProtocol)({
        schemaVersion: "yeet-admission-protocol/v2",
        eviction: "off",
      });
      expect(old.cpu).toBe("off");
      const oldReader = S.Struct(Struct.omit(AdmissionProtocol.fields, ["cpu"]));
      const on = yield* S.encodeEffect(AdmissionProtocol)(AdmissionProtocol.make({ eviction: "off", cpu: "on" }));
      const decodedMarker = S.decodeOption(oldReader)(on);
      assertTrue(O.isSome(decodedMarker));
      const legacy = A.map(holds, (lease) => YeetAdmissionLease.make({ ...lease, kind: "full-proof", unit: O.none() }));
      const third = ticketOf("third");
      expect(mayAttempt(third, [third], legacy)).toBe(false);
      const oldLeaseReader = S.Struct({
        ...Struct.omit(YeetAdmissionLease.fields, ["cpuShadow", "unit"]),
        kind: S.NonEmptyString,
        unit: S.optionalKey(S.TaggedStruct("tier", {})),
      });
      const encoded: unknown = yield* S.encodeEffect(YeetAdmissionLease)(leaseOf("new-kind"));
      const decoded = yield* S.decodeUnknownEffect(oldLeaseReader)(encoded);
      expect(decoded.weightTokens).toBe(3);
      expect(decoded.unit).toEqual({ _tag: "tier" });
    })
  );

  it.effect("decodes absent CPU pools without changing existing host widths", () =>
    Effect.gen(function* () {
      const file = yield* S.decodeEffect(QualityHostBudgetFile)({
        schema: "fleet-host-budget/v1",
        budget: { run_cpus: 10, turbo_concurrency: 3, vitest_max_workers: 3 },
      });
      expect(file.budget.agent_pool_cpus).toBeUndefined();
      expect(file.budget.turbo_concurrency * file.budget.vitest_max_workers).toBe(9);
      const invalidPool: unknown = {
        schema: "fleet-host-budget/v1",
        budget: { agent_pool_cpus: "invalid", run_cpus: 10, turbo_concurrency: 3, vitest_max_workers: 3 },
      };
      const tolerant = yield* S.decodeUnknownEffect(QualityHostBudgetFile)(invalidPool);
      expect(tolerant.budget.agent_pool_cpus).toBeUndefined();
      expect(tolerant.budget.turbo_concurrency).toBe(3);
    })
  );
});

const SchedulerTestLayer = Layer.mergeAll(
  MemoryFileSystem.layer,
  Path.layer,
  BunCrypto.layer,
  ScriptedSpawner.make(() => ({})).layer,
  Layer.succeed(
    MemoryStats,
    MemoryStats.of({
      availableGib: Effect.succeed(100),
      totalGib: Effect.succeed(128),
      ceilingGib: Effect.succeed(128),
    })
  ),
  Layer.succeed(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
  QualitySchedulerLive,
  TestClock.layer()
);

const assertInitialCpuState = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scheduler = yield* QualityScheduler;
  const initial = yield* scheduler.protocol;
  expect(initial.cpu).toBe("off");
  yield* scheduler.setUnitProtocol("on");
  yield* scheduler.setCpuProtocol("shadow");
  yield* scheduler.setPressureProtocol("on");
  for (const lease of holds) {
    const live = YeetAdmissionLease.make({ ...lease, pid: process.pid, procStart: "424242" });
    const leasesDir = path.join(root, "leases");
    yield* fs.makeDirectory(leasesDir, { recursive: true });
    const text = yield* encodeAdmissionLeaseJson(live);
    yield* fs.writeFileString(path.join(leasesDir, `${lease.nonce}.lease.json`), text);
  }
  const snapshot = yield* scheduler.observe();
  assertSome(snapshot.cpuSlotsActive, 2);
  assertSome(snapshot.cpuSlotsCapacity, 2);
});

const assertInitialCpuShadow = Effect.fnUntraced(function* (root: string, request: AdmissionRequest) {
  const scheduler = yield* QualityScheduler;
  const ran = yield* scheduler.admit(request, noAdmissionOriginGate, Effect.succeed("ran"));
  expect(ran).toBe("ran");
  const history = yield* readAdmissionJournalHistory(root);
  const admitted = A.filter(history.events, S.is(AdmissionJournalAdmitted));
  expect(admitted).toHaveLength(1);
  const firstAdmission = A.getUnsafe(admitted, 0);
  const stamp = O.getOrThrow(firstAdmission.pressure);
  assertSome(stamp.cpuSlotsActive, 3);
  assertSome(stamp.cpuSlotsCapacity, 2);
  const shadow = O.getOrThrow(firstAdmission.cpuShadow);
  expect([shadow.cpuSlotsActive, shadow.cpuSlotsCapacity, shadow.requestedSlots, shadow.wouldWait]).toEqual([
    2,
    2,
    1,
    true,
  ]);
});

const assertOverfullZeroSlotWork = Effect.fnUntraced(function* (root: string, request: AdmissionRequest) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scheduler = yield* QualityScheduler;
  const extra = YeetAdmissionLease.make({
    ...leaseOf("three"),
    kind: "full-proof",
    unit: O.none(),
    pid: process.pid,
    procStart: "424242",
  });
  const extraPath = path.join(root, "leases", "three.lease.json");
  const extraText = yield* encodeAdmissionLeaseJson(extra);
  yield* fs.writeFileString(extraPath, extraText);
  for (const mode of ["shadow", "on"] as const) {
    yield* scheduler.setCpuProtocol(mode);
    for (const kind of ["quality-task", "publish", "review-fix", "cache"] as const) {
      const light = AdmissionRequest.make({
        ...request,
        kind,
        weightTokens: 1,
        unit: AdmissionUnit.cases.tier.make({ cpuSlots: 0 }),
      });
      const result = yield* scheduler.admit(light, noAdmissionOriginGate, Effect.succeed("light ran"));
      expect(result).toBe("light ran");
      const latest = yield* readAdmissionJournalHistory(root);
      const latestAdmission = O.getOrThrow(A.last(A.filter(latest.events, S.is(AdmissionJournalAdmitted))));
      if (mode === "shadow") {
        const lightShadow = O.getOrThrow(latestAdmission.cpuShadow);
        expect([lightShadow.cpuSlotsActive, lightShadow.requestedSlots, lightShadow.wouldWait]).toEqual([3, 0, false]);
      } else {
        assertNone(latestAdmission.cpuShadow);
      }
    }
  }
  yield* fs.remove(extraPath);
});

const assertPositiveCpuWait = Effect.fnUntraced(function* (root: string, request: AdmissionRequest) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scheduler = yield* QualityScheduler;
  yield* scheduler.setCpuProtocol("on");
  const enqueued = yield* Deferred.make<void>();
  const fiber = yield* scheduler
    .admit(
      request,
      {
        tryAcquire: Deferred.succeed(enqueued, undefined).pipe(Effect.as(O.some(undefined))),
        tryAcquireFallback: Effect.succeedNone,
        release: () => Effect.void,
      },
      Effect.void
    )
    .pipe(Effect.forkChild);
  yield* TestClock.adjust("10 seconds");
  const reached = yield* Deferred.poll(enqueued);
  assertNone(reached);
  const waiting = yield* scheduler.observe();
  expect(waiting.tickets).toHaveLength(1);
  yield* fs.remove(path.join(root, "leases", "one.lease.json"));
  yield* TestClock.adjust("5 seconds");
  yield* Fiber.join(fiber);
  const completed = yield* Deferred.poll(enqueued);
  assertTrue(O.isSome(completed));
});

const assertCpuMetadataOff = Effect.fnUntraced(function* (root: string, request: AdmissionRequest) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scheduler = yield* QualityScheduler;
  yield* scheduler.setCpuProtocol("off");
  const offLease = yield* scheduler.admit(
    request,
    noAdmissionOriginGate,
    fs.readDirectory(path.join(root, "leases")).pipe(
      Effect.flatMap((names) =>
        Effect.forEach(
          names,
          (name) => fs.readFileString(path.join(root, "leases", name)).pipe(Effect.flatMap(decodeAdmissionLeaseJson)),
          { concurrency: 1 }
        )
      ),
      Effect.map((leases) => O.getOrThrow(A.findFirst(leases, (lease) => lease.checkoutRoot === request.checkoutRoot)))
    )
  );
  assertSome(
    O.map(offLease.unit, (unit) => "cpuSlots" in unit),
    false
  );
  assertNone(offLease.cpuShadow);
  for (const unit of [
    AdmissionUnit.cases.lane.make({ lane: "check", cpuSlots: 1 }),
    AdmissionUnit.cases.package.make({
      packageName: ScopedPackageName.make("@beep/repo-cli"),
      task: "check",
      cpuSlots: 1,
    }),
  ]) {
    const scoped = AdmissionRequest.make({ ...request, unit });
    const result = yield* scheduler.admit(scoped, noAdmissionOriginGate, scheduler.observe());
    const held = O.getOrThrow(A.findFirst(result.leases, (lease) => lease.checkoutRoot === request.checkoutRoot));
    assertSome(
      O.map(held.unit, (unit) => "cpuSlots" in unit),
      false
    );
  }
});

const assertMissingCpuPool = Effect.fnUntraced(function* (request: AdmissionRequest, budgetPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const scheduler = yield* QualityScheduler;
  yield* scheduler.setCpuProtocol("on");
  for (const text of [
    '{"schema":"fleet-host-budget/v1","budget":{"run_cpus":10,"turbo_concurrency":3,"vitest_max_workers":3}}',
    "unreadable-json",
  ]) {
    yield* fs.writeFileString(budgetPath, text);
    const noPool = yield* scheduler.observe();
    assertNone(noPool.cpuSlotsCapacity);
    const admittedWithoutPool = yield* scheduler.admit(request, noAdmissionOriginGate, Effect.succeed("no CPU term"));
    expect(admittedWithoutPool).toBe("no CPU term");
  }
  yield* fs.remove(budgetPath);
  const noBudget = yield* scheduler.admit(request, noAdmissionOriginGate, Effect.succeed("no budget"));
  expect(noBudget).toBe("no budget");
});

const assertLegacyCpuKinds = Effect.fnUntraced(function* (request: AdmissionRequest) {
  const scheduler = yield* QualityScheduler;
  yield* scheduler.setUnitProtocol("off");
  for (const kind of ["quality-task", "final-check-gate"] as const) {
    const scoped = AdmissionRequest.make({ ...request, kind });
    const result = yield* scheduler.admit(scoped, noAdmissionOriginGate, scheduler.observe());
    const held = O.getOrThrow(A.findFirst(result.leases, (lease) => lease.checkoutRoot === request.checkoutRoot));
    expect(held.kind).toBe("full-proof");
    assertNone(held.unit);
  }
  yield* scheduler.setUnitProtocol("on");
});

const assertCpuPromotionRollback = Effect.fnUntraced(function* (request: AdmissionRequest, budgetPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const scheduler = yield* QualityScheduler;
  const budgetText =
    '{"schema":"fleet-host-budget/v1","budget":{"agent_pool_cpus":10,"run_cpus":10,"turbo_concurrency":3,"vitest_max_workers":3}}';
  yield* fs.writeFileString(budgetPath, budgetText);
  const reads = yield* Ref.make(0);
  const raceStats = MemoryStats.of({
    totalGib: Effect.succeed(128),
    ceilingGib: Effect.succeed(128),
    availableGib: Effect.gen(function* () {
      const count = yield* Ref.getAndUpdate(reads, (n) => n + 1);
      if (count === 1) {
        yield* fs.writeFileString(
          budgetPath,
          '{"schema":"fleet-host-budget/v1","budget":{"agent_pool_cpus":4,"run_cpus":4,"turbo_concurrency":2,"vitest_max_workers":2}}'
        );
      }
      return 100;
    }).pipe(Effect.orDie),
  });
  const raceUsed = yield* Deferred.make<void>();
  const racer = yield* scheduler
    .admit(request, noAdmissionOriginGate, Deferred.succeed(raceUsed, undefined))
    .pipe(Effect.provideService(MemoryStats, raceStats), Effect.forkChild);
  yield* Effect.repeat(TestClock.adjust("1 second"), {
    until: () => Ref.get(reads).pipe(Effect.map((count) => count >= 3)),
    times: 30,
  });
  const attempts = yield* Ref.get(reads);
  expect(attempts).toBeGreaterThanOrEqual(3);
  const beforeRelease = yield* Deferred.poll(raceUsed);
  assertNone(beforeRelease);
  const rolledBack = yield* scheduler.observe();
  expect(rolledBack.leases).toHaveLength(1);
  expect(rolledBack.tickets).toHaveLength(1);
  yield* fs.writeFileString(budgetPath, budgetText);
  yield* Effect.repeat(TestClock.adjust("1 second"), {
    until: () => P.isNotUndefined(racer.pollUnsafe()),
    times: 30,
  });
  expect(P.isNotUndefined(racer.pollUnsafe())).toBe(true);
  yield* Fiber.join(racer);
  const afterRelease = yield* Deferred.poll(raceUsed);
  assertTrue(O.isSome(afterRelease));
});

it.layer(SchedulerTestLayer, { concurrent: false, timeout: "20 seconds" })(
  "CPU scheduler filesystem boundaries",
  (it) => {
    it.effect("journals a shadow would-wait without blocking and reports synthetic slot pressure", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const runtimeRoot = "/run/sche-cpu-shadow";
        const root = path.join(runtimeRoot, "beep", "admit");
        yield* fs.makeDirectory(root, { recursive: true, mode: 0o700 });
        const uid = O.getOrElse(currentEffectiveUserIdOption(), () => 0);
        yield* fs.chown(root, uid, uid);
        yield* fs.makeDirectory(`/proc/${process.pid}`, { recursive: true });
        yield* fs.writeFileString(
          `/proc/${process.pid}/stat`,
          `${process.pid} (beep) S ${A.join(A.replicate("0", 18), " ")} 424242 0 0\n`
        );
        const budgetPath = path.join(NodeOS.homedir(), ".config/beep/host-budget.json");
        yield* fs.makeDirectory(path.dirname(budgetPath), { recursive: true });
        yield* fs.writeFileString(
          budgetPath,
          '{"schema":"fleet-host-budget/v1","budget":{"agent_pool_cpus":10,"run_cpus":10,"turbo_concurrency":3,"vitest_max_workers":3}}'
        );
        const choice = RuntimeRootChoice.make({ kind: "test-override", root: runtimeRoot });
        yield* Effect.gen(function* () {
          const request = AdmissionRequest.make({
            kind: "quality-task",
            weightTokens: 3,
            priority: "verify",
            originKey: "new-origin",
            checkoutRoot: "/repo/shadow-third",
            branch: "feat/cpu",
            command: "check",
            unit: AdmissionUnit.cases.tier.make({ cpuSlots: 1 }),
          });
          yield* assertInitialCpuState(root);
          yield* assertInitialCpuShadow(root, request);
          yield* assertOverfullZeroSlotWork(root, request);
          yield* assertPositiveCpuWait(root, request);
          yield* assertCpuMetadataOff(root, request);
          yield* assertMissingCpuPool(request, budgetPath);
          yield* assertLegacyCpuKinds(request);
          yield* assertCpuPromotionRollback(request, budgetPath);
        }).pipe(provideRuntimeRootForTesting(choice));
      })
    );
  }
);
