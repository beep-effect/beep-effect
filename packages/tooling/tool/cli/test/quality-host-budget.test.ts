import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  QualityAdmissionLoad,
  QualityHostBudgetFile,
  QualityHostRunRecord,
  QualityHostRunRecordJson,
  QualityHostRunSlot,
  QualityProfileDetection,
  QualityProfileDetectionInput,
} from "@beep/repo-cli/commands/Quality";
import {
  boundedRootTurboStepForTesting,
  coverageFullStepsForTesting,
  coverageStepForTesting,
  deriveQualityHostBudget,
  detectQualityProfileForTesting,
  joinQualityHostRuns,
  QUALITY_HOST_BUDGET_FILE,
  readQualityHostBudgetFile,
  resolveQualityConcurrencyPlan,
  sqlIntegrationStepForTesting,
} from "@beep/repo-cli/test/Quality";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

const GIB = 1024 * 1024 * 1024;
const idle = O.none<QualityAdmissionLoad>();

const fleetFile = QualityHostBudgetFile.make({
  schema: "fleet-host-budget/v1",
  budget: { run_cpus: 6, turbo_concurrency: 2, vitest_max_workers: 3 },
});

const SharedProbeFromJson = S.fromJsonString(
  S.Struct({
    maxWorkers: S.NullOr(S.Finite),
    bounded: S.Finite,
    reloadedMaxWorkers: S.NullOr(S.Finite),
    reloadedBounded: S.Finite,
    env: S.NullOr(S.String),
  })
);

const localDetection = (cpuCount: number, memoryGib: number, hostBudgetFile = O.none<QualityHostBudgetFile>()) =>
  detectQualityProfileForTesting(
    QualityProfileDetectionInput.make({ ci: false, cpuCount, totalMemoryBytes: memoryGib * GIB, hostBudgetFile })
  );

const ciDetection = detectQualityProfileForTesting(
  QualityProfileDetectionInput.make({
    ci: true,
    cpuCount: 4,
    totalMemoryBytes: 16 * GIB,
    hostBudgetFile: O.some(fleetFile),
  })
);

const fleetFileText = `{
  "budget": {
    "agent_pool_cpus": 10,
    "limited_by": "cpu",
    "memory_budget_gib": 48.0,
    "reserve_cpus": 2,
    "run_cpus": 10,
    "turbo_concurrency": 3,
    "vitest_max_workers": 3
  },
  "measured": { "hostname": "tbk-worker", "logical_cpus": 12 },
  "schema": "fleet-host-budget/v1"
}
`;

const isConcurrencyArg = Str.startsWith("--concurrency");
const testHome = "/home/ada";
const registry = `${testHome}/.cache/beep/host-runs`;
const holderEnv = "BEEP_HOST_RUN";
const missingPid = 2_147_483_646;
const holdsSlot = { divisor: 1, admitted: true };
const sharesWidths = (divisor: number) => ({ divisor, admitted: false });
const encodeRecord = S.encodeEffect(QualityHostRunRecordJson);
const readRecord = (fs: FileSystem.FileSystem, file: string) =>
  Effect.flatMap(fs.readFileString(file), S.decodeUnknownEffect(QualityHostRunRecordJson));
const swapHolderEnv = (value: string | undefined) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const previous = Bun.env[holderEnv];
      if (value === undefined) delete Bun.env[holderEnv];
      else Bun.env[holderEnv] = value;
      return previous;
    }),
    (previous) =>
      Effect.sync(() => {
        if (previous === undefined) delete Bun.env[holderEnv];
        else Bun.env[holderEnv] = previous;
      })
  );

describe("quality host budget", () => {
  it.each([
    { cpus: 12, memoryGib: 48, runCpus: 10, turbo: 3, vitest: 3 },
    { cpus: 4, memoryGib: 15, runCpus: 3, turbo: 2, vitest: 1 },
    { cpus: 2, memoryGib: 8, runCpus: 1, turbo: 2, vitest: 1 },
    { cpus: 6, memoryGib: 24, runCpus: 5, turbo: 2, vitest: 2 },
    { cpus: 64, memoryGib: 125, runCpus: 16, turbo: 4, vitest: 4 },
    { cpus: 16, memoryGib: 10, runCpus: 4, turbo: 2, vitest: 2 },
  ])(
    "derives turbo $turbo x vitest $vitest from $cpus CPUs and $memoryGib GiB",
    ({ cpus, memoryGib, runCpus, turbo, vitest }) => {
      expect(deriveQualityHostBudget(cpus, memoryGib * GIB)).toMatchObject({
        source: "derived",
        runCpus,
        turboConcurrency: turbo,
        vitestMaxWorkers: vitest,
      });
    }
  );

  it("takes the turbo width and vitest workers from the derivation when nothing else names them", () => {
    const plan = resolveQualityConcurrencyPlan(localDetection(12, 48), {}, idle);
    expect(plan.rootTurbo).toBe(3);
    assertSome(plan.vitestMaxWorkers, 3);
    expect(plan.notes).toEqual([]);
  });

  it("clamps a self-contradicting host-budget file's Turbo width to its run CPUs, not an explicit one", () => {
    const contradictory = QualityHostBudgetFile.make({
      schema: "fleet-host-budget/v1",
      budget: { run_cpus: 2, turbo_concurrency: 5, vitest_max_workers: 1 },
    });
    const detection = localDetection(64, 125, O.some(contradictory));
    expect(resolveQualityConcurrencyPlan(detection, {}, idle).rootTurbo).toBe(2);
    expect(resolveQualityConcurrencyPlan(detection, { TURBO_CONCURRENCY: "8" }, idle).rootTurbo).toBe(8);
  });

  it("clamps a host-budget file's Vitest width so Turbo's width times it stays within its run CPUs", () => {
    const widthsOf = (budget: QualityHostBudgetFile["budget"]) => {
      const file = QualityHostBudgetFile.make({ schema: "fleet-host-budget/v1", budget });
      const plan = resolveQualityConcurrencyPlan(localDetection(64, 125, O.some(file)), {}, idle);
      return [plan.rootTurbo, O.getOrElse(plan.vitestMaxWorkers, () => 0)];
    };
    expect(widthsOf({ run_cpus: 10, turbo_concurrency: 3, vitest_max_workers: 3 })).toEqual([3, 3]);
    expect(widthsOf({ run_cpus: 10, turbo_concurrency: 3, vitest_max_workers: 8 })).toEqual([3, 3]);
    expect(widthsOf({ run_cpus: 2, turbo_concurrency: 5, vitest_max_workers: 4 })).toEqual([2, 1]);
    const file = QualityHostBudgetFile.make({
      schema: "fleet-host-budget/v1",
      budget: { run_cpus: 10, turbo_concurrency: 3, vitest_max_workers: 8 },
    });
    const explicit = resolveQualityConcurrencyPlan(
      localDetection(64, 125, O.some(file)),
      { VITEST_MAX_WORKERS: "8" },
      idle
    );
    assertSome(explicit.vitestMaxWorkers, 8);
  });

  it("prefers the host-budget file over the derivation", () => {
    const detection = localDetection(12, 48, O.some(fleetFile));
    assertSome(
      O.map(detection.hostBudget, (budget) => budget.source),
      "host-file"
    );
    const plan = resolveQualityConcurrencyPlan(detection, {}, idle);
    expect(plan.rootTurbo).toBe(2);
    assertSome(plan.vitestMaxWorkers, 3);
  });

  it("prefers the environment over the host-budget file, each width independently", () => {
    const detection = localDetection(12, 48, O.some(fleetFile));
    const turboOnly = resolveQualityConcurrencyPlan(detection, { TURBO_CONCURRENCY: "5" }, idle);
    expect(turboOnly.rootTurbo).toBe(5);
    assertSome(turboOnly.vitestMaxWorkers, 3);
    const vitestOnly = resolveQualityConcurrencyPlan(detection, { VITEST_MAX_WORKERS: "1" }, idle);
    expect(vitestOnly.rootTurbo).toBe(2);
    assertSome(vitestOnly.vitestMaxWorkers, 1);
  });

  it("ignores a malformed environment width with a note and keeps the host budget", () => {
    const plan = resolveQualityConcurrencyPlan(
      localDetection(12, 48),
      { TURBO_CONCURRENCY: "50%", VITEST_MAX_WORKERS: "0" },
      idle
    );
    expect(plan.rootTurbo).toBe(3);
    assertSome(plan.vitestMaxWorkers, 3);
    expect(plan.notes).toEqual([
      "[quality] Invalid TURBO_CONCURRENCY; expected a positive integer. Using the host budget.",
      "[quality] Invalid VITEST_MAX_WORKERS; expected a positive integer. Using the host budget.",
    ]);
  });

  it("bounds the lint and cheap-gate widths by the run CPUs unless an override pins them", () => {
    const small = resolveQualityConcurrencyPlan(localDetection(4, 15), {}, idle);
    expect(small).toMatchObject({ rootTurbo: 2, policyLint: 3, cheapGates: 3, prePushLanes: 1, oxlintThreads: 3 });
    const pinned = resolveQualityConcurrencyPlan(
      QualityProfileDetection.make({ ...localDetection(4, 15), hostRuns: 3 }),
      { BEEP_QUALITY_CHECK_CONCURRENCY: "6", BEEP_QUALITY_CHEAP_GATE_CONCURRENCY: "5" },
      idle
    );
    expect(pinned).toMatchObject({ policyLint: 6, cheapGates: 5 });
  });

  it("keeps the admission scaling on top of the host budget", () => {
    const plan = resolveQualityConcurrencyPlan(
      localDetection(64, 125),
      { TURBO_CONCURRENCY: "8" },
      QualityAdmissionLoad.makeOption({ activeTokens: 6, capacityTokens: 8 })
    );
    expect(plan.rootTurbo).toBe(3);
  });

  it("keeps the CI profile constants and gives CI no vitest worker count", () => {
    const plan = resolveQualityConcurrencyPlan(
      QualityProfileDetection.make({ ...ciDetection, hostRuns: 4 }),
      { TURBO_CONCURRENCY: "9", VITEST_MAX_WORKERS: "9" },
      QualityAdmissionLoad.makeOption({ activeTokens: 4, capacityTokens: 8 })
    );
    expect(plan).toMatchObject({
      profile: "ci",
      rootTurbo: 4,
      policyLint: 4,
      cheapGates: 4,
      prePushLanes: 1,
      oxlintThreads: 4,
      notes: [],
    });
    assertNone(ciDetection.hostBudget);
    assertNone(plan.vitestMaxWorkers);
    const step = boundedRootTurboStepForTesting("/repo", "test:unit", ["test"], [], plan);
    expect(A.filter(step.args, isConcurrencyArg)).toEqual(["--concurrency=4"]);
    expect(step.env?.VITEST_MAX_WORKERS).toBeUndefined();
  });

  it("keeps the caller's concurrency flag while passing the shared worker count", () => {
    const detection = QualityProfileDetection.make({ ...localDetection(12, 48), hostRuns: 4 });
    const plan = resolveQualityConcurrencyPlan(detection, { TURBO_CONCURRENCY: "3", VITEST_MAX_WORKERS: "3" }, idle);
    const step = boundedRootTurboStepForTesting("/repo", "test:unit", ["test"], ["--concurrency=1"], plan);
    expect(A.filter(step.args, isConcurrencyArg)).toEqual(["--concurrency=1"]);
    expect(step.env?.VITEST_MAX_WORKERS).toBe("1");
  });

  it.each([
    { runs: 2, turbo: 2, workers: 2 },
    { runs: 3, turbo: 2, workers: 1 },
    { runs: 4, turbo: 2, workers: 1 },
    { runs: 9, turbo: 2, workers: 1 },
  ])("shares a 3x3 budget across $runs runs as $turbo x $workers", ({ runs, turbo, workers }) => {
    const detection = QualityProfileDetection.make({ ...localDetection(12, 48), hostRuns: runs });
    const plan = resolveQualityConcurrencyPlan(detection, {}, idle);
    expect(plan.rootTurbo).toBe(turbo);
    assertSome(plan.vitestMaxWorkers, workers);
    expect(plan.notes).toEqual([
      `[quality] host runs: ${runs} quality or check runs share this host; widths take this run's part.`,
    ]);
  });

  it("preserves one-wide dimensions and omits the note when neither width changes", () => {
    const detection = QualityProfileDetection.make({ ...localDetection(12, 48), hostRuns: 3 });
    const plan = resolveQualityConcurrencyPlan(detection, { TURBO_CONCURRENCY: "1", VITEST_MAX_WORKERS: "1" }, idle);
    expect(plan.rootTurbo).toBe(1);
    assertSome(plan.vitestMaxWorkers, 1);
    expect(plan.notes).toEqual([]);
  });

  it("shares both fleet environment widths before admission lowers Turbo further", () => {
    const detection = QualityProfileDetection.make({ ...localDetection(12, 48), hostRuns: 2 });
    const env = { TURBO_CONCURRENCY: "8", VITEST_MAX_WORKERS: "8" };
    const share = resolveQualityConcurrencyPlan(detection, env, idle);
    expect(share.rootTurbo).toBe(6);
    assertSome(share.vitestMaxWorkers, 5);
    const admitted = resolveQualityConcurrencyPlan(
      detection,
      env,
      QualityAdmissionLoad.makeOption({ activeTokens: 3, capacityTokens: 8 })
    );
    expect(admitted.rootTurbo).toBe(4);
    assertSome(admitted.vitestMaxWorkers, 5);
  });

  it("keeps a synthetic detection without a Vitest width unshared", () => {
    const detection = QualityProfileDetection.make({
      ...localDetection(12, 48),
      hostBudget: O.none(),
      hostRuns: 2,
    });
    const plan = resolveQualityConcurrencyPlan(detection, {}, idle);
    expect(plan.rootTurbo).toBe(detection.config.turboConcurrency);
    assertNone(plan.vitestMaxWorkers);
    expect(plan.notes).toEqual([]);
  });

  it("passes the host turbo width explicitly and the vitest workers in the step environment", () => {
    const plan = resolveQualityConcurrencyPlan(localDetection(12, 48), {}, idle);
    const step = boundedRootTurboStepForTesting("/repo", "test:unit", ["test"], [], plan);
    expect(A.filter(step.args, isConcurrencyArg)).toEqual(["--concurrency=3"]);
    expect(step.env?.VITEST_MAX_WORKERS).toBe("3");
  });

  describe("host slots", () => {
    const hostLayer = Layer.mergeAll(MemoryFileSystem.layer, Path.layer);
    const budget = (pool: number) => ({ ...fleetFile.budget, agent_pool_cpus: pool });
    const peer = `${registry}/1-peer`;
    const joinSettled = Effect.fnUntraced(function* (pool: number) {
      const joining = yield* joinQualityHostRuns(testHome, budget(pool)).pipe(Effect.forkChild);
      yield* TestClock.adjust("100 millis");
      return yield* Fiber.join(joining);
    });
    const seedPeer = Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory(registry, { recursive: true });
      yield* fs.writeFileString(peer, "");
      yield* Effect.addFinalizer(() => fs.remove(peer, { force: true }).pipe(Effect.ignore));
      return fs;
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("admits two runs for twelve CPUs and reuses the holder without another registration", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const admitted = yield* joinSettled(12);
          expect(admitted).toEqual(holdsSlot);
          const holder = Bun.env[holderEnv];
          expect(holder).toContain(registry);
          const nested = yield* joinSettled(12);
          expect(nested).toEqual(holdsSlot);
          expect(Bun.env[holderEnv]).toBe(holder);
          const entries = yield* fs.readDirectory(registry);
          expect(entries).toHaveLength(2);
          yield* TestClock.adjust("5 minutes");
          const info = yield* fs.stat(O.getOrThrow(O.fromUndefinedOr(holder)));
          expect(O.getOrThrow(info.mtime).getTime()).toBe(300000);
          expect(O.getOrThrow(info.birthtime).getTime()).toBe(0);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("floors eleven CPUs to one slot, breaks ties by name and ignores later arrivals", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const waiting = yield* joinQualityHostRuns(testHome, budget(11)).pipe(Effect.forkChild);
          yield* TestClock.adjust("1 second");
          const queued = yield* fs.readDirectory(registry);
          expect(queued).toHaveLength(2);
          yield* fs.remove(peer);
          yield* fs.writeFileString(peer, "");
          yield* TestClock.adjust("5 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("interrupts a queued run and removes only its own file", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const waiting = yield* Effect.scoped(joinQualityHostRuns(testHome, budget(1))).pipe(Effect.forkChild);
          yield* TestClock.adjust("5 minutes");
          const queued = yield* fs.readDirectory(registry);
          expect(queued).toHaveLength(2);
          yield* Fiber.interrupt(waiting);
          const remaining = yield* fs.readDirectory(registry);
          expect(remaining).toEqual(["1-peer"]);
          yield* fs.remove(peer);
          const admitted = yield* joinSettled(1);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("skips dead and expired holders ahead of a single slot", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* fs.utimes(peer, -7201, -7201);
          const gone = `${registry}/${missingPid}-gone`;
          yield* fs.writeFileString(gone, "");
          yield* fs.utimes(gone, -10, -10);
          const admission = yield* joinSettled(6);
          const entries = yield* fs.readDirectory(registry);
          expect(admission).toEqual(holdsSlot);
          expect(entries).toHaveLength(1);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("starts with shared widths after an hour behind a live holder", () =>
        Effect.gen(function* () {
          yield* seedPeer;
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(Effect.forkChild);
          yield* TestClock.adjust("1 hour");
          const admission = yield* Fiber.join(waiting);
          expect(admission).toEqual(sharesWidths(2));
        })
      );
    });

    const ownFile = (fs: FileSystem.FileSystem) =>
      Effect.map(fs.readDirectory(registry), (names) =>
        O.getOrThrow(O.map(A.findFirst(names, Str.startsWith(`${process.pid}-`)), (name) => `${registry}/${name}`))
      );
    const parentPid = process.ppid;
    const seedParentPid = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, pid: number) {
      yield* fs.makeDirectory(`/proc/${process.pid}`, { recursive: true });
      yield* fs.writeFileString(`/proc/${process.pid}/status`, `PPid:\t${pid}\n`);
    });
    const seedNamespace = Effect.fnUntraced(function* (fs: FileSystem.FileSystem) {
      yield* fs.makeDirectory("/proc/self/ns", { recursive: true });
      yield* fs.symlink("pid:[1]", "/proc/self/ns/pid");
    });
    const statLine = (pid: number, start: number) => `${pid} (beep) S ${Str.repeat(18)("0 ")}${start} 0`;

    it.effect.prop(
      "reads back every host run record it can write",
      { record: QualityHostRunRecord },
      ({ record }) =>
        Effect.gen(function* () {
          const text = yield* encodeRecord(QualityHostRunRecord.make(record));
          const decoded = yield* S.decodeEffect(QualityHostRunRecordJson)(text);
          expect(decoded).toEqual(record);
        }),
      { arbitrary: { runs: 50, seed: 7 } }
    );

    const flakyFileSystem = (fs: FileSystem.FileSystem) => {
      const registryState = { unreadable: false, unreadableFile: "" };
      const flaky = FileSystem.make({
        ...fs,
        stat: (path) =>
          path === registryState.unreadableFile
            ? Effect.fail(PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method: "stat" }))
            : fs.stat(path),
        readDirectory: (path, options) => (registryState.unreadable ? Effect.never : fs.readDirectory(path, options)),
      });
      return { registryState, flaky };
    };

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("keeps its place through missed registry reads", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const { registryState, flaky } = flakyFileSystem(fs);
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, flaky),
            Effect.forkChild
          );
          yield* TestClock.adjust("290 seconds");
          registryState.unreadable = true;
          yield* TestClock.adjust("20 seconds");
          expect(waiting.pollUnsafe()).toBeUndefined();
          registryState.unreadable = false;
          yield* fs.remove(peer);
          yield* TestClock.adjust("10 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("waits behind a holder whose file cannot be read, even when its PID is not found here", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* fs.remove(peer);
          const { registryState, flaky } = flakyFileSystem(fs);
          const foreign = `${registry}/${missingPid}-foreign`;
          yield* fs.writeFileString(foreign, "");
          registryState.unreadableFile = foreign;
          yield* TestClock.adjust("1 second");
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, flaky),
            Effect.forkChild
          );
          yield* TestClock.adjust("10 minutes");
          expect(waiting.pollUnsafe()).toBeUndefined();
          yield* fs.remove(foreign);
          registryState.unreadableFile = "";
          yield* TestClock.adjust("10 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("takes no slot while its own file cannot be read", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const { registryState, flaky } = flakyFileSystem(fs);
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, flaky),
            Effect.forkChild
          );
          yield* TestClock.adjust("1 second");
          const names = yield* fs.readDirectory(registry);
          registryState.unreadableFile = O.getOrThrow(
            O.map(
              A.findFirst(names, (name) => name !== "1-peer"),
              (name) => `${registry}/${name}`
            )
          );
          yield* TestClock.adjust("20 seconds");
          expect(waiting.pollUnsafe()).toBeUndefined();
          yield* Fiber.interrupt(waiting);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("shares widths when the registry stays unreadable", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const { registryState, flaky } = flakyFileSystem(fs);
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, flaky),
            Effect.forkChild
          );
          yield* TestClock.adjust("1 second");
          registryState.unreadable = true;
          yield* TestClock.adjust("2 minutes");
          const admission = yield* Fiber.join(waiting);
          expect(admission).toEqual(sharesWidths(2));
        })
      );
    });

    const refusal = (tag: "NotFound" | "PermissionDenied") =>
      Effect.fail(PlatformError.systemError({ _tag: tag, module: "FileSystem", method: "stat" }));

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("counts undated births and unreadable peers, and leaves out vanished, undated and folder ones", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.makeDirectory(`${registry}/1-folder`, { recursive: true });
          yield* Effect.forEach(
            ["1-vanished", "1-undated", "1-unborn", "2147483646-locked"],
            (name) => fs.writeFileString(`${registry}/${name}`, ""),
            { concurrency: 1, discard: true }
          );
          const peers = FileSystem.make({
            ...fs,
            stat: Effect.fnUntraced(function* (path: string) {
              if (path === `${registry}/1-vanished`) return yield* refusal("NotFound");
              if (path === `${registry}/2147483646-locked`) return yield* refusal("PermissionDenied");
              const info = yield* fs.stat(path);
              if (path === `${registry}/1-undated`) return { ...info, mtime: O.none() };
              if (path === `${registry}/1-unborn`) return { ...info, birthtime: O.none() };
              return info;
            }),
          });
          const runs = yield* Effect.scoped(joinQualityHostRuns(testHome)).pipe(
            Effect.provideService(FileSystem.FileSystem, peers)
          );
          expect(runs).toEqual(sharesWidths(3));
        })
      );
    });

    const startsWithoutSlot = Effect.fnUntraced(function* (broken: FileSystem.FileSystem) {
      yield* swapHolderEnv(`${registry}/${missingPid}-stale`);
      const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
        Effect.provideService(FileSystem.FileSystem, broken),
        Effect.forkChild
      );
      yield* TestClock.adjust("50 seconds");
      expect(waiting.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust("10 seconds");
      const admission = yield* Fiber.join(waiting);
      expect(admission).toEqual(sharesWidths(2));
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("starts without a slot when its own registration keeps vanishing", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* startsWithoutSlot(
            FileSystem.make({
              ...fs,
              stat: (path) => (Str.includes(`/${process.pid}-`)(path) ? refusal("NotFound") : fs.stat(path)),
            })
          );
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("starts without a slot when its registration cannot be written", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* startsWithoutSlot(FileSystem.make({ ...fs, writeFile: () => refusal("PermissionDenied") }));
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("restores the caller's holder variable unless another run has changed it", () =>
        Effect.gen(function* () {
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              Bun.env[holderEnv] = "/elsewhere/1-caller";
            }),
            () =>
              Effect.sync(() => {
                delete Bun.env[holderEnv];
              })
          );
          yield* Effect.scoped(joinSettled(6));
          expect(Bun.env[holderEnv]).toBe("/elsewhere/1-caller");
          yield* Effect.scoped(
            Effect.andThen(
              joinSettled(6),
              Effect.sync(() => {
                Bun.env[holderEnv] = "/elsewhere/2-other";
              })
            )
          );
          expect(Bun.env[holderEnv]).toBe("/elsewhere/2-other");
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("recognizes an ancestor even without an inherited environment", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* fs.remove(peer);
          yield* seedParentPid(fs, parentPid);
          const parent = `${registry}/${parentPid}-parent`;
          yield* fs.writeFileString(parent, "");
          const inherited = yield* joinSettled(6);
          expect(inherited).toEqual(holdsSlot);
          expect(Bun.env[holderEnv]).toBe(parent);
          const child = yield* Effect.flatMap(ownFile(fs), (own) => readRecord(fs, own));
          expect(child.light).toBe(false);
          assertSome(child.slot, QualityHostRunSlot.make({ holder: `${parentPid}-parent`, born: 0 }));
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("queues behind PID 1 although every process descends from it", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* seedParentPid(fs, 1);
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(Effect.forkChild);
          yield* TestClock.adjust("10 seconds");
          expect(waiting.pollUnsafe()).toBeUndefined();
          yield* Fiber.interrupt(waiting);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("lets a run that never waits hold no slot", () =>
        Effect.gen(function* () {
          const light = yield* joinQualityHostRuns(testHome);
          expect(light).toEqual(sharesWidths(1));
          const heavy = yield* joinSettled(6);
          expect(heavy).toEqual(holdsSlot);
          yield* swapHolderEnv(undefined);
          yield* TestClock.adjust("1 second");
          const secondHeavy = yield* joinQualityHostRuns(testHome, budget(6)).pipe(Effect.forkChild);
          yield* TestClock.adjust("10 seconds");
          expect(secondHeavy.pollUnsafe()).toBeUndefined();
          const secondLight = yield* joinQualityHostRuns(testHome);
          expect(secondLight).toEqual(sharesWidths(4));
          yield* Fiber.interrupt(secondHeavy);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("nests a light run under a light parent and gives a heavy one its own slot", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const lightRecord = yield* encodeRecord(QualityHostRunRecord.make({ light: true }));
          yield* fs.writeFileString(peer, lightRecord);
          yield* swapHolderEnv(peer);
          const nestedLight = yield* Effect.scoped(
            Effect.gen(function* () {
              const admission = yield* joinQualityHostRuns(testHome);
              const child = yield* Effect.flatMap(ownFile(fs), (own) => readRecord(fs, own));
              return { admission, light: child.light };
            })
          );
          expect(nestedLight).toEqual({ admission: sharesWidths(1), light: true });
          const nestedHeavy = yield* joinSettled(6);
          expect(nestedHeavy).toEqual(holdsSlot);
          const own = yield* ownFile(fs);
          expect(Bun.env[holderEnv]).toBe(own);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("shares widths under a parent that holds no slot", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* TestClock.adjust("1 second");
          yield* fs.writeFileString(`${registry}/1-queued`, "");
          yield* swapHolderEnv(`${registry}/1-queued`);
          const nested = yield* joinSettled(6);
          expect(nested).toEqual(sharesWidths(2));
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("waits behind a live peer after its first registry read hangs", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const { registryState, flaky } = flakyFileSystem(fs);
          registryState.unreadable = true;
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, flaky),
            Effect.forkChild
          );
          yield* TestClock.adjust("3 seconds");
          registryState.unreadable = false;
          yield* TestClock.adjust("1 minute");
          expect(waiting.pollUnsafe()).toBeUndefined();
          yield* fs.remove(peer);
          yield* TestClock.adjust("5 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("keeps waiting when its own file expires or disappears", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(Effect.forkChild);
          yield* TestClock.adjust("1 second");
          const own = yield* ownFile(fs);
          yield* fs.utimes(own, -7201, -7201);
          yield* TestClock.adjust("5 seconds");
          const outlivesExpiry = yield* fs.exists(own);
          expect(outlivesExpiry).toBe(true);
          yield* fs.remove(own);
          yield* TestClock.adjust("5 seconds");
          expect(waiting.pollUnsafe()).toBeUndefined();
          const writtenAgain = yield* fs.exists(own);
          expect(writtenAgain).toBe(true);
          yield* fs.remove(peer);
          yield* TestClock.adjust("5 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("writes a lost file again while running and keeps its place ahead of later runs", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const admitted = yield* joinSettled(6);
          expect(admitted).toEqual(holdsSlot);
          const own = yield* ownFile(fs);
          yield* fs.remove(own);
          yield* TestClock.adjust("5 minutes");
          const record = yield* readRecord(fs, own);
          assertSome(record.slot, QualityHostRunSlot.make({ holder: Str.replace(`${registry}/`, "")(own), born: 0 }));
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("counts a foreign or undecodable registration as live until it expires", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* fs.remove(peer);
          yield* seedNamespace(fs);
          const foreign = `${registry}/${missingPid}-foreign`;
          const undecodable = `${registry}/${missingPid}-newer`;
          const foreignRecord = yield* encodeRecord(
            QualityHostRunRecord.make({ light: false, namespace: O.some("pid:[2]") })
          );
          yield* fs.writeFileString(foreign, foreignRecord);
          yield* fs.writeFileString(undecodable, '{"schema":"beep-host-run/v2"}');
          yield* swapHolderEnv(foreign);
          yield* TestClock.adjust("1 second");
          const waiting = yield* joinQualityHostRuns(testHome, budget(12)).pipe(Effect.forkChild);
          yield* TestClock.adjust("1 minute");
          expect(waiting.pollUnsafe()).toBeUndefined();
          const kept = yield* fs.readDirectory(registry);
          expect(kept).toHaveLength(3);
          yield* fs.utimes(foreign, -7201, -7201);
          yield* TestClock.adjust("5 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
          const foreignRemains = yield* fs.exists(foreign);
          expect(foreignRemains).toBe(false);
        })
      );
    });

    const seedRecordedParent = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, start: string) {
      yield* seedNamespace(fs);
      yield* seedParentPid(fs, parentPid);
      yield* fs.makeDirectory(`/proc/${parentPid}`, { recursive: true });
      yield* fs.writeFileString(`/proc/${parentPid}/stat`, statLine(parentPid, 222));
      yield* fs.makeDirectory(registry, { recursive: true });
      const parent = `${registry}/${parentPid}-parent`;
      const record = yield* encodeRecord(
        QualityHostRunRecord.make({ light: false, namespace: O.some("pid:[1]"), start: O.some(start) })
      );
      yield* fs.writeFileString(parent, record);
      return parent;
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("inherits from an ancestor whose recorded start time matches", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const parent = yield* seedRecordedParent(fs, "222");
          const admission = yield* joinSettled(6);
          expect(admission).toEqual(holdsSlot);
          expect(Bun.env[holderEnv]).toBe(parent);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("does not inherit from a process that reuses a registered PID", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const parent = yield* seedRecordedParent(fs, "111");
          yield* swapHolderEnv(parent);
          const admission = yield* joinSettled(6);
          expect(admission).toEqual(holdsSlot);
          expect(Bun.env[holderEnv]).toContain(`${registry}/${process.pid}-`);
          const parentRemains = yield* fs.exists(parent);
          expect(parentRemains).toBe(false);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("yields to a run born in the same clock tick whose name sorts first", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(Effect.forkChild);
          yield* TestClock.adjust("0 millis");
          yield* fs.writeFileString(peer, "");
          yield* TestClock.adjust("1 minute");
          expect(waiting.pollUnsafe()).toBeUndefined();
          yield* fs.remove(peer);
          yield* TestClock.adjust("5 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("gives no slot to a nested run that cannot register", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* swapHolderEnv(peer);
          const readOnly = FileSystem.make({ ...fs, writeFile: () => refusal("PermissionDenied") });
          const nested = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, readOnly)
          );
          expect(nested).toEqual(sharesWidths(2));
          yield* TestClock.adjust("5 minutes");
          const names = yield* fs.readDirectory(registry);
          expect(names).toEqual(["1-peer"]);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("keeps an empty file for ten seconds, since its run may not have written it yet", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* fs.remove(peer);
          const unwritten = `${registry}/${missingPid}-unwritten`;
          yield* fs.writeFileString(unwritten, "");
          yield* TestClock.adjust("1 second");
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(Effect.forkChild);
          yield* TestClock.adjust("8 seconds");
          expect(waiting.pollUnsafe()).toBeUndefined();
          const during = yield* fs.exists(unwritten);
          expect(during).toBe(true);
          yield* TestClock.adjust("3 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
          const after = yield* fs.exists(unwritten);
          expect(after).toBe(false);
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("registers a nested run again when its file is deleted as it is written", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* swapHolderEnv(peer);
          const deleted = yield* Ref.make(false);
          const deletesFirst = FileSystem.make({
            ...fs,
            writeFile: Effect.fnUntraced(function* (path, data, options) {
              yield* fs.writeFile(path, data, options);
              const again = yield* Ref.getAndSet(deleted, true);
              if (!again) yield* fs.remove(path);
            }),
          });
          const nested = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, deletesFirst),
            Effect.forkChild
          );
          yield* TestClock.adjust("1 second");
          expect(nested.pollUnsafe()).toBeUndefined();
          yield* TestClock.adjust("5 seconds");
          const admission = yield* Fiber.join(nested);
          expect(admission).toEqual(holdsSlot);
          const own = yield* ownFile(fs);
          const record = yield* readRecord(fs, own);
          assertSome(
            O.map(record.slot, (slot) => slot.holder),
            "1-peer"
          );
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("queues a nested run for its own slot when its parent exits before it registers", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          yield* swapHolderEnv(peer);
          const parentExits = FileSystem.make({
            ...fs,
            writeFile: (path, data, options) =>
              Effect.andThen(fs.remove(peer, { force: true }), fs.writeFile(path, data, options)),
          });
          const nested = yield* joinQualityHostRuns(testHome, budget(6)).pipe(
            Effect.provideService(FileSystem.FileSystem, parentExits),
            Effect.forkChild
          );
          yield* TestClock.adjust("1 second");
          expect(nested.pollUnsafe()).toBeUndefined();
          yield* TestClock.adjust("5 seconds");
          const admission = yield* Fiber.join(nested);
          expect(admission).toEqual(holdsSlot);
          const own = yield* ownFile(fs);
          expect(Bun.env[holderEnv]).toBe(own);
          const record = yield* readRecord(fs, own);
          assertSome(
            O.map(record.slot, (slot) => `${registry}/${slot.holder}`),
            own
          );
        })
      );
    });

    it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
      it.effect("keeps a killed holder's slot and place until its nested run exits", () =>
        Effect.gen(function* () {
          const fs = yield* seedPeer;
          const waiting = yield* joinQualityHostRuns(testHome, budget(6)).pipe(Effect.forkChild);
          yield* TestClock.adjust("1 second");
          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* swapHolderEnv(peer);
              const nested = yield* joinSettled(6);
              expect(nested).toEqual(holdsSlot);
              yield* fs.remove(peer);
              yield* TestClock.adjust("1 minute");
              expect(waiting.pollUnsafe()).toBeUndefined();
            })
          );
          yield* TestClock.adjust("5 seconds");
          const admitted = yield* Fiber.join(waiting);
          expect(admitted).toEqual(holdsSlot);
        })
      );
    });
  });

  it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "10 seconds" })((it) => {
    it.effect("counts a single run and removes its file when its scope closes", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* Effect.scoped(
          Effect.gen(function* () {
            const runs = yield* joinQualityHostRuns(testHome);
            expect(runs).toEqual(sharesWidths(1));
            const entries = yield* fs.readDirectory(registry);
            expect(entries).toHaveLength(1);
            const entry = O.getOrThrow(A.head(entries));
            expect(entry).toMatch(new RegExp(`^${process.pid}-[0-9a-z]+$`));
            const record = yield* readRecord(fs, `${registry}/${entry}`);
            expect(record).toEqual(QualityHostRunRecord.make({ light: true }));
          })
        );
        const remaining = yield* fs.readDirectory(registry);
        expect(remaining).toEqual([]);
      })
    );

    it.effect(
      "counts a live peer and a refused probe, removes dead and expired entries, and leaves unrecognized names alone",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const peer = `${process.pid}-peer`;
          const expired = `${registry}/${process.pid}-expired`;
          yield* fs.makeDirectory(registry, { recursive: true });
          yield* fs.writeFileString(`${registry}/${peer}`, "");
          const gone = `${registry}/${missingPid}-gone`;
          yield* fs.writeFileString(gone, "");
          yield* fs.utimes(gone, -10, -10);
          yield* fs.writeFileString(`${registry}/1-refused`, "");
          yield* fs.writeFileString(`${registry}/not-a-run`, "");
          yield* fs.writeFileString(`${registry}/ ${process.pid}-padded`, "");
          yield* fs.writeFileString(expired, "");
          yield* fs.utimes(expired, -7_201, -7_201);
          const runs = yield* Effect.scoped(joinQualityHostRuns(testHome));
          const remaining = yield* fs.readDirectory(registry);
          expect(runs).toEqual(sharesWidths(3));
          expect(A.sort(remaining, Order.String)).toEqual(
            A.sort([` ${process.pid}-padded`, "1-refused", peer, "not-a-run"], Order.String)
          );
        })
    );

    it.effect("falls back to one run when the registry cannot be created", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const blockedHome = "/home/bob";
        const blockedRegistry = `${blockedHome}/.cache/beep/host-runs`;
        yield* fs.makeDirectory(`${blockedHome}/.cache/beep`, { recursive: true });
        yield* fs.writeFileString(blockedRegistry, "blocked");
        const runs = yield* Effect.scoped(joinQualityHostRuns(blockedHome));
        const blocker = yield* fs.readFileString(blockedRegistry);
        expect(runs).toEqual(sharesWidths(1));
        expect(blocker).toBe("blocked");
      })
    );

    it.effect("reads a valid host-budget file and ignores a missing or invalid one", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const file = path.join("/home/ada", QUALITY_HOST_BUDGET_FILE);
        const missing = yield* readQualityHostBudgetFile("/home/ada");
        assertNone(missing);
        yield* fs.makeDirectory(file, { recursive: true });
        const directory = yield* readQualityHostBudgetFile("/home/ada");
        assertNone(directory);
        yield* fs.remove(file, { recursive: true });
        yield* fs.makeDirectory(path.dirname(file), { recursive: true });
        yield* fs.writeFileString(file, "{not json");
        const malformed = yield* readQualityHostBudgetFile("/home/ada");
        assertNone(malformed);
        yield* fs.writeFileString(file, '{"schema":"fleet-host-budget/v1","budget":{"turbo_concurrency":0}}');
        const invalid = yield* readQualityHostBudgetFile("/home/ada");
        assertNone(invalid);
        yield* fs.writeFileString(file, `${fleetFileText}${Str.repeat(64 * 1024)(" ")}`);
        const oversized = yield* readQualityHostBudgetFile("/home/ada");
        assertNone(oversized);
        yield* fs.writeFileString(file, fleetFileText);
        const decoded = yield* readQualityHostBudgetFile("/home/ada");
        assertSome(
          O.map(decoded, (value) => value.budget.turbo_concurrency),
          3
        );
      })
    );
  });

  it.layer(Path.layer)((it) => {
    it.effect("takes one run and still exits when the registry folder stops answering", () =>
      Effect.gen(function* () {
        const stalledFileSystem = FileSystem.makeNoop({
          makeDirectory: () => Effect.never,
          remove: () => Effect.never,
        });
        const advancingClock = yield* TestClock.adjust("5 seconds").pipe(Effect.forkChild);
        const runs = yield* joinQualityHostRuns("/home/alice").pipe(
          Effect.scoped,
          Effect.provideService(FileSystem.FileSystem, stalledFileSystem)
        );
        yield* Fiber.join(advancingClock);
        expect(runs).toEqual(sharesWidths(1));
      })
    );
  });

  describe("coverage and SQL integration steps", () => {
    const withEnvVars = <A>(vars: Readonly<Record<string, string | undefined>>, use: () => A): A => {
      const names = [
        "CI",
        "GITHUB_ACTIONS",
        "CONTINUOUS_INTEGRATION",
        "TURBO_CONCURRENCY",
        "VITEST_MAX_WORKERS",
      ] as const;
      const previous = A.map(names, (name) => [name, Bun.env[name]] as const);
      const assign = (name: string, value: string | undefined) => {
        if (value === undefined) {
          delete Bun.env[name];
        } else {
          Bun.env[name] = value;
        }
      };
      A.forEach(names, (name) => assign(name, vars[name]));
      try {
        return use();
      } finally {
        A.forEach(previous, ([name, value]) => assign(name, value));
      }
    };
    const smallHost = { CI: undefined, TURBO_CONCURRENCY: "2", VITEST_MAX_WORKERS: "1" };
    const hosted = { CI: "true", TURBO_CONCURRENCY: "2", VITEST_MAX_WORKERS: "1" };
    const sqlStep = () =>
      sqlIntegrationStepForTesting("/repo", [], { connectionUri: "postgres://127.0.0.1:5432/test" });

    it("lowers the local coverage widths to the budget and passes the Vitest worker count", () => {
      withEnvVars(smallHost, () => {
        const coverage = coverageStepForTesting("/repo", []);
        expect(A.filter(coverage.args, isConcurrencyArg)).toEqual(["--concurrency=2"]);
        expect(coverage.env?.VITEST_MAX_WORKERS).toBe("1");
        expect([coverage.env?.CI, coverage.env?.BEEP_VITEST_MAX_WORKERS_PLANNED]).toEqual(["true", "1"]);
        const [prebuild, ...shards] = coverageFullStepsForTesting("/repo", ["@beep/types", "@beep/utils"], []);
        expect(A.filter(prebuild.args, isConcurrencyArg)).toEqual(["--concurrency=2"]);
        A.forEach(shards, (shard) => expect(shard.env?.VITEST_MAX_WORKERS).toBe("1"));
        expect(sqlStep().env?.VITEST_MAX_WORKERS).toBe("1");
      });
    });

    it("bounds the local coverage widths by the plan the root task resolved, host-budget file included", () => {
      const plan = resolveQualityConcurrencyPlan(localDetection(64, 125, O.some(fleetFile)), {}, idle);
      withEnvVars({ CI: undefined, TURBO_CONCURRENCY: undefined, VITEST_MAX_WORKERS: undefined }, () => {
        const [prebuild, ...shards] = coverageFullStepsForTesting("/repo", ["@beep/types", "@beep/utils"], [], plan);
        expect(A.filter(prebuild.args, isConcurrencyArg)).toEqual(["--concurrency=2"]);
        expect(A.isReadonlyArrayNonEmpty(shards)).toBe(true);
        A.forEach(shards, (shard) => expect(shard.env?.VITEST_MAX_WORKERS).toBe("3"));
      });
    });

    it("leaves the CI coverage and SQL integration steps unchanged", () => {
      withEnvVars(hosted, () => {
        const coverage = coverageStepForTesting("/repo", []);
        expect(A.filter(coverage.args, isConcurrencyArg)).toEqual(["--concurrency=4"]);
        expect(coverage.env?.VITEST_MAX_WORKERS).toBeUndefined();
        expect(coverage.env?.BEEP_VITEST_MAX_WORKERS_PLANNED).toBeUndefined();
        const [prebuild, ...shards] = coverageFullStepsForTesting("/repo", ["@beep/types", "@beep/utils"], []);
        expect(A.filter(prebuild.args, isConcurrencyArg)).toEqual(["--concurrency=4"]);
        A.forEach(shards, (shard) => expect(shard.env?.VITEST_MAX_WORKERS).toBeUndefined());
        expect(sqlStep().env?.VITEST_MAX_WORKERS).toBeUndefined();
      });
    });
  });

  describe("the shared Vitest configuration", () => {
    const SHARED = new URL("../../../../../vitest.shared.ts", import.meta.url);
    const CI_SIGNALS = [
      "CI",
      "GITHUB_ACTIONS",
      "CONTINUOUS_INTEGRATION",
      "BEEP_VITEST_DOCTEST",
      "VITEST_MAX_WORKERS",
      "BEEP_VITEST_MAX_WORKERS_PLANNED",
    ];
    const decodeSharedProbe = S.decodeUnknownEffect(SharedProbeFromJson);
    const readShared = Effect.fnUntraced(function* (vars: Readonly<Record<string, string>>) {
      const probe = [
        `const shared = await import("${SHARED.href}");`,
        `const reloaded = await import("${SHARED.href}?reload=1");`,
        "process.stdout.write(JSON.stringify({",
        "  maxWorkers: shared.default.test?.maxWorkers ?? null,",
        "  bounded: shared.boundVitestMaxWorkers(8),",
        "  reloadedMaxWorkers: reloaded.default.test?.maxWorkers ?? null,",
        "  reloadedBounded: reloaded.boundVitestMaxWorkers(8),",
        "  env: process.env.VITEST_MAX_WORKERS ?? null,",
        "}));",
      ];
      const inherited = R.filter(Bun.env, (_, name) => !A.contains(CI_SIGNALS, name));
      const result = Bun.spawnSync({
        cmd: ["bun", "-e", A.join(probe, "\n")],
        cwd: import.meta.dirname,
        env: { ...inherited, ...vars },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(result.success, Str.slice(0, 2000)(result.stderr.toString())).toBe(true);
      return yield* decodeSharedProbe(result.stdout.toString());
    });

    it.effect(
      "takes a local VITEST_MAX_WORKERS as the default and a cap, keeps it across a config reload, then clears it",
      () =>
        Effect.gen(function* () {
          const local = yield* readShared({ VITEST_MAX_WORKERS: "2" });
          expect(local).toEqual({ maxWorkers: 2, bounded: 2, reloadedMaxWorkers: 2, reloadedBounded: 2, env: null });
        }),
      { timeout: 60_000 }
    );

    it.effect(
      "keeps a planned VITEST_MAX_WORKERS under the CI signals local coverage pins, on a reload too",
      () =>
        Effect.gen(function* () {
          const coverage = yield* readShared({
            CI: "true",
            GITHUB_ACTIONS: "true",
            VITEST_MAX_WORKERS: "2",
            BEEP_VITEST_MAX_WORKERS_PLANNED: "1",
          });
          expect(coverage).toEqual({ maxWorkers: 2, bounded: 2, reloadedMaxWorkers: 2, reloadedBounded: 2, env: null });
        }),
      { timeout: 60_000 }
    );

    it.effect(
      "ignores an inherited VITEST_MAX_WORKERS under CI, on a reload too, and still clears it",
      () =>
        Effect.gen(function* () {
          const ci = yield* readShared({ CI: "true", VITEST_MAX_WORKERS: "2" });
          expect(ci).toEqual({ maxWorkers: null, bounded: 8, reloadedMaxWorkers: null, reloadedBounded: 8, env: null });
          const actions = yield* readShared({ GITHUB_ACTIONS: "true", VITEST_MAX_WORKERS: "2" });
          expect(actions).toEqual({
            maxWorkers: null,
            bounded: 8,
            reloadedMaxWorkers: null,
            reloadedBounded: 8,
            env: null,
          });
        }),
      { timeout: 60_000 }
    );
  });
});
