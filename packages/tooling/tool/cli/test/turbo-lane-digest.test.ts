import { QualityTaskFailed } from "@beep/repo-cli/commands/Quality";
import {
  appendTurboLaneLedger,
  closeTurboLaneLedger,
  foldTurboLaneDigests,
  QualityTaskStep,
  readTurboLaneDigest,
  readTurboLaneLedger,
  recordTurboLaneLedgerRowForTesting,
  resolveLaneInputDigestForTesting,
  TURBO_LANE_LEDGER_ENV,
  TurboLaneDigest,
  TurboRunSummary,
  TurboSummaryTask,
  turboLaneDigestFromSummary,
} from "@beep/repo-cli/test/Quality";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, notDeepStrictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { constant, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";

type StreamingStepOutcome = Parameters<typeof resolveLaneInputDigestForTesting>[0];
const encodeSummary = S.encodeEffect(S.fromJsonString(TurboRunSummary));
const decodeSummary = S.decodeEffect(S.fromJsonString(TurboRunSummary));
const summaryEquivalent = S.toEquivalence(TurboRunSummary);

const task = (taskId: string, hash: string, status: "HIT" | "MISS", exitCode: number | null = 0) =>
  TurboSummaryTask.make({
    taskId,
    task: Str.slice(O.getOrElse(Str.indexOf("#")(taskId), constant(-1)) + 1)(taskId),
    hash,
    cache: { status },
    ...(status === "HIT" ? {} : { execution: { exitCode } }),
  });

const summary = (id: string, startTime: number, tasks: ReadonlyArray<TurboSummaryTask>) =>
  TurboRunSummary.make({ id, execution: { startTime, endTime: startTime + 10, exitCode: 0 }, tasks });

describe("Turbo lane digests", () => {
  it.effect.prop(
    "round-trips run summaries through JSON",
    [Arbitrary.schema(TurboRunSummary)],
    Effect.fnUntraced(function* ([value]) {
      const encoded = yield* encodeSummary(value);
      const decoded = yield* decodeSummary(encoded);
      expect(summaryEquivalent(decoded, value)).toBe(true);
      const encodedSummary = yield* encodeSummary(decoded);
      expect(encodedSummary).toBe(encoded);
    }),
    { arbitrary: fcRuns(25) }
  );

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))((it) => {
    it.effect(
      "folds selected task hashes by bare name, independent of row order",
      Effect.fnUntraced(function* () {
        const rows = [
          task("//#lint:circular", "a1", "MISS"),
          task("@beep/schema#lint:deprecated-apis", "b2", "HIT"),
          task("//#lint:typos", "c3", "MISS"),
        ];
        const forward = yield* turboLaneDigestFromSummary(summary("run", 100, rows), [
          "lint:circular",
          "lint:deprecated-apis",
        ]);
        const reversed = yield* turboLaneDigestFromSummary(summary("run", 100, A.reverse(rows)), [
          "lint:deprecated-apis",
          "lint:circular",
        ]);
        forward.pipe(O.isSome, assertTrue);
        if (O.isSome(forward) && O.isSome(reversed)) {
          expect(forward.value.digest).toBe(reversed.value.digest);
          expect(A.map(forward.value.tasks, (row) => row.taskId)).toEqual([
            "//#lint:circular",
            "@beep/schema#lint:deprecated-apis",
          ]);
          expect(forward.value.summaryIds).toEqual(["run"]);
        }
        const everything = yield* turboLaneDigestFromSummary(summary("run", 100, rows), []);
        assertSome(
          O.map(everything, (digest) => A.length(digest.tasks)),
          3
        );
        notDeepStrictEqual(
          O.map(everything, (digest) => digest.digest),
          O.map(forward, (digest) => digest.digest)
        );
      })
    );
  });

  // TTC ruling 72: a selected task folds whatever its exit code, so a red run records the key a
  // green run of the same inputs records; only a selection that matched nothing folds to None.
  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer), { timeout: "30 seconds" })("red-run folding", (it) => {
    it.effect(
      "folds a failed task's hash as an observation and refuses only an empty selection",
      Effect.fnUntraced(function* () {
        const red = [task("//#lint:circular", "a1", "MISS", 1), task("//#lint:typos", "c3", "MISS")];
        const green = [task("//#lint:circular", "a1", "MISS"), task("//#lint:typos", "c3", "HIT")];
        const names = ["lint:circular", "lint:typos"];
        const turboLaneDigestFromSummary1 = yield* turboLaneDigestFromSummary(summary("green", 100, green), names);
        const greenDigest = yield* Effect.fromOption(turboLaneDigestFromSummary1);
        const redDigest = yield* turboLaneDigestFromSummary(summary("red", 200, red), names);
        assertSome(
          O.map(redDigest, (digest) => digest.digest),
          greenDigest.digest
        );
        assertSome(
          O.map(redDigest, (digest) => digest.summaryIds),
          ["red"]
        );
        const turboLaneDigestFromSummary2 = yield* turboLaneDigestFromSummary(summary("red", 200, red), [
          "lint:missing",
        ]);
        assertNone(turboLaneDigestFromSummary2);
      })
    );
  });

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer), { timeout: "30 seconds" })("fresh summaries", (it) => {
    it.effect(
      "reads only summaries the attempt wrote and skips unreadable files",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "turbo-lane-digest-" });
        const runs = path.join(root, ".turbo", "runs");
        yield* fs.makeDirectory(runs, { recursive: true });
        const startedAt = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-09-12T04:00:00.000Z"));
        const write = (name: string, value: TurboRunSummary) =>
          Effect.flatMap(encodeSummary(value), (text) => fs.writeFileString(path.join(runs, name), text));
        yield* write("stale.json", summary("stale", startedAt - 5_000, [task("//#lint:circular", "old", "MISS")]));
        yield* write("fresh.json", summary("fresh", startedAt + 1_000, [task("//#lint:circular", "new", "MISS")]));
        yield* write(
          "newest-red.json",
          summary("red", startedAt + 2_000, [task("//#lint:circular", "bad", "MISS", 2)])
        );
        yield* fs.writeFileString(path.join(runs, "broken.json"), "{not json");

        // TTC ruling 72: the newest fresh summary's hash wins even when that run was red.
        const digest = yield* readTurboLaneDigest(root, "2026-09-12T04:00:00.000Z", ["lint:circular"]);
        assertSome(
          O.map(digest, (value) => A.map(value.tasks, (row) => `${row.taskId}=${row.hash}`)),
          ["//#lint:circular=bad"]
        );
        yield* fs.remove(path.join(runs, "newest-red.json"));
        const folded = yield* readTurboLaneDigest(root, "2026-09-12T04:00:00.000Z", ["lint:circular"]);
        assertSome(
          O.map(folded, (value) => value.summaryIds),
          ["fresh"]
        );
        assertSome(
          O.map(folded, (value) => A.map(value.tasks, (row) => row.hash)),
          ["new"]
        );

        const beforeAny = yield* readTurboLaneDigest(root, "2026-09-12T05:00:00.000Z", ["lint:circular"]);
        assertNone(beforeAny);
        const unparseable = yield* readTurboLaneDigest(root, "not-a-timestamp", ["lint:circular"]);
        assertNone(unparseable);

        const noRuns = yield* readTurboLaneDigest(path.join(root, "elsewhere"), "2026-09-12T04:00:00.000Z", []);
        assertNone(noRuns);

        yield* write(
          "second.json",
          summary("second", startedAt + 3_000, [
            task("//#lint:circular", "newer", "HIT"),
            task("//#lint:typos", "t1", "MISS"),
          ])
        );
        const every = yield* readTurboLaneDigest(root, "2026-09-12T04:00:00.000Z", []);
        assertSome(
          O.map(every, (value) => value.summaryIds),
          ["fresh", "second"]
        );
        assertSome(
          O.map(every, (value) => A.map(value.tasks, (row) => `${row.taskId}=${row.hash}`)),
          ["//#lint:circular=newer", "//#lint:typos=t1"]
        );
      })
    );
  });

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))((it) => {
    it.effect(
      "does not read historical summaries when collecting a new lane digest",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "turbo-lane-history-" });
        const runs = path.join(root, ".turbo", "runs");
        yield* fs.makeDirectory(runs, { recursive: true });
        const stalePath = path.join(runs, "stale.json");
        const freshPath = path.join(runs, "fresh.json");
        yield* fs.writeFileString(stalePath, "historical output must not be read");
        yield* fs.utimes(stalePath, 1, 1);
        yield* encodeSummary(summary("fresh", 1_789_185_601_000, [task("//#lint:circular", "new", "MISS")])).pipe(
          Effect.flatMap((text) => fs.writeFileString(freshPath, text))
        );
        // Include a same-second write even when the filesystem rounds its mtime.
        yield* fs.utimes(freshPath, 1_789_185_600, 1_789_185_600);
        const reads = yield* Ref.make(A.empty<string>());
        const digest = yield* readTurboLaneDigest(root, "2026-09-12T04:00:00.500Z", ["lint:circular"]).pipe(
          Effect.provideService(FileSystem.FileSystem, {
            ...fs,
            readFileString: (file, ...args) =>
              fs.readFileString(file, ...args).pipe(Effect.tap(() => Ref.update(reads, A.append(file)))),
          })
        );
        const got = yield* Ref.get(reads);
        expect(got).toEqual([freshPath]);
        assertSome(
          O.map(digest, (value) => value.summaryIds),
          ["fresh"]
        );
      })
    );
  });

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))((it) => {
    it.effect(
      "folds declared digests newest-per-task and round-trips the wrapper lane ledger",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "turbo-lane-ledger-" });
        const ledger = path.join(root, "nested", "lane.jsonl");
        const readTurboLaneLedger3 = yield* readTurboLaneLedger(ledger);
        assertNone(readTurboLaneLedger3);
        const foldTurboLaneDigests4 = yield* foldTurboLaneDigests([]);
        assertNone(foldTurboLaneDigests4);

        const row = (taskId: string, hash: string, cacheStatus: "HIT" | "MISS") => ({ taskId, hash, cacheStatus });
        const first = TurboLaneDigest.make({
          digest: "a",
          summaryIds: ["run-1"],
          tasks: [row("//#lint:circular", "h1", "MISS")],
        });
        const second = TurboLaneDigest.make({
          digest: "b",
          summaryIds: ["run-2"],
          tasks: [row("//#lint:circular", "h2", "HIT"), row("//#lint:typos", "t1", "MISS")],
        });
        yield* appendTurboLaneLedger(ledger, first);
        yield* appendTurboLaneLedger(ledger, second);
        // Unclosed ledgers read as none: the child may still be declaring, or it died mid-way.
        const readTurboLaneLedger5 = yield* readTurboLaneLedger(ledger);
        assertNone(readTurboLaneLedger5);
        yield* closeTurboLaneLedger(ledger, 2);
        const folded = yield* readTurboLaneLedger(ledger);
        assertSome(
          O.map(folded, (value) => value.summaryIds),
          ["run-1", "run-2"]
        );
        assertSome(
          O.map(folded, (value) => A.map(value.tasks, (task) => `${task.taskId}=${task.hash}`)),
          ["//#lint:circular=h2", "//#lint:typos=t1"]
        );
        const expectation = expect(folded);
        const foldTurboLaneDigests1 = yield* foldTurboLaneDigests([first, second]);
        expectation.toEqual(foldTurboLaneDigests1);
        // A close record naming more attempts than declarations marks a lost declaration.
        yield* closeTurboLaneLedger(ledger, 1);
        const readTurboLaneLedger6 = yield* readTurboLaneLedger(ledger);
        assertNone(readTurboLaneLedger6);

        yield* fs.writeFileString(ledger, "{not json\n", { flag: "a" });
        (yield* Effect.exit(readTurboLaneLedger(ledger))).pipe(Exit.isFailure, assertTrue);
      })
    );
  });

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))((it) => {
    it.effect(
      "hands a wrapper lane its ledger and folds only what the child declared",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "turbo-lane-handoff-" });
        const runs = path.join(root, ".turbo", "runs");
        yield* fs.makeDirectory(runs, { recursive: true });
        const startedAtIso = "2026-09-12T04:00:00.000Z";
        const startedAt = DateTime.toEpochMillis(DateTime.makeUnsafe(startedAtIso));
        const write = (name: string, value: TurboRunSummary) =>
          Effect.flatMap(encodeSummary(value), (text) => fs.writeFileString(path.join(runs, name), text));
        // The child's own direct step shares `.turbo/runs` with a concurrent lane whose task failed.
        yield* write("own.json", summary("own", startedAt + 1_000, [task("//#lint:typos", "mine", "MISS")]));
        yield* write(
          "other.json",
          summary("other", startedAt + 1_500, [task("//#lint:circular", "theirs", "MISS", 1)])
        );

        const ledger = path.join(root, "lane-a", "ledger.jsonl");
        const outcome = (step: QualityTaskStep): StreamingStepOutcome => ({
          durationMs: 1,
          startedAt: startedAtIso,
          endedAt: "2026-09-12T04:00:05.000Z",
          failure: O.none(),
          step,
        });
        const child = QualityTaskStep.make({
          label: "ci:lint",
          command: "bunx",
          args: ["turbo", "run", "lint:typos", "--summarize"],
          cwd: root,
        });
        const recordTurboLaneLedgerRowForTesting7 = yield* recordTurboLaneLedgerRowForTesting(O.none(), outcome(child));
        assertNone(recordTurboLaneLedgerRowForTesting7);
        const exists8 = yield* fs.exists(ledger);
        expect(exists8).toBe(false);
        const unmatched = QualityTaskStep.make({
          label: "ci:lint",
          command: "bunx",
          args: ["turbo", "run", "lint:nothing-ran", "--summarize"],
          cwd: root,
        });
        // An attempted declaration with no matching summary is reported, not silently skipped.
        const recordTurboLaneLedgerRowForTesting9 = yield* recordTurboLaneLedgerRowForTesting(
          O.some(ledger),
          outcome(unmatched)
        );
        assertSome(recordTurboLaneLedgerRowForTesting9, false);
        const exists10 = yield* fs.exists(ledger);
        expect(exists10).toBe(false);
        const recordTurboLaneLedgerRowForTesting11 = yield* recordTurboLaneLedgerRowForTesting(
          O.some(ledger),
          outcome(child)
        );
        assertSome(recordTurboLaneLedgerRowForTesting11, true);
        // A digest that cannot be appended (the ledger directory is a file) is an attempt that did not land.
        const unwritable = path.join(runs, "own.json", "nested", "ledger.jsonl");
        const recordTurboLaneLedgerRowForTesting12 = yield* recordTurboLaneLedgerRowForTesting(
          O.some(unwritable),
          outcome(child)
        );
        assertSome(recordTurboLaneLedgerRowForTesting12, false);
        yield* closeTurboLaneLedger(ledger, 1);
        const declared = yield* readTurboLaneLedger(ledger);
        assertSome(
          O.map(declared, (value) => A.map(value.tasks, (row) => `${row.taskId}=${row.hash}`)),
          ["//#lint:typos=mine"]
        );

        const wrapperArgs = ["run", "beep", "ci", "lane", "lint"];
        const wrapper = QualityTaskStep.make({
          label: "quality:lint",
          command: "bun",
          args: wrapperArgs,
          cwd: root,
          env: { [TURBO_LANE_LEDGER_ENV]: ledger },
        });
        const declaredDigest = pipe(
          declared,
          O.map((value) => value.digest),
          O.getOrThrow
        );
        const resolved = yield* resolveLaneInputDigestForTesting(outcome(wrapper), O.none());
        assertSome(resolved, declaredDigest);
        // The ledger directory is consumed once read; a wrapper without one reports no digest at all.
        const exists13 = yield* fs.exists(path.dirname(ledger));
        expect(exists13).toBe(false);
        const bare = QualityTaskStep.make({ label: "quality:lint", command: "bun", args: wrapperArgs, cwd: root });
        const bareResolved = yield* resolveLaneInputDigestForTesting(outcome(bare), O.none());
        assertNone(bareResolved);
        const declaredResolved = yield* resolveLaneInputDigestForTesting(outcome(wrapper), O.some("declared"));
        assertSome(declaredResolved, "declared");
        // A direct step still selects only its own task rows from the shared runs directory.
        const directResolved = yield* resolveLaneInputDigestForTesting(outcome(child), O.none());
        assertSome(directResolved, declaredDigest);
      })
    );
  });

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer), { timeout: "30 seconds" })("one digest", (it) => {
    it.effect(
      "resolves the same digest from a direct step, its wrapper ledger and a failed step",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "turbo-lane-scope-" });
        const runs = path.join(root, ".turbo", "runs");
        yield* fs.makeDirectory(runs, { recursive: true });
        const startedAtIso = "2026-09-24T04:00:00.000Z";
        const startedAt = DateTime.toEpochMillis(DateTime.makeUnsafe(startedAtIso));
        yield* Effect.flatMap(
          encodeSummary(
            summary("scope", startedAt + 1_000, [
              task("@beep/x#check", "hx1", "HIT"),
              task("@beep/x#test", "hx2", "MISS"),
              task("@beep/y#check", "hy1", "MISS"),
              task("//#lint:policy", "hr1", "HIT"),
            ])
          ),
          (text) => fs.writeFileString(path.join(runs, "scope.json"), text)
        );
        const outcome = (step: QualityTaskStep): StreamingStepOutcome => ({
          durationMs: 1,
          startedAt: startedAtIso,
          endedAt: "2026-09-24T04:00:05.000Z",
          failure: O.none(),
          step,
        });
        const child = QualityTaskStep.make({
          label: "ci:check",
          command: "bunx",
          args: ["turbo", "run", "check", "test", "lint:policy", "--summarize"],
          cwd: root,
        });

        const direct = yield* resolveLaneInputDigestForTesting(outcome(child), O.none());
        assertSome(O.map(direct, Str.isNonEmpty), true);

        // The wrapper path reads the same digest back out of the lane ledger its child wrote.
        const ledger = path.join(root, "lane-scope", "ledger.jsonl");
        const recordTurboLaneLedgerRowForTesting14 = yield* recordTurboLaneLedgerRowForTesting(
          O.some(ledger),
          outcome(child)
        );
        assertSome(recordTurboLaneLedgerRowForTesting14, true);
        yield* closeTurboLaneLedger(ledger, 1);
        const wrapper = QualityTaskStep.make({
          label: "quality:check",
          command: "bun",
          args: ["run", "beep", "ci", "lane", "check"],
          cwd: root,
          env: { [TURBO_LANE_LEDGER_ENV]: ledger },
        });
        const wrapped = yield* resolveLaneInputDigestForTesting(outcome(wrapper), O.none());
        expect(wrapped).toEqual(direct);

        const failed = yield* resolveLaneInputDigestForTesting(
          {
            ...outcome(child),
            failure: QualityTaskFailed.makeOption({ label: "ci:check", command: "bunx turbo run check", exitCode: 1 }),
          },
          O.none()
        );
        const fromOption15 = yield* Effect.fromOption(direct);
        assertSome(failed, fromOption15);
      })
    );
  });

  // TTC ruling 72: the wrapper child (`bun run beep ci lane <id>`) declares a red direct Turbo
  // step's digest too, so the parent resolves a failed wrapper lane to the key a pass records.
  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer), { timeout: "30 seconds" })(
    "red wrapper child",
    (it) => {
      it.effect(
        "declares a red step's digest to the lane ledger and resolves it for the failed wrapper lane",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "turbo-lane-red-child-" });
          const runs = path.join(root, ".turbo", "runs");
          yield* fs.makeDirectory(runs, { recursive: true });
          const startedAtIso = "2026-09-28T04:00:00.000Z";
          const writtenAtMillis = DateTime.toEpochMillis(DateTime.makeUnsafe(startedAtIso)) + 1_000;
          const summaryPath = path.join(runs, "red.json");
          const red = summary("red", writtenAtMillis, [task("@beep/x#check", "hx1", "MISS", 1)]);
          yield* encodeSummary(red).pipe(Effect.flatMap((text) => fs.writeFileString(summaryPath, text)));
          yield* fs.utimes(summaryPath, writtenAtMillis / 1_000, writtenAtMillis / 1_000);
          const failure = QualityTaskFailed.makeOption({
            label: "ci:check",
            command: "bunx turbo run check",
            exitCode: 1,
          });
          const failedOutcome = (step: QualityTaskStep): StreamingStepOutcome => ({
            durationMs: 1,
            startedAt: startedAtIso,
            endedAt: "2026-09-28T04:00:05.000Z",
            failure,
            step,
          });
          const child = QualityTaskStep.make({
            label: "ci:check",
            command: "bunx",
            args: ["turbo", "run", "check", "--summarize"],
            cwd: root,
          });
          const ledger = path.join(root, "lane-red", "ledger.jsonl");
          const recordTurboLaneLedgerRowForTesting18 = yield* recordTurboLaneLedgerRowForTesting(
            O.some(ledger),
            failedOutcome(child)
          );
          assertSome(recordTurboLaneLedgerRowForTesting18, true);
          yield* closeTurboLaneLedger(ledger, 1);

          const wrapper = QualityTaskStep.make({
            label: "quality:check",
            command: "bun",
            args: ["run", "beep", "ci", "lane", "check"],
            cwd: root,
            env: { [TURBO_LANE_LEDGER_ENV]: ledger },
          });
          const resolved = yield* resolveLaneInputDigestForTesting(failedOutcome(wrapper), O.none());
          // The key is the one a green run of the same task hash records.
          const turboLaneDigestFromSummary19 = yield* turboLaneDigestFromSummary(
            summary("green", writtenAtMillis, [task("@beep/x#check", "hx1", "HIT")]),
            ["check"]
          );
          const green = yield* Effect.fromOption(turboLaneDigestFromSummary19);
          assertSome(resolved, green.digest);
        })
      );
    }
  );
});
