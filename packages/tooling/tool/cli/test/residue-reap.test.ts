import { Git, GitCommandError } from "@beep/git/Git";
import { WorktreeMergedPullRequest } from "@beep/repo-cli/commands/Worktree";
import {
  ProcessTable,
  ProcessTableEntry,
  processTableFromEntries,
  runRepoCommandCapture,
} from "@beep/repo-cli/test/RepoRun";
import { CheckoutRepository, SessionLedger, SessionLedgerRow } from "@beep/repo-cli/test/Session";
import {
  layerResidueDrainProbeTest,
  layerResidueTerminalLaneProbeTest,
  makeResidueTerminalLaneProbe,
  ResidueReapAction,
  ResidueReapCandidate,
  ResidueReapReport,
  ResidueRetentionRuling,
  ResidueTerminalLaneAuthority,
  ResidueTerminalLaneProbe,
  renderResidueReportLinesForTesting,
  runResidueReap,
} from "@beep/repo-cli/test/Worktree";
import { AttemptJournalStore } from "@beep/repo-cli/test/Yeet";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, vi } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as F from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as N from "effect/Number";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import type { ResidueTerminalLaneProbeShape } from "@beep/repo-cli/test/Worktree";

const decodeResidueReapReportJson = S.decodeEffect(S.fromJsonString(ResidueReapReport));
const encodeResidueReapReportJson = S.encodeEffect(S.fromJsonString(ResidueReapReport));

const FIXTURE_NOW_MILLIS = 2_000_000_000_000;
const noLiveCwd = () => Effect.succeedSome(false);
const pidAlive = (alive: HashSet.HashSet<string>) => (pid: string) => Effect.succeedSome(HashSet.has(alive, pid));
const noLivePid = pidAlive(HashSet.empty());

// Every suite runs without a terminal-lane authority, and without fleet drain facts, unless a test provides one.
const ResidueReapTestLayer = Layer.provideMerge(
  Layer.mergeAll(
    layerResidueTerminalLaneProbeTest(() => Effect.succeedNone),
    layerResidueDrainProbeTest({
      facts: () => Effect.succeedNone,
      livenessReadings: () => Effect.die("residue-reap tests read no drain liveness"),
      updateRegistry: () => Effect.succeedNone,
    }),
    AttemptJournalStore.layer
  ),
  Layer.provideMerge(Git.layer, Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))
);

const makeTempDirectory = FileSystem.FileSystem.use((fs) => fs.makeTempDirectory({ prefix: "residue-reap-test-" }));

const removeTempDirectory = Effect.fn("ResidueReapTest.removeTempDirectory")((root: string) =>
  FileSystem.FileSystem.use((fs) => fs.remove(root, { force: true, recursive: true }))
);

const fixtureTimestamp = (daysAgo: number): string =>
  `@${(FIXTURE_NOW_MILLIS - Duration.toMillis(Duration.days(daysAgo))) / Duration.toMillis(Duration.seconds(1))}`;

const runFixtureCommand = Effect.fn("ResidueReapTest.runFixtureCommand")(function* (
  cwd: string,
  command: string,
  args: ReadonlyArray<string>
) {
  const result = yield* runRepoCommandCapture(command, args, cwd);
  expect(result.exitCode, result.output).toBe(0);
  return result.output;
});

const touchDaysAgo = Effect.fn("ResidueReapTest.touchDaysAgo")(function* (
  root: string,
  candidatePath: string,
  daysAgo: number
) {
  yield* runFixtureCommand(root, "touch", ["-d", fixtureTimestamp(daysAgo), candidatePath]);
});

const touchTreeDaysAgo = Effect.fn("ResidueReapTest.touchTreeDaysAgo")(function* (
  root: string,
  target: string,
  daysAgo: number
) {
  yield* runFixtureCommand(root, "find", [target, "-exec", "touch", "-h", "-d", fixtureTimestamp(daysAgo), "{}", "+"]);
});

const makeEmbeddedRepo = Effect.fn("ResidueReapTest.makeEmbeddedRepo")(function* (worktreeRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = path.join(worktreeRoot, "repo");
  yield* fs.makeDirectory(repoRoot, { recursive: true });
  yield* runFixtureCommand(repoRoot, "git", ["init", "--quiet", "-b", "main"]);
  yield* runFixtureCommand(repoRoot, "git", ["config", "user.email", "residue-reap@example.invalid"]);
  yield* runFixtureCommand(repoRoot, "git", ["config", "user.name", "Residue Reap Test"]);
  yield* runFixtureCommand(repoRoot, "git", ["config", "commit.gpgsign", "false"]);
  return repoRoot;
});

const candidateByPath = (report: ResidueReapReport, candidatePath: string): ResidueReapReport["candidates"][number] =>
  O.getOrThrow(A.findFirst(report.candidates, (candidate) => Str.Equivalence(candidate.path, candidatePath)));

const makeFixture = Effect.fn("ResidueReapTest.makeFixture")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const homeRoot = path.join(root, "home");
  const repoRoot = path.join(root, "repo");
  const sessionsRoot = path.join(homeRoot, ".codex", "sessions", "2026", "01");
  const archivedRoot = path.join(homeRoot, ".codex", "archived_sessions");
  const worktreesRoot = path.join(homeRoot, ".codex", "worktrees");
  const beepCacheRoot = path.join(homeRoot, ".cache", "beep");
  const turboCacheRoot = path.join(repoRoot, ".turbo", "cache");
  const oldSession = path.join(sessionsRoot, "old.jsonl");
  const youngSession = path.join(sessionsRoot, "young.jsonl");
  const protectedSession = path.join(sessionsRoot, "auth-copy.jsonl");
  const archivedSession = path.join(archivedRoot, "archived.jsonl");
  const oldWorktree = path.join(worktreesRoot, "old-worktree");
  const worktreePayload = path.join(oldWorktree, "payload.txt");
  const disposable = path.join(beepCacheRoot, "photo-face-old");
  const disposablePayload = path.join(disposable, "payload.txt");
  const durable = path.join(beepCacheRoot, "handoffs");
  const worktreeResidue = path.join(beepCacheRoot, "worktree-residue");
  const worktreeResiduePayload = path.join(worktreeResidue, "archive.patch");
  const turboEntry = path.join(turboCacheRoot, "old-cache.tar.zst");

  yield* Effect.forEach(
    [sessionsRoot, archivedRoot, oldWorktree, disposable, durable, worktreeResidue, turboCacheRoot],
    (directory) => fs.makeDirectory(directory, { recursive: true }),
    { concurrency: 1, discard: true }
  );
  yield* Effect.forEach(
    [
      oldSession,
      youngSession,
      protectedSession,
      archivedSession,
      worktreePayload,
      disposablePayload,
      worktreeResiduePayload,
      turboEntry,
    ],
    (file) => fs.writeFileString(file, `fixture:${path.basename(file)}\n`),
    { concurrency: 1, discard: true }
  );
  yield* Effect.forEach(
    [
      oldSession,
      protectedSession,
      archivedSession,
      worktreePayload,
      disposablePayload,
      worktreeResiduePayload,
      turboEntry,
    ],
    (file) => touchDaysAgo(root, file, 45),
    { concurrency: 1, discard: true }
  );
  yield* touchDaysAgo(root, youngSession, 2);

  return {
    archivedSession,
    beepCacheRoot,
    disposable,
    durable,
    homeRoot,
    oldSession,
    oldWorktree,
    protectedSession,
    repoRoot,
    sessionsRoot,
    turboCacheRoot,
    turboEntry,
    worktreePayload,
    worktreeResidue,
    youngSession,
  };
});

const makeSessionFixture = Effect.fn("ResidueReapTest.makeSessionFixture")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const homeRoot = path.join(root, "home");
  const repoRoot = path.join(root, "repo");
  const roots = [
    path.join(homeRoot, ".codex", "sessions", "2026", "01"),
    path.join(homeRoot, ".codex", "archived_sessions"),
  ];
  const sessionsAged = Effect.fnUntraced(function* (daysAgo: number) {
    const files = A.flatMap(roots, (directory) =>
      A.map([".jsonl", ".jsonl.zst"], (extension) => path.join(directory, `rollout-${daysAgo}${extension}`))
    );
    for (const file of files) {
      yield* fs.writeFileString(file, "synthetic session\n");
      yield* touchDaysAgo(root, file, daysAgo);
    }
    return files;
  });
  yield* fs.makeDirectory(repoRoot, { recursive: true });
  for (const directory of roots) yield* fs.makeDirectory(directory, { recursive: true });
  const younger = yield* sessionsAged(45);
  const nearLimit = yield* sessionsAged(179);
  const expired = yield* sessionsAged(181);
  return {
    expired,
    kept: A.appendAll(younger, nearLimit),
    options: { homeRoot, nowMillis: FIXTURE_NOW_MILLIS, probeLiveCwd: noLiveCwd, repoRoot },
  };
});

it.layer(ResidueReapTestLayer, { timeout: "30 seconds" })("residue reap", (it) => {
  it.effect("classifies age, protects durable names, and keeps file and directory actions distinct", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fixture = yield* makeFixture(root);
          const report = yield* runResidueReap({
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          });

          expect(candidateByPath(report, fixture.oldSession).skipReason).toBe("too-young");
          expect(candidateByPath(report, fixture.youngSession).skipReason).toBe("too-young");
          expect(candidateByPath(report, fixture.protectedSession).skipReason).toBe("protected-name");
          expect(candidateByPath(report, fixture.archivedSession).skipReason).toBe("too-young");
          expect(candidateByPath(report, fixture.oldWorktree).action).toBe("remove-dir");
          expect(candidateByPath(report, fixture.disposable).action).toBe("remove-dir");
          expect(A.some(report.candidates, (candidate) => Str.Equivalence(candidate.path, fixture.durable))).toBe(
            false
          );
          // worktree-residue archives are the preserved copy of retired worktree state and
          // must never surface as candidates, no matter how old they grow.
          expect(
            A.some(report.candidates, (candidate) => Str.Equivalence(candidate.path, fixture.worktreeResidue))
          ).toBe(false);
          expect(candidateByPath(report, fixture.turboEntry).action).toBe("remove-file");
          expect(report.classes).toEqual([
            "codex-sessions",
            "codex-worktrees",
            "turbo-cache",
            "beep-cache-disposable",
            "merged-preview",
            "turbo-runs",
            "shared-turbo-cache",
            "qualification-views",
            "checkout-qa",
            "checkout-qualification",
            "checkout-generated",
            "checkout-jobs",
            "checkout-ledgers",
            "checkout-pids",
            "checkout-material",
            "drainable",
          ]);
        }),
      removeTempDirectory
    )
  );

  it.effect("is dry-run by default and apply removes entries without removing their owned roots", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const fixture = yield* makeFixture(root);
          const options = {
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          };
          const dryRun = yield* runResidueReap(options);
          expect(dryRun.applied).toBe(false);
          const exists1 = yield* fs.exists(fixture.oldSession);
          expect(exists1).toBe(true);
          const exists2 = yield* fs.exists(fixture.oldWorktree);
          expect(exists2).toBe(true);

          const applied = yield* runResidueReap({ ...options, apply: true });
          expect(applied.reapedCount).toBe(3);
          const exists3 = yield* fs.exists(fixture.oldSession);
          expect(exists3).toBe(true);
          const exists4 = yield* fs.exists(fixture.archivedSession);
          expect(exists4).toBe(true);
          const exists5 = yield* fs.exists(fixture.oldWorktree);
          expect(exists5).toBe(false);
          const exists6 = yield* fs.exists(fixture.disposable);
          expect(exists6).toBe(false);
          const exists7 = yield* fs.exists(fixture.turboEntry);
          expect(exists7).toBe(false);
          const exists8 = yield* fs.exists(fixture.sessionsRoot);
          expect(exists8).toBe(true);
          const exists9 = yield* fs.exists(fixture.turboCacheRoot);
          expect(exists9).toBe(true);
          const exists10 = yield* fs.exists(fixture.durable);
          expect(exists10).toBe(true);
          const exists11 = yield* fs.exists(fixture.youngSession);
          expect(exists11).toBe(true);
        }),
      removeTempDirectory
    )
  );

  it.effect("keeps sessions younger than 180 days by default and whatever maxAgeDays says", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const fixture = yield* makeSessionFixture(root);
          for (const thresholds of [{}, { maxAgeDays: 1 }]) {
            const report = yield* runResidueReap({ ...fixture.options, ...thresholds, apply: true });
            expect(report.sessionMaxAgeDays).toBe(36500);
            expect(report.reapedCount).toBe(0);
            for (const session of [...fixture.kept, ...fixture.expired]) {
              expect(candidateByPath(report, session).skipReason).toBe("too-young");
              const kept = yield* fs.exists(session);
              expect(kept).toBe(true);
            }
          }
        }),
      removeTempDirectory
    )
  );

  it.effect("removes only sessions past an explicit limit at discovery and apply, whatever maxAgeDays says", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const fixture = yield* makeSessionFixture(root);
          const report = yield* runResidueReap({
            ...fixture.options,
            apply: true,
            maxAgeDays: 1000,
            sessionMaxAgeDays: 180,
          });
          expect(report.reapedCount).toBe(A.length(fixture.expired));
          for (const session of fixture.expired) {
            const remains = yield* fs.exists(session);
            expect(remains).toBe(false);
          }
          for (const session of fixture.kept) {
            const remains = yield* fs.exists(session);
            expect(remains).toBe(true);
          }
        }),
      removeTempDirectory
    )
  );

  it.effect("refuses a session limit below 180 days before scanning or removing anything", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeSessionFixture(root);
          const refused = yield* runResidueReap({
            ...fixture.options,
            apply: true,
            sessionMaxAgeDays: 179,
          }).pipe(Effect.flip);
          expect(S.isSchemaError(refused)).toBe(true);
          expect(refused.message).toContain("The Codex session age limit must be at least 180 days");
          for (const session of [...fixture.kept, ...fixture.expired]) {
            const remains = yield* fs.exists(session);
            expect(remains).toBe(true);
          }
          const runs = yield* fs.exists(path.join(fixture.options.repoRoot, ".beep", "residue-reap"));
          expect(runs).toBe(false);
        }),
      removeTempDirectory
    )
  );

  it.effect("still ages codex-worktrees by maxAgeDays", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fixture = yield* makeFixture(root);
          const options = {
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          } as const;
          const younger = yield* runResidueReap({ ...options, maxAgeDays: 46 });
          expect(candidateByPath(younger, fixture.oldWorktree).skipReason).toBe("too-young");
          const older = yield* runResidueReap({ ...options, maxAgeDays: 44 });
          expect(candidateByPath(older, fixture.oldWorktree).action).toBe("remove-dir");
        }),
      removeTempDirectory
    )
  );

  it.effect("fails closed when the worktree cwd probe is live or unavailable", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fixture = yield* makeFixture(root);
          const live = yield* runResidueReap({
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: () => Effect.succeedSome(true),
            repoRoot: fixture.repoRoot,
          });
          expect(candidateByPath(live, fixture.oldWorktree).skipReason).toBe("live-cwd-ref");

          const failed = yield* runResidueReap({
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: () => Effect.succeedNone,
            repoRoot: fixture.repoRoot,
          });
          expect(candidateByPath(failed, fixture.oldWorktree).skipReason).toBe("process-probe-failed");
        }),
      removeTempDirectory
    )
  );

  it.effect("fails closed on stat, census, and entry-cap failures", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const fixture = yield* makeFixture(root);
          const failingFileSystem = FileSystem.makeNoop({
            ...fs,
            stat: (target) =>
              Str.Equivalence(target, fixture.oldSession) || Str.Equivalence(target, fixture.worktreePayload)
                ? Effect.fail(
                    PlatformError.badArgument({
                      description: "simulated residue stat failure",
                      method: "stat",
                      module: "FileSystem",
                    })
                  )
                : fs.stat(target),
          });
          const failed = yield* runResidueReap({
            classes: ["codex-sessions", "codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          }).pipe(Effect.provideService(FileSystem.FileSystem, failingFileSystem));
          expect(candidateByPath(failed, fixture.oldSession).skipReason).toBe("stat-failed");
          expect(candidateByPath(failed, fixture.oldWorktree).skipReason).toBe("census-failed");

          const overflow = yield* runResidueReap({
            censusEntryCap: 0,
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          });
          expect(candidateByPath(overflow, fixture.oldWorktree).skipReason).toBe("census-overflow");
        }),
      removeTempDirectory
    )
  );

  it.effect("preserves dirty embedded git checkouts and reaps clean ones", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeFixture(root);
          const worktreesRoot = path.join(fixture.homeRoot, ".codex", "worktrees");
          const dirtyWorktree = path.join(worktreesRoot, "dirty-worktree");
          const cleanWorktree = path.join(worktreesRoot, "clean-worktree");
          const dirtyRepo = yield* makeEmbeddedRepo(dirtyWorktree);
          const cleanRepo = yield* makeEmbeddedRepo(cleanWorktree);
          yield* fs.writeFileString(path.join(dirtyRepo, "uncommitted.txt"), "unpreserved work\n");
          yield* fs.writeFileString(path.join(cleanRepo, "committed.txt"), "landed work\n");
          yield* runFixtureCommand(cleanRepo, "git", ["add", "committed.txt"]);
          yield* runFixtureCommand(cleanRepo, "git", ["commit", "--quiet", "-m", "fixture"]);
          yield* touchTreeDaysAgo(root, dirtyWorktree, 45);
          yield* touchTreeDaysAgo(root, cleanWorktree, 45);

          const report = yield* runResidueReap({
            apply: true,
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          });

          const dirty = candidateByPath(report, dirtyWorktree);
          expect(dirty.action).toBe("skip");
          expect(dirty.skipReason).toBe("dirty-tree");
          const exists12 = yield* fs.exists(path.join(dirtyRepo, "uncommitted.txt"));
          expect(exists12).toBe(true);
          const clean = candidateByPath(report, cleanWorktree);
          expect(clean.action).toBe("remove-dir");
          expect(clean.skipReason).toBeUndefined();
          const exists13 = yield* fs.exists(cleanWorktree);
          expect(exists13).toBe(false);
        }),
      removeTempDirectory
    )
  );

  it.effect("classifies a turbo cache directory by its newest descendant, not its own mtime", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeFixture(root);
          const staleDir = path.join(fixture.turboCacheRoot, "stale-dir");
          const freshInside = path.join(staleDir, "fresh.bin");
          yield* fs.makeDirectory(staleDir, { recursive: true });
          yield* fs.writeFileString(freshInside, "recent cache write\n");
          yield* touchDaysAgo(root, freshInside, 2);
          yield* touchDaysAgo(root, staleDir, 45);

          const report = yield* runResidueReap({
            classes: ["turbo-cache"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          });

          const stale = candidateByPath(report, staleDir);
          expect(stale.action).toBe("skip");
          expect(stale.skipReason).toBe("too-young");
          expect(candidateByPath(report, fixture.turboEntry).action).toBe("remove-file");
        }),
      removeTempDirectory
    )
  );

  it.effect("resolves a symlinked ancestor for removal while the report keeps the operator's path", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          // The operator's HOME is a symlink to the real store. Every candidate is reached
          // lexically through the link, but the removal must run on the resolved directory
          // so a repointed ancestor cannot redirect the recursive delete elsewhere.
          const realHome = path.join(root, "real-home");
          const linkedHome = path.join(root, "linked-home");
          const fixture = yield* makeFixture(realHome);
          yield* fs.symlink(fixture.homeRoot, linkedHome);
          const lexicalWorktree = path.join(linkedHome, ".codex", "worktrees", "old-worktree");

          const report = yield* runResidueReap({
            apply: true,
            classes: ["codex-worktrees"],
            homeRoot: linkedHome,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          });

          const reaped = candidateByPath(report, lexicalWorktree);
          expect(reaped.action).toBe("remove-dir");
          expect(reaped.path).toBe(lexicalWorktree);
          // The real directory behind the link is gone; the symlink itself is untouched.
          const exists14 = yield* fs.exists(fixture.oldWorktree);
          expect(exists14).toBe(false);
          (yield* fs.readLink(linkedHome).pipe(Effect.option)).pipe(O.isSome, assertTrue);
        }),
      removeTempDirectory
    )
  );

  it.effect("preserves external data behind every symlinked home residue root", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const homeRoot = path.join(root, "home");
          const external = path.join(root, "external");
          const payload = path.join(external, "photo-face-old", "keep.txt");
          const session = path.join(external, "old.jsonl");
          yield* fs.makeDirectory(path.dirname(payload), { recursive: true });
          yield* fs.writeFileString(payload, "unrelated work\n");
          yield* fs.writeFileString(session, "unrelated session\n");
          yield* touchTreeDaysAgo(root, external, 60);
          for (const relative of [".codex/sessions", ".codex/archived_sessions", ".codex/worktrees", ".cache/beep"]) {
            const linked = path.join(homeRoot, relative);
            yield* fs.makeDirectory(path.dirname(linked), { recursive: true });
            yield* fs.symlink(external, linked);
          }
          const report = yield* runResidueReap({
            apply: true,
            homeRoot,
            repoRoot: root,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
          });
          expect(report.reapedCount).toBe(0);
          const readFileString15 = yield* fs.readFileString(payload);
          expect(readFileString15).toBe("unrelated work\n");
          const readFileString16 = yield* fs.readFileString(session);
          expect(readFileString16).toBe("unrelated session\n");
          expect(A.every(report.candidates, (entry) => ResidueReapAction.is.skip(entry.action))).toBe(true);
        }),
      removeTempDirectory
    )
  );

  it.effect("rechecks the home boundary when a class root is repointed after discovery", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeFixture(root);
          const classRoot = path.dirname(fixture.oldWorktree);
          const moved = path.join(root, "moved-worktrees");
          const external = path.join(root, "external");
          const payload = path.join(external, "old-worktree", "keep.txt");
          yield* fs.makeDirectory(path.dirname(payload), { recursive: true });
          yield* fs.writeFileString(payload, "unrelated work\n");
          yield* touchTreeDaysAgo(root, external, 60);
          const swappingProbe = Effect.fn("rootSwappingProbe")(function* (target: string) {
            if (Str.Equivalence(target, fixture.oldWorktree) && !(yield* fs.exists(moved))) {
              yield* fs.rename(classRoot, moved);
              yield* fs.symlink(external, classRoot);
            }
            return O.some(false);
          }, Effect.orDie);
          const report = yield* runResidueReap({
            apply: true,
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            repoRoot: fixture.repoRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: swappingProbe,
          });
          expect(report.reapedCount).toBe(0);
          expect(candidateByPath(report, fixture.oldWorktree).skipReason).toBe("path-changed");
          const readFileString17 = yield* fs.readFileString(payload);
          expect(readFileString17).toBe("unrelated work\n");
          const exists18 = yield* fs.exists(path.join(moved, "old-worktree", "payload.txt"));
          expect(exists18).toBe(true);
        }),
      removeTempDirectory
    )
  );

  it.effect("rechecks the repository boundary when the Turbo cache root is repointed after discovery", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeFixture(root);
          const entry = path.join(fixture.turboCacheRoot, "old-directory");
          const moved = path.join(root, "moved-cache");
          const external = path.join(root, "external-cache");
          const payload = path.join(external, "old-directory", "keep.txt");
          yield* fs.makeDirectory(entry);
          yield* fs.writeFileString(path.join(entry, "payload.txt"), "original cache\n");
          yield* fs.makeDirectory(path.dirname(payload), { recursive: true });
          yield* fs.writeFileString(payload, "unrelated work\n");
          yield* touchTreeDaysAgo(root, entry, 60);
          yield* touchTreeDaysAgo(root, external, 60);
          const swappingProbe = Effect.fn("turboRootSwappingProbe")(function* (target: string) {
            if (Str.Equivalence(target, entry) && !(yield* fs.exists(moved))) {
              yield* fs.rename(fixture.turboCacheRoot, moved);
              yield* fs.symlink(external, fixture.turboCacheRoot);
            }
            return O.some(false);
          }, Effect.orDie);
          const report = yield* runResidueReap({
            apply: true,
            classes: ["turbo-cache"],
            homeRoot: fixture.homeRoot,
            repoRoot: fixture.repoRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: swappingProbe,
          });
          expect(report.reapedCount).toBe(0);
          expect(candidateByPath(report, entry).skipReason).toBe("path-changed");
          const readFileString19 = yield* fs.readFileString(payload);
          expect(readFileString19).toBe("unrelated work\n");
          const readFileString20 = yield* fs.readFileString(path.join(moved, "old-directory", "payload.txt"));
          expect(readFileString20).toBe("original cache\n");
        }),
      removeTempDirectory
    )
  );

  it.effect("skips a candidate whose path became a symlink after classification", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeFixture(root);
          // Stand in for the apply-time race: classify the real worktree, then swap it for a
          // symlink pointing at a live directory outside the reap root before removal.
          const classified = yield* runResidueReap({
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          });
          expect(candidateByPath(classified, fixture.oldWorktree).action).toBe("remove-dir");

          const bystander = path.join(root, "bystander");
          yield* fs.makeDirectory(bystander, { recursive: true });
          yield* fs.writeFileString(path.join(bystander, "keep.txt"), "live\n");
          yield* fs.remove(fixture.oldWorktree, { force: true, recursive: true });
          yield* fs.symlink(bystander, fixture.oldWorktree);

          const applied = yield* runResidueReap({
            apply: true,
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: noLiveCwd,
            repoRoot: fixture.repoRoot,
          });

          const skipped = candidateByPath(applied, fixture.oldWorktree);
          expect(skipped.action).toBe("skip");
          // The bystander the link pointed at is never followed for deletion.
          const exists21 = yield* fs.exists(path.join(bystander, "keep.txt"));
          expect(exists21).toBe(true);
        }),
      removeTempDirectory
    )
  );

  it.effect("leaves a directory renamed into the candidate's path after reassessment untouched", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeFixture(root);
          const moved = path.join(root, "moved");
          const probes = yield* Ref.make(0);
          // utimes takes Unix seconds: forty days before the fixture clock.
          const staleSeconds =
            (FIXTURE_NOW_MILLIS - Duration.toMillis(Duration.days(40))) / Duration.toMillis(Duration.seconds(1));
          // The liveness probe runs after the apply-time resolution and before the bound
          // removal. On its second visit to the candidate it moves the assessed directory
          // aside and puts an equally old-looking directory with another inode in its place.
          const swappingProbe = Effect.fn("swappingProbe")(function* (target: string) {
            if (!Str.Equivalence(target, fixture.oldWorktree)) {
              return O.some(false);
            }
            const visit = yield* Ref.updateAndGet(probes, (count) => count + 1);
            if (visit === 2) {
              yield* fs.rename(fixture.oldWorktree, moved);
              yield* fs.makeDirectory(fixture.oldWorktree);
              yield* fs.writeFileString(path.join(fixture.oldWorktree, "fresh.txt"), "live\n");
              yield* fs.utimes(path.join(fixture.oldWorktree, "fresh.txt"), staleSeconds, staleSeconds);
              yield* fs.utimes(fixture.oldWorktree, staleSeconds, staleSeconds);
            }
            return O.some(false);
          }, Effect.orDie);

          const applied = yield* runResidueReap({
            apply: true,
            classes: ["codex-worktrees"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            probeLiveCwd: swappingProbe,
            repoRoot: fixture.repoRoot,
          });

          const skipped = candidateByPath(applied, fixture.oldWorktree);
          expect(skipped.action).toBe("skip");
          expect(skipped.skipReason).toBe("path-changed");
          // Neither the directory that was assessed nor the one that replaced it was deleted.
          const exists22 = yield* fs.exists(path.join(fixture.oldWorktree, "fresh.txt"));
          expect(exists22).toBe(true);
          const readDirectory23 = yield* fs.readDirectory(moved);
          expect(A.isReadonlyArrayNonEmpty(readDirectory23)).toBe(true);
        }),
      removeTempDirectory
    )
  );

  it.effect("reports a removal failure when the bound tree cannot be emptied", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeFixture(root);
          const sealed = path.join(fixture.oldWorktree, "sealed");
          yield* fs.makeDirectory(sealed);
          yield* fs.writeFileString(path.join(sealed, "pinned.txt"), "stale\n");
          yield* touchTreeDaysAgo(root, fixture.oldWorktree, 40);

          // A directory without write permission cannot have its entries unlinked, so the
          // descriptor-bound removal fails part-way and says so instead of reporting a reap.
          const applied = yield* Effect.acquireUseRelease(
            fs.chmod(sealed, 0o500),
            () =>
              runResidueReap({
                apply: true,
                classes: ["codex-worktrees"],
                homeRoot: fixture.homeRoot,
                nowMillis: FIXTURE_NOW_MILLIS,
                probeLiveCwd: noLiveCwd,
                repoRoot: fixture.repoRoot,
              }),
            () => fs.chmod(sealed, 0o700).pipe(Effect.ignore)
          );

          const failed = candidateByPath(applied, fixture.oldWorktree);
          expect(failed.action).toBe("skip");
          expect(failed.skipReason).toBe("removal-failed");
          const exists24 = yield* fs.exists(path.join(sealed, "pinned.txt"));
          expect(exists24).toBe(true);
        }),
      removeTempDirectory
    )
  );

  it.effect("fails closed when the configured home root is empty or relative", () =>
    Effect.gen(function* () {
      const empty = yield* runResidueReap({ homeRoot: "" }).pipe(Effect.flip);
      expect(S.isSchemaError(empty)).toBe(true);
      const relative = yield* runResidueReap({ homeRoot: "relative/home" }).pipe(Effect.flip);
      expect(S.isSchemaError(relative)).toBe(true);
    })
  );

  it("renders reaped, eligible, and skipped rows with totals and warnings", () => {
    const base = {
      scannedAt: "2026-09-03T12:00:00.000Z",
      homeRoot: "/home/me",
      repoRoot: "/repo",
      maxAgeDays: 30,
      sessionMaxAgeDays: 36500,
      turboMaxAgeDays: 14,
      turboRunsMaxAgeDays: 1,
      sharedTurboCacheRoot: "/home/me/.cache/beep/turbo",
      sharedTurboMaxAgeDays: 14,
      sharedTurboMaxBytes: 21474836480,
      qualificationViewsKeep: 2,
      fleet: false,
      checkoutRoots: ["/repo"],
      classes: ["codex-sessions", "codex-worktrees"],
      reapedCount: 1,
      reclaimedBytes: 4096,
      warnings: ["Failed to remove /home/me/.codex/worktrees/stuck."],
    } as const;
    const applied = ResidueReapReport.make({
      ...base,
      applied: true,
      candidates: [
        ResidueReapCandidate.make({
          root: "/home/me/.codex/sessions",
          path: "/home/me/.codex/sessions/old.jsonl",
          reapClass: "codex-sessions",
          ageDays: 45.25,
          action: "remove-file",
          bytes: 4096,
        }),
        ResidueReapCandidate.make({
          root: "/home/me/.codex/worktrees",
          path: "/home/me/.codex/worktrees/opaque",
          reapClass: "codex-worktrees",
          action: "skip",
          skipReason: "census-failed",
          entriesScanned: 7,
        }),
      ],
    });
    const rendered = A.join(renderResidueReportLinesForTesting(applied), "\n");
    expect(rendered).toContain("RESIDUE REAP APPLY");
    expect(rendered).toContain("home root: /home/me");
    expect(rendered).toContain("thresholds: default=30d codex-sessions=36500d turbo=14d");
    expect(rendered).toContain("classes: codex-sessions, codex-worktrees");
    expect(rendered).toContain(
      "- remove-file class=codex-sessions age=45.3d bytes=4096 /home/me/.codex/sessions/old.jsonl"
    );
    expect(rendered).toContain(
      "- skip class=codex-worktrees age=unknown entries=7 reason=census-failed /home/me/.codex/worktrees/opaque"
    );
    expect(rendered).toContain("totals: candidates=2 reaped=1 reclaimed-bytes=4096");
    expect(rendered).toContain("warning: Failed to remove /home/me/.codex/worktrees/stuck.");

    const dryRun = A.join(
      renderResidueReportLinesForTesting(
        ResidueReapReport.make({ ...base, applied: false, candidates: [], reapedCount: 0, reclaimedBytes: 0 })
      ),
      "\n"
    );
    expect(dryRun).toContain("RESIDUE REAP DRY RUN");
  });

  it.effect("round-trips the residue-reap/v3 report schema and honors class filtering", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fixture = yield* makeFixture(root);
          const report = yield* runResidueReap({
            classes: ["turbo-cache"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            repoRoot: fixture.repoRoot,
          });
          const encoded = yield* encodeResidueReapReportJson(report);
          const decoded = yield* decodeResidueReapReportJson(encoded);
          expect(decoded).toEqual(report);
          expect(decoded.schemaVersion).toBe("residue-reap/v3");
          expect(decoded.classes).toEqual(["turbo-cache"]);
          expect(decoded.candidates).toHaveLength(1);
          expect(S.is(ResidueReapCandidate)(decoded.candidates[0])).toBe(true);
          // Earlier report tags must not decode as v3 archive reports.
          const v1Payload = Str.replace("residue-reap/v3", "residue-reap/v1")(encoded);
          const flip25 = yield* Effect.flip(decodeResidueReapReportJson(v1Payload));
          expect(S.isSchemaError(flip25)).toBe(true);

          const filtered = yield* runResidueReap({
            classes: ["turbo-runs", "qualification-views"],
            homeRoot: fixture.homeRoot,
            nowMillis: FIXTURE_NOW_MILLIS,
            repoRoot: fixture.repoRoot,
          });
          expect(filtered.classes).toEqual(["turbo-runs", "qualification-views"]);
          expect(A.some(filtered.candidates, (entry) => Str.Equivalence(entry.path, fixture.turboEntry))).toBe(false);
        }),
      removeTempDirectory
    )
  );

  describe("merged-preview", () => {
    const makePreviewRepo = Effect.fn("ResidueReapTest.makePreviewRepo")(function* (root: string, name: string) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* makeEmbeddedRepo(path.join(root, name));
      yield* fs.writeFileString(path.join(repoRoot, "README.md"), "fixture\n");
      yield* runFixtureCommand(repoRoot, "git", ["add", "README.md"]);
      yield* runFixtureCommand(repoRoot, "git", ["commit", "--quiet", "-m", "fixture"]);
      const yeetRoot = path.join(repoRoot, ".beep", "yeet");
      yield* fs.makeDirectory(yeetRoot, { recursive: true });
      return { repoRoot, yeetRoot };
    });

    const addPreviewWorktree = Effect.fn("ResidueReapTest.addPreviewWorktree")(function* (
      root: string,
      repoRoot: string,
      previewPath: string,
      daysAgo: number
    ) {
      const path = yield* Path.Path;
      yield* runFixtureCommand(repoRoot, "git", ["worktree", "add", "--quiet", "--detach", previewPath]);
      yield* touchDaysAgo(root, path.join(previewPath, ".git"), daysAgo);
      yield* touchDaysAgo(root, previewPath, daysAgo);
    });

    const listedWorktrees = Effect.fn("ResidueReapTest.listedWorktrees")(function* (repoRoot: string) {
      return yield* runFixtureCommand(repoRoot, "git", ["worktree", "list", "--porcelain"]);
    });

    it.effect("tears down a dead registered preview with git and removes an unregistered one", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const homeRoot = path.join(root, "home");
            yield* fs.makeDirectory(homeRoot, { recursive: true });
            const { repoRoot, yeetRoot } = yield* makePreviewRepo(root, "one");
            const registered = path.join(yeetRoot, "merged-preview-99999");
            const unregistered = path.join(yeetRoot, "merged-preview-88888");
            const ignored = path.join(yeetRoot, "merged-preview-x");
            const linked = path.join(yeetRoot, "merged-preview-1");
            const external = path.join(root, "external-preview");
            yield* addPreviewWorktree(root, repoRoot, registered, 3);
            yield* fs.makeDirectory(path.join(unregistered, "node_modules"), { recursive: true });
            yield* fs.writeFileString(path.join(unregistered, "node_modules", "dep.js"), "stale\n");
            yield* touchTreeDaysAgo(root, unregistered, 3);
            yield* fs.makeDirectory(ignored);
            yield* touchDaysAgo(root, ignored, 3);
            yield* fs.makeDirectory(external);
            yield* fs.writeFileString(path.join(external, "keep.txt"), "unrelated work\n");
            yield* touchTreeDaysAgo(root, external, 3);
            yield* fs.symlink(external, linked);
            const options = {
              classes: ["merged-preview"] as const,
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: noLiveCwd,
              probePidAlive: noLivePid,
              repoRoot,
            };

            const dryRun = yield* runResidueReap(options);
            expect(candidateByPath(dryRun, registered).action).toBe("worktree-remove");
            expect(candidateByPath(dryRun, registered).checkoutRoot).toBe(repoRoot);
            expect(candidateByPath(dryRun, unregistered).action).toBe("remove-dir");
            expect(candidateByPath(dryRun, linked).skipReason).toBe("wrong-shape");
            expect(A.some(dryRun.candidates, (entry) => Str.Equivalence(entry.path, ignored))).toBe(false);

            const applied = yield* runResidueReap({ ...options, apply: true });
            expect(applied.reapedCount).toBe(2);
            const exists26 = yield* fs.exists(registered);
            expect(exists26).toBe(false);
            const exists27 = yield* fs.exists(unregistered);
            expect(exists27).toBe(false);
            const listedWorktrees28 = yield* listedWorktrees(repoRoot);
            expect(F.pipe(listedWorktrees28, Str.includes("merged-preview-99999"))).toBe(false);
            const readFileString29 = yield* fs.readFileString(path.join(external, "keep.txt"));
            expect(readFileString29).toBe("unrelated work\n");
            const exists30 = yield* fs.exists(ignored);
            expect(exists30).toBe(true);
          }),
        removeTempDirectory
      )
    );

    it.effect("keeps previews whose owner is alive, whose directory is a live cwd, or that are too young", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const homeRoot = path.join(root, "home");
            yield* fs.makeDirectory(homeRoot, { recursive: true });
            const { repoRoot, yeetRoot } = yield* makePreviewRepo(root, "one");
            const owned = path.join(yeetRoot, "merged-preview-4242");
            const occupied = path.join(yeetRoot, "merged-preview-4343");
            const fresh = path.join(yeetRoot, "merged-preview-4444");
            yield* addPreviewWorktree(root, repoRoot, owned, 3);
            yield* addPreviewWorktree(root, repoRoot, occupied, 3);
            yield* addPreviewWorktree(root, repoRoot, fresh, 0);

            const report = yield* runResidueReap({
              apply: true,
              classes: ["merged-preview"],
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: (candidatePath) => Effect.succeedSome(Str.Equivalence(candidatePath, occupied)),
              probePidAlive: pidAlive(HashSet.make("4242")),
              repoRoot,
            });

            expect(candidateByPath(report, owned).skipReason).toBe("pid-alive");
            expect(candidateByPath(report, occupied).skipReason).toBe("live-cwd-ref");
            expect(candidateByPath(report, fresh).skipReason).toBe("too-young");
            expect(report.reapedCount).toBe(0);
            const exists31 = yield* fs.exists(owned);
            expect(exists31).toBe(true);
            const exists32 = yield* fs.exists(occupied);
            expect(exists32).toBe(true);
            const exists33 = yield* fs.exists(fresh);
            expect(exists33).toBe(true);
          }),
        removeTempDirectory
      )
    );

    it.effect("fails closed when the owner, the registration, or an embedded checkout cannot be probed", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const homeRoot = path.join(root, "home");
            const { repoRoot, yeetRoot } = yield* makePreviewRepo(root, "one");
            const preview = path.join(yeetRoot, "merged-preview-5151");
            yield* addPreviewWorktree(root, repoRoot, preview, 3);
            const worktree = path.join(homeRoot, ".codex", "worktrees", "probe-worktree");
            yield* makeEmbeddedRepo(worktree);
            yield* touchTreeDaysAgo(root, worktree, 45);
            const options = {
              classes: ["merged-preview", "codex-worktrees"] as const,
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: noLiveCwd,
              repoRoot,
            };

            const ownerUnknown = yield* runResidueReap({ ...options, probePidAlive: () => Effect.succeedNone });
            expect(candidateByPath(ownerUnknown, preview).skipReason).toBe("process-probe-failed");

            // Git refuses both the worktree listing and the status read, so neither path is reaped.
            const refusal = GitCommandError.make({
              kind: "failed",
              args: ["status"],
              cwd: root,
              exitCode: 128,
              stderr: "fatal",
            });
            const gitUnknown = yield* runResidueReap({ ...options, apply: true, probePidAlive: noLivePid }).pipe(
              Effect.provideService(
                Git,
                Git.makeTest({ worktreeList: () => Effect.fail(refusal), status: () => Effect.fail(refusal) })
              )
            );
            expect(candidateByPath(gitUnknown, preview).skipReason).toBe("git-probe-failed");
            expect(candidateByPath(gitUnknown, worktree).skipReason).toBe("git-probe-failed");
            expect(gitUnknown.reapedCount).toBe(0);
            const exists34 = yield* fs.exists(preview);
            expect(exists34).toBe(true);
            const exists35 = yield* fs.exists(worktree);
            expect(exists35).toBe(true);
          }),
        removeTempDirectory
      )
    );
  });

  describe("turbo-runs", () => {
    it.effect("reaps old run summaries only and never follows a linked runs root", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const homeRoot = path.join(root, "home");
            const repoRoot = path.join(root, "repo");
            const runsRoot = path.join(repoRoot, ".turbo", "runs");
            const oldRun = path.join(runsRoot, "old.json");
            const newRun = path.join(runsRoot, "new.json");
            const notes = path.join(runsRoot, "notes.txt");
            yield* fs.makeDirectory(homeRoot, { recursive: true });
            yield* fs.makeDirectory(runsRoot, { recursive: true });
            yield* Effect.forEach([oldRun, newRun, notes], (file) => fs.writeFileString(file, "{}\n"), {
              concurrency: 1,
              discard: true,
            });
            yield* touchDaysAgo(root, oldRun, 2);
            yield* touchDaysAgo(root, newRun, 0);
            yield* touchDaysAgo(root, notes, 5);

            const report = yield* runResidueReap({
              apply: true,
              classes: ["turbo-runs"],
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              repoRoot,
            });
            expect(candidateByPath(report, oldRun).action).toBe("remove-file");
            expect(candidateByPath(report, newRun).skipReason).toBe("too-young");
            expect(candidateByPath(report, notes).skipReason).toBe("wrong-shape");
            const exists36 = yield* fs.exists(oldRun);
            expect(exists36).toBe(false);
            const exists37 = yield* fs.exists(newRun);
            expect(exists37).toBe(true);
            const exists38 = yield* fs.exists(notes);
            expect(exists38).toBe(true);

            const linkedRepo = path.join(root, "linked-repo");
            const external = path.join(root, "external-runs");
            const externalRun = path.join(external, "old.json");
            yield* fs.makeDirectory(path.join(linkedRepo, ".turbo"), { recursive: true });
            yield* fs.makeDirectory(external);
            yield* fs.writeFileString(externalRun, "{}\n");
            yield* touchDaysAgo(root, externalRun, 5);
            yield* fs.symlink(external, path.join(linkedRepo, ".turbo", "runs"));
            const linkedOptions = {
              classes: ["turbo-runs"] as const,
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              repoRoot: linkedRepo,
            };
            const linkedRuns = path.join(linkedRepo, ".turbo", "runs");
            const assessed = yield* runResidueReap(linkedOptions);
            expect(candidateByPath(assessed, linkedRuns).skipReason).toBe("wrong-shape");
            const linked = yield* runResidueReap({ ...linkedOptions, apply: true });
            expect(linked.reapedCount).toBe(0);
            expect(candidateByPath(linked, linkedRuns).action).toBe("skip");
            const exists39 = yield* fs.exists(externalRun);
            expect(exists39).toBe(true);
          }),
        removeTempDirectory
      )
    );
  });

  describe("shared-turbo-cache", () => {
    // Groups A (20d), B (5d), C (3d), and D (0.1d); every member of a group has the same size.
    const makeSharedCache = Effect.fn("ResidueReapTest.makeSharedCache")(function* (root: string) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const homeRoot = path.join(root, "home");
      const cacheRoot = path.join(homeRoot, ".cache", "beep", "turbo");
      yield* fs.makeDirectory(cacheRoot, { recursive: true });
      const groups = [
        { key: "A", daysAgo: 20, size: 10 },
        { key: "B", daysAgo: 5, size: 20 },
        { key: "C", daysAgo: 3, size: 30 },
        { key: "D", daysAgo: 0.1, size: 40 },
      ] as const;
      yield* Effect.forEach(
        groups,
        Effect.fnUntraced(function* (group) {
          for (const suffix of [".tar.zst", "-meta.json", "-manifest.json"]) {
            const member = path.join(cacheRoot, `${group.key}${suffix}`);
            yield* fs.writeFileString(member, Str.repeat(group.size)("x"));
            yield* touchDaysAgo(root, member, group.daysAgo);
          }
        }),
        { concurrency: 1, discard: true }
      );
      const orphan = path.join(cacheRoot, "X-meta.json");
      yield* fs.writeFileString(orphan, "{}");
      yield* touchDaysAgo(root, orphan, 20);
      const member = (key: string, suffix: string) => path.join(cacheRoot, `${key}${suffix}`);
      return { cacheRoot, homeRoot, member, orphan };
    });

    it.effect("ages out old groups, then evicts oldest-written groups down to the byte budget", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fixture = yield* makeSharedCache(root);
            const options = {
              classes: ["shared-turbo-cache"] as const,
              homeRoot: fixture.homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              repoRoot: root,
              sharedTurboCacheRoot: fixture.cacheRoot,
            };
            // Budget = C + D: evicting B alone brings the survivors under the cap.
            const budgeted = yield* runResidueReap({ ...options, sharedTurboMaxBytes: 3 * 30 + 3 * 40 });
            for (const suffix of [".tar.zst", "-meta.json", "-manifest.json"]) {
              expect(candidateByPath(budgeted, fixture.member("A", suffix)).action).toBe("remove-file");
              expect(candidateByPath(budgeted, fixture.member("A", suffix)).groupKey).toBe("A");
              expect(candidateByPath(budgeted, fixture.member("B", suffix)).action).toBe("remove-file");
              expect(candidateByPath(budgeted, fixture.member("B", suffix)).groupKey).toBe("B");
              expect(candidateByPath(budgeted, fixture.member("C", suffix)).skipReason).toBe("within-size-budget");
              expect(candidateByPath(budgeted, fixture.member("D", suffix)).skipReason).toBe("too-young");
            }
            const orphan = candidateByPath(budgeted, fixture.orphan);
            expect(orphan.action).toBe("remove-file");
            expect(orphan.groupKey).toBe("X");
            // Within a group the archive leads, so an interrupted eviction is a clean cache miss.
            const groupA = A.filter(budgeted.candidates, (entry) => entry.groupKey === "A");
            expect(Str.endsWith(".tar.zst")(O.getOrThrow(A.head(groupA)).path)).toBe(true);

            // A zero budget still never touches the group written within the floor.
            const zero = yield* runResidueReap({ ...options, sharedTurboMaxBytes: 0 });
            expect(candidateByPath(zero, fixture.member("C", ".tar.zst")).action).toBe("remove-file");
            expect(candidateByPath(zero, fixture.member("D", ".tar.zst")).skipReason).toBe("too-young");
          }),
        removeTempDirectory
      )
    );

    it.effect("keeps a member turbo rewrote between assessment and removal", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const fixture = yield* makeSharedCache(root);
            const rewritten = fixture.member("B", "-meta.json");
            const nowSeconds = FIXTURE_NOW_MILLIS / Duration.toMillis(Duration.seconds(1));
            // realPath on a member first runs at apply time: rewrite the file right there.
            const rewritingFileSystem = FileSystem.makeNoop({
              ...fs,
              realPath: (target) =>
                Str.Equivalence(target, rewritten)
                  ? fs.utimes(target, nowSeconds, nowSeconds).pipe(Effect.andThen(fs.realPath(target)))
                  : fs.realPath(target),
            });
            const applied = yield* runResidueReap({
              apply: true,
              classes: ["shared-turbo-cache"],
              homeRoot: fixture.homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              repoRoot: root,
              sharedTurboCacheRoot: fixture.cacheRoot,
              sharedTurboMaxBytes: 3 * 30 + 3 * 40,
            }).pipe(Effect.provideService(FileSystem.FileSystem, rewritingFileSystem));
            expect(candidateByPath(applied, rewritten).skipReason).toBe("path-changed");
            const exists40 = yield* fs.exists(rewritten);
            expect(exists40).toBe(true);
            const exists41 = yield* fs.exists(fixture.member("B", ".tar.zst"));
            expect(exists41).toBe(false);
            const exists42 = yield* fs.exists(fixture.member("A", ".tar.zst"));
            expect(exists42).toBe(false);
            const exists43 = yield* fs.exists(fixture.member("C", ".tar.zst"));
            expect(exists43).toBe(true);
            const exists44 = yield* fs.exists(fixture.member("D", ".tar.zst"));
            expect(exists44).toBe(true);
          }),
        removeTempDirectory
      )
    );

    it.effect("refuses a shared cache root outside home and never reaps durable beep cache names whole", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const fixture = yield* makeSharedCache(root);
            const outside = path.join(root, "outside-turbo");
            yield* fs.makeDirectory(outside);
            const escaped = yield* runResidueReap({
              classes: ["shared-turbo-cache"],
              homeRoot: fixture.homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              repoRoot: root,
              sharedTurboCacheRoot: outside,
            });
            expect(candidateByPath(escaped, outside).skipReason).toBe("path-changed");
            expect(A.some(escaped.warnings, Str.includes(outside))).toBe(true);

            const beepCacheRoot = path.dirname(fixture.cacheRoot);
            const durable = ["turbo", "turbo-qualification", "codex-security", "effect-vitest-canon", "boolean-creep"];
            yield* Effect.forEach(
              durable,
              (name) => fs.makeDirectory(path.join(beepCacheRoot, name), { recursive: true }),
              { concurrency: 1, discard: true }
            );
            yield* touchTreeDaysAgo(root, beepCacheRoot, 90);
            const disposable = yield* runResidueReap({
              classes: ["beep-cache-disposable"],
              homeRoot: fixture.homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: noLiveCwd,
              repoRoot: root,
            });
            expect(disposable.candidates).toHaveLength(0);
          }),
        removeTempDirectory
      )
    );
  });

  describe("qualification-views", () => {
    const makeViews = Effect.fn("ResidueReapTest.makeViews")(function* (root: string) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const homeRoot = path.join(root, "home");
      const qualificationRoot = path.join(homeRoot, ".cache", "beep", "turbo-qualification");
      const viewsRoot = path.join(qualificationRoot, "dependencies");
      const evidenceRoot = path.join(qualificationRoot, "evidence");
      const view = (name: string) => path.join(viewsRoot, `view-${name}`);
      yield* Effect.forEach(
        [
          ["a", 1],
          ["b", 2],
          ["c", 3],
          ["d", 4],
          ["e", 5],
        ] as const,
        Effect.fnUntraced(function* ([name, daysAgo]) {
          const directory = view(name);
          yield* fs.makeDirectory(path.join(directory, "node_modules"), { recursive: true });
          for (const file of ["one.js", "two.js", "three.js"]) {
            yield* fs.writeFileString(path.join(directory, "node_modules", file), "dep\n");
          }
          yield* touchDaysAgo(root, directory, daysAgo);
        }),
        { concurrency: 1, discard: true }
      );
      yield* fs.makeDirectory(path.join(evidenceRoot, "e1"), { recursive: true });
      yield* fs.writeFileString(
        path.join(evidenceRoot, "e1", "dependencies.json"),
        `{"schemaVersion":"cache-dependency-materialization/v1","authority":"local-installed-tree-snapshot","directory":"${view("d")}","tree":{"entries":3}}`
      );
      return { evidenceRoot, homeRoot, view };
    });

    it.effect("keeps the newest views, cited views, and live views, and reaps the rest without a census", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const fixture = yield* makeViews(root);
            const report = yield* runResidueReap({
              apply: true,
              // A census would overflow on every view; the class must not need one.
              censusEntryCap: 1,
              classes: ["qualification-views"],
              homeRoot: fixture.homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: (candidatePath) => Effect.succeedSome(Str.Equivalence(candidatePath, fixture.view("c"))),
              repoRoot: root,
            });
            expect(candidateByPath(report, fixture.view("a")).skipReason).toBe("kept-newest");
            expect(candidateByPath(report, fixture.view("b")).skipReason).toBe("kept-newest");
            expect(candidateByPath(report, fixture.view("c")).skipReason).toBe("live-cwd-ref");
            expect(candidateByPath(report, fixture.view("d")).skipReason).toBe("evidence-referenced");
            expect(candidateByPath(report, fixture.view("e")).action).toBe("remove-dir");
            expect(report.reapedCount).toBe(1);
            const exists45 = yield* fs.exists(fixture.view("e"));
            expect(exists45).toBe(false);
            const exists46 = yield* fs.exists(fixture.view("d"));
            expect(exists46).toBe(true);
            const exists47 = yield* fs.exists(fixture.view("a"));
            expect(exists47).toBe(true);
          }),
        removeTempDirectory
      )
    );

    it.effect("fails closed on a malformed evidence receipt", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const fixture = yield* makeViews(root);
            yield* fs.makeDirectory(path.join(fixture.evidenceRoot, "e2"));
            yield* fs.writeFileString(path.join(fixture.evidenceRoot, "e2", "dependencies.json"), "{not json");
            const report = yield* runResidueReap({
              apply: true,
              classes: ["qualification-views"],
              homeRoot: fixture.homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: noLiveCwd,
              repoRoot: root,
            });
            expect(A.every(report.candidates, (entry) => entry.skipReason === "census-failed")).toBe(true);
            expect(report.candidates).toHaveLength(5);
            const exists48 = yield* fs.exists(fixture.view("e"));
            expect(exists48).toBe(true);
          }),
        removeTempDirectory
      )
    );
  });

  describe("fleet", () => {
    const seedCheckout = Effect.fn("ResidueReapTest.seedCheckout")(function* (root: string, name: string) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* makeEmbeddedRepo(path.join(root, name));
      yield* fs.writeFileString(path.join(repoRoot, "README.md"), "fixture\n");
      yield* runFixtureCommand(repoRoot, "git", ["add", "README.md"]);
      yield* runFixtureCommand(repoRoot, "git", ["commit", "--quiet", "-m", "fixture"]);
      const cacheEntry = path.join(repoRoot, ".turbo", "cache", "old.tar.zst");
      const run = path.join(repoRoot, ".turbo", "runs", "old.json");
      const preview = path.join(repoRoot, ".beep", "yeet", "merged-preview-77777");
      yield* fs.makeDirectory(path.dirname(cacheEntry), { recursive: true });
      yield* fs.makeDirectory(path.dirname(run), { recursive: true });
      yield* fs.makeDirectory(path.dirname(preview), { recursive: true });
      yield* fs.writeFileString(cacheEntry, "cache\n");
      yield* fs.writeFileString(run, "{}\n");
      yield* touchDaysAgo(root, cacheEntry, 20);
      yield* touchDaysAgo(root, run, 2);
      yield* runFixtureCommand(repoRoot, "git", ["worktree", "add", "--quiet", "--detach", preview]);
      yield* touchDaysAgo(root, path.join(preview, ".git"), 3);
      yield* touchDaysAgo(root, preview, 3);
      return { cacheEntry, preview, repoRoot, run };
    });

    it.effect("sweeps repository-scoped classes in every distinct checkout root", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const homeRoot = path.join(root, "home");
            yield* fs.makeDirectory(homeRoot, { recursive: true });
            const first = yield* seedCheckout(root, "first");
            const second = yield* seedCheckout(root, "second");
            const alias = path.join(root, "alias-of-first");
            yield* fs.symlink(first.repoRoot, alias);

            const report = yield* runResidueReap({
              apply: true,
              checkoutRoots: [first.repoRoot, second.repoRoot, alias],
              classes: ["turbo-cache", "turbo-runs", "merged-preview"],
              fleet: true,
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: noLiveCwd,
              probePidAlive: noLivePid,
              repoRoot: first.repoRoot,
            });
            expect(report.fleet).toBe(true);
            expect(report.checkoutRoots).toHaveLength(2);
            for (const checkout of [first, second]) {
              for (const target of [checkout.cacheEntry, checkout.run, checkout.preview]) {
                expect(candidateByPath(report, target).checkoutRoot).toBe(checkout.repoRoot);
                const exists49 = yield* fs.exists(target);
                expect(exists49).toBe(false);
              }
            }
            expect(report.reapedCount).toBe(6);
          }),
        removeTempDirectory
      )
    );

    it.effect("rechecks each checkout's boundary when its Turbo cache root is repointed after discovery", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const homeRoot = path.join(root, "home");
            yield* fs.makeDirectory(homeRoot, { recursive: true });
            const first = path.join(root, "first");
            const second = path.join(root, "second");
            const secondCache = path.join(second, ".turbo", "cache");
            const entry = path.join(secondCache, "old-directory");
            const moved = path.join(root, "moved-cache");
            const external = path.join(root, "external-cache");
            const payload = path.join(external, "old-directory", "keep.txt");
            yield* fs.makeDirectory(path.join(first, ".turbo", "cache"), { recursive: true });
            yield* fs.makeDirectory(entry, { recursive: true });
            yield* fs.writeFileString(path.join(entry, "payload.txt"), "original cache\n");
            yield* fs.makeDirectory(path.dirname(payload), { recursive: true });
            yield* fs.writeFileString(payload, "unrelated work\n");
            yield* touchTreeDaysAgo(root, entry, 60);
            yield* touchTreeDaysAgo(root, external, 60);
            const swappingProbe = Effect.fn("fleetTurboRootSwappingProbe")(function* (target: string) {
              if (Str.Equivalence(target, entry) && !(yield* fs.exists(moved))) {
                yield* fs.rename(secondCache, moved);
                yield* fs.symlink(external, secondCache);
              }
              return O.some(false);
            }, Effect.orDie);
            const report = yield* runResidueReap({
              apply: true,
              checkoutRoots: [first, second],
              classes: ["turbo-cache"],
              fleet: true,
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: swappingProbe,
              repoRoot: first,
            });
            expect(report.reapedCount).toBe(0);
            expect(candidateByPath(report, entry).skipReason).toBe("path-changed");
            expect(candidateByPath(report, entry).checkoutRoot).toBe(second);
            const readFileString50 = yield* fs.readFileString(payload);
            expect(readFileString50).toBe("unrelated work\n");
            const readFileString51 = yield* fs.readFileString(path.join(moved, "old-directory", "payload.txt"));
            expect(readFileString51).toBe("original cache\n");
          }),
        removeTempDirectory
      )
    );

    it.effect("keeps the discovery boundary when a checkout root is replaced before apply", () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const homeRoot = path.join(root, "home");
            const first = path.join(root, "first");
            const second = path.join(root, "second");
            const moved = path.join(root, "moved-checkout");
            const external = path.join(root, "external-checkout");
            const entry = path.join(second, ".turbo", "cache", "old-directory");
            const externalData = path.join(external, ".turbo", "cache", "old-directory", "keep.txt");
            yield* fs.makeDirectory(homeRoot, { recursive: true });
            yield* fs.makeDirectory(first, { recursive: true });
            yield* fs.makeDirectory(entry, { recursive: true });
            yield* fs.writeFileString(path.join(entry, "cache.txt"), "old cache\n");
            yield* fs.makeDirectory(path.dirname(externalData), { recursive: true });
            yield* fs.writeFileString(externalData, "unrelated work\n");
            yield* touchTreeDaysAgo(root, entry, 60);
            yield* touchTreeDaysAgo(root, path.dirname(externalData), 60);
            let inspections = 0;
            const swappingProbe = Effect.fn("checkoutRootSwappingProbe")(function* (target: string) {
              if (Str.Equivalence(target, entry) && ++inspections === 2) {
                yield* fs.rename(second, moved);
                yield* fs.symlink(external, second);
              }
              return O.some(false);
            }, Effect.orDie);

            const report = yield* runResidueReap({
              apply: true,
              checkoutRoots: [first, second],
              classes: ["turbo-cache"],
              fleet: true,
              homeRoot,
              nowMillis: FIXTURE_NOW_MILLIS,
              probeLiveCwd: swappingProbe,
              repoRoot: first,
            });
            expect(inspections).toBeGreaterThanOrEqual(2);
            expect(report.reapedCount).toBe(0);
            expect(candidateByPath(report, entry).skipReason).toBe("path-changed");
            const readFileString52 = yield* fs.readFileString(externalData);
            expect(readFileString52).toBe("unrelated work\n");
          }),
        removeTempDirectory
      )
    );
  });

  it("groups fleet rows by checkout with per-class subtotals and caps human rows", () => {
    const rows = A.makeBy(30, (index) =>
      ResidueReapCandidate.make({
        root: "/repo-a/.turbo/cache",
        path: `/repo-a/.turbo/cache/entry-${index}`,
        reapClass: "turbo-cache",
        checkoutRoot: "/repo-a",
        ageDays: 20,
        action: "remove-file",
        bytes: 10,
      })
    );
    const report = ResidueReapReport.make({
      scannedAt: "2026-09-03T12:00:00.000Z",
      homeRoot: "/home/me",
      repoRoot: "/repo-a",
      maxAgeDays: 30,
      turboMaxAgeDays: 14,
      turboRunsMaxAgeDays: 1,
      sharedTurboCacheRoot: "/home/me/.cache/beep/turbo",
      sharedTurboMaxAgeDays: 14,
      sharedTurboMaxBytes: 21474836480,
      qualificationViewsKeep: 2,
      fleet: true,
      checkoutRoots: ["/repo-a", "/repo-b"],
      applied: false,
      classes: ["turbo-cache", "qualification-views"],
      candidates: A.append(
        rows,
        ResidueReapCandidate.make({
          root: "/home/me/.cache/beep/turbo-qualification/dependencies",
          path: "/home/me/.cache/beep/turbo-qualification/dependencies/view-a",
          reapClass: "qualification-views",
          action: "skip",
          skipReason: "kept-newest",
        })
      ),
      reapedCount: 0,
      reclaimedBytes: 0,
      warnings: [],
    });
    const rendered = A.join(renderResidueReportLinesForTesting(report), "\n");
    expect(rendered).toContain("checkouts: 2 (fleet)");
    expect(rendered).toContain("== checkout: /repo-a ==");
    expect(rendered).toContain("turbo-cache: candidates=30 eligible=30 skipped=0 eligible-bytes=300");
    expect(rendered).toContain("... 5 more turbo-cache rows omitted; --json lists every candidate");
    expect(rendered).toContain("== home ==");
    expect(rendered).toContain(
      "qualification-views: candidates=1 eligible=0 skipped=1 eligible-bytes=apparent-only skip-reasons: kept-newest=1"
    );
  });
});

const retentionFixture = Effect.fn("ResidueReapTest.retentionFixture")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* makeEmbeddedRepo(root);
  const homeRoot = path.join(root, "home");
  const target = path.join(repoRoot, ".beep", "ci", "obsolete");
  yield* fs.makeDirectory(homeRoot, { recursive: true });
  yield* fs.makeDirectory(target, { recursive: true });
  yield* fs.makeDirectory(path.join(repoRoot, ".beep", "retention"), { recursive: true });
  yield* fs.makeDirectory(path.join(repoRoot, "standards"), { recursive: true });
  yield* fs.writeFileString(path.join(repoRoot, ".gitignore"), ".beep/\n");
  yield* fs.writeFileString(
    path.join(repoRoot, "standards", "receipt.md"),
    "Completed scanner run; generated output can be reproduced.\n"
  );
  yield* fs.writeFileString(path.join(target, "payload.txt"), "preserve these bytes");
  const ruling = ResidueRetentionRuling.make({
    path: ".beep/ci/obsolete",
    owner: "quality-fixture",
    state: "completed",
    disposition: "regenerable",
    evidence: "standards/retention.json",
    regeneration: "synthetic scanner",
    reason: "redundant derivative",
  });
  const argument = path.join(repoRoot, ".beep", "retention", "checkout-generated.json");
  const encodedRulingArrayJson1 = yield* encodeRulingArrayJson([ruling]);
  yield* fs.writeFileString(argument, encodedRulingArrayJson1);
  const argument1 = path.join(repoRoot, "standards", "retention.json");
  const encodedRulingJson2 = yield* encodeRulingJson(ruling);
  yield* fs.writeFileString(argument1, encodedRulingJson2);
  yield* runFixtureCommand(repoRoot, "git", ["add", "."]);
  yield* runFixtureCommand(repoRoot, "git", ["commit", "--quiet", "-m", "fixture"]);
  yield* touchTreeDaysAgo(root, path.join(repoRoot, ".beep"), 45);
  return {
    repoRoot,
    homeRoot,
    target,
    ruling,
    classes: ["checkout-generated"] as const,
    nowMillis: FIXTURE_NOW_MILLIS,
    probeLiveCwd: noLiveCwd,
    probePidAlive: noLivePid,
  };
});

const rulingJson = S.fromJsonString(ResidueRetentionRuling);
const rulingArrayJson = ResidueRetentionRuling.pipe(S.Array, S.fromJsonString);
const encodeRulingArrayJson = S.encodeEffect(rulingArrayJson);
const encodeRulingJson = S.encodeEffect(rulingJson);
const decodeRulingJson = S.decodeEffect(rulingJson);
const equivalentRuling = S.toEquivalence(ResidueRetentionRuling);

it.effect.prop(
  "preserves owner, terminal state and evidence binding through JSON for every schema-derived ruling",
  [Arbitrary.schema(ResidueRetentionRuling)],
  Effect.fnUntraced(function* ([ruling]) {
    const encodedRulingJson = yield* encodeRulingJson(ruling);
    const decoded = yield* decodeRulingJson(encodedRulingJson);
    expect(equivalentRuling(ruling, decoded)).toBe(true);
    expect(decoded.schemaVersion).toBe("residue-retention/v1");
  }),
  { arbitrary: { runs: 20, seed: 7 } }
);

it.layer(ResidueReapTestLayer, { timeout: "30 seconds" })("checkout retention archives", (it) => {
  it.effect("persists dry-run ownership and moves without deleting, then restores", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const dry = yield* runResidueReap(fixture);
              const row = candidateByPath(dry, fixture.target);
              expect(row.action).toBe("archive-move");
              expect(row.owner).toBe("quality-fixture");
              expect(row.terminalState).toBe("completed");
              const exists53 = yield* fs.exists(O.getOrThrow(O.fromUndefinedOr(dry.reportPath)));
              expect(exists53).toBe(true);
              const applied = yield* runResidueReap({ ...fixture, apply: true });
              const moved = candidateByPath(applied, fixture.target);
              expect(applied.reapedCount).toBe(1);
              expect(applied.reclaimedBytes).toBe(0);
              const runRoot = path.dirname(O.getOrThrow(O.fromUndefinedOr(applied.reportPath)));
              const originalPlan = yield* fs.readFileString(path.join(runRoot, "plan.json"));
              const originalReport = yield* fs.readFileString(path.join(runRoot, "report.json"));
              const exists54 = yield* fs.exists(fixture.target);
              expect(exists54).toBe(false);
              const readFileString55 = yield* fs.readFileString(
                path.join(O.getOrThrow(O.fromUndefinedOr(moved.recoveryDestination)), "payload.txt")
              );
              expect(readFileString55).toBe("preserve these bytes");
              yield* runResidueReap({ ...fixture, restore: O.getOrThrow(O.fromUndefinedOr(applied.runId)) });
              const readFileString56 = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
              expect(readFileString56).toBe("preserve these bytes");
              const resumed = yield* runResidueReap({
                ...fixture,
                resume: O.getOrThrow(O.fromUndefinedOr(applied.runId)),
              });
              expect(resumed.reapedCount).toBe(0);
              expect(resumed.mode).toBe("resume");
              const exists57 = yield* fs.exists(fixture.target);
              expect(exists57).toBe(true);
              const readFileString58 = yield* fs.readFileString(path.join(runRoot, "plan.json"));
              expect(readFileString58).toBe(originalPlan);
              const readFileString59 = yield* fs.readFileString(path.join(runRoot, "report.json"));
              expect(readFileString59).toBe(originalReport);
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("decodes and resumes a persisted plan that predates the session limit", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* retentionFixture(root);
          const plan = yield* runResidueReap(fixture);
          const runId = O.getOrThrow(O.fromUndefinedOr(plan.runId));
          const planPath = path.join(fixture.repoRoot, ".beep", "residue-reap", runId, "plan.json");
          const { sessionMaxAgeDays, ...older } = plan;
          expect(sessionMaxAgeDays).toBe(36500);
          const encoded = yield* encodeResidueReapReportJson(ResidueReapReport.make(older));
          expect(encoded).not.toContain("sessionMaxAgeDays");
          yield* fs.writeFileString(planPath, encoded);

          const resumed = yield* runResidueReap({ ...fixture, resume: runId });
          expect(resumed.reapedCount).toBe(1);
          expect(resumed.sessionMaxAgeDays).toBeUndefined();
          expect(A.join(renderResidueReportLinesForTesting(resumed), "\n")).toContain(
            "thresholds: default=30d turbo=14d"
          );
          const restored = yield* runResidueReap({ ...fixture, restore: runId });
          expect(restored.mode).toBe("restore");
          const payload = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
          expect(payload).toBe("preserve these bytes");
        }),
      removeTempDirectory
    )
  );

  it.effect("archives sibling candidates despite parent mtime changes and prunes archive census", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const second = path.join(fixture.repoRoot, ".beep", "ci", "second");
              yield* fs.makeDirectory(second);
              yield* fs.writeFileString(path.join(second, "payload.txt"), "second payload");
              const ruling = ResidueRetentionRuling.make({
                ...fixture.ruling,
                path: ".beep/ci/second",
                evidence: "standards/second.json",
              });
              const argument2 = path.join(fixture.repoRoot, "standards", "second.json");
              const encodedRulingJson3 = yield* encodeRulingJson(ruling);
              yield* fs.writeFileString(argument2, encodedRulingJson3);
              const argument3 = path.join(fixture.repoRoot, ".beep", "retention", "checkout-generated.json");
              const encodedRulingArrayJson4 = yield* encodeRulingArrayJson([fixture.ruling, ruling]);
              yield* fs.writeFileString(argument3, encodedRulingArrayJson4);
              yield* fs.writeFileString(path.join(fixture.repoRoot, "standards", "café.md"), "ordinary evidence");
              yield* runFixtureCommand(fixture.repoRoot, "git", ["add", "."]);
              yield* runFixtureCommand(fixture.repoRoot, "git", ["commit", "--quiet", "-m", "second fixture"]);
              const oldArchive = path.join(fixture.repoRoot, ".beep", "residue-reap", "old", "archive");
              yield* fs.makeDirectory(oldArchive, { recursive: true });
              yield* Effect.forEach(
                A.range(1, 30),
                (i) => fs.writeFileString(path.join(oldArchive, `${i}`), "preserved"),
                { concurrency: 1 }
              );
              yield* runFixtureCommand(fixture.repoRoot, "find", [
                path.join(fixture.repoRoot, ".beep"),
                "-exec",
                "touch",
                "-d",
                "45 days ago",
                "{}",
                "+",
              ]);
              const report = yield* runResidueReap({
                ...fixture,
                nowMillis: yield* Clock.currentTimeMillis,
                apply: true,
                censusEntryCap: 20,
              });
              expect(report.reapedCount).toBe(2);
              const exists60 = yield* fs.exists(fixture.target);
              expect(exists60).toBe(false);
              const exists61 = yield* fs.exists(second);
              expect(exists61).toBe(false);
              const exists62 = yield* fs.exists(path.join(oldArchive, "30"));
              expect(exists62).toBe(true);
              yield* fs.makeDirectory(fixture.target);
              const blocked = yield* runResidueReap({
                ...fixture,
                restore: O.getOrThrow(O.fromUndefinedOr(report.runId)),
              }).pipe(Effect.flip);
              expect(blocked.message).toContain("Restore refuses an occupied source");
              const readFileString63 = yield* fs.readFileString(path.join(second, "payload.txt"));
              expect(readFileString63).toBe("second payload");
              yield* fs.remove(fixture.target, { recursive: true });
              yield* runResidueReap({ ...fixture, restore: O.getOrThrow(O.fromUndefinedOr(report.runId)) });
              const readFileString64 = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
              expect(readFileString64).toBe("preserve these bytes");
            })
          )
        ),
      removeTempDirectory
    ).pipe(TestClock.withLive)
  );

  it.effect("observes other fleet owners and refuses nonexistent recovery without creating a run", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const invoking = yield* makeEmbeddedRepo(fixture.homeRoot);
              const report = yield* runResidueReap({
                ...fixture,
                repoRoot: invoking,
                checkoutRoots: [invoking, fixture.repoRoot],
                apply: true,
              });
              const row = candidateByPath(report, fixture.target);
              expect(row.action).toBe("skip");
              expect(row.skipReason).toBe("foreign-owner");
              expect(row.retentionReason).toBe("fleet observation only; archive from the owning checkout");
              const exists65 = yield* fs.exists(fixture.target);
              expect(exists65).toBe(true);
              const unknown = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
              const failed = yield* runResidueReap({ ...fixture, resume: unknown }).pipe(Effect.flip);
              expect(failed.message).toContain("plan.json does not exist");
              const exists66 = yield* fs.exists(path.join(fixture.repoRoot, ".beep", "residue-reap", unknown));
              expect(exists66).toBe(false);
              yield* fs.remove(fixture.repoRoot, { recursive: true });
              for (const mode of ["resume", "restore"] as const) {
                const recovered = yield* runResidueReap({
                  ...fixture,
                  repoRoot: invoking,
                  [mode]: O.getOrThrow(O.fromUndefinedOr(report.runId)),
                });
                expect(recovered.warnings).toEqual([]);
                expect(candidateByPath(recovered, fixture.target).retentionReason).toBe(row.retentionReason);
              }
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("archives and restores a clean unlinked repository directly inside a candidate", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const nested = yield* makeEmbeddedRepo(fixture.target);
              yield* fs.writeFileString(path.join(nested, "tracked.txt"), "nested payload");
              yield* runFixtureCommand(nested, "git", ["add", "."]);
              yield* runFixtureCommand(nested, "git", ["commit", "--quiet", "-m", "clean nested"]);
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              const applied = yield* runResidueReap({ ...fixture, apply: true });
              expect(applied.reapedCount).toBe(1);
              expect(candidateByPath(applied, fixture.target).action).toBe("archive-move");
              const exists67 = yield* fs.exists(fixture.target);
              expect(exists67).toBe(false);
              yield* runResidueReap({ ...fixture, restore: O.getOrThrow(O.fromUndefinedOr(applied.runId)) });
              const readFileString68 = yield* fs.readFileString(path.join(nested, "tracked.txt"));
              expect(readFileString68).toBe("nested payload");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("keeps linked nested clones and dirty nested worktrees intact", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const nested = yield* makeEmbeddedRepo(fixture.target);
              yield* fs.writeFileString(path.join(nested, "tracked.txt"), "original");
              yield* runFixtureCommand(nested, "git", ["add", "."]);
              yield* runFixtureCommand(nested, "git", ["commit", "--quiet", "-m", "nested"]);
              yield* fs.writeFileString(path.join(nested, "tracked.txt"), "dirty");
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              const dirty = yield* runResidueReap(fixture);
              expect(candidateByPath(dirty, fixture.target).skipReason).toBe("dirty-tree");
              yield* runFixtureCommand(nested, "git", ["checkout", "--", "tracked.txt"]);
              const linked = path.join(fixture.homeRoot, "linked-nested");
              yield* runFixtureCommand(nested, "git", ["worktree", "add", "--detach", linked, "HEAD"]);
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              const retained = yield* runResidueReap({ ...fixture, apply: true });
              expect(candidateByPath(retained, fixture.target).skipReason).toBe("protected-name");
              const exists69 = yield* fs.exists(path.join(linked, "tracked.txt"));
              expect(exists69).toBe(true);
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("prunes embedded dependency trees and counts dangling links without following them", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const preview = path.join(fixture.repoRoot, ".beep", "yeet", "merged-preview-old");
              yield* makeEmbeddedRepo(preview);
              const deps = path.join(fixture.repoRoot, ".beep", "node_modules");
              yield* fs.makeDirectory(deps, { recursive: true });
              yield* Effect.forEach(
                A.range(1, 40),
                (i) => fs.writeFileString(path.join(deps, `${i}.pid`), "vendored"),
                { concurrency: 1 }
              );
              yield* fs.symlink(
                path.join(fixture.homeRoot, "absent"),
                path.join(fixture.repoRoot, ".beep", "dangling")
              );
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              const exists70 = yield* fs.exists(path.join(fixture.homeRoot, "absent"));
              expect(exists70).toBe(false);
              const outside = path.join(fixture.homeRoot, "outside-protected");
              yield* fs.makeDirectory(outside);
              yield* fs.writeFileString(path.join(outside, "proof-ledger.ndjson"), "outside proof");
              yield* fs.symlink(outside, path.join(fixture.repoRoot, ".beep", "outside-reference"));
              const report = yield* runResidueReap({ ...fixture, censusEntryCap: 20, apply: true });
              const readFileString71 = yield* fs.readFileString(path.join(outside, "proof-ledger.ndjson"));
              expect(readFileString71).toBe("outside proof");
              expect(candidateByPath(report, fixture.target).action).toBe("archive-move");
              const exists72 = yield* fs.exists(deps);
              expect(exists72).toBe(true);
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("preserves a fenced-live archive when a writer appears and rollback is occupied", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const holder = yield* Ref.make(O.none<string>());
              const table = {
                self: process.pid,
                pids: Effect.succeedSome([987654]),
                cwd: F.constant(Effect.succeedNone),
                status: F.constant(Effect.succeedNone),
                jobControl: F.constant(Effect.succeedNone),
                watching: F.constant(Effect.succeed(false)),
                descriptors: Effect.fn("ResidueReapTest.descriptors")(function* () {
                  const destination = yield* Ref.get(holder);
                  if (O.isNone(destination)) return A.empty<string>();
                  if (!(yield* fs.exists(fixture.target).pipe(Effect.orDie))) {
                    yield* fs.makeDirectory(fixture.target).pipe(Effect.orDie);
                  }
                  return [destination.value];
                }),
              };
              const applied = yield* runResidueReap({
                ...fixture,
                apply: true,
                archiveCheckpoint: Effect.fn("ResidueReapTest.archiveCheckpoint")(function* (
                  phase: "intent" | "moved"
                ) {
                  if (!Str.Equivalence(phase, "intent")) return;
                  const pipe73 = yield* fs
                    .readDirectory(path.join(fixture.repoRoot, ".beep", "residue-reap"))
                    .pipe(Effect.orDie);
                  const runs = A.filter(pipe73, S.is(RunDirectoryName));
                  yield* Ref.set(
                    holder,
                    O.some(
                      path.join(fixture.repoRoot, ".beep", "residue-reap", O.getOrThrow(A.head(runs)), "archive", "0")
                    )
                  );
                }),
              }).pipe(Effect.provideService(ProcessTable, table));
              expect(applied.reapedCount).toBe(0);
              expect(candidateByPath(applied, fixture.target).skipReason).toBe("lock-held");
              expect(A.join(applied.warnings, " ")).toContain("phase=fenced-live");
              const runRoot = path.dirname(O.getOrThrow(O.fromUndefinedOr(applied.reportPath)));
              const readFileString74 = yield* fs.readFileString(path.join(runRoot, "archive", "0", "payload.txt"));
              expect(readFileString74).toBe("preserve these bytes");
              yield* fs.remove(fixture.target, { recursive: true });
              const resumed = yield* runResidueReap({
                ...fixture,
                resume: O.getOrThrow(O.fromUndefinedOr(applied.runId)),
              });
              expect(resumed.reapedCount).toBe(0);
              expect(candidateByPath(resumed, fixture.target).retentionReason).toBe(
                "fenced-live; restore or start a new run"
              );
              const readFileString75 = yield* fs.readFileString(path.join(runRoot, "archive", "0.intent.json"));
              expect(readFileString75).toContain("fenced-live");
              yield* runResidueReap({ ...fixture, restore: O.getOrThrow(O.fromUndefinedOr(applied.runId)) });
              const readFileString76 = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
              expect(readFileString76).toBe("preserve these bytes");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("recovers through a symlinked checkout ancestor", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const alias = path.join(fixture.homeRoot, "owner-alias");
              yield* fs.symlink(fixture.repoRoot, alias);
              const options = { ...fixture, repoRoot: alias };
              const applied = yield* runResidueReap({ ...options, apply: true });
              expect(applied.reapedCount).toBe(1);
              yield* runResidueReap({ ...options, restore: O.getOrThrow(O.fromUndefinedOr(applied.runId)) });
              const readFileString77 = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
              expect(readFileString77).toBe("preserve these bytes");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("archives a file-shaped stale pid and restores the exact record", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const target = path.join(fixture.repoRoot, ".beep", "stale.pid");
              const ruling = ResidueRetentionRuling.make({
                ...fixture.ruling,
                path: ".beep/stale.pid",
                evidence: "standards/pid.json",
              });
              yield* fs.writeFileString(target, "987654");
              const argument4 = path.join(fixture.repoRoot, "standards", "pid.json");
              const encodedRulingJson5 = yield* encodeRulingJson(ruling);
              yield* fs.writeFileString(argument4, encodedRulingJson5);
              const argument5 = path.join(fixture.repoRoot, ".beep", "retention", "checkout-pids.json");
              const encodedRulingArrayJson6 = yield* encodeRulingArrayJson([ruling]);
              yield* fs.writeFileString(argument5, encodedRulingArrayJson6);
              yield* runFixtureCommand(fixture.repoRoot, "git", ["add", "."]);
              yield* runFixtureCommand(fixture.repoRoot, "git", ["commit", "--quiet", "-m", "pid proof"]);
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              const options = { ...fixture, classes: ["checkout-pids"] as const };
              const applied = yield* runResidueReap({ ...options, apply: true });
              expect(applied.reapedCount).toBe(1);
              yield* runResidueReap({ ...options, restore: O.getOrThrow(O.fromUndefinedOr(applied.runId)) });
              const readFileString78 = yield* fs.readFileString(target);
              expect(readFileString78).toBe("987654");
            })
          )
        ),
      removeTempDirectory
    )
  );

  for (const failures of [1, 2]) {
    it.effect(
      failures === 1
        ? "tolerates a moved-unsynced result and completes the move"
        : "reconciles an archived inode whose intent remains unpublished as moved",
      () =>
        Effect.acquireUseRelease(
          makeTempDirectory,
          (root) =>
            retentionFixture(root).pipe(
              Effect.flatMap((fixture) =>
                Effect.gen(function* () {
                  const fs = yield* FileSystem.FileSystem;
                  const path = yield* Path.Path;
                  const nodeFs = process.getBuiltinModule("node:fs");
                  const original = nodeFs.fsyncSync;
                  let armed = false;
                  let failed = 0;
                  yield* Effect.acquireUseRelease(
                    Effect.sync(() =>
                      vi.spyOn(nodeFs, "fsyncSync").mockImplementation((fd) => {
                        if (armed && failed < failures) {
                          failed += 1;
                          throw new Error("synthetic parent sync failure");
                        }
                        original(fd);
                      })
                    ),
                    () =>
                      Effect.gen(function* () {
                        const report = yield* runResidueReap({
                          ...fixture,
                          apply: true,
                          archiveCheckpoint: (phase) =>
                            Effect.sync(() => {
                              if (Str.Equivalence(phase, "intent")) armed = true;
                            }),
                        });
                        expect(failed).toBe(failures);
                        expect(report.reapedCount).toBe(failures === 1 ? 1 : 0);
                        const row = candidateByPath(report, fixture.target);
                        const beforeRecovery = O.getOrThrow(O.fromUndefinedOr(row.recoveryDestination));
                        const exists79 = yield* fs.exists(fixture.target);
                        expect(exists79).toBe(false);
                        const readFileString80 = yield* fs.readFileString(`${beforeRecovery}.intent.json`);
                        expect(readFileString80).toContain(failures === 1 ? '"phase":"moved"' : '"phase":"intent"');
                        const resumed = yield* runResidueReap({
                          ...fixture,
                          resume: O.getOrThrow(O.fromUndefinedOr(report.runId)),
                        });
                        expect(resumed.reapedCount).toBe(1);
                        const destination = O.getOrThrow(
                          O.fromUndefinedOr(candidateByPath(resumed, fixture.target).recoveryDestination)
                        );
                        const readFileString81 = yield* fs.readFileString(path.join(destination, "payload.txt"));
                        expect(readFileString81).toBe("preserve these bytes");
                      }),
                    (spy) => Effect.sync(() => spy.mockRestore())
                  );
                })
              )
            ),
          removeTempDirectory
        )
    );
  }

  it.effect("protects proof inside a clean embedded candidate repository", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const nested = yield* makeEmbeddedRepo(fixture.target);
              yield* fs.writeFileString(path.join(nested, "proof-ledger.ndjson"), "durable proof");
              yield* runFixtureCommand(nested, "git", ["add", "."]);
              yield* runFixtureCommand(nested, "git", ["commit", "--quiet", "-m", "nested proof"]);
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              const report = yield* runResidueReap({ ...fixture, apply: true });
              expect(candidateByPath(report, fixture.target).skipReason).toBe("protected-name");
              const readFileString82 = yield* fs.readFileString(path.join(nested, "proof-ledger.ndjson"));
              expect(readFileString82).toBe("durable proof");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("indexes regular citation blobs while retaining tracked symbolic links", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              yield* fs.symlink("absent-document", path.join(fixture.repoRoot, "standards", "dangling-link"));
              yield* runFixtureCommand(fixture.repoRoot, "git", ["add", "."]);
              yield* runFixtureCommand(fixture.repoRoot, "git", ["commit", "--quiet", "-m", "tracked link"]);
              const report = yield* runResidueReap({ ...fixture, apply: true });
              expect(report.reapedCount).toBe(1);
              const readLink83 = yield* fs.readLink(path.join(fixture.repoRoot, "standards", "dangling-link"));
              expect(readLink83).toBe("absent-document");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("protects candidates inside an embedded checkout ancestor", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const ci = path.join(fixture.repoRoot, ".beep", "ci");
              yield* runFixtureCommand(ci, "git", ["init", "--quiet", "-b", "main"]);
              yield* fs.writeFileString(path.join(fixture.target, "proof-ledger.ndjson"), "ancestor proof");
              yield* runFixtureCommand(ci, "git", ["add", "."]);
              yield* runFixtureCommand(ci, "git", [
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "--quiet",
                "-m",
                "ancestor",
              ]);
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              const report = yield* runResidueReap({ ...fixture, apply: true });
              expect(candidateByPath(report, fixture.target).skipReason).toBe("protected-name");
              const readFileString84 = yield* fs.readFileString(path.join(fixture.target, "proof-ledger.ndjson"));
              expect(readFileString84).toBe("ancestor proof");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("retains active, paused, unknown and absent owner rulings", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const rulingPath = path.join(fixture.repoRoot, ".beep", "retention", "checkout-generated.json");
              for (const state of ["active", "paused", "unknown"] as const) {
                const encodedRulingArrayJson = yield* encodeRulingArrayJson([
                  ResidueRetentionRuling.make({ ...fixture.ruling, state }),
                ]);
                yield* fs.writeFileString(rulingPath, encodedRulingArrayJson);
                const resultResidueReap = yield* runResidueReap({ ...fixture, apply: true });
                expect(candidateByPath(resultResidueReap, fixture.target).skipReason).toBe("terminal-state-unverified");
              }
              yield* fs.remove(rulingPath);
              const resultResidueReap85 = yield* runResidueReap(fixture);
              expect(candidateByPath(resultResidueReap85, fixture.target).skipReason).toBe("owner-ruling-required");
              const exists86 = yield* fs.exists(fixture.target);
              expect(exists86).toBe(true);
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("protects checkout-relative citations and dirty trees", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const receipt = path.join(fixture.repoRoot, "standards", "receipt.md");
              yield* fs.writeFileString(receipt, "Keep proof: .beep/ci/obsolete.\n");
              const resultResidueReap87 = yield* runResidueReap(fixture);
              expect(candidateByPath(resultResidueReap87, fixture.target).skipReason).toBe("dirty-tree");
              yield* runFixtureCommand(fixture.repoRoot, "git", ["add", "."]);
              yield* runFixtureCommand(fixture.repoRoot, "git", ["commit", "--quiet", "-m", "cite"]);
              const resultResidueReap88 = yield* runResidueReap(fixture);
              expect(candidateByPath(resultResidueReap88, fixture.target).skipReason).toBe("evidence-referenced");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("searches citations past the bounded tracked listing and matches ancestor tokens only", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const corpus = path.join(fixture.repoRoot, "docs");
              yield* fs.makeDirectory(corpus, { recursive: true });
              // Enough tracked documents that the evidence roots' `git ls-files -s -z`
              // listing passes the 512 KiB repo-run capture bound.
              yield* Effect.forEach(
                A.range(0, 7999),
                (index) => fs.writeFileString(path.join(corpus, `note-${index}.md`), "unrelated note\n"),
                { concurrency: 16, discard: true }
              );
              const receipt = path.join(fixture.repoRoot, "standards", "receipt.md");
              const cite = Effect.fnUntraced(function* (text: string) {
                yield* fs.writeFileString(receipt, text);
                yield* runFixtureCommand(fixture.repoRoot, "git", ["add", "."]);
                yield* runFixtureCommand(fixture.repoRoot, "git", ["commit", "--quiet", "-m", "cite"]);
                const resultResidueReap89 = yield* runResidueReap(fixture);
                return candidateByPath(resultResidueReap89, fixture.target);
              });
              const first = yield* cite("Sibling outputs such as .beep/ci-other and .beep/qa stay apart.\n");
              const listed = yield* runFixtureCommand(fixture.repoRoot, "sh", [
                "-c",
                "git ls-files -s -z -- goals explorations research harness-ledger standards docs .patterns AGENTS.md | wc -c",
              ]);
              expect(O.getOrElse(N.parse(Str.trim(listed)), () => 0)).toBeGreaterThan(512 * 1024);
              expect(first.action).toBe("archive-move");
              expect((yield* cite("The container (.beep/ci/) holds the scanner outputs.\n")).skipReason).toBe(
                "evidence-referenced"
              );
              expect((yield* cite("Keep .beep/ci/obsolete, see `.beep/ci`.\n")).skipReason).toBe("evidence-referenced");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("retains live cwd, recent writes, live pids and nested protected state", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const resultResidueReap90 = yield* runResidueReap({
                ...fixture,
                probeLiveCwd: () => Effect.succeedSome(true),
              });
              expect(candidateByPath(resultResidueReap90, fixture.target).skipReason).toBe("live-cwd-ref");
              yield* touchDaysAgo(fixture.repoRoot, path.join(fixture.target, "payload.txt"), 1);
              const resultResidueReap91 = yield* runResidueReap(fixture);
              expect(candidateByPath(resultResidueReap91, fixture.target).skipReason).toBe("checkout-recent-write");
              yield* touchTreeDaysAgo(fixture.repoRoot, path.join(fixture.repoRoot, ".beep"), 45);
              yield* fs.writeFileString(path.join(fixture.target, "worker.pid"), "12345");
              const resultResidueReap92 = yield* runResidueReap({
                ...fixture,
                probePidAlive: () => Effect.succeedSome(true),
              });
              expect(candidateByPath(resultResidueReap92, fixture.target).skipReason).toBe("pid-alive");
              yield* fs.writeFileString(path.join(fixture.target, "proof-ledger.ndjson"), "durable");
              const resultResidueReap93 = yield* runResidueReap(fixture);
              expect(candidateByPath(resultResidueReap93, fixture.target).skipReason).toBe("protected-name");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("refuses occupied restore sources and malicious run ids", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const applied = yield* runResidueReap({ ...fixture, apply: true });
              yield* fs.makeDirectory(fixture.target);
              const failure = yield* runResidueReap({
                ...fixture,
                restore: O.getOrThrow(O.fromUndefinedOr(applied.runId)),
              }).pipe(Effect.flip);
              expect(String(failure)).toContain("occupied source");
              const pipe94 = yield* runResidueReap({ ...fixture, restore: "../../outside" }).pipe(Effect.flip);
              expect(String(pipe94)).toContain("Invalid residue");
            })
          )
        ),
      removeTempDirectory
    )
  );
});

it.layer(ResidueReapTestLayer, { timeout: "30 seconds" })("archive interruption recovery", (it) => {
  for (const phase of ["intent", "moved"] as const) {
    it.effect(`recovers SIGKILL after ${phase} without losing payload`, () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          retentionFixture(root).pipe(
            Effect.flatMap((fixture) =>
              Effect.gen(function* () {
                const fs = yield* FileSystem.FileSystem;
                const path = yield* Path.Path;
                const encoded = yield* S.encodeEffect(ResidueInvocationJson)(fixture);
                const script = `
            import { Git } from "@beep/git/Git";
            import { layerResidueTerminalLaneProbeTest, runResidueReap } from "@beep/repo-cli/test/Worktree";
            import { AttemptJournalStore } from "@beep/repo-cli/test/Yeet";
            import { NodeCrypto, NodeServices } from "@effect/platform-node";
            import * as Effect from "effect/Effect";
            import * as Layer from "effect/Layer";
            const options = ${encoded};
            await Effect.runPromise(runResidueReap({ ...options, classes: ["checkout-generated"], apply: true,
              probeLiveCwd: () => Effect.succeedSome(false), probePidAlive: () => Effect.succeedSome(false),
              archiveCheckpoint: (at) => Effect.sync(() => { if (at === "${phase}") process.kill(process.pid, "SIGKILL"); }),
            }).pipe(Effect.provide(Layer.provideMerge(Layer.mergeAll(layerResidueTerminalLaneProbeTest(() => Effect.succeedNone), AttemptJournalStore.layer), Layer.provideMerge(Git.layer, Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))))));
          `;
                const killed = yield* runRepoCommandCapture("bun", ["--eval", script], process.cwd()).pipe(
                  Effect.match({ onFailure: () => true, onSuccess: (capture) => !N.Equivalence(capture.exitCode, 0) })
                );
                expect(killed).toBe(true);
                const runsRoot = path.join(fixture.repoRoot, ".beep", "residue-reap");
                const readDirectory95 = yield* fs.readDirectory(runsRoot);
                const runs = A.filter(readDirectory95, S.is(RunDirectoryName));
                expect(runs).toHaveLength(1);
                const runId = O.getOrThrow(A.head(runs));
                const exists96 = yield* fs.exists(path.join(runsRoot, runId, "plan.json"));
                expect(exists96).toBe(true);
                const intentText = yield* fs.readFileString(path.join(runsRoot, runId, "archive", "0.intent.json"));
                expect(intentText).toContain(`"phase":"${phase}"`);
                const resumed = yield* runResidueReap({ ...fixture, resume: runId });
                expect(resumed.reapedCount).toBe(1);
                const exists97 = yield* fs.exists(fixture.target);
                expect(exists97).toBe(false);
                yield* runResidueReap({ ...fixture, restore: runId });
                const readFileString98 = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
                expect(readFileString98).toBe("preserve these bytes");
              })
            )
          ),
        removeTempDirectory
      ).pipe(TestClock.withLive)
    );
  }
});

it.layer(ResidueReapTestLayer, { timeout: "30 seconds" })("retention fences", (it) => {
  it.effect("retains a candidate with an open descriptor even without a lock suffix", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              yield* fs.open(path.join(fixture.target, "payload.txt"), { flag: "r" });
              const report = yield* runResidueReap({ ...fixture, apply: true });
              expect(candidateByPath(report, fixture.target).skipReason).toBe("lock-held");
              const exists99 = yield* fs.exists(fixture.target);
              expect(exists99).toBe(true);
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("uses real-clock liveness without treating archive and ruling writes as activity", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              yield* runFixtureCommand(fixture.repoRoot, "find", [
                path.join(fixture.repoRoot, ".beep"),
                "-exec",
                "touch",
                "-d",
                "45 days ago",
                "{}",
                "+",
              ]);
              const argument6 = path.join(fixture.repoRoot, ".beep", "retention", "checkout-generated.json");
              const encodedRulingArrayJson7 = yield* encodeRulingArrayJson([fixture.ruling]);
              yield* fs.writeFileString(argument6, encodedRulingArrayJson7);
              const report = yield* runResidueReap({
                repoRoot: fixture.repoRoot,
                homeRoot: fixture.homeRoot,
                classes: fixture.classes,
                nowMillis: yield* Clock.currentTimeMillis,
                apply: true,
              });
              expect(report.reapedCount).toBe(1);
              const exists100 = yield* fs.exists(fixture.target);
              expect(exists100).toBe(false);
            })
          )
        ),
      removeTempDirectory
    ).pipe(TestClock.withLive)
  );

  it.effect("requires tracked evidence to bind the same owner and terminal ruling", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              yield* fs.writeFileString(path.join(fixture.repoRoot, "standards", "retention.json"), "{}");
              yield* runFixtureCommand(fixture.repoRoot, "git", ["add", "."]);
              yield* runFixtureCommand(fixture.repoRoot, "git", ["commit", "--quiet", "-m", "unbound proof"]);
              const report = yield* runResidueReap({ ...fixture, apply: true });
              expect(candidateByPath(report, fixture.target).skipReason).toBe("terminal-state-unverified");
              const exists101 = yield* fs.exists(fixture.target);
              expect(exists101).toBe(true);
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("reports an existing wrong-shaped scoped container and an unreadable checkout census", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const beep = path.join(fixture.repoRoot, ".beep");
              const qa = path.join(beep, "qa");
              yield* fs.writeFileString(qa, "wrong shape; preserve me");
              const scoped = yield* runResidueReap({ ...fixture, classes: ["checkout-qa"] });
              expect(candidateByPath(scoped, qa).skipReason).toBe("census-failed");
              const blocked = FileSystem.makeNoop({
                ...fs,
                readDirectory: (target) =>
                  Str.Equivalence(target, beep)
                    ? Effect.fail(
                        PlatformError.badArgument({
                          module: "FileSystem",
                          method: "readDirectory",
                          description: "synthetic listing refusal",
                        })
                      )
                    : fs.readDirectory(target),
              });
              const unread = yield* runResidueReap(fixture).pipe(Effect.provideService(FileSystem.FileSystem, blocked));
              expect(candidateByPath(unread, beep).skipReason).toBe("census-failed");
              const readFileString102 = yield* fs.readFileString(qa);
              expect(readFileString102).toBe("wrong shape; preserve me");
            })
          )
        ),
      removeTempDirectory
    )
  );

  for (const eligible of [false, true]) {
    it.effect(
      eligible
        ? "retains unjournaled archive rows after their source parent disappears"
        : "retains unjournaled skip rows after their source parent disappears",
      () =>
        Effect.acquireUseRelease(
          makeTempDirectory,
          (root) =>
            retentionFixture(root).pipe(
              Effect.flatMap((fixture) =>
                Effect.gen(function* () {
                  const fs = yield* FileSystem.FileSystem;
                  const path = yield* Path.Path;
                  if (!eligible) {
                    yield* fs.remove(path.join(fixture.repoRoot, ".beep", "retention", "checkout-generated.json"));
                  }
                  const plan = yield* runResidueReap(fixture);
                  expect(candidateByPath(plan, fixture.target).action).toBe(eligible ? "archive-move" : "skip");
                  yield* fs.remove(path.dirname(fixture.target), { recursive: true });
                  const restored = yield* runResidueReap({
                    ...fixture,
                    restore: O.getOrThrow(O.fromUndefinedOr(plan.runId)),
                  });
                  expect(restored.warnings).toEqual([]);
                  const resumed = yield* runResidueReap({
                    ...fixture,
                    resume: O.getOrThrow(O.fromUndefinedOr(plan.runId)),
                  });
                  expect(resumed.warnings).toEqual(
                    eligible ? [`Skipped ${fixture.target}: path changed before removal.`] : []
                  );
                  expect(candidateByPath(resumed, fixture.target).action).toBe("skip");
                })
              )
            ),
          removeTempDirectory
        )
    );
  }

  it.effect("preserves an archive and names an unavailable source parent until it is recreated", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        retentionFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const applied = yield* runResidueReap({ ...fixture, apply: true });
              expect(applied.reapedCount).toBe(1);
              const id = O.getOrThrow(O.fromUndefinedOr(applied.runId));
              const destination = O.getOrThrow(
                O.fromUndefinedOr(candidateByPath(applied, fixture.target).recoveryDestination)
              );
              yield* fs.remove(path.dirname(fixture.target), { recursive: true });
              const refused = yield* runResidueReap({ ...fixture, restore: id }).pipe(Effect.flip);
              expect(refused.message).toContain("Source parent");
              expect(refused.message).toContain("is unavailable");
              const readFileString103 = yield* fs.readFileString(path.join(destination, "payload.txt"));
              expect(readFileString103).toBe("preserve these bytes");
              yield* fs.makeDirectory(path.dirname(fixture.target));
              yield* runResidueReap({ ...fixture, restore: id });
              const readFileString104 = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
              expect(readFileString104).toBe("preserve these bytes");
            })
          )
        ),
      removeTempDirectory
    )
  );
});
const TERMINAL_LANE_PR = 1871;
const TERMINAL_LANE_OWNER = `terminal-lane#${TERMINAL_LANE_PR}`;
const fixtureRepository = CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" });

const gitLine = Effect.fn("ResidueReapTest.gitLine")(function* (cwd: string, args: ReadonlyArray<string>) {
  const resultFixtureCommand = yield* runFixtureCommand(cwd, "git", args);
  return Str.trim(resultFixtureCommand);
});

// A primary clone with a github origin and one linked lane worktree on `feat/lane`.
// `head` is the lane's HEAD, `base` its parent, and `descendant` a commit built on
// HEAD that the lane never checked out (the PR head of the ancestor case).
const terminalLaneFixture = Effect.fn("ResidueReapTest.terminalLaneFixture")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const primary = yield* makeEmbeddedRepo(root);
  const homeRoot = path.join(root, "home");
  const lane = path.join(root, "repo-worktrees", "lane");
  yield* fs.makeDirectory(homeRoot, { recursive: true });
  yield* runFixtureCommand(primary, "git", [
    "remote",
    "add",
    "origin",
    "https://github.com/beep-effect/beep-effect.git",
  ]);
  yield* fs.writeFileString(path.join(primary, ".gitignore"), ".beep/\n");
  yield* fs.writeFileString(path.join(primary, "README.md"), "fixture\n");
  yield* runFixtureCommand(primary, "git", ["add", "."]);
  yield* runFixtureCommand(primary, "git", ["commit", "--quiet", "-m", "base"]);
  yield* runFixtureCommand(primary, "git", ["worktree", "add", "--quiet", "-b", "feat/lane", lane]);
  yield* fs.writeFileString(path.join(lane, "notes.md"), "lane work\n");
  yield* runFixtureCommand(lane, "git", ["add", "."]);
  yield* runFixtureCommand(lane, "git", ["commit", "--quiet", "-m", "lane work"]);
  const head = yield* gitLine(lane, ["rev-parse", "HEAD"]);
  const base = yield* gitLine(lane, ["rev-parse", "HEAD~1"]);
  const tree = yield* gitLine(lane, ["rev-parse", "HEAD^{tree}"]);
  const descendant = yield* gitLine(lane, ["commit-tree", tree, "-p", head, "-m", "pushed after"]);
  const commonDir = yield* gitLine(lane, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const target = path.join(lane, ".beep", "ci", "obsolete");
  const material = path.join(lane, ".beep", "fallow");
  const primaryTarget = path.join(primary, ".beep", "ci", "obsolete");
  yield* Effect.forEach(
    [target, material, primaryTarget],
    (directory) => fs.makeDirectory(directory, { recursive: true }),
    { concurrency: 1, discard: true }
  );
  yield* fs.writeFileString(path.join(target, "payload.txt"), "lane residue");
  yield* fs.writeFileString(path.join(material, "cache.json"), "owner material");
  yield* fs.writeFileString(path.join(primaryTarget, "payload.txt"), "primary residue");
  yield* touchTreeDaysAgo(root, path.join(lane, ".beep"), 45);
  yield* touchTreeDaysAgo(root, path.join(primary, ".beep"), 45);
  return {
    primary,
    lane,
    head,
    base,
    descendant,
    commonDir,
    target,
    material,
    primaryTarget,
    options: {
      repoRoot: lane,
      homeRoot,
      classes: ["checkout-generated", "checkout-material"] as const,
      nowMillis: FIXTURE_NOW_MILLIS,
      probeLiveCwd: noLiveCwd,
      probePidAlive: noLivePid,
    },
  };
});

type LaneFacts = {
  readonly mergedHeads?: O.Option<ReadonlyArray<string>>;
  readonly ledger?: ReadonlyArray<SessionLedgerRow>;
};

// The live probe over real git, with gh answered from `mergedHeads` and the session
// ledger answered from `ledger`.
const liveLaneProbe = ({ mergedHeads = O.some(A.empty()), ledger = A.empty() }: LaneFacts) => {
  const merged = Effect.succeed(
    mergedHeads.pipe(
      O.map(A.map((headRefOid) => WorktreeMergedPullRequest.make({ number: TERMINAL_LANE_PR, headRefOid })))
    )
  );
  return merged.pipe(
    F.constant,
    makeResidueTerminalLaneProbe,
    Effect.provideService(
      SessionLedger,
      SessionLedger.of({ append: F.constant(Effect.void), list: F.constant(Effect.succeed(ledger)) })
    )
  );
};

const withLaneProbe =
  (probe: ResidueTerminalLaneProbeShape) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(effect, ResidueTerminalLaneProbe, probe);

const laneLedgerRow = (checkout: string, state: "open" | "blocked" | "done") =>
  SessionLedgerRow.make({
    repository: fixtureRepository,
    clone: checkout,
    checkout,
    lane: "lane",
    branch: "feat/lane",
    state,
    next: "finish the lane",
    summary: O.none(),
    pr: O.none(),
    harness: "claude-code",
    sessionId: O.none(),
    recordedAt: DateTime.makeUnsafe(0),
  });

const laneAuthority = (fixture: Effect.Success<ReturnType<typeof terminalLaneFixture>>) =>
  ResidueTerminalLaneAuthority.make({
    checkoutRoot: fixture.lane,
    commonDir: fixture.commonDir,
    branch: "feat/lane",
    pullRequest: TERMINAL_LANE_PR,
    pullRequestHead: fixture.head,
    head: fixture.head,
    headRelation: "equal",
    verifiedAt: DateTime.makeUnsafe(0),
  });

it.layer(ResidueReapTestLayer, { timeout: "30 seconds" })("terminal-lane authority", (it) => {
  for (const relation of ["equal", "ancestor"] as const) {
    it.effect(`archives a merged lane's generated residue when HEAD is ${relation} to the PR head`, () =>
      Effect.acquireUseRelease(
        makeTempDirectory,
        (root) =>
          terminalLaneFixture(root).pipe(
            Effect.flatMap((fixture) =>
              Effect.gen(function* () {
                const fs = yield* FileSystem.FileSystem;
                const probe = yield* liveLaneProbe({
                  mergedHeads: O.some([Str.Equivalence(relation, "equal") ? fixture.head : fixture.descendant]),
                });
                const dry = yield* runResidueReap(fixture.options).pipe(withLaneProbe(probe));
                const row = candidateByPath(dry, fixture.target);
                expect(row.action).toBe("archive-move");
                expect(row.owner).toBe(TERMINAL_LANE_OWNER);
                expect(row.terminalState).toBe("completed");
                expect(row.retentionReason).toContain(`PR #${TERMINAL_LANE_PR} MERGED`);
                expect(row.retentionReason).toContain(`HEAD ${relation}`);
                const material = candidateByPath(dry, fixture.material);
                expect(material.skipReason).toBe("owner-ruling-required");
                expect(material.owner).toBe(TERMINAL_LANE_OWNER);
                const applied = yield* runResidueReap({ ...fixture.options, apply: true }).pipe(withLaneProbe(probe));
                expect(applied.reapedCount).toBe(1);
                expect(candidateByPath(applied, fixture.target).owner).toBe(TERMINAL_LANE_OWNER);
                const exists105 = yield* fs.exists(fixture.target);
                expect(exists105).toBe(false);
                const exists106 = yield* fs.exists(fixture.material);
                expect(exists106).toBe(true);
              })
            )
          ),
        removeTempDirectory
      )
    );
  }

  it.effect("keeps near-miss lanes owner-ruled", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        terminalLaneFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const merged = O.some([fixture.head]);
              const ownerRuled = Effect.fn("ResidueReapTest.ownerRuled")(function* (
                facts: LaneFacts,
                target: string = fixture.target,
                options: Partial<typeof fixture.options> = {}
              ) {
                const probe = yield* liveLaneProbe(facts);
                const report = yield* runResidueReap({ ...fixture.options, ...options }).pipe(withLaneProbe(probe));
                const row = candidateByPath(report, target);
                expect(row.action).toBe("skip");
                expect(row.skipReason).toBe("owner-ruling-required");
                expect(row.owner).toBe("owner-unverified");
              });
              // HEAD ahead of the merged PR head.
              yield* ownerRuled({ mergedHeads: O.some([fixture.base]) });
              // No merged PR (an open PR is not listed as merged), and gh failing.
              yield* ownerRuled({ mergedHeads: O.some(A.empty()) });
              yield* ownerRuled({ mergedHeads: O.none() });
              // A live session-ledger row naming the checkout; a done row does not block.
              yield* ownerRuled({ mergedHeads: merged, ledger: [laneLedgerRow(fixture.lane, "blocked")] });
              // The primary clone is never a terminal lane, even with a merged PR for its branch.
              const primaryHead = yield* gitLine(fixture.primary, ["rev-parse", "HEAD"]);
              yield* ownerRuled({ mergedHeads: O.some([primaryHead]) }, fixture.primaryTarget, {
                repoRoot: fixture.primary,
              });
              // A live process whose cwd is inside the lane.
              const table = processTableFromEntries({
                self: 987_000,
                entries: [ProcessTableEntry.make({ pid: 987_654, parent: 1, command: "zsh", cwd: fixture.lane })],
              });
              yield* ownerRuled({ mergedHeads: merged }).pipe(Effect.provideService(ProcessTable, table));
              // A dirty tree.
              yield* fs.writeFileString(path.join(fixture.lane, "scratch.md"), "uncommitted\n");
              yield* ownerRuled({ mergedHeads: merged });
              yield* fs.remove(path.join(fixture.lane, "scratch.md"));
              // The same lane, clean and with only a done row of its own, is terminal: open
              // rows for the primary clone and for a vanished checkout name other paths.
              const argument7 = runResidueReap(fixture.options);
              const liveLaneProbe8 = yield* liveLaneProbe({
                mergedHeads: merged,
                ledger: [
                  laneLedgerRow(fixture.lane, "done"),
                  laneLedgerRow(fixture.primary, "open"),
                  laneLedgerRow(path.join(root, "vanished-lane"), "open"),
                ],
              });
              const proven = yield* argument7.pipe(withLaneProbe(liveLaneProbe8));
              expect(candidateByPath(proven, fixture.target).action).toBe("archive-move");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("re-probes at apply and skips a lane whose authority lapsed after discovery", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        terminalLaneFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const calls = yield* Ref.make(0);
              // Answers for the dry run's discovery and the apply run's discovery, then lapses.
              const probe = withLaneProbe({
                verify: () =>
                  Ref.updateAndGet(calls, N.increment).pipe(
                    Effect.map((call) => (call <= 2 ? O.some(laneAuthority(fixture)) : O.none()))
                  ),
              });
              const options = { ...fixture.options, classes: ["checkout-generated"] as const };
              const dry = yield* runResidueReap(options).pipe(probe);
              expect(candidateByPath(dry, fixture.target).action).toBe("archive-move");
              const applied = yield* runResidueReap({ ...options, apply: true }).pipe(probe);
              const row = candidateByPath(applied, fixture.target);
              expect(applied.reapedCount).toBe(0);
              expect(row.action).toBe("skip");
              expect(row.skipReason).toBe("terminal-state-unverified");
              const got = yield* Ref.get(calls);
              expect(got).toBe(3);
              const readFileString107 = yield* fs.readFileString(`${fixture.target}/payload.txt`);
              expect(readFileString107).toBe("lane residue");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("resumes an interrupted terminal-lane archive from its intent journal", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        terminalLaneFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const probe = withLaneProbe({ verify: F.constant(Effect.succeedSome(laneAuthority(fixture))) });
              const options = { ...fixture.options, classes: ["checkout-generated"] as const };
              const interrupted = yield* runResidueReap({
                ...options,
                apply: true,
                archiveCheckpoint: (phase) =>
                  Str.Equivalence(phase, "intent") ? Effect.die("simulated crash") : Effect.void,
              }).pipe(probe, Effect.exit);
              expect(interrupted._tag).toBe("Failure");
              const exists108 = yield* fs.exists(fixture.target);
              expect(exists108).toBe(true);
              const runsRoot = path.join(fixture.lane, ".beep", "residue-reap");
              const readDirectory109 = yield* fs.readDirectory(runsRoot);
              const runId = O.getOrThrow(A.head(A.filter(readDirectory109, S.is(RunDirectoryName))));
              const readFileString110 = yield* fs.readFileString(
                path.join(runsRoot, runId, "archive", "0.intent.json")
              );
              expect(readFileString110).toContain(`"phase":"intent"`);
              const resumed = yield* runResidueReap({ ...options, resume: runId }).pipe(probe);
              expect(resumed.reapedCount).toBe(1);
              expect(candidateByPath(resumed, fixture.target).owner).toBe(TERMINAL_LANE_OWNER);
              const exists111 = yield* fs.exists(fixture.target);
              expect(exists111).toBe(false);
              yield* runResidueReap({ ...options, restore: runId }).pipe(probe);
              const readFileString112 = yield* fs.readFileString(path.join(fixture.target, "payload.txt"));
              expect(readFileString112).toBe("lane residue");
            })
          )
        ),
      removeTempDirectory
    )
  );

  it.effect("lets a ruling file govern and never probes a foreign owner", () =>
    Effect.acquireUseRelease(
      makeTempDirectory,
      (root) =>
        terminalLaneFixture(root).pipe(
          Effect.flatMap((fixture) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const probed = yield* Ref.make(A.empty<string>());
              const probe = withLaneProbe({
                verify: (checkoutRoot) =>
                  Ref.update(probed, A.append(checkoutRoot)).pipe(Effect.as(O.some(laneAuthority(fixture)))),
              });
              const options = { ...fixture.options, classes: ["checkout-generated"] as const };
              const foreign = yield* runResidueReap({
                ...options,
                repoRoot: fixture.primary,
                checkoutRoots: [fixture.primary, fixture.lane],
              }).pipe(probe);
              const fenced = candidateByPath(foreign, fixture.target);
              expect(fenced.skipReason).toBe("foreign-owner");
              expect(fenced.retentionReason).toBe("fleet observation only; archive from the owning checkout");
              const got113 = yield* Ref.get(probed);
              expect(got113).toEqual([fixture.primary]);
              const ruling = ResidueRetentionRuling.make({
                path: ".beep/ci/obsolete",
                owner: "quality-fixture",
                state: "active",
                disposition: "regenerable",
                evidence: "standards/retention.json",
                regeneration: "synthetic scanner",
                reason: "still in use",
              });
              yield* fs.makeDirectory(path.join(fixture.lane, ".beep", "retention"), { recursive: true });
              const argument8 = path.join(fixture.lane, ".beep", "retention", "checkout-generated.json");
              const encodedRulingArrayJson9 = yield* encodeRulingArrayJson([ruling]);
              yield* fs.writeFileString(argument8, encodedRulingArrayJson9);
              const pipe114 = yield* runResidueReap(options).pipe(probe);
              const governed = candidateByPath(pipe114, fixture.target);
              expect(governed.skipReason).toBe("terminal-state-unverified");
              expect(governed.owner).toBe("quality-fixture");
              const got115 = yield* Ref.get(probed);
              expect(got115).toEqual([fixture.primary]);
            })
          )
        ),
      removeTempDirectory
    )
  );
});
const RunDirectoryName = S.String.check(S.isPattern(/^[a-f0-9-]{36}$/u));
const ResidueInvocationJson = S.fromJsonString(
  S.Struct({
    repoRoot: S.String,
    homeRoot: S.String,
    nowMillis: S.Finite,
  })
);
