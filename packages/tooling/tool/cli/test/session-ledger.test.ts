import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git } from "@beep/git/Git";
import { sessionCommand } from "@beep/repo-cli";
import {
  GoalAcceptanceEvidenceRef,
  GoalCompletionObservation,
  GoalCompletionReceipt,
  GoalCompletionVerifier,
  GoalEvidenceCheck,
  GoalManifest,
  GoalMergeResult,
  GoalMergeTimeInventory,
  GoalMergeTimeRuleSource,
  GoalRequiredCheckFact,
  GoalRequiredCheckSnapshot,
  GoalReviewThreadTally,
  goalCompletionDeclarationDigest,
} from "@beep/repo-cli/commands/Goals";
import { WorktreeRemovalServiceLive, worktreeCommand } from "@beep/repo-cli/commands/Worktree";
import {
  CheckoutRepository,
  decodeSessionLedger,
  layerSessionLedgerMemory,
  makeSessionLedgerLive,
  noteVanishedCheckout,
  openSessionRows,
  RegisterReport,
  RegisterReportJson,
  RegisterRow,
  RegisterRowJson,
  RulingRowJson,
  RulingsReport,
  RulingsReportJson,
  recordSweepDone,
  renderSessionRow,
  SessionLedger,
  SessionLedgerError,
  SessionLedgerRow,
  SessionOpenReport,
  SessionOpenReportJson,
  sessionCheckoutFacts,
  sessionHarness,
  sessionLedgerFileName,
} from "@beep/repo-cli/test/Session";
import { SweepGitState, sweepWritesLedgerDone } from "@beep/repo-cli/test/Yeet";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { assert, describe, expect, it, vi } from "@effect/vitest";
import { assertInclude, assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const encodeGoalManifestJson = S.encodeEffect(S.fromJsonString(GoalManifest));
const encodeGoalCompletionReceiptJson = S.encodeEffect(S.fromJsonString(GoalCompletionReceipt));

const repository = CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" });

// `Git` rides beside the platform services: the checkout facts probe takes it from the context (W2).
const testLayer = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, TestConsole.layer)
);

const row = (
  overrides: Partial<{
    checkout: string;
    state: "open" | "blocked" | "done";
    next: string;
    recordedAt: number;
    pr: O.Option<number>;
    summary: O.Option<string>;
  }> = {}
) =>
  SessionLedgerRow.make({
    schemaVersion: "session-ledger/v1",
    repository,
    clone: "/work/beep-effect",
    checkout: overrides.checkout ?? "/work/beep-effect-worktrees/lane",
    lane: "lane",
    branch: "feat/lane",
    state: overrides.state ?? "open",
    next: overrides.next ?? "resume",
    summary: overrides.summary ?? O.none(),
    pr: overrides.pr ?? O.none(),
    harness: "claude-code",
    sessionId: O.none(),
    recordedAt: DateTime.makeUnsafe(overrides.recordedAt ?? 0),
  });

const runGit = Effect.fn("SessionLedgerTest.runGit")(function* (cwd: string, args: ReadonlyArray<string>) {
  const handle = yield* ChildProcess.make("git", [...args], {
    cwd,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "inherit",
  });
  const exitCode1 = yield* handle.exitCode;
  expect(exitCode1).toBe(0);
});

// A scratch clone whose origin names a GitHub repository, with a linked lane.
const withScratchCheckout = <A, E, R>(
  use: (fixture: { clone: string; lane: string; stateRoot: string }) => Effect.Effect<A, E, R>
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "session-ledger-test-" });
      const clone = path.join(tmp, "clone");
      yield* fs.makeDirectory(clone);
      yield* runGit(clone, ["init", "-b", "main"]);
      yield* runGit(clone, ["config", "user.email", "session-ledger-test@example.com"]);
      yield* runGit(clone, ["config", "user.name", "Session Ledger Test"]);
      yield* runGit(clone, ["config", "commit.gpgsign", "false"]);
      yield* runGit(clone, ["remote", "add", "origin", "git@github.com:Beep-Effect/Beep-Effect.git"]);
      yield* fs.writeFileString(path.join(clone, "README.md"), "# scratch\n");
      yield* runGit(clone, ["add", "README.md"]);
      yield* runGit(clone, ["commit", "-m", "init"]);
      const lane = path.join(tmp, "clone-worktrees", "lane");
      yield* fs.makeDirectory(path.dirname(lane), { recursive: true });
      yield* runGit(clone, ["worktree", "add", "-b", "feat/lane", lane]);
      const stateRoot = path.join(tmp, "state");
      return yield* use({ clone, lane, stateRoot }).pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({
            env: { BEEP_SESSION_STATE_ROOT: stateRoot, HOME: tmp, CODEX_THREAD_ID: "thread-1" },
          })
        )
      );
    })
  );

const withCwd = <A, E, R>(cwd: string, effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const previous = process.cwd;
      process.cwd = () => cwd;
      return previous;
    }),
    () => effect,
    (previous) =>
      Effect.sync(() => {
        process.cwd = previous;
      })
  );

const captureOutput = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  const current = yield* Console.Console;
  let output: ReadonlyArray<unknown> = [];
  yield* effect.pipe(
    Effect.provideService(Console.Console, {
      ...current,
      log: (...values: ReadonlyArray<unknown>) => {
        output = A.appendAll(output, values);
      },
      error: (...values: ReadonlyArray<unknown>) => {
        output = A.appendAll(output, values);
      },
    })
  );
  return A.join(A.map(output, String), "\n");
});

describe("session report encoding", () => {
  it.layer(Layer.fresh(testLayer), { timeout: "30 seconds" })((it) => {
    it.effect("reports a failed JSON report encode through the CLI error boundary", () =>
      withScratchCheckout(({ clone }) =>
        Effect.gen(function* () {
          const cause = yield* S.encodeUnknownEffect(SessionOpenReport)(undefined).pipe(Effect.flip);
          const encoder = vi.spyOn(SessionOpenReportJson, "encode").mockReturnValue(Effect.fail(cause));
          const error = yield* withCwd(clone, runSession(["open", "--json"])).pipe(
            Effect.flip,
            Effect.ensuring(Effect.sync(() => encoder.mockRestore()))
          );
          expect(error._tag).toBe("CliReportedExit");
          expect(error.message).toBe("[session] Failed to encode the session report.");
        })
      )
    );
  });
});

const runSession = Command.runWith(sessionCommand, { version: "0.0.0" });

const gitStateBase = {
  branch: "feat/lane",
  mainBranch: "main",
  headBranch: "feat/lane",
  worktreeDirty: false,
  mainCheckedOutElsewhere: false,
  branchCheckedOutElsewhere: false,
  branchMergedIntoBase: false,
  lockfileMovedOnMainUpdate: false,
  statusProbeUnreliable: false,
  worktreeProbeUnreliable: false,
};

describe("session ledger rows", () => {
  it("keeps the newest row per checkout, drops done checkouts, and sorts newest first", () => {
    const rows = [
      row({ checkout: "/a", recordedAt: 1, next: "old a" }),
      row({ checkout: "/a", recordedAt: 5, next: "new a" }),
      row({ checkout: "/b", recordedAt: 3, next: "b", state: "blocked" }),
      row({ checkout: "/c", recordedAt: 2 }),
      row({ checkout: "/c", recordedAt: 4, state: "done" }),
      row({ checkout: "/d", recordedAt: 9, state: "done" }),
      row({ checkout: "/d", recordedAt: 9, next: "same instant wins by order" }),
    ];
    expect(A.map(openSessionRows(rows), (item) => [item.checkout, item.next])).toStrictEqual([
      ["/d", "same instant wins by order"],
      ["/a", "new a"],
      ["/b", "b"],
    ]);
    expect(openSessionRows([])).toStrictEqual([]);
  });

  it("renders a row with and without its optional fields", () => {
    const full = renderSessionRow(row({ pr: O.some(12), summary: O.some("PR is green"), state: "blocked" }));
    expect(full).toContain("- blocked lane (feat/lane, PR #12) 1970-01-01T00:00:00.000Z by claude-code");
    expect(full).toContain("  summary: PR is green");
    const bare = renderSessionRow(row());
    expect(bare).toContain("- open lane (feat/lane) ");
    expect(bare).not.toContain("summary:");
  });

  it("decodes JSON Lines content and counts corrupt lines", () => {
    const decoded = decodeSessionLedger('\nnot-json\n{"schemaVersion":"nope"}\n');
    expect(decoded.rows).toStrictEqual([]);
    expect(decoded.corruptLineCount).toBe(2);
  });

  it.effect("reads the harness from the environment", () =>
    Effect.gen(function* () {
      const claude = yield* sessionHarness.pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({ env: { CLAUDE_CODE_SESSION_ID: "s1" } })
        )
      );
      expect(claude.harness).toBe("claude-code");
      expect(O.getOrThrow(claude.sessionId)).toBe("s1");
      const codex = yield* sessionHarness.pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: { CODEX_THREAD_ID: "t1" } }))
      );
      expect(codex.harness).toBe("codex");
      expect(O.getOrThrow(codex.sessionId)).toBe("t1");
      const unknown = yield* sessionHarness.pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: {} }))
      );
      expect(unknown.harness).toBe("unknown");
      assertNone(unknown.sessionId);
    })
  );
});

describe("sweep ledger gate", () => {
  it("writes the done row for a retired lane, else only for an observed MERGED pull request on a checkout that held the branch", () => {
    const merged = SweepGitState.make({ ...gitStateBase, pullRequestState: O.some("MERGED") });
    expect(sweepWritesLedgerDone(merged, O.none())).toBe(true);
    expect(
      sweepWritesLedgerDone(SweepGitState.make({ ...gitStateBase, pullRequestState: O.some("OPEN") }), O.none())
    ).toBe(false);
    expect(sweepWritesLedgerDone(SweepGitState.make(gitStateBase), O.none())).toBe(false);
    // `yeet sweep --branch feat/lane` as the second pass from a clone already
    // back on main: the documented case, so the row closes.
    expect(sweepWritesLedgerDone(SweepGitState.make({ ...merged, headBranch: "main" }), O.none())).toBe(true);
    // The same command from a checkout parked on a third branch: that
    // checkout's own row stays.
    const parked = SweepGitState.make({ ...merged, headBranch: "feat/other" });
    expect(sweepWritesLedgerDone(parked, O.none())).toBe(false);
    // A retirement vouches for the lane it removed: its own gate proved the
    // lane done (MERGED pull request, or a pull-request-less tip already on
    // origin/main), so the row closes without a pull request observation.
    expect(sweepWritesLedgerDone(parked, O.some("/lanes/lane"))).toBe(true);
    expect(
      sweepWritesLedgerDone(SweepGitState.make({ ...gitStateBase, headBranch: "feat/other" }), O.some("/lanes/lane"))
    ).toBe(true);
  });
});

describe("session ledger service", () => {
  it.layer(Layer.fresh(testLayer), { timeout: "30 seconds" })((it) => {
    it.effect("appends with private modes, lists, tolerates corrupt lines, and treats a missing file as empty", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped();
        const ledger = yield* makeSessionLedgerLive().pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnv({ env: { BEEP_SESSION_STATE_ROOT: root, HOME: root } })
          )
        );
        const list2 = yield* ledger.list(repository);
        expect(list2).toStrictEqual([]);
        yield* ledger.append(row({ next: "first" }));
        yield* ledger.append(row({ next: "second", recordedAt: 1 }));
        const file = path.join(root, sessionLedgerFileName(repository));
        yield* fs.writeFileString(file, "not-json\n", { flag: "a" });
        const listed = yield* ledger.list(repository);
        expect(A.map(listed, (item) => item.next)).toStrictEqual(["first", "second"]);
        expect((yield* fs.stat(file)).mode & 0o777).toBe(0o600);
        expect((yield* fs.stat(root)).mode & 0o777).toBe(0o700);
      })
    );

    it.effect("resolves XDG and HOME fallback roots and fails typed when the root is a file", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped();
        const xdg = yield* makeSessionLedgerLive().pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnv({ env: { XDG_STATE_HOME: path.join(root, "xdg"), HOME: root } })
          )
        );
        yield* xdg.append(row());
        const exists3 = yield* fs.exists(path.join(root, "xdg", "beep", "sessions", sessionLedgerFileName(repository)));
        expect(exists3).toBe(true);
        const home = yield* makeSessionLedgerLive().pipe(
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: { HOME: root } }))
        );
        yield* home.append(row());
        const exists4 = yield* fs.exists(
          path.join(root, ".local", "state", "beep", "sessions", sessionLedgerFileName(repository))
        );
        expect(exists4).toBe(true);
        const blocked = yield* makeSessionLedgerLive().pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnv({
              env: {
                BEEP_SESSION_STATE_ROOT: path.join(root, "xdg", "beep", "sessions", sessionLedgerFileName(repository)),
              },
            })
          )
        );
        const error = yield* blocked.append(row()).pipe(Effect.flip);
        assert.instanceOf(error, SessionLedgerError);
        const unreadable = yield* makeSessionLedgerLive().pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnv({ env: { BEEP_SESSION_STATE_ROOT: root } })
          )
        );
        yield* fs.makeDirectory(path.join(root, sessionLedgerFileName(repository)));
        const listError = yield* unreadable.list(repository).pipe(Effect.flip);
        assert.instanceOf(listError, SessionLedgerError);
      })
    );
  });
});

describe("beep session", () => {
  it.layer(Layer.fresh(Layer.provideMerge(WorktreeRemovalServiceLive, testLayer)), { timeout: "30 seconds" })((it) => {
    it.effect("closes a removed worktree's live row from worktree remove", () =>
      withScratchCheckout(({ clone, lane, stateRoot }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const gone = path.join(path.dirname(lane), "gone");
          yield* runGit(clone, ["worktree", "add", "--detach", gone, "HEAD"]);
          yield* captureOutput(
            withCwd(gone, runSession(["note", "--state", "blocked", "--next", "wait on the operator"]))
          );
          const before = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(before).toContain("- blocked gone (HEAD)");

          const removed = yield* captureOutput(
            withCwd(clone, Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", "gone"]))
          );
          expect(removed).toContain(`Removed worktree ${gone}`);
          const after = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(after).not.toContain("wait on the operator");

          const ledger = yield* fs.readFileString(path.join(stateRoot, sessionLedgerFileName(repository)));
          const last = A.last(decodeSessionLedger(ledger).rows);
          // The row names the removed lane's branch, not the clone's `main` it was written from.
          assertSome(
            O.map(last, (done) => [done.state, done.checkout, done.branch, done.next]),
            ["done", gone, "HEAD", "removed worktree gone"]
          );
        })
      )
    );
  });

  it.layer(Layer.fresh(testLayer), { timeout: "30 seconds" })((it) => {
    it.effect("notes a lane, lists it, supersedes it, and retires it on sweep-done", () =>
      withScratchCheckout(({ clone, lane, stateRoot }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const facts = yield* sessionCheckoutFacts(lane);
          expect(facts.repository).toStrictEqual(repository);
          expect(facts.lane).toBe("lane");
          expect(facts.branch).toBe("feat/lane");
          expect(facts.clone).toBe(path.resolve(clone));

          const noted = yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "note",
                "--state",
                "blocked",
                "--next",
                " operator merges ",
                "--summary",
                "PR green",
                "--pr",
                "7",
              ])
            )
          );
          expect(noted).toContain("[session] noted blocked for lane (feat/lane): operator merges");
          const file = path.join(stateRoot, sessionLedgerFileName(repository));
          const readFileString5 = yield* fs.readFileString(file);
          expect(decodeSessionLedger(readFileString5).rows[0]?.harness).toBe("codex");

          const open = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(open).toContain("1 live session(s) for beep-effect/beep-effect");
          expect(open).toContain("- blocked lane (feat/lane, PR #7)");
          expect(open).toContain("  summary: PR green");

          yield* captureOutput(withCwd(lane, runSession(["note", "--next", "publish"])));
          const json = yield* captureOutput(withCwd(clone, runSession(["open", "--json"])));
          expect(json).toContain('"schemaVersion":"session-open/v1"');
          expect(json).toContain('"next":"publish"');
          expect(json).not.toContain("operator merges");

          yield* recordSweepDone({ gitCwd: clone, checkout: path.resolve(lane), branch: "feat/lane" });
          const after = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(after).toContain("no live sessions recorded");
          // Written from the clone on `main`, the done row still names the lane's branch.
          const sweptLedger = yield* fs.readFileString(file);
          const swept = A.last(decodeSessionLedger(sweptLedger).rows);
          assertSome(
            O.map(swept, (done) => [done.lane, done.branch]),
            ["lane", "feat/lane"]
          );
          // A checkout git cannot read is ignored by the best-effort sweep row.
          yield* recordSweepDone({ gitCwd: path.join(clone, "missing"), checkout: lane, branch: "x" });
        })
      )
    );

    it.effect("closes a vanished lane's live row from the clone and refuses a present or unrecorded checkout", () =>
      withScratchCheckout(({ clone, lane, stateRoot }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* withCwd(lane, runSession(["note", "--state", "blocked", "--next", "driver merges", "--pr", "9"]));

          const present = yield* Effect.exit(
            withCwd(clone, runSession(["note", "--state", "done", "--next", "merged", "--checkout", lane]))
          );
          expect(present._tag).toBe("Failure");

          yield* fs.remove(lane, { recursive: true });
          const unrecorded = yield* Effect.exit(
            withCwd(
              clone,
              runSession(["note", "--state", "done", "--next", "merged", "--checkout", path.join(clone, "missing")])
            )
          );
          expect(unrecorded._tag).toBe("Failure");

          const closed = yield* captureOutput(
            withCwd(clone, runSession(["note", "--state", "done", "--next", "merged as #9", "--checkout", lane]))
          );
          expect(closed).toContain("[session] noted done for lane (feat/lane): merged as #9");
          const after = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(after).toContain("no live sessions recorded");
          const ledger = yield* fs.readFileString(path.join(stateRoot, sessionLedgerFileName(repository)));
          assertSome(
            O.map(A.last(decodeSessionLedger(ledger).rows), (row) => [row.checkout, row.branch, row.pr]),
            [path.resolve(lane), "feat/lane", O.some(9)]
          );
        })
      )
    );

    it.effect("keeps a vanished lane's role on a live note and releases it only when asked", () =>
      withScratchCheckout(({ clone, lane, stateRoot }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* withCwd(lane, runSession(["note", "--role", "orchestrator", "--next", "gate the queue", "--pr", "4"]));
          yield* fs.remove(lane, { recursive: true });

          yield* captureOutput(
            withCwd(clone, runSession(["note", "--state", "blocked", "--next", "await the gate", "--checkout", lane]))
          );
          yield* captureOutput(
            withCwd(clone, runSession(["note", "--role", "member", "--next", "hand back", "--checkout", lane]))
          );
          const ledger = yield* fs.readFileString(path.join(stateRoot, sessionLedgerFileName(repository)));
          deepStrictEqual(
            A.map(A.takeRight(decodeSessionLedger(ledger).rows, 2), (row) => [row.state, row.role, row.pr]),
            [
              ["blocked", O.some("orchestrator"), O.some(4)],
              ["open", O.some("member"), O.some(4)],
            ]
          );
        })
      )
    );

    it.effect("records a detached lane under the literal HEAD branch", () =>
      withScratchCheckout(({ lane }) =>
        Effect.gen(function* () {
          yield* runGit(lane, ["checkout", "--quiet", "--detach"]);
          const facts = yield* sessionCheckoutFacts(lane);
          expect(facts.lane).toBe("lane");
          expect(facts.branch).toBe("HEAD");
        })
      )
    );

    it.effect("rejects a bad state, an empty next step, and a non-positive pr", () =>
      withScratchCheckout(({ lane }) =>
        Effect.gen(function* () {
          for (const args of [
            ["note", "--state", "paused", "--next", "x"],
            ["note", "--next", "   "],
            ["note", "--next", "x", "--pr", "0"],
          ]) {
            const exit = yield* Effect.exit(withCwd(lane, runSession(args)));
            expect(exit._tag).toBe("Failure");
          }
          const outside = yield* Effect.exit(withCwd("/", runSession(["open"])));
          expect(outside._tag).toBe("Failure");
          const usage = yield* captureOutput(runSession([]));
          expect(usage).toContain("Session commands:");
        })
      )
    );

    it.effect("lists committed goal closeouts that are unverified or recent, and hides old verified ones", () =>
      withScratchCheckout(({ clone }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const mergedAt = DateTime.makeUnsafe("2026-10-06T00:00:00Z");
          // 37 days after the merge: a verified closeout is past the window.
          yield* DateTime.makeUnsafe("2026-11-12T00:00:00Z").pipe(DateTime.toEpochMillis, TestClock.setTime);
          const manifestFor = (id: string) =>
            GoalManifest.make({
              initiative: { id, status: "completed-retained" },
              completionGate: {
                operator: "yeet",
                requiresPullRequest: true,
                requiresMergeable: true,
                statement: "Ship via yeet.",
                grandfathered: false,
              },
              closeout: { status: "completed-retained", finalPullRequest: 1429 },
            });
          const committed = manifestFor("committed");
          const verified = manifestFor("verified");
          for (const manifest of [committed, verified]) {
            const directory = `${clone}/goals/${manifest.initiative.id}/ops`;
            yield* fs.makeDirectory(directory, { recursive: true });
            const text = yield* encodeGoalManifestJson(manifest);
            yield* fs.writeFileString(`${directory}/manifest.json`, text);
          }
          const digest = yield* goalCompletionDeclarationDigest(verified);
          const hosted = (kind: "hosted-required-checks" | "hosted-review-threads", ref: string) =>
            GoalEvidenceCheck.make({
              ref: GoalAcceptanceEvidenceRef.make({ kind, ref, gating: true }),
              outcome: "verified",
              observedHead: O.some("accepted-head"),
              detail: "Green",
            });
          const receipt = yield* GoalCompletionVerifier.resolve(
            GoalCompletionObservation.make({
              repository: "Beep-Effect/Beep-Effect",
              packet: "verified",
              declarationDigest: digest,
              acceptedDeclarationDigest: O.some(digest),
              requiredChecks: GoalRequiredCheckSnapshot.makeOption({
                contexts: ["Lint"],
                sources: ["repos/{owner}/{repo}/rulesets/42/history/1"],
                effectiveAt: mergedAt,
                inventoryComplete: true,
                mergeTimeInventory: GoalMergeTimeInventory.makeOption({
                  source: "repos/{owner}/{repo}/rulesets/rule-suites/1",
                  ruleSuiteId: 1,
                  ref: "refs/heads/main",
                  afterSha: "merge-result",
                  pushedAt: mergedAt,
                  result: "pass",
                  ruleSources: [
                    GoalMergeTimeRuleSource.make({
                      sourceType: "ruleset",
                      rulesetId: O.some(42),
                      name: O.some("main"),
                      enforcement: "active",
                      requiredStatusChecks: O.some("pass"),
                      survives: true,
                      version: O.some("repos/{owner}/{repo}/rulesets/42/history/1"),
                    }),
                  ],
                }),
              }),
              requiredCheckFacts: [
                GoalRequiredCheckFact.make({
                  context: "Lint",
                  head: "accepted-head",
                  checkRunId: O.some(1),
                  conclusion: "success",
                  outcome: "verified",
                  source: "check-run",
                }),
              ],
              finalPullRequest: 1429,
              acceptedHead: O.some("accepted-head"),
              merged: O.some(true),
              merge: GoalMergeResult.makeOption({
                mergeCommit: "merge-result",
                tree: "merge-tree",
                mergedAt,
                method: O.none(),
                baseRef: "main",
              }),
              grandfathered: false,
              evidence: [hosted("hosted-required-checks", "required"), hosted("hosted-review-threads", "outstanding")],
              reviewThreads: GoalReviewThreadTally.makeOption({ total: 0, outstanding: 0 }),
              nonRequiredReds: [],
              subClaims: [],
              verifiedAt: mergedAt,
            })
          );
          expect(receipt.outcome).toBe("verified");
          yield* fs.makeDirectory(`${clone}/.beep/goals`, { recursive: true });
          const receiptJson = yield* encodeGoalCompletionReceiptJson(receipt);
          yield* fs.writeFileString(`${clone}/.beep/goals/completion-receipts.ndjson`, `${receiptJson}\n`);
          const output = yield* captureOutput(withCwd(clone, runSession(["open"])));
          // No receipt for this one in the clone: it reads as committed and unverified.
          expect(output).toContain("[session:goal] committed: completed-retained (committed via #1429, unverified)");
          // Verified, and its final merged before the 28-day window: nothing left to look at.
          expect(output).not.toContain("[session:goal] verified:");
          expect(output).toContain("no live sessions recorded");
        })
      )
    );

    it.effect("records who holds the orchestrator role and prints the holder first", () =>
      withScratchCheckout(({ clone, lane }) =>
        Effect.gen(function* () {
          yield* captureOutput(withCwd(lane, runSession(["note", "--next", "work"])));
          const none = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(none).toContain("[session] orchestrator: none recorded");

          const noted = yield* captureOutput(
            withCwd(lane, runSession(["note", "--role", "orchestrator", "--next", "run the gate table"]))
          );
          expect(noted).toContain("[session] noted open [orchestrator] for lane (feat/lane): run the gate table");
          const held = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(held).toContain("[session] orchestrator: lane (feat/lane) session thread-1 since ");
          expect(held).toContain("by codex [orchestrator]");

          // A routine closeout note without --role keeps the claim.
          yield* captureOutput(withCwd(lane, runSession(["note", "--state", "blocked", "--next", "wait on #1"])));
          const kept = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(kept).toContain("[session] orchestrator: lane (feat/lane) session thread-1 since ");

          // Handing the role back is one more append: the newest row no longer claims it.
          yield* captureOutput(withCwd(lane, runSession(["note", "--role", "member", "--next", "idle"])));
          const released = yield* captureOutput(withCwd(clone, runSession(["open"])));
          expect(released).toContain("[session] orchestrator: none recorded");

          const bad = yield* withCwd(lane, runSession(["note", "--role", "boss", "--next", "x"])).pipe(Effect.flip);
          expect(bad.message).toContain('--role must be one of orchestrator, member; got "boss".');
        })
      )
    );

    it.effect("registers coordinated units and lists them as text, JSON and Markdown", () =>
      withScratchCheckout(({ clone, lane }) =>
        Effect.gen(function* () {
          const usage = yield* captureOutput(runSession(["register"]));
          expect(usage).toContain("Register commands:");
          const empty = yield* captureOutput(withCwd(clone, runSession(["register", "list"])));
          expect(empty).toContain("[session] register is empty for beep-effect/beep-effect");

          const added = yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "register",
                "add",
                "--kind",
                "codex-lane",
                "--address",
                " PR #1468 ",
                "--name",
                "yeet REST discovery",
                "--owns",
                "PR #1468, lane yeet-rest-pr-discovery,",
                "--waiting",
                "merge at gate",
                "--last-contact",
                "2026-10-06T11:08:00Z",
                "--orphan-plan",
                "post 'orchestrator: ...' on the PR; after 2h take it over",
                "--note",
                "2 threads",
              ])
            )
          );
          expect(added).toContain("[session] registered codex-lane PR #1468 (active)");
          yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "register",
                "add",
                "--kind",
                "systemd-unit",
                "--address",
                "m365-register.service",
                "--state",
                "blocked",
                "--orphan-plan",
                "systemctl --user status; re-run the script",
              ])
            )
          );

          const text = yield* captureOutput(withCwd(clone, runSession(["register", "list"])));
          expect(text).toContain("[session] 2 registered unit(s):");
          expect(text).toContain("- systemd-unit m365-register.service [blocked] owns: ");
          expect(text).toContain(
            "- codex-lane PR #1468 (yeet REST discovery) [active] owns: PR #1468, lane yeet-rest-pr-discovery"
          );
          expect(text).toContain("  waiting on orchestrator: merge at gate");
          expect(text).toContain("  orphan plan: post 'orchestrator: ...' on the PR; after 2h take it over");

          const json = yield* captureOutput(withCwd(clone, runSession(["register", "list", "--json"])));
          expect(json).toContain('"schemaVersion":"orchestrator-register-report/v1"');
          expect(json).toContain('"lastContact":"2026-10-06T11:08:00.000Z"');
          const markdown = yield* captureOutput(withCwd(clone, runSession(["register", "list", "--markdown"])));
          expect(markdown).toContain(
            "| codex-lane | PR #1468 | yeet REST discovery | PR #1468, lane yeet-rest-pr-discovery | active |"
          );

          // Retiring a unit is an append, and a retired unit drops out of the list.
          yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "register",
                "add",
                "--kind",
                "systemd-unit",
                "--address",
                "m365-register.service",
                "--state",
                "retired",
                "--orphan-plan",
                "none",
              ])
            )
          );
          const after = yield* captureOutput(withCwd(clone, runSession(["register", "list"])));
          expect(after).toContain("[session] 1 registered unit(s):");

          // A state-only change keeps everything else the register knew, including the last contact.
          yield* captureOutput(
            withCwd(
              lane,
              runSession(["register", "add", "--kind", "codex-lane", "--address", "PR #1468", "--state", "unreachable"])
            )
          );
          const patched = yield* captureOutput(withCwd(clone, runSession(["register", "list", "--json"])));
          expect(patched).toContain('"state":"unreachable"');
          expect(patched).toContain('"owns":["PR #1468","lane yeet-rest-pr-discovery"]');
          expect(patched).toContain('"lastContact":"2026-10-06T11:08:00.000Z"');
          expect(patched).toContain('"waitingOnOrchestrator":"merge at gate"');

          // Empty text clears a field; "now" stamps the contact.
          yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "register",
                "add",
                "--kind",
                "codex-lane",
                "--address",
                "PR #1468",
                "--waiting",
                "",
                "--last-contact",
                "now",
              ])
            )
          );
          const cleared = yield* captureOutput(withCwd(clone, runSession(["register", "list", "--json"])));
          expect(cleared).toContain('"waitingOnOrchestrator":null');
          expect(cleared).not.toContain('"lastContact":"2026-10-06T11:08:00.000Z"');
        })
      )
    );

    it.effect("rejects a register row it could not act on, and reports a failed report encode", () =>
      withScratchCheckout(({ clone, lane }) =>
        Effect.gen(function* () {
          const base = ["register", "add", "--kind", "codex-lane", "--address", "PR #1", "--orphan-plan", "take over"];
          const cases: ReadonlyArray<readonly [ReadonlyArray<string>, string]> = [
            [["register", "add", "--kind", "robot", "--address", "x", "--orphan-plan", "y"], "--kind must be one of"],
            [[...base, "--state", "asleep"], "--state must be one of"],
            [
              ["register", "add", "--kind", "codex-lane", "--address", "  ", "--orphan-plan", "y"],
              "--address must say",
            ],
            [
              ["register", "add", "--kind", "codex-lane", "--address", "x", "--orphan-plan", " "],
              "--orphan-plan must say",
            ],
            [
              [...base, "--last-contact", "yesterday"],
              '--last-contact must be an ISO instant or "now"; got "yesterday".',
            ],
          ];
          for (const [args, message] of cases) {
            const error = yield* withCwd(lane, runSession(args)).pipe(Effect.flip);
            expect(error.message).toContain(message);
          }
          const cause = yield* S.encodeUnknownEffect(RegisterReport)(undefined).pipe(Effect.flip);
          const rowEncoder = vi.spyOn(RegisterRowJson, "encode").mockReturnValue(Effect.fail(cause));
          const rowError = yield* withCwd(
            lane,
            runSession(["register", "add", "--kind", "codex-lane", "--address", "PR #9", "--orphan-plan", "take over"])
          ).pipe(Effect.flip, Effect.ensuring(Effect.sync(() => rowEncoder.mockRestore())));
          expect(rowError.message).toBe("[session] Failed to encode the register row.");
          const encoder = vi.spyOn(RegisterReportJson, "encode").mockReturnValue(Effect.fail(cause));
          const error = yield* withCwd(clone, runSession(["register", "list", "--json"])).pipe(
            Effect.flip,
            Effect.ensuring(Effect.sync(() => encoder.mockRestore()))
          );
          expect(error.message).toBe("[session] Failed to encode the register report.");
        })
      )
    );

    it.effect("converts an in-process unit in one step and refuses a conversion it cannot make", () =>
      withScratchCheckout(({ clone, lane, stateRoot }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const home = path.dirname(stateRoot);
          yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "register",
                "add",
                "--kind",
                "in-process-agent",
                "--address",
                "agent-a1",
                "--name",
                "coverage fixer",
                "--owns",
                "PR #7",
                "--waiting",
                "final sha",
                "--orphan-plan",
                "relaunch from its brief",
              ])
            )
          );
          const converted = yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "register",
                "convert",
                "--kind",
                "in-process-agent",
                "--address",
                "agent-a1",
                "--to-kind",
                "scheduled-task",
                "--to-address",
                "task_42",
                "--brief",
                "briefs/agent-a1.md",
              ])
            )
          );
          expect(converted).toContain(
            "[session] converted in-process-agent agent-a1 -> scheduled-task task_42 (active)"
          );
          const json = yield* captureOutput(withCwd(clone, runSession(["register", "list", "--json"])));
          const report = yield* RegisterReportJson.decode(json);
          expect(A.map(report.rows, (unit) => `${unit.kind} ${unit.address}`)).toStrictEqual([
            "scheduled-task task_42",
          ]);
          const [moved] = report.rows;
          expect(moved?.owns).toStrictEqual(["PR #7"]);
          expect(O.getOrNull(moved?.waitingOnOrchestrator ?? O.none())).toBe("final sha");
          expect(moved?.orphanPlan).toBe("relaunch from its brief");
          expect(O.getOrNull(moved?.note ?? O.none())).toBe(
            "converted from in-process-agent agent-a1; brief briefs/agent-a1.md"
          );

          const refusals: ReadonlyArray<readonly [ReadonlyArray<string>, string]> = [
            [
              [
                "--kind",
                "in-process-agent",
                "--address",
                "agent-a1",
                "--to-kind",
                "background-job",
                "--to-address",
                "j",
              ],
              "is already retired",
            ],
            [
              ["--kind", "in-process-agent", "--address", "nobody", "--to-kind", "background-job", "--to-address", "j"],
              "is not registered",
            ],
            [
              [
                "--kind",
                "scheduled-task",
                "--address",
                "task_42",
                "--to-kind",
                "in-process-agent",
                "--to-address",
                "a",
              ],
              "cannot become an in-process-agent",
            ],
            [
              [
                "--kind",
                "scheduled-task",
                "--address",
                "task_42",
                "--to-kind",
                "scheduled-task",
                "--to-address",
                "task_42",
              ],
              "is already that unit",
            ],
            [
              ["--kind", "robot", "--address", "x", "--to-kind", "background-job", "--to-address", "j"],
              "--kind and --to-kind must be one of",
            ],
            [
              ["--kind", "scheduled-task", "--address", " ", "--to-kind", "background-job", "--to-address", "j"],
              "--address and --to-address must say",
            ],
          ];
          for (const [args, message] of refusals) {
            const error = yield* withCwd(lane, runSession(["register", "convert", ...args])).pipe(Effect.flip);
            expect(error.message).toContain(message);
          }
          yield* captureOutput(
            withCwd(
              lane,
              runSession(["register", "add", "--kind", "background-job", "--address", "j9", "--orphan-plan", "rerun"])
            )
          );
          const taken = yield* withCwd(
            lane,
            runSession([
              "register",
              "convert",
              "--kind",
              "scheduled-task",
              "--address",
              "task_42",
              "--to-kind",
              "background-job",
              "--to-address",
              "j9",
            ])
          ).pipe(Effect.flip);
          expect(taken.message).toContain("cannot take a target that already has a live row");

          // A row written before last contact was recorded lists as "never".
          const registerFile = path.join(
            home,
            ".local",
            "state",
            "beep",
            "orchestrator",
            "github.com__beep-effect__beep-effect.jsonl"
          );
          const silent = yield* RegisterRowJson.encode(
            RegisterRow.make({
              schemaVersion: "orchestrator-register/v1",
              repository,
              kind: "external-person",
              address: "the operator",
              name: O.none(),
              owns: [],
              state: "active",
              waitingOnOrchestrator: O.none(),
              lastContact: O.none(),
              orphanPlan: "fleet desk",
              note: O.none(),
              recordedBy: O.none(),
              recordedAt: DateTime.makeUnsafe("2026-11-06T00:00:00Z"),
            })
          );
          yield* fs.writeFileString(registerFile, `${silent}\n`, { flag: "a" });
          const listed = yield* captureOutput(withCwd(clone, runSession(["register", "list"])));
          assertInclude(listed, "- external-person the operator [active] owns: \n  last contact: never");
        })
      )
    );

    it.effect("records rulings, supersedes one, and renders HANDOFF.md from the files", () =>
      withScratchCheckout(({ clone, lane, stateRoot }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const usage = yield* captureOutput(runSession(["ruling"]));
          expect(usage).toContain("Ruling commands:");
          const none = yield* captureOutput(withCwd(clone, runSession(["ruling", "list"])));
          expect(none).toContain("[session] no rulings recorded for beep-effect/beep-effect");
          yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "ruling",
                "add",
                "--id",
                "review-window",
                "--date",
                "2026-10-06",
                "--verbatim",
                "I do not merge until 20 minutes after the later of 'marked ready' and your last push",
                "--source",
                "memory feedback-review-window-before-merge",
              ])
            )
          );
          const superseding = yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "ruling",
                "add",
                "--id",
                "fix-at-root",
                "--date",
                "2026-10-24",
                "--verbatim",
                "fixed at their root cause | not deferred",
                "--source",
                "AGENTS.md Autonomy",
                "--note",
                "supersedes the round-2 stop",
                "--supersedes",
                "review-window",
              ])
            )
          );
          expect(superseding).toContain("[session] recorded ruling fix-at-root (2026-10-24); review-window superseded");
          const inForce = yield* captureOutput(withCwd(clone, runSession(["ruling", "list"])));
          expect(inForce).toContain("[session] 1 ruling(s):");
          const all = yield* captureOutput(withCwd(clone, runSession(["ruling", "list", "--all"])));
          expect(all).toContain("review-window [superseded by fix-at-root]");
          const markdown = yield* captureOutput(withCwd(clone, runSession(["ruling", "list", "--markdown"])));
          expect(markdown).toContain(
            '| 2026-10-24 | "fixed at their root cause \\| not deferred" (supersedes the round-2 stop) | AGENTS.md Autonomy |'
          );
          const json = yield* captureOutput(withCwd(clone, runSession(["ruling", "list", "--json"])));
          expect(json).toContain('"schemaVersion":"orchestrator-rulings-report/v1"');
          const cause = yield* S.encodeUnknownEffect(RulingsReport)(undefined).pipe(Effect.flip);
          const reportEncoder = vi.spyOn(RulingsReportJson, "encode").mockReturnValue(Effect.fail(cause));
          const reportError = yield* withCwd(clone, runSession(["ruling", "list", "--json"])).pipe(
            Effect.flip,
            Effect.ensuring(Effect.sync(() => reportEncoder.mockRestore()))
          );
          expect(reportError.message).toBe("[session] Failed to encode the rulings report.");
          const rowEncoder = vi.spyOn(RulingRowJson, "encode").mockReturnValue(Effect.fail(cause));
          const rowError = yield* withCwd(
            lane,
            runSession(["ruling", "add", "--id", "x", "--date", "2026-10-24", "--verbatim", "x", "--source", "y"])
          ).pipe(Effect.flip, Effect.ensuring(Effect.sync(() => rowEncoder.mockRestore())));
          expect(rowError.message).toBe("[session] Failed to encode the ruling row.");
          for (const [args, message] of [
            [
              ["--id", "Not Kebab", "--date", "2026-10-24", "--verbatim", "x", "--source", "y"],
              "--id must be kebab-case",
            ],
            [["--id", "x", "--date", "Oct 24", "--verbatim", "x", "--source", "y"], "--date must be YYYY-MM-DD"],
            [["--id", "x", "--date", "2026-10-24", "--verbatim", " ", "--source", "y"], "--verbatim must not be empty"],
            [
              ["--id", "x", "--date", "2026-10-24", "--verbatim", "x", "--source", "y", "--supersedes", "nope"],
              'names "nope", which is not recorded',
            ],
          ] as const) {
            const error = yield* withCwd(lane, runSession(["ruling", "add", ...args])).pipe(Effect.flip);
            expect(error.message).toContain(message);
          }

          // The orchestrator claims the role, registers a unit and keeps a journal and a prose section.
          yield* captureOutput(
            withCwd(lane, runSession(["note", "--role", "orchestrator", "--next", "gate the queue"]))
          );
          yield* captureOutput(
            withCwd(
              lane,
              runSession([
                "register",
                "add",
                "--kind",
                "systemd-unit",
                "--address",
                "gate.service",
                "--orphan-plan",
                "restart",
              ])
            )
          );
          const handoffFile = path.join(stateRoot, "orchestrator-cache", "HANDOFF.md");
          yield* fs.makeDirectory(path.dirname(handoffFile), { recursive: true });
          yield* fs.writeFileString(
            path.join(path.dirname(handoffFile), "STATE.md"),
            "- 2026-11-06T10:00Z first\n- 2026-11-06T11:00Z MERGED #7\n\n"
          );
          yield* fs.writeFileString(
            handoffFile,
            "# Orchestrator hand-off — old\n\nHolder: someone else\nGate clone: ~/clone\n\n## Next actions (ordered)\n\n1. merge #7\n\n## Notes\n\nkeep me\n"
          );
          const snapshot = path.join(stateRoot, "gate.txt");
          yield* fs.writeFileString(snapshot, "# gate-table now\n#7\tready\n");
          const printed = yield* captureOutput(
            withCwd(clone, runSession(["handoff", "--file", handoffFile, "--gate-snapshot", snapshot]))
          );
          expect(printed).toContain("Holder: lane (feat/lane) session thread-1 since ");
          expect(printed).toContain("Gate clone: ~/clone");
          expect(printed).not.toContain("Holder: someone else");
          expect(printed).toContain("## Next actions (ordered)\n\n1. merge #7");
          expect(printed).toContain("## Notes\n\nkeep me\n\n## Journal pointer");
          expect(printed).toContain("| systemd-unit | gate.service |");
          expect(printed).toContain("#7\tready");
          expect(printed).toContain("> - 2026-11-06T11:00Z MERGED #7");
          expect(printed).toContain("fixed at their root cause");
          expect(printed).not.toContain("I do not merge until 20 minutes");

          const written = yield* captureOutput(
            withCwd(clone, runSession(["handoff", "--file", handoffFile, "--write"]))
          );
          expect(written).toContain(`[session] wrote ${handoffFile} (previous kept as `);
          const files = yield* fs.readDirectory(path.dirname(handoffFile));
          expect(A.some(files, (file) => Str.startsWith("HANDOFF.")(file) && Str.endsWith(".bak.md")(file))).toBe(true);
          const rewritten = yield* fs.readFileString(handoffFile);
          expect(rewritten).toContain("## Next actions (ordered)\n\n1. merge #7");
          // No snapshot this time: the previous file's rendered snapshot section is kept as written.
          expect(rewritten).toContain("## Gate snapshot");
        })
      )
    );

    it.effect("finds HANDOFF.md through the env override or the XDG cache, and reports an unreadable file", () =>
      withScratchCheckout(({ clone, stateRoot }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const home = path.dirname(stateRoot);
          const withEnv = <A, E, R>(extra: Record<string, string>, effect: Effect.Effect<A, E, R>) =>
            effect.pipe(
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromEnv({
                  env: { BEEP_SESSION_STATE_ROOT: stateRoot, HOME: home, CODEX_THREAD_ID: "thread-1", ...extra },
                })
              )
            );
          // No file yet: the XDG cache default is written, with nothing to back up.
          const written = yield* captureOutput(withCwd(clone, runSession(["handoff", "--write"])));
          const defaultFile = path.join(home, ".cache", "beep", "orchestrator", "HANDOFF.md");
          expect(written).toBe(`[session] wrote ${defaultFile}`);
          const defaultExists = yield* fs.exists(defaultFile);
          expect(defaultExists).toBe(true);
          // A blank override falls back to the default; a set one is used.
          const blank = yield* captureOutput(
            withEnv({ BEEP_ORCHESTRATOR_HANDOFF: "  " }, withCwd(clone, runSession(["handoff", "--write"])))
          );
          assertInclude(blank, `[session] wrote ${defaultFile} (previous kept as `);
          const envFile = path.join(stateRoot, "env-handoff", "HANDOFF.md");
          // Without HOME the XDG cache cannot be resolved and no --file was given.
          const unresolved = yield* withEnv(
            { HOME: "", BEEP_ORCHESTRATOR_STATE_ROOT: stateRoot },
            withCwd(clone, runSession(["handoff"]))
          ).pipe(Effect.flip);
          assertInclude(
            unresolved.message,
            "Could not resolve HANDOFF.md: pass --file or set BEEP_ORCHESTRATOR_HANDOFF."
          );
          const viaEnv = yield* captureOutput(
            withEnv({ BEEP_ORCHESTRATOR_HANDOFF: envFile }, withCwd(clone, runSession(["handoff", "--write"])))
          );
          expect(viaEnv).toBe(`[session] wrote ${envFile}`);
          // A directory is not a missing file: the read fails instead of rendering over it.
          const error = yield* withCwd(clone, runSession(["handoff", "--file", stateRoot])).pipe(Effect.flip);
          expect(error._tag).toBe("CliReportedExit");
        })
      )
    );
  });
});

describe("session ledger row supersession", () => {
  it("keeps the newer row when an older one for the same checkout is read after it", () => {
    const rows = openSessionRows([row({ next: "newer", recordedAt: 2 }), row({ next: "older", recordedAt: 1 })]);
    expect(A.map(rows, (item) => item.next)).toStrictEqual(["newer"]);
  });
});

describe("session note for a vanished checkout", () => {
  it.layer(Layer.fresh(Layer.merge(testLayer, layerSessionLedgerMemory)), { timeout: "30 seconds" })((it) => {
    it.effect("refuses to close a vanished lane whose row changes while the note is built", () =>
      withScratchCheckout(({ clone, lane }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const target = path.resolve(lane);
          yield* fs.remove(lane, { recursive: true });
          const inner = yield* SessionLedger;
          yield* inner.append(row({ checkout: target, recordedAt: 1_000 }));
          const lists = yield* Ref.make(0);
          const recreated = row({ checkout: target, recordedAt: 2_000, next: "recreated" });
          const racing = SessionLedger.of({
            append: inner.append,
            list: Effect.fn("SessionLedgerTest.racingList")(function* (value: CheckoutRepository) {
              const count = yield* Ref.updateAndGet(lists, (seen) => seen + 1);
              if (count === 2) {
                yield* inner.append(recreated);
              }
              return yield* inner.list(value);
            }),
          });
          const exit = yield* Effect.exit(
            noteVanishedCheckout({
              cwd: clone,
              checkout: lane,
              state: "done",
              next: "merged",
              summary: O.none(),
              pr: O.none(),
            }).pipe(Effect.provideService(SessionLedger, racing))
          );
          expect(exit._tag).toBe("Failure");
          const rows = yield* inner.list(repository);
          assertSome(
            O.map(
              A.findFirst(openSessionRows(rows), (live) => live.checkout === target),
              (live) => live.next
            ),
            "recreated"
          );
        })
      )
    );
  });
});

describe("session ledger memory layer", () => {
  it.layer(Layer.fresh(layerSessionLedgerMemory), { timeout: "30 seconds" })((it) => {
    it.effect("lists only the rows of the asked repository", () =>
      Effect.gen(function* () {
        const ledger = yield* SessionLedger;
        const elsewhere = (overrides: Partial<{ owner: string; name: string }>, next: string) =>
          SessionLedgerRow.make({
            ...row({ next }),
            repository: CheckoutRepository.make({
              host: "github.com",
              owner: "beep-effect",
              name: "beep-effect",
              ...overrides,
            }),
          });
        yield* ledger.append(row({ next: "ours" }));
        yield* ledger.append(elsewhere({ owner: "someone" }, "other owner"));
        yield* ledger.append(elsewhere({ name: "other" }, "other name"));
        const list6 = yield* ledger.list(repository);
        expect(A.map(list6, (item) => item.next)).toStrictEqual(["ours"]);
        const list7 = yield* ledger.list(CheckoutRepository.make({ ...repository, name: "missing" }));
        expect(list7).toStrictEqual([]);
      })
    );
  });
});

describe("session ledger failures", () => {
  const denied = (method: string) =>
    Effect.fail(
      PlatformError.systemError({
        _tag: "PermissionDenied",
        module: "SessionLedgerTest",
        method,
        pathOrDescriptor: "/",
      })
    );
  // A file system whose state directory cannot be created or read.
  const deniedFileSystem = FileSystem.layerNoop({
    makeDirectory: () => denied("makeDirectory"),
    exists: () => denied("exists"),
    readFileString: () => denied("readFileString"),
  });
  // A git that knows its origin, then either exits nonzero or cannot be
  // spawned for every other question.
  const gitWithoutCheckout = (spawnable: boolean) =>
    ScriptedSpawner.make((_command, args) => {
      const line = A.join(args, " ");
      if (pipe(line, Str.includes("remote.origin.url"))) {
        return { stdout: "git@github.com:beep-effect/beep-effect.git\n" };
      }
      return spawnable
        ? { exit: 128, stdout: "fatal: not a git repository" }
        : PlatformError.systemError({
            _tag: "NotFound",
            module: "SessionLedgerTest",
            method: "spawn",
            pathOrDescriptor: line,
          });
    });

  it.layer(Layer.fresh(Layer.mergeAll(deniedFileSystem, Path.layer)), { timeout: "30 seconds" })((it) => {
    it.effect("reports a permission failure as denied", () =>
      Effect.gen(function* () {
        const ledger = yield* makeSessionLedgerLive().pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnv({ env: { BEEP_SESSION_STATE_ROOT: "/state", HOME: "/home" } })
          )
        );
        const error = yield* ledger.append(row()).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "SessionLedgerError", reason: "denied" });
      })
    );

    it.effect("refuses to append a row that cannot be encoded", () =>
      Effect.gen(function* () {
        const ledger = yield* makeSessionLedgerLive().pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnv({ env: { BEEP_SESSION_STATE_ROOT: "/state", HOME: "/home" } })
          )
        );
        const unencodable = SessionLedgerRow.make({ ...row(), pr: O.some(-1) }, { disableChecks: true });
        const error = yield* ledger.append(unencodable).pipe(Effect.flip);
        expect(error).toMatchObject({
          _tag: "SessionLedgerError",
          reason: "decode",
          message: "Failed to encode the session ledger row.",
        });
      })
    );
  });

  it.layer(Layer.fresh(testLayer), { timeout: "30 seconds" })((it) => {
    it.effect("reports a git exit and an unspawnable git as git failures", () =>
      Effect.gen(function* () {
        const facts = (spawnable: boolean) =>
          sessionCheckoutFacts("/nowhere").pipe(
            Effect.flip,
            // `Git` is built over the stub spawner, so the kit's reads reach the scripted answers (W2).
            Effect.provideServiceEffect(Git, Git.make),
            provideSpawner(gitWithoutCheckout(spawnable))
          );
        const exited = yield* facts(true);
        expect(exited).toMatchObject({ _tag: "SessionLedgerError", reason: "git" });
        expect(exited.message).toContain("exited with 128");
        const unspawnable = yield* facts(false);
        expect(unspawnable).toMatchObject({ _tag: "SessionLedgerError", reason: "git" });
        expect(unspawnable.message).toContain("spawn git rev-parse --show-toplevel");
      })
    );
  });
});

describe("session open report schema", () => {
  it.effect.prop(
    "round trips generated session rows and goal-closeout views through the JSON report",
    [Arbitrary.schema(SessionOpenReport)],
    Effect.fnUntraced(function* ([value]) {
      const encoded = yield* SessionOpenReportJson.encode(value);
      const decoded = yield* SessionOpenReportJson.decode(encoded);
      expect(S.toEquivalence(SessionOpenReport)(decoded, value)).toBe(true);
    }),
    { arbitrary: { runs: 20, size: 10, maxDiscards: 1000, seed: 5 } }
  );
});
