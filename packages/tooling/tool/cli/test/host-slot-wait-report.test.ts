import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { QualityHostRunRecord, QualityHostRunRecordJson, QualityHostRunSlot } from "@beep/repo-cli/commands/Quality";
import { joinQualityHostRuns, slotHolderQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality";
import { describe, expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";

const testHome = "/home/ada";
const registry = `${testHome}/.cache/beep/host-runs`;
const holderPid = process.ppid;
const budget = { run_cpus: 6, turbo_concurrency: 2, vitest_max_workers: 3, agent_pool_cpus: 6 };
const encodeRecord = S.encodeEffect(QualityHostRunRecordJson);
const decodeRecord = S.decodeUnknownEffect(QualityHostRunRecordJson);
const hostLayer = Layer.mergeAll(MemoryFileSystem.layer, Path.layer);
const recorded = QualityHostRunRecord.make({
  light: false,
  namespace: O.some("pid:[1]"),
  start: O.some("222"),
  since: O.some(0),
});

const seedHolder = Effect.fnUntraced(function* (name: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(registry, { recursive: true });
  yield* fs.makeDirectory("/proc/self/ns", { recursive: true });
  yield* fs.symlink("pid:[1]", "/proc/self/ns/pid");
  yield* fs.makeDirectory(`/proc/${holderPid}`, { recursive: true });
  yield* fs.writeFileString(`/proc/${holderPid}/stat`, `${holderPid} (bun) S ${Str.repeat(18)("0 ")}222 0`);
  yield* fs.writeFileString(`${registry}/${name}`, text);
  return fs;
});

const waitingLines = Effect.fnUntraced(function* (waitsFor?: string) {
  const waiting = yield* joinQualityHostRuns(testHome, budget, waitsFor).pipe(Effect.forkChild);
  yield* TestClock.adjust("6 minutes");
  yield* Fiber.interrupt(waiting);
  const lines = yield* TestConsole.warnLines;
  return A.map(lines, String);
});

describe("the line a run prints while it waits for a host slot", () => {
  it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
    it.effect("names what waits, which command holds the slot, where it runs and for how long", () =>
      Effect.gen(function* () {
        const text = yield* encodeRecord(recorded);
        const fs = yield* seedHolder(`${holderPid}-holder`, text);
        yield* fs.writeFileString(`/proc/${holderPid}/cmdline`, "bun\0/repo/src/bin.ts\0yeet\0final-check\0");
        yield* fs.symlink("/worktrees/demo-lane", `/proc/${holderPid}/cwd`);
        const lines = yield* waitingLines("final-check lint");
        const holder = `PID ${holderPid} (bun bin.ts yeet final-check, in demo-lane)`;
        expect(lines[0]).toBe(
          `[quality] final-check lint is waiting for host slot (1 ahead, limit 1, waited 0s); held by ${holder} for 0s.`
        );
        expect(lines[1]).toBe(
          `[quality] final-check lint is waiting for host slot (1 ahead, limit 1, waited 5m); held by ${holder} for 5m.`
        );
      })
    );
  });

  it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
    it.effect("names the PID alone when the holder's command cannot be read", () =>
      Effect.gen(function* () {
        const text = yield* encodeRecord(recorded);
        yield* seedHolder(`${holderPid}-holder`, text);
        const lines = yield* waitingLines();
        expect(lines[0]).toBe(
          `[quality] waiting for host slot (1 ahead, limit 1, waited 0s); held by PID ${holderPid} for 0s.`
        );
      })
    );
  });

  it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
    it.effect("says when a holder registered if it never recorded taking the slot", () =>
      Effect.gen(function* () {
        const slot = QualityHostRunSlot.makeOption({ holder: `${holderPid}-holder`, born: 1000 });
        const queued = QualityHostRunRecord.make({ ...recorded, since: O.none(), slot });
        yield* TestClock.adjust("1 minute");
        const text = yield* encodeRecord(queued);
        yield* seedHolder(`${holderPid}-holder`, text);
        const lines = yield* waitingLines();
        expect(lines[0]).toContain(`held by PID ${holderPid} registered 59s ago.`);
      })
    );
  });

  it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
    it.effect("records when a run took its slot, and keeps its place in the queue", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* TestClock.adjust("7 seconds");
        const joining = yield* joinQualityHostRuns(testHome, budget).pipe(Effect.forkChild);
        yield* TestClock.adjust("100 millis");
        const admission = yield* Fiber.join(joining);
        expect(admission.admitted).toBe(true);
        const names = yield* fs.readDirectory(registry);
        expect(names).toHaveLength(1);
        const name = O.getOrThrow(A.head(names));
        const record = yield* Effect.flatMap(fs.readFileString(`${registry}/${name}`), decodeRecord);
        assertSome(record.since, 7050);
        assertSome(record.slot, QualityHostRunSlot.make({ holder: name, born: 7000 }));
      })
    );
  });

  it.layer(hostLayer, { timeout: "10 seconds" })((it) => {
    it.effect("plans a slot holder's widths without registering a run", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const plan = yield* slotHolderQualityConcurrencyPlan(testHome);
        expect(plan.rootTurbo).toBeGreaterThan(0);
        const registered = yield* fs.exists(registry);
        expect(registered).toBe(false);
      })
    );
  });
});
