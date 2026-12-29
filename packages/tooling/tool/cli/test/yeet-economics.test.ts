import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { JsonStringCodec, nearestRank, UUID } from "@beep/repo-cli/test/SharedInternals";
import {
  buildYeetEconomicsReport,
  canonicalFleetOrigin,
  collectYeetEconomicsReport,
  EconomicsAttempt,
  EconomicsModeDurationRow,
  EconomicsScopeRequest,
  economicsAttemptClass,
  provideYeetEconomicsSources,
  repoRunArtifactId,
  YeetAttemptFinished,
  YeetAttemptJournalCompacted,
  YeetAttemptJournalEvent,
  YeetAttemptStarted,
  YeetAttemptTerminated,
  YeetAttemptTerminationReason,
  YeetEconomicsError,
  YeetEconomicsOptions,
  YeetEconomicsSource,
  YeetVerdict,
  YeetVerdictJson,
} from "@beep/repo-cli/test/Yeet";
import { fcRuns } from "@beep/test-utils";
import { A } from "@beep/utils";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { EconomicsJournal } from "@beep/repo-cli/test/Yeet";

const BASE_MS = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-09-25T00:00:00.000Z"));
const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;
const PACKET_DIR = ".beep/yeet";
const at = (minutes: number): string => DateTime.formatIso(DateTime.makeUnsafe(BASE_MS + minutes * MINUTE));

const Platform = Layer.mergeAll(MemoryFileSystem.layer, NodePath.layer, NodeCrypto.layer);
const LiveSource = Layer.provideMerge(YeetEconomicsSource.layer, Platform);
const JournalEventJson = JsonStringCodec(YeetAttemptJournalEvent);

const id = (suffix: string): UUID => UUID.make(`7c9f5b1e-2d4a-4f6b-9a8c-${Str.padStart(12, "0")(suffix)}`);

const attemptsOf = (journals: ReadonlyArray<EconomicsJournal>): ReadonlyArray<EconomicsAttempt> =>
  A.flatMap(journals, (entry) => entry.attempts);

const attemptOf = (journals: ReadonlyArray<EconomicsJournal>, attemptId: string): O.Option<EconomicsAttempt> =>
  A.findFirst(attemptsOf(journals), (entry) => entry.attemptId === attemptId);

const attemptIdsOf = (journals: ReadonlyArray<EconomicsJournal>): ReadonlyArray<string> =>
  A.sort(
    A.map(attemptsOf(journals), (entry) => entry.attemptId),
    Order.String
  );

const elapsedMinutes = (count: number): O.Option<number> => O.some(count * MINUTE);

const verdict = (
  attemptId: O.Option<UUID>,
  overrides: Partial<Parameters<typeof YeetVerdict.make>[0]> = {}
): YeetVerdict =>
  YeetVerdict.make({
    schemaVersion: "yeet-verdict/v2",
    attemptId,
    base: "origin/main",
    branch: "feat/economics",
    committed: false,
    createdAt: at(10),
    startedAt: O.some(at(0)),
    endedAt: O.some(at(10)),
    elapsedMs: O.some(10 * MINUTE),
    head: "HEAD",
    lanes: [],
    message: "yeet verification proof passed.",
    mode: "verify",
    outcome: "success",
    packetPaths: [],
    pushed: false,
    runId: "feat/economics",
    ...overrides,
  });

const started = (attemptId: UUID): YeetAttemptStarted =>
  YeetAttemptStarted.make({
    schemaVersion: "yeet-attempt-journal/v1",
    _tag: "attempt-started",
    attemptId,
    runId: "run",
    branch: "feat/economics",
    base: "origin/main",
    head: "HEAD",
    mode: "verify",
    startedAt: at(0),
  });

const finished = (attemptId: UUID, entry: YeetVerdict): YeetAttemptFinished =>
  YeetAttemptFinished.make({
    schemaVersion: "yeet-attempt-journal/v1",
    _tag: "attempt-finished",
    attemptId,
    recordedAt: at(10),
    verdict: entry,
  });

const terminated = (
  attemptId: UUID,
  reason: YeetAttemptTerminated["reason"],
  recordedMinutes = 5
): YeetAttemptTerminated =>
  YeetAttemptTerminated.make({
    schemaVersion: "yeet-attempt-journal/v1",
    _tag: "attempt-terminated",
    attemptId,
    recordedAt: at(recordedMinutes),
    reason,
  });

const runDirectory = Effect.fn("EconomicsTest.runDirectory")(function* (checkoutRoot: string, runId: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(checkoutRoot, PACKET_DIR, "runs", runId);
  yield* fs.makeDirectory(directory, { recursive: true });
  return directory;
});

const writeJournal = Effect.fn("EconomicsTest.writeJournal")(function* (
  checkoutRoot: string,
  runId: string,
  rows: ReadonlyArray<YeetAttemptJournalEvent | string>,
  trailer = "\n"
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* runDirectory(checkoutRoot, runId);
  const lines = yield* Effect.forEach(
    rows,
    (row) => (Str.isString(row) ? Effect.succeed(row) : JournalEventJson.encode(row)),
    { concurrency: 1 }
  );
  yield* fs.writeFileString(path.join(directory, "attempts.ndjson"), `${A.join(lines, "\n")}${trailer}`);
});

const writeVerdict = Effect.fn("EconomicsTest.writeVerdict")(function* (
  checkoutRoot: string,
  runId: string,
  entry: YeetVerdict
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* runDirectory(checkoutRoot, runId);
  const argument = path.join(directory, "verdict.json");
  const encoded1 = yield* YeetVerdictJson.encode(entry);
  yield* fs.writeFileString(argument, encoded1);
});

const readScope = Effect.fn("EconomicsTest.readScope")(function* (
  repoRoot: string,
  options: { readonly branch?: string; readonly fleet?: boolean } = {}
) {
  const source = yield* YeetEconomicsSource;
  return yield* source.read(
    EconomicsScopeRequest.make({
      repoRoot,
      branch: O.fromUndefinedOr(options.branch),
      fleet: options.fleet ?? false,
    })
  );
});

const greenRun = (attemptId: UUID): ReadonlyArray<YeetAttemptJournalEvent> => [
  started(attemptId),
  finished(attemptId, verdict(O.some(attemptId))),
];

it.layer(LiveSource, { timeout: "30 seconds" })("yeet economics loader", (layerIt) => {
  layerIt.effect("folds started, finished and terminated rows, skips undecodable lines, and keys orphan verdicts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-loader-" });
      yield* writeJournal(
        root,
        "run-a",
        [
          YeetAttemptJournalCompacted.make({
            schemaVersion: "yeet-attempt-journal/v1",
            _tag: "journal-compacted",
            recordedAt: at(-5),
            evictedCount: S.Natural.make(1),
            oldestEvictedRecordedAt: at(-20),
            terminalEvictionCutoffRecordedAt: O.some(at(-10)),
          }),
          started(id("1")),
          started(id("1")),
          finished(id("1"), verdict(O.some(id("1")))),
          started(id("2")),
          terminated(id("2"), "interrupted"),
          terminated(id("2"), "interrupted"),
          started(id("3")),
          terminated(id("5"), "signal"),
          "not-json",
          '{"schemaVersion":"yeet-attempt-journal/v0","_tag":"attempt-started","attemptId":"x"}',
          '{"schemaVersion":"yeet-attempt-journal/v1","_tag":"attempt-terminated","attemptId":"a","reason":"bogus"}',
          '{"schemaVersion":',
        ],
        ""
      );
      yield* writeVerdict(root, "run-a", verdict(O.some(id("4")), { outcome: "failure", endedAt: O.none() }));
      const unreadable = yield* runDirectory(root, "run-b");
      yield* fs.makeDirectory(path.join(unreadable, "attempts.ndjson"));
      yield* writeVerdict(root, "run-b", verdict(O.none()));
      const linked = yield* runDirectory(root, "run-c");
      const elsewhere = yield* JournalEventJson.encode(terminated(id("6"), "interrupted"));
      yield* fs.writeFileString(path.join(root, "elsewhere.ndjson"), `${elsewhere}\n`);
      yield* fs.symlink(path.join(root, "elsewhere.ndjson"), path.join(linked, "attempts.ndjson"));

      const journals = yield* readScope(root);
      expect(A.map(journals, (entry) => [entry.runId, A.length(entry.attempts)])).toEqual([
        ["run-a", 4],
        ["run-b", 0],
        ["run-c", 0],
      ]);
      expect(attemptIdsOf(journals)).toEqual([id("1"), id("2"), id("4"), id("5")]);
      deepStrictEqual(buildYeetEconomicsReport(journals).modeDurations, [
        EconomicsModeDurationRow.make({
          mode: "verify",
          attempts: 3,
          redAttempts: 1,
          terminatedAttempts: 1,
          monitorAttempts: 0,
          measuredAttempts: 2,
          p50ElapsedMs: elapsedMinutes(10),
          p95ElapsedMs: elapsedMinutes(10),
        }),
        EconomicsModeDurationRow.make({
          mode: "unknown",
          attempts: 1,
          redAttempts: 0,
          terminatedAttempts: 1,
          monitorAttempts: 0,
          measuredAttempts: 0,
          p50ElapsedMs: O.none(),
          p95ElapsedMs: O.none(),
        }),
      ]);
    })
  );

  layerIt.effect("fails a checkout without run directories and reads an empty run as no attempt", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-empty-" });
      const failure = yield* Effect.flip(readScope(root));
      expect(failure).toBeInstanceOf(YeetEconomicsError);
      expect(failure.reason).toBe("no-runs-directory");
      yield* runDirectory(root, "run-empty");
      const journals = yield* readScope(root);
      expect(attemptsOf(journals)).toEqual([]);
    })
  );

  layerIt.effect("skips stray files and symlinked run directories", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-stray-" });
      yield* writeJournal(root, "run-real", greenRun(id("81")));
      const runs = path.join(root, PACKET_DIR, "runs");
      yield* fs.writeFileString(path.join(runs, "stray.lock"), "");
      const elsewhere = path.join(root, "elsewhere-run");
      yield* fs.makeDirectory(elsewhere);
      yield* fs.writeFileString(path.join(elsewhere, "attempts.ndjson"), "");
      yield* fs.symlink(elsewhere, path.join(runs, "linked-run"));

      const journals = yield* readScope(root);
      expect(A.map(journals, (entry) => entry.runId)).toEqual(["run-real"]);
      expect(attemptIdsOf(journals)).toEqual([id("81")]);
    })
  );

  layerIt.effect("reads no attempt through a symlinked runs directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-linked-runs-" });
      yield* writeJournal(root, "run-x", greenRun(id("85")));
      const runs = path.join(root, PACKET_DIR, "runs");
      yield* fs.rename(runs, path.join(root, "real-runs"));
      yield* fs.symlink(path.join(root, "real-runs"), runs);
      const journals = yield* readScope(root);
      expect(A.map(journals, (entry) => entry.runId)).toEqual(["run-x"]);
      expect(attemptsOf(journals)).toEqual([]);
    })
  );

  layerIt.effect("lets the last row of an attempt win, and any live terminal row win over the run's verdict file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-verdict-" });
      yield* writeJournal(root, "run-v", [
        started(id("84")),
        terminated(id("84"), "interrupted"),
        finished(id("84"), verdict(O.some(id("84")), { outcome: "success" })),
      ]);
      yield* writeVerdict(root, "run-v", verdict(O.some(id("84")), { outcome: "failure" }));
      const journals = yield* readScope(root);
      deepStrictEqual(
        A.map(attemptsOf(journals), (entry) => [entry.attemptId, entry.outcome, entry.terminationReason]),
        [[id("84"), O.some("success"), O.none()]]
      );
    })
  );

  layerIt.effect("takes a sparse verdict's mode and times from the rows around it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-sparse-" });
      const sparse = (attemptId: string, recordedAt: string, verdictText: string) =>
        `{"schemaVersion":"yeet-attempt-journal/v1","_tag":"attempt-finished","attemptId":"${attemptId}","recordedAt":"${recordedAt}","verdict":${verdictText}}`;
      yield* writeJournal(root, "run-sparse", [
        started(id("86")),
        sparse(id("86"), at(4), "{}"),
        started(id("87")),
        sparse(id("87"), at(4), `{"outcome":"success","createdAt":"${at(3)}"}`),
        sparse(id("88"), "not-a-date", `{"outcome":"success","startedAt":"${at(0)}"}`),
      ]);
      const journals = yield* readScope(root);
      const factsOf = (attemptId: string) =>
        A.map(O.toArray(attemptOf(journals, attemptId)), (entry) => [
          O.getOrNull(entry.mode),
          O.getOrNull(entry.outcome),
          O.getOrNull(entry.elapsedMs),
          entry.lanes,
        ]);
      expect(A.flatMap([id("86"), id("87"), id("88")], factsOf)).toStrictEqual([
        ["verify", null, 4 * MINUTE, []],
        ["verify", "success", 3 * MINUTE, []],
        [null, "success", null, []],
      ]);
    })
  );

  layerIt.effect("measures no elapsed time for a reconciler-stamped termination", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-elapsed-" });
      yield* writeJournal(root, "run-swept", [
        started(id("91")),
        terminated(id("91"), "legacy-unowned-start", 11 * DAY_MINUTES),
        started(id("92")),
        terminated(id("92"), "owner-dead", 11 * DAY_MINUTES),
        started(id("93")),
        terminated(id("93"), "stale-unverifiable-owner", 11 * DAY_MINUTES),
        started(id("94")),
        terminated(id("94"), "interrupted", 5),
      ]);
      const journals = yield* readScope(root);
      const elapsedOf = (attemptId: UUID) => O.flatMap(attemptOf(journals, attemptId), (entry) => entry.elapsedMs);
      assertNone(elapsedOf(id("91")));
      assertNone(elapsedOf(id("92")));
      assertNone(elapsedOf(id("93")));
      assertSome(elapsedOf(id("94")), 5 * MINUTE);
    })
  );
});

it.layer(LiveSource, { timeout: "30 seconds" })("yeet economics scope", (layerIt) => {
  layerIt.effect("reads only the named branch's run directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-branch-" });
      const runId = yield* repoRunArtifactId("feat/economics");
      yield* writeJournal(root, runId, greenRun(id("41")));
      yield* writeJournal(root, "other-run", greenRun(id("42")));
      const narrowed = yield* readScope(root, { branch: "feat/economics" });
      expect(A.map(narrowed, (entry) => entry.runId)).toEqual([runId]);
      const readScope6 = yield* readScope(root);
      expect(A.length(readScope6)).toBe(2);
    })
  );

  layerIt.effect("labels fleet checkouts by their path under the projects root and skips ones without runs", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const projects = yield* fs.makeTempDirectoryScoped({ prefix: "economics-fleet-" });
      const checkout = (relative: string) => path.join(projects, relative);
      const green41 = greenRun(id("51"));
      yield* writeJournal(checkout("beep-effect7"), "run-clone", green41);
      yield* writeJournal(checkout("beep-effect-worktrees/lane-a"), "run-lane-a", green41);
      yield* writeJournal(checkout("beep-effect7-worktrees/lane-b"), "run-lane-b", green41);
      yield* writeJournal(checkout("other-repo"), "run-other", green41);
      yield* fs.makeDirectory(checkout("beep-effect9"), { recursive: true });
      yield* fs.writeFileString(checkout("beep-effect-notes.txt"), "not a checkout\n");
      // A symlinked sibling is never followed.
      yield* fs.symlink(checkout("beep-effect7"), checkout("beep-effect-link"));

      const fleet = yield* readScope(checkout("beep-effect7-worktrees/lane-b"), { fleet: true });
      expect(A.map(fleet, (entry) => entry.checkout)).toEqual([
        "beep-effect-worktrees/lane-a",
        "beep-effect7",
        "beep-effect7-worktrees/lane-b",
      ]);
      const alone = yield* readScope(checkout("beep-effect7-worktrees/lane-b"));
      expect(A.map(alone, (entry) => entry.checkout)).toEqual(["beep-effect7-worktrees/lane-b"]);
      const skipped = yield* Effect.flip(readScope(checkout("beep-effect9")));
      expect(skipped.message).toContain(".beep/yeet/runs");
    })
  );

  layerIt.effect("reads the configured fleet roots list", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const projects = yield* fs.makeTempDirectoryScoped({ prefix: "economics-roots-" });
      const checkout = (relative: string) => path.join(projects, relative);
      const green53 = greenRun(id("53"));
      yield* writeJournal(checkout("beep-effect7"), "run-clone", green53);
      yield* writeJournal(checkout("other-repo"), "run-other", green53);
      yield* writeJournal(checkout("beep/seats/main"), "run-seat", green53);
      yield* writeJournal(checkout("beep/lanes/x"), "run-lane", green53);
      yield* writeJournal(checkout("beep/seats/other"), "run-foreign", green53);
      const writeOrigin = Effect.fn("writeOrigin")(function* (relative: string, url: string) {
        yield* fs.makeDirectory(path.join(checkout(relative), ".git"), { recursive: true });
        yield* fs.writeFileString(
          path.join(checkout(relative), ".git", "config"),
          `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n`
        );
      });
      for (const relative of ["beep-effect7", "beep/seats/main", "beep/lanes/x"]) {
        yield* writeOrigin(relative, "git@github.com:beep-effect/beep-effect.git");
      }
      yield* writeOrigin("beep/seats/other", "git@github.com:acme/other.git");
      // A candidate with no readable git metadata has no origin, so it is never admitted.
      yield* writeJournal(checkout("beep/seats/no-git"), "run-no-git", green53);
      const roots = A.join([`${projects}/beep-effect*`, checkout("beep/seats"), checkout("beep/lanes")], ":");

      const configured = yield* readScope(checkout("beep-effect7"), { fleet: true }).pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({ env: { BEEP_FLEET_ROOTS: roots } })
        )
      );
      expect(A.map(configured, (entry) => entry.checkout)).toEqual(["beep-effect7", "beep/lanes/x", "beep/seats/main"]);
      // Invoked from a checkout whose own origin is unreadable, the scope admits nothing beyond itself.
      yield* writeJournal(checkout("beep-effect8"), "run-unknown-origin", green53);
      const unknownOrigin = yield* readScope(checkout("beep-effect8"), { fleet: true }).pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({ env: { BEEP_FLEET_ROOTS: roots } })
        )
      );
      expect(A.map(unknownOrigin, (entry) => entry.checkout)).toEqual(["beep-effect8"]);
      const derived = yield* readScope(checkout("beep-effect7"), { fleet: true }).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: {} }))
      );
      // The derived root keeps the pre-list rule: every `beep-effect*` sibling, origin unchecked.
      expect(A.map(derived, (entry) => entry.checkout)).toEqual(["beep-effect7", "beep-effect8"]);
    })
  );

  layerIt.effect("finds the projects root from a lane under a clone's .claude/worktrees through its .git file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const projects = yield* fs.makeTempDirectoryScoped({ prefix: "economics-nested-" });
      const checkout = (relative: string) => path.join(projects, relative);
      const green52 = greenRun(id("52"));
      const clone = checkout("beep-effect7");
      const nestedLane = checkout("beep-effect7/.claude/worktrees/x");
      yield* fs.makeDirectory(path.join(clone, ".git", "worktrees", "x"), { recursive: true });
      yield* writeJournal(clone, "run-clone", green52);
      yield* writeJournal(nestedLane, "run-nested", green52);
      yield* fs.writeFileString(
        path.join(nestedLane, ".git"),
        `gitdir: ${path.join(clone, ".git", "worktrees", "x")}\n`
      );
      yield* writeJournal(checkout("beep-effect-worktrees/lane-a"), "run-lane-a", green52);
      yield* writeJournal(checkout("beep-effect7-worktrees/lane-b"), "run-lane-b", green52);

      const expected = [
        "beep-effect-worktrees/lane-a",
        "beep-effect7",
        "beep-effect7-worktrees/lane-b",
        "beep-effect7/.claude/worktrees/x",
      ];
      const readScope7 = yield* readScope(nestedLane, { fleet: true });
      expect(A.map(readScope7, (entry) => entry.checkout)).toEqual(expected);
      const readScope8 = yield* readScope(clone, { fleet: true });
      expect(A.map(readScope8, (entry) => entry.checkout)).toEqual(expected);
    })
  );

  layerIt.effect("falls back with a warning when the fleet roots or the retained store cannot be resolved", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const projects = yield* fs.makeTempDirectoryScoped({ prefix: "economics-unresolved-" });
      const clone = path.join(projects, "beep-effect");
      yield* writeJournal(clone, "run-clone", greenRun(id("54")));
      yield* writeJournal(path.join(projects, "beep-effect-worktrees", "lane"), "run-lane", greenRun(id("55")));
      yield* fs.makeDirectory(path.join(clone, ".git"), { recursive: true });
      yield* fs.writeFileString(
        path.join(clone, ".git", "config"),
        '[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:beep-effect/beep-effect.git\n'
      );
      const warnings = A.empty<unknown>();
      const logger = Logger.make<unknown, void>(({ message }) => {
        A.appendInPlace(warnings, message);
      });
      const logContext = yield* Layer.build(Logger.layer([logger]));
      const journals = yield* readScope(clone, { fleet: true }).pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({ env: { BEEP_FLEET_ROOTS: "relative/root", BEEP_YEET_STATE_ROOT: "relative/state" } })
        ),
        Effect.provideContext(logContext)
      );
      expect(A.map(journals, (entry) => entry.checkout)).toEqual(["beep-effect", "beep-effect-worktrees/lane"]);
      expect(A.flatMap(warnings, A.ensure)).toEqual([
        "Fleet attempt journals: BEEP_FLEET_ROOTS must list absolute directories. Using the derived projects root.",
        "Fleet attempt journals: The yeet state root relative/state is not absolute; set BEEP_YEET_STATE_ROOT to an absolute path. Skipping the retained attempt journals.",
      ]);
    })
  );
});

it.layer(Platform, { timeout: "30 seconds" })("yeet economics report", (layerIt) => {
  const options = (fleet: boolean, branch: O.Option<string> = O.none()) =>
    YeetEconomicsOptions.make({ json: false, branch, fleet });

  layerIt.effect("folds the checkout, one branch or the fleet through the live source", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const projects = yield* fs.makeTempDirectoryScoped({ prefix: "economics-report-" });
      const clone = path.join(projects, "beep-effect");
      const runId = yield* repoRunArtifactId("feat/economics");
      yield* writeJournal(clone, runId, greenRun(id("61")));
      yield* writeJournal(clone, "other-run", greenRun(id("62")));
      yield* writeJournal(path.join(projects, "beep-effect-worktrees", "lane"), "run-lane", greenRun(id("63")));
      const attemptsIn = (scope: YeetEconomicsOptions) =>
        Effect.map(provideYeetEconomicsSources(collectYeetEconomicsReport(scope, Effect.succeed(clone))), (economics) =>
          A.map(economics.modeDurations, (row) => [row.mode, row.attempts])
        );
      const checkout = yield* attemptsIn(options(false));
      const branch = yield* attemptsIn(options(false, O.some("feat/economics")));
      const fleet = yield* attemptsIn(options(true));
      expect([checkout, branch, fleet]).toEqual([[["verify", 2]], [["verify", 1]], [["verify", 3]]]);
    })
  );

  layerIt.effect("reports no mode for a checkout without runs, and fails outside a repository", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "economics-report-empty-" });
      const empty = yield* provideYeetEconomicsSources(
        collectYeetEconomicsReport(options(false), Effect.succeed(root))
      );
      expect(empty.modeDurations).toEqual([]);
      const failure = yield* collectYeetEconomicsReport(options(false)).pipe(provideYeetEconomicsSources, Effect.flip);
      expect(failure.reason).toBe("repo-root");
    })
  );

  layerIt.effect("fails on a source failure other than a missing runs directory", () =>
    Effect.gen(function* () {
      const failing = YeetEconomicsSource.of({
        read: Effect.fn("YeetEconomicsSource.read")(() =>
          Effect.fail(YeetEconomicsError.make({ reason: "run-id", message: "run-id" }))
        ),
      });
      const failure = yield* Effect.flip(
        collectYeetEconomicsReport(options(false, O.some("main")), Effect.succeed("/repo")).pipe(
          Effect.provideService(YeetEconomicsSource, failing)
        )
      );
      expect(failure.reason).toBe("run-id");
    })
  );
});

describe("fleet origin", () => {
  it("canonicalizes a local origin path with a trailing slash and a .git suffix", () => {
    expect(canonicalFleetOrigin("/srv/git/beep-effect.git/")).toBe("/srv/git/beep-effect");
    expect(canonicalFleetOrigin("/srv/git/beep-effect")).toBe("/srv/git/beep-effect");
  });
});

describe("yeet economics attempt class", () => {
  const verdictless = (reason: YeetAttemptTerminationReason) =>
    EconomicsAttempt.make({
      attemptId: reason,
      mode: O.some("verify"),
      outcome: O.none(),
      failureKind: O.none(),
      elapsedMs: O.none(),
      terminationReason: O.some(reason),
      lanes: [],
    });

  it("classes every termination reason: only a named failure is red", () => {
    expect(
      A.map(YeetAttemptTerminationReason.literals, (reason) => [reason, economicsAttemptClass(verdictless(reason))])
    ).toEqual(
      A.map(YeetAttemptTerminationReason.literals, (reason) => [
        reason,
        reason === "failure" || reason === "unrecorded-failure" ? "red" : "terminated",
      ])
    );
  });

  it("lets a verdict decide over a reason, and keeps an attempt with neither red", () => {
    const interrupted = verdictless("interrupted");
    expect(economicsAttemptClass(EconomicsAttempt.make({ ...interrupted, outcome: O.some("success") }))).toBe("green");
    expect(economicsAttemptClass(EconomicsAttempt.make({ ...interrupted, outcome: O.some("failure") }))).toBe("red");
    expect(economicsAttemptClass(EconomicsAttempt.make({ ...interrupted, terminationReason: O.none() }))).toBe("red");
  });
});

describe("shared nearest rank", () => {
  const oracleNearestRank = (values: ReadonlyArray<number>, quantile: number): O.Option<number> => {
    const sorted = A.sort(values, Order.Number);
    return A.length(sorted) === 0 ? O.none() : O.fromNullishOr(sorted[Math.ceil(quantile * A.length(sorted)) - 1]);
  };

  it.prop(
    "matches a plain nearest-rank count for every quantile in (0, 1]",
    {
      values: S.Array(S.Finite),
      quantile: S.Finite.check(S.isGreaterThan(0), S.isLessThanOrEqualTo(1)),
    },
    ({ values, quantile }) => {
      expect(nearestRank(values, quantile)).toEqual(oracleNearestRank(values, quantile));
    },
    { arbitrary: fcRuns(60) }
  );

  it("clamps the rank and has no percentile for an empty sample", () => {
    assertSome(nearestRank([3, 1, 2], 0), 1);
    assertSome(nearestRank(0.5)([40, 10, 30, 20]), 20);
    assertNone(nearestRank([], 0.95));
  });
});
