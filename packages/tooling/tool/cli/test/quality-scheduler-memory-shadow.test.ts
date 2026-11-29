import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { ScopedPackageName } from "@beep/package-json/PackageName";
import {
  ADMISSION_MEMORY_SHADOW_SPAN_MILLIS,
  AdmissionJournalReleasedV3,
  AdmissionMemorySample,
  AdmissionRequest,
  AdmissionUnit,
  admissionJournalPath,
  admissionMemoryUnitKey,
  admissionTokenWeight,
  CgroupMemoryReading,
  currentEffectiveUserIdOption,
  decodeAdmissionJournalEvent,
  foldAdmissionMemoryShadow,
  MemoryStats,
  measuredAdmissionTokens,
  memoryStatsLayerFor,
  noAdmissionOriginGate,
  parseCgroupMemoryStat,
  provideRuntimeRootForTesting,
  QualityScheduler,
  QualitySchedulerLive,
  RuntimeRootChoice,
} from "@beep/repo-cli/test/RepoRun";
import { UUID } from "@beep/repo-cli/test/SharedInternals";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import * as TestClock from "effect/testing/TestClock";

const GIB = 1024 ** 3;
const fixtureProcStart = "424242";
const procStatFixture = `${process.pid} (beep) S ${A.join(A.replicate("0", 18), " ")} ${fixtureProcStart} 0 0\n`;
const mountinfoFixture = "30 23 0:26 / /sys/fs/cgroup rw,nosuid,nodev,noexec,relatime shared:4 - cgroup2 cgroup2 rw\n";
const sliceCgroup = "/user.slice/user-1000.slice/user@1000.service/agent-runs.slice";
const unitName = "beep-proof-memory-shadow.service";
const ownScope = `${sliceCgroup}/${unitName}`;
const memoryStatFixture = `anon ${3 * GIB}\nfile ${GIB}\nkernel 4096\nshmem 0\n`;
const liveSource = {
  constrainedMemoryBytes: () => 0,
  totalMemoryBytes: () => 128 * GIB,
  residentBytes: () => 0,
};

const readingOf = (anonGib: number, fileGib: number) =>
  CgroupMemoryReading.makeOption({ anonBytes: anonGib * GIB, fileBytes: fileGib * GIB });

const sampleOf = (fields: Partial<Parameters<typeof AdmissionMemorySample.make>[0]> = {}) =>
  AdmissionMemorySample.make({
    kind: "full-proof",
    chargedTokens: 3,
    admittedAtMillis: 0,
    samples: 1,
    intervalMillis: 5000,
    anonPeakBytes: 0,
    filePeakBytes: 0,
    ...fields,
  });

const releaseOf = (
  nonce: string,
  releasedAtMillis: number,
  sample: O.Option<AdmissionMemorySample>,
  unit: O.Option<AdmissionUnit> = O.none()
) =>
  AdmissionJournalReleasedV3.make({
    schemaVersion: "yeet-admission-journal/v3",
    _tag: "admission-released",
    nonce,
    pid: 4242,
    releasedAtMillis,
    checkoutRoot: "/repo/sche-07",
    branch: "feat/sche-07",
    unit,
    memorySample: sample,
  });

const encodeRelease = S.encodeEffect(S.fromJsonString(AdmissionJournalReleasedV3));
const preSampleReader = S.decodeUnknownEffect(
  S.fromJsonString(S.Struct(Struct.omit(AdmissionJournalReleasedV3.fields, ["memorySample"])))
);

describe("memory sample schema (SCHE-07 shadow)", () => {
  it.effect("omits the key when no sample was taken and round-trips a sample byte for byte", () =>
    Effect.gen(function* () {
      const plain = yield* encodeRelease(releaseOf("plain", 1, O.none()));
      expect(plain).not.toContain("memorySample");
      const sampled = yield* encodeRelease(releaseOf("sampled", 1, O.some(sampleOf({ anonPeakBytes: 4096 }))));
      expect(sampled).toContain('"memorySample":{"kind":"full-proof","chargedTokens":3');
      const decoded = yield* decodeAdmissionJournalEvent(sampled);
      assertTrue(S.is(AdmissionJournalReleasedV3)(decoded));
      const reencoded = yield* encodeRelease(decoded);
      strictEqual(reencoded, sampled);
    })
  );

  it.effect("reads a sample this revision cannot decode as no sample, keeping the row", () =>
    Effect.gen(function* () {
      const plain = yield* encodeRelease(releaseOf("newer", 1, O.none()));
      const newer = Str.replace(/\}$/u, ',"memorySample":{"kind":"full-proof","gpuPeakBytes":"lots"}}')(plain);
      const decoded = yield* decodeAdmissionJournalEvent(newer);
      assertTrue(S.is(AdmissionJournalReleasedV3)(decoded));
      assertNone(decoded.memorySample);
      const older = yield* preSampleReader(newer);
      strictEqual(older.nonce, "newer");
    })
  );
});

describe("memory.stat parsing", () => {
  it("reads the anon and file lines", () => {
    deepStrictEqual(
      O.map(parseCgroupMemoryStat(memoryStatFixture), (reading) => [reading.anonBytes, reading.fileBytes]),
      O.some([3 * GIB, GIB])
    );
  });

  it("reads nothing when a line is missing or malformed", () => {
    assertNone(parseCgroupMemoryStat("anon 4096\nkernel 12\n"));
    assertNone(parseCgroupMemoryStat("anon lots\nfile 8192\n"));
    assertNone(parseCgroupMemoryStat(""));
  });
});

const writeScopeFixture = Effect.fn("MemoryShadowTest.writeScopeFixture")(function* (ownCgroup: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(`/proc/${process.pid}`, { recursive: true });
  yield* fs.writeFileString(`/proc/${process.pid}/cgroup`, `0::${ownCgroup}\n`);
  yield* fs.makeDirectory("/proc/self", { recursive: true });
  yield* fs.writeFileString("/proc/self/mountinfo", mountinfoFixture);
  yield* fs.makeDirectory(`/sys/fs/cgroup${ownScope}`, { recursive: true });
  yield* fs.writeFileString(`/sys/fs/cgroup${ownScope}/memory.stat`, memoryStatFixture);
});

const readRunScopeMemory = Effect.gen(function* () {
  const stats = yield* MemoryStats;
  return yield* O.getOrElse(O.fromUndefinedOr(stats.runScopeMemory), () => () => Effect.succeedNone)(unitName);
});

const ScopeReadingLayer = memoryStatsLayerFor(liveSource).pipe(
  Layer.provideMerge(Layer.mergeAll(MemoryFileSystem.layer, Path.layer))
);

it.layer(ScopeReadingLayer, { concurrent: false, timeout: "20 seconds" })(
  "run scope memory reading (SCHE-07 shadow)",
  (it) => {
    it.effect("reads the caller's own run scope memory.stat", () =>
      Effect.gen(function* () {
        yield* writeScopeFixture(ownScope);
        const reading = yield* readRunScopeMemory;
        deepStrictEqual(
          O.map(reading, (value) => [value.anonBytes, value.fileBytes]),
          O.some([3 * GIB, GIB])
        );
      })
    );

    it.effect("reads nothing outside a run scope, without a cgroup mount or without memory.stat", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const assertNoReading = Effect.map(readRunScopeMemory, assertNone);
        yield* writeScopeFixture("/user.slice/user-1000.slice/session-2.scope");
        yield* assertNoReading;
        yield* writeScopeFixture(`${sliceCgroup}/agent-run-unrelated.scope`);
        yield* assertNoReading;
        yield* writeScopeFixture(ownScope);
        yield* fs.writeFileString("/proc/self/mountinfo", "25 1 259:2 / / rw,relatime shared:1 - btrfs /dev/x rw\n");
        yield* assertNoReading;
        yield* writeScopeFixture(ownScope);
        yield* fs.remove(`/sys/fs/cgroup${ownScope}/memory.stat`);
        yield* assertNoReading;
        yield* fs.remove(`/proc/${process.pid}/cgroup`);
        yield* assertNoReading;
      })
    );
  }
);

const spawner = ScriptedSpawner.make(() => ({}));

const SchedulerTestLayer = Layer.mergeAll(
  MemoryFileSystem.layer,
  Path.layer,
  BunCrypto.layer,
  spawner.layer,
  Layer.succeed(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0", BEEP_YEET_JOB_UNIT: unitName })
  ),
  QualitySchedulerLive
);

const prepareRoot = Effect.fn("MemoryShadowTest.prepareRoot")(function* (name: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runtimeRoot = path.join("/run/sche-07", name);
  const root = path.join(runtimeRoot, "beep", "admit");
  yield* fs.makeDirectory(root, { recursive: true, mode: 0o700 });
  const uid = O.getOrElse(currentEffectiveUserIdOption(), () => 0);
  yield* fs.chown(root, uid, uid);
  yield* fs.makeDirectory(`/proc/${process.pid}`, { recursive: true });
  yield* fs.writeFileString(`/proc/${process.pid}/stat`, procStatFixture);
  return { root, choice: RuntimeRootChoice.make({ kind: "test-override", root: runtimeRoot }) };
});

const verifyRequest = AdmissionRequest.make({
  kind: "full-proof",
  weightTokens: admissionTokenWeight("full-proof"),
  priority: "verify",
  originKey: "origin0sche07",
  checkoutRoot: "/repo/sche-07",
  branch: "feat/sche-07",
  command: "bun run beep yeet verify",
  attemptId: UUID.makeOption("550e8400-e29b-41d4-a716-446655440070"),
});

const scriptedStats = Effect.fn("MemoryShadowTest.scriptedStats")(function* (
  readings: ReadonlyArray<O.Option<CgroupMemoryReading>>
) {
  const calls = yield* Ref.make(0);
  const stats = MemoryStats.of({
    availableGib: Effect.succeed(50),
    totalGib: Effect.succeed(128),
    ceilingGib: Effect.succeed(128),
    runScopeMemory: Effect.fnUntraced(function* () {
      const index = yield* Ref.getAndUpdate(calls, (count) => count + 1);
      return O.flatten(A.get(readings, index));
    }),
  });
  return { calls, stats };
});

const admitAndRelease = Effect.fn("MemoryShadowTest.admitAndRelease")(function* (
  name: string,
  gate: "on" | "off",
  stats: typeof MemoryStats.Service,
  hold: Effect.Effect<void>
) {
  const scheduler = yield* QualityScheduler;
  const { root, choice } = yield* prepareRoot(name);
  yield* Effect.gen(function* () {
    yield* scheduler.setPressureProtocol(gate);
    yield* scheduler.admit(verifyRequest, noAdmissionOriginGate, hold);
  }).pipe(provideRuntimeRootForTesting(choice), Effect.provideService(MemoryStats, stats));
  const fs = yield* FileSystem.FileSystem;
  const journalPath = yield* admissionJournalPath(root);
  const journal = yield* fs.readFileString(journalPath);
  const rows = yield* Effect.forEach(
    A.filter(Str.split("\n")(journal), Str.isNonEmpty),
    (line) => decodeAdmissionJournalEvent(line),
    {
      concurrency: 1,
    }
  );
  const released = A.filter(rows, S.is(AdmissionJournalReleasedV3));
  return { journal, released };
});

it.layer(SchedulerTestLayer, { concurrent: false, timeout: "20 seconds" })(
  "lease memory sampler (SCHE-07 shadow)",
  (it) => {
    it.layer(TestClock.layer())((it) => {
      it.effect(
        "keeps the largest anon and file readings of the held lease and counts only readings that succeed",
        () =>
          Effect.gen(function* () {
            const holdForSamples = Effect.yieldNow.pipe(Effect.andThen(TestClock.adjust("12 seconds")));
            const { calls, stats } = yield* scriptedStats([
              readingOf(1, 2),
              readingOf(3, 1),
              O.none(),
              readingOf(2, 4),
            ]);
            const { released } = yield* admitAndRelease("sampled", "on", stats, holdForSamples);
            const count = yield* Ref.get(calls);
            assertTrue(count >= 3);
            const sample = A.getUnsafe(released, 0).memorySample;
            deepStrictEqual(
              O.map(sample, (value) => [value.kind, value.chargedTokens, value.intervalMillis]),
              O.some(["full-proof", 3, 5000])
            );
            const expected = A.getSomes(A.take([readingOf(1, 2), readingOf(3, 1), O.none(), readingOf(2, 4)], count));
            deepStrictEqual(
              O.map(sample, (value) => [value.samples, value.anonPeakBytes, value.filePeakBytes]),
              O.some([
                A.length(expected),
                Math.max(...A.map(expected, (reading) => reading.anonBytes)),
                Math.max(...A.map(expected, (reading) => reading.fileBytes)),
              ])
            );
          })
      );
    });

    it.layer(TestClock.layer())((it) => {
      it.effect("samples nothing and writes no key with the pressure gate off", () =>
        Effect.gen(function* () {
          const holdForSamples = Effect.yieldNow.pipe(Effect.andThen(TestClock.adjust("12 seconds")));
          const { calls, stats } = yield* scriptedStats([readingOf(1, 1)]);
          const { journal, released } = yield* admitAndRelease("gate-off", "off", stats, holdForSamples);
          const count = yield* Ref.get(calls);
          strictEqual(count, 0);
          assertNone(A.getUnsafe(released, 0).memorySample);
          expect(journal).not.toContain("memorySample");
        })
      );
    });

    it.layer(TestClock.layer())((it) => {
      it.effect("writes no sample when every reading fails or the provider cannot read run scopes", () =>
        Effect.gen(function* () {
          const holdForSamples = Effect.yieldNow.pipe(Effect.andThen(TestClock.adjust("12 seconds")));
          const failing = yield* scriptedStats([O.none(), O.none(), O.none(), O.none()]);
          const unread = yield* admitAndRelease("all-failed", "on", failing.stats, holdForSamples);
          assertNone(A.getUnsafe(unread.released, 0).memorySample);
          const legacy = MemoryStats.of({
            availableGib: Effect.succeed(50),
            totalGib: Effect.succeed(128),
            ceilingGib: Effect.succeed(128),
          });
          const legacyRun = yield* admitAndRelease("legacy-provider", "on", legacy, holdForSamples);
          assertNone(A.getUnsafe(legacyRun.released, 0).memorySample);
          expect(legacyRun.journal).not.toContain("memorySample");
        })
      );
    });

    it.layer(TestClock.layer())((it) => {
      it.effect("releases the lease when a read stalls or defects", () =>
        Effect.gen(function* () {
          const holdForSamples = Effect.yieldNow.pipe(Effect.andThen(TestClock.adjust("12 seconds")));
          const { stats } = yield* scriptedStats([]);
          const reading = yield* Deferred.make<void>();
          const stalled = yield* admitAndRelease(
            "stalled",
            "on",
            MemoryStats.of({
              ...stats,
              runScopeMemory: Effect.fnUntraced(function* () {
                yield* Deferred.succeed(reading, undefined);
                return yield* Effect.never;
              }),
            }),
            Deferred.await(reading)
          );
          assertNone(A.getUnsafe(stalled.released, 0).memorySample);
          const broken = yield* admitAndRelease(
            "defect",
            "on",
            MemoryStats.of({
              ...stats,
              runScopeMemory: Effect.fnUntraced(function* () {
                return yield* Effect.die("fixture reader defect");
              }),
            }),
            holdForSamples
          );
          assertNone(A.getUnsafe(broken.released, 0).memorySample);
        })
      );
    });
  }
);

describe("memory shadow fold (SCHE-07)", () => {
  const anon = (gib: number, admittedAtMillis = 0) => O.some(sampleOf({ admittedAtMillis, anonPeakBytes: gib * GIB }));

  it("names tier, lane and package units", () => {
    strictEqual(admissionMemoryUnitKey(O.none(), "review-fix"), "tier:review-fix");
    strictEqual(admissionMemoryUnitKey(AdmissionUnit.cases.tier.makeOption({}), "cache"), "tier:cache");
    strictEqual(
      admissionMemoryUnitKey(AdmissionUnit.cases.lane.makeOption({ lane: "lint" }), "full-proof"),
      "lane:lint"
    );
    strictEqual(
      admissionMemoryUnitKey(
        AdmissionUnit.cases.package.makeOption({
          packageName: ScopedPackageName.make("@beep/repo-cli"),
          task: "test",
        }),
        "full-proof"
      ),
      "package:@beep/repo-cli#test"
    );
  });

  it("rounds an anon peak up to whole slots, never below one token", () => {
    strictEqual(measuredAdmissionTokens(0, 5), 1);
    strictEqual(measuredAdmissionTokens(5 * GIB, 5), 1);
    strictEqual(measuredAdmissionTokens(5 * GIB + 1, 5), 2);
    strictEqual(measuredAdmissionTokens(5)(16 * GIB), 4);
  });

  it("reports an empty window when no release carries a sample", () => {
    const report = foldAdmissionMemoryShadow([releaseOf("unsampled", 1, O.none())], 5);
    assertNone(report.windowStartMillis);
    assertNone(report.readableAtMillis);
    deepStrictEqual([report.samples, report.undercharges, A.length(report.units)], [0, 0, 0]);
  });

  it("counts undercharges including the first sample, then uses the raised weight", () => {
    const report = foldAdmissionMemoryShadow(5)([
      releaseOf("c", 3_000, anon(9, 2_001)),
      releaseOf("a", 1_000, anon(21)),
      releaseOf("b", 2_000, anon(14, 1_001)),
      releaseOf("d", 4_000, anon(26, 3_001)),
      releaseOf(
        "lane",
        5_000,
        O.some(sampleOf({ kind: "review-fix", chargedTokens: 1, anonPeakBytes: GIB })),
        AdmissionUnit.cases.lane.makeOption({ lane: "lint" })
      ),
    ]);
    deepStrictEqual(report.windowStartMillis, O.some(1_000));
    deepStrictEqual(report.readableAtMillis, O.some(1_000 + ADMISSION_MEMORY_SHADOW_SPAN_MILLIS));
    deepStrictEqual([report.samples, report.undercharges, report.seedUndercharges], [5, 2, 2]);
    deepStrictEqual(
      A.map(report.units, (unit) => [
        unit.unitKey,
        unit.samples,
        unit.seedTokens,
        unit.peakMeasuredTokens,
        unit.calibratedTokens,
        unit.undercharges,
      ]),
      [
        ["lane:lint", 1, 1, 1, 1, 0],
        ["tier:full-proof", 4, 3, 6, 6, 2],
      ]
    );
  });

  it("counts overlapping admissions against weights established before they started", () => {
    const report = foldAdmissionMemoryShadow(
      [
        releaseOf("first", 3_000, anon(21)),
        releaseOf("overlapping", 4_000, O.some(sampleOf({ admittedAtMillis: 3_000, anonPeakBytes: 20 * GIB }))),
        releaseOf("later", 5_000, O.some(sampleOf({ admittedAtMillis: 3_001, anonPeakBytes: 20 * GIB }))),
        releaseOf("outside", 3_000 + ADMISSION_MEMORY_SHADOW_SPAN_MILLIS, anon(60)),
      ],
      5
    );
    deepStrictEqual([report.samples, report.undercharges, report.seedUndercharges], [3, 2, 3]);
  });

  it.effect.prop(
    "property: the calibrated weight never falls below the seed or below any earlier calibration",
    [
      Arbitrary.schema(
        S.Array(
          S.Tuple([
            S.Int.check(S.isBetween({ minimum: 0, maximum: 64 })),
            S.Int.check(S.isBetween({ minimum: 1, maximum: 5 })),
          ])
        ).check(S.isMaxLength(24))
      ),
    ],
    ([draws]) =>
      Effect.sync(() => {
        const rows = A.map(draws, ([anonGib, charged], index) =>
          releaseOf(`p${index}`, index, O.some(sampleOf({ chargedTokens: charged, anonPeakBytes: anonGib * GIB })))
        );
        const calibrations = A.map(A.range(0, A.length(rows)), (end) =>
          A.map(foldAdmissionMemoryShadow(A.take(rows, end), 5).units, (unit) => unit.calibratedTokens)
        );
        A.forEach(A.zip(calibrations, A.drop(calibrations, 1)), ([before, after]) => {
          assertTrue(O.getOrElse(A.head(after), () => 0) >= O.getOrElse(A.head(before), () => 0));
        });
        const final = foldAdmissionMemoryShadow(rows, 5);
        A.forEach(final.units, (unit) => {
          assertTrue(unit.calibratedTokens >= unit.seedTokens);
          assertTrue(unit.calibratedTokens >= unit.peakMeasuredTokens);
        });
        assertTrue(final.undercharges <= final.seedUndercharges);
      }),
    { arbitrary: fcRuns(64) }
  );
});
