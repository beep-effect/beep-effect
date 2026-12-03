import * as NodeURL from "node:url";
import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git } from "@beep/git/Git";
import { GoalCloseoutCheck, GoalCloseoutChecker } from "@beep/repo-cli/commands/Goals/CloseoutCheck";
import {
  CLAUDE_WORKTREES_RELATIVE_ROOT,
  restoreBeepMaterial,
  WorktreeInotifyWatcher,
  WorktreeRemovalReceipt,
  WorktreeRemovalRequest,
  WorktreeRemovalService,
  WorktreeRemovalServiceLive,
  WorktreeResidueManifest,
} from "@beep/repo-cli/commands/Worktree";
import { GoalAttributedRedFact, GoalManifest } from "@beep/repo-cli/test/Goals";
import {
  ProcessStatus,
  ProcessTable,
  ProcessTableEntry,
  processTableWithLineage,
  procProcessTable,
  RepoRunContext,
} from "@beep/repo-cli/test/RepoRun";
import { GhPrView } from "@beep/repo-cli/test/SharedInternals";
import {
  checkTouchedCloseouts,
  loadYeetInboxView,
  planRetire,
  recordYeetLocalShardOutcome,
  renderCloseoutChecks,
  renderRetireGate,
  renderRetirement,
  retireInvokingWorktree,
  retirementFailureMessage,
  retireVerdict,
  runYeetSweep,
  StoppedLaneJob,
  SweepGitState,
  sweepAdoptionOwnCommitsArgs,
  withStoppedLaneJobs,
  YeetCommandError,
  YeetLocalShardOutcome,
  YeetRetirePlan,
  YeetRetireSweepPlanJson,
  YeetRetireSweepReportJson,
  YeetRetireVerdict,
} from "@beep/repo-cli/test/Yeet";
import { it } from "@beep/test-runner";
import { provideScopedLayer } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as MutableRef from "effect/MutableRef";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { GoalCloseoutCheckOutcome } from "@beep/repo-cli/commands/Goals/CloseoutCheck";

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

const testLayer = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    TestConsole.layer,
    WorktreeRemovalServiceLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer)))
  )
);

const runGit = Effect.fn("YeetRetireTest.runGit")(function* (cwd: string, args: ReadonlyArray<string>) {
  const handle = yield* ChildProcess.make("git", [...args], {
    cwd,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "inherit",
  });
  const exitCode1 = yield* handle.exitCode;
  expect(exitCode1).toBe(0);
});

const runGitText = Effect.fn("YeetRetireTest.runGitText")(function* (cwd: string, args: ReadonlyArray<string>) {
  const handle = yield* ChildProcess.make("git", [...args], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  const exitCode2 = yield* handle.exitCode;
  expect(exitCode2).toBe(0);
  return Str.trim(output);
});

const encodePrView = S.encodeEffect(S.fromJsonString(GhPrView));
const encodePacketLifecycle = S.encodeEffect(
  S.fromJsonString(
    S.Struct({
      lifecycle: S.String,
      statusNote: S.optionalKey(S.String),
      blockedBy: S.String.pipe(S.Array, S.optionalKey),
    })
  )
);

const encodeGoalManifestJson = S.encodeEffect(S.fromJsonString(GoalManifest));

const encodePrFiles = S.encodeEffect(S.fromJsonString(S.Struct({ files: S.Array(S.Struct({ path: S.String })) })));

// `none` is a branch that never headed a pull request: `gh pr view` exits 1
// with its "no pull requests found" line, which the sweep reads as no
// observation rather than as a failure.
type FakePullRequestState = "MERGED" | "OPEN" | "none";

// Own double: decorates the real platform spawner; only `gh` is scripted, git runs for real.
const ghSpawner = Effect.fn("YeetRetireTest.ghSpawner")(function* (
  headRefOid: string,
  state: FakePullRequestState,
  files: ReadonlyArray<string> = [],
  filesExitCode = ChildProcessSpawner.ExitCode(0)
) {
  const real = yield* ChildProcessSpawner.ChildProcessSpawner;
  // The fake answers with the same documents a real `gh pr view --json`
  // prints, encoded through the schemas the sweep decodes them with: the
  // pull request view, or its file list when `--json files` is asked for.
  const viewText =
    state === "none"
      ? 'no pull requests found for branch "claude/lane"'
      : yield* encodePrView(GhPrView.make({ number: 1, headRefName: "claude/lane", state, headRefOid }));
  const viewExitCode = ChildProcessSpawner.ExitCode(state === "none" ? 1 : 0);
  const filesText = yield* encodePrFiles({ files: A.map(files, (path) => ({ path })) });
  const handleFor = (text: string, exitCode = ChildProcessSpawner.ExitCode(0)) => {
    const output = Stream.make(new TextEncoder().encode(text));
    return ChildProcessSpawner.makeHandle({
      all: output,
      exitCode: Effect.succeed(exitCode),
      exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({ _tag: "Exited", code: exitCode }),
      getInputFd: () => Sink.drain,
      getOutputFd: () => Stream.empty,
      isRunning: Effect.succeed(false),
      kill: () => Effect.void,
      pid: ChildProcessSpawner.ProcessId(1),
      stderr: Stream.empty,
      stdin: Sink.drain,
      stdout: output,
      unref: Effect.succeed(Effect.void),
    });
  };
  // Own double (D-14): the gh decorator over the real platform spawner, which `ScriptedSpawner` replaces
  // rather than wraps.
  // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double (D-14), reason above
  return ChildProcessSpawner.make((command) =>
    ChildProcess.isStandardCommand(command) && command.command === "gh"
      ? Effect.succeed(
          A.contains(command.args, "files") ? handleFor(filesText, filesExitCode) : handleFor(viewText, viewExitCode)
        )
      : real.spawn(command)
  );
});

const decodeResidueManifest = S.decodeUnknownEffect(S.fromJsonString(WorktreeResidueManifest));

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
    })
  );
  return A.join(A.map(output, String), "\n");
});

// `remoteBranch: false` is a lane whose branch was never pushed: its tip still
// reaches origin/main (pushed straight there), but no `origin/claude/lane`
// and no pull request ever existed.
const withScratchRepo = Effect.fn("YeetRetireTest.withScratchRepo")(function* <A, E, R>(
  use: (fixture: {
    repoRoot: string;
    lane: string;
    tip: string;
    packetDir: string;
    residueRoot: string;
    env: Record<string, string>;
  }) => Effect.Effect<A, E, R>,
  options: { readonly remoteBranch?: boolean } = {}
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // The CLI moves its own cwd into the owning clone while retiring, and
  // that clone is this scratch tree; put the process back before the tree
  // is deleted so the next test does not inherit a vanished cwd.
  const previousCwd = process.cwd();
  yield* Effect.addFinalizer(() => Effect.sync(() => process.chdir(previousCwd)));
  const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-retire-test-" });
  const repoRoot = path.join(tmp, "main");
  const origin = path.join(tmp, "origin.git");
  yield* fs.makeDirectory(repoRoot);
  yield* fs.makeDirectory(origin);
  yield* runGit(origin, ["init", "--bare", "-b", "main"]);
  yield* runGit(repoRoot, ["init", "-b", "main"]);
  for (const root of [origin, repoRoot]) {
    yield* runGit(root, ["config", "user.email", "yeet-retire-test@example.com"]);
    yield* runGit(root, ["config", "user.name", "Yeet Retire Test"]);
    yield* runGit(root, ["config", "commit.gpgsign", "false"]);
  }
  yield* fs.writeFileString(path.join(repoRoot, "README.md"), "# scratch\n");
  yield* runGit(repoRoot, ["add", "README.md"]);
  yield* runGit(repoRoot, ["commit", "-m", "init"]);
  yield* runGit(repoRoot, ["remote", "add", "origin", origin]);
  yield* runGit(repoRoot, ["push", "--set-upstream", "origin", "main"]);
  const lane = path.join(repoRoot, CLAUDE_WORKTREES_RELATIVE_ROOT, "lane");
  yield* runGit(repoRoot, ["worktree", "add", "-b", "claude/lane", lane]);
  yield* fs.writeFileString(path.join(lane, "lane.txt"), "merged lane\n");
  yield* runGit(lane, ["add", "lane.txt"]);
  yield* runGit(lane, ["commit", "-m", "lane"]);
  if (options.remoteBranch !== false) {
    yield* runGit(lane, ["push", "origin", "claude/lane"]);
  }
  yield* runGit(lane, ["push", "origin", "claude/lane:main"]);
  yield* runGit(repoRoot, ["fetch", "origin"]);
  const tip = yield* runGitText(lane, ["rev-parse", "HEAD"]);
  const resultGitText = yield* runGitText(repoRoot, ["rev-parse", "main"]);
  expect(resultGitText).not.toBe(tip);
  const residueRoot = path.join(tmp, "test-residue");
  // The fixture env stands in for the process environment, so the real
  // session's CLAUDE_PID never leaks into a test: each case names its own.
  const env = { HOME: tmp, BEEP_WORKTREE_RESIDUE_ROOT: residueRoot };
  yield* use({ repoRoot, lane, tip, packetDir: path.join(tmp, "packet"), residueRoot, env }).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }))
  );
}, provideScopedLayer(testLayer));

const sweep = (
  packetDir: string,
  extra: Partial<{
    readonly plan: boolean;
    readonly json: boolean;
    readonly branch: string;
    readonly lane: O.Option<string>;
  }> = {}
) =>
  runYeetSweep({
    base: "origin/main",
    head: "HEAD",
    packetDir,
    branch: "",
    json: false,
    plan: false,
    retire: true,
    ...extra,
  });

// The real working directory, not the `process.cwd` override `withCwd` installs:
// the archive fence reads `/proc`, so only the OS-level cwd counts for it.
const withRealCwd = <A, E, R>(cwd: string, effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const previous = process.cwd();
      process.chdir(cwd);
      return previous;
    }),
    () => effect,
    (previous) =>
      Effect.sync(() => {
        process.chdir(previous);
      })
  );

// Re-provide the fixture environment with one more key, such as the session
// pid the harness exports for its tool shells.
const withEnv = <A, E, R>(env: Record<string, string>, effect: Effect.Effect<A, E, R>) =>
  Effect.provideService(effect, ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }));

// A holder that descends from this process without being it: `sh` forks the
// sleep, so the lane is held by a child and a grandchild of the test process,
// which is where a session's MCP servers and their workers sit.
const spawnLaneHolder = (lane: string) =>
  ChildProcess.make("sh", ["-c", "sleep 60; true"], {
    cwd: lane,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });

// A real lane holder dressed, through scripted lineage, as the Claude Desktop
// app's Terminal-panel shell: a `zsh` row whose parent is the app (55) and that
// owns a pty. At its prompt the terminal's foreground group is its own pid;
// `foregroundGroup` set to anything else is a command running in it. Its
// context-switch count stays put, which is a shell that never woke.
const desktopPanelTable = (holder: number, foregroundGroup = holder) =>
  processTableWithLineage({
    base: procProcessTable,
    self: process.pid,
    entries: [
      ProcessTableEntry.make({ pid: 55, parent: 1, command: "claude-desktop" }),
      ProcessTableEntry.make({
        pid: holder,
        parent: 55,
        command: "zsh",
        terminal: 34823,
        foregroundGroup,
        contextSwitches: 41,
      }),
    ],
  });

// The same idle panel shell, except it wakes every time it is looked at: each
// status read reports one more context switch, as a shell that ran a builtin
// such as `echo x >> notes` between the fence's scans would.
const wakingPanelTable = (holder: number) => {
  const table = desktopPanelTable(holder);
  const switches = MutableRef.make(0);
  return {
    ...table,
    status: (pid: number) =>
      pid === holder
        ? Effect.sync(() =>
            ProcessStatus.makeOption({
              pid,
              parent: 55,
              command: "zsh",
              contextSwitches: O.some(switches.pipe(MutableRef.incrementAndGet)),
            })
          )
        : table.status(pid),
  };
};

// The live process table, except that once the fence has renamed the lane away it
// writes into the lane's original path first, as a detached job appending its log
// under `.beep/` does (#2130).
const lateWriterTable = (lane: string) => ({
  ...procProcessTable,
  pids: Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const fenced = !(yield* fs.exists(lane).pipe(Effect.orElseSucceed(() => true)));
    if (fenced) {
      yield* fs.makeDirectory(`${lane}/.beep/yeet/jobs`, { recursive: true }).pipe(Effect.ignore);
      yield* fs.writeFileString(`${lane}/.beep/yeet/jobs/late.log`, "late\n").pipe(Effect.ignore);
    }
    return yield* procProcessTable.pids;
  }),
});

const spawnSleepIn = (cwd: string) =>
  ChildProcess.make("sleep", ["60"], { cwd, stdin: "ignore", stdout: "ignore", stderr: "ignore" });

// A holder that stands outside the lane but keeps `lane.txt` open: it opens the
// file, leaves for `/`, says so on stdout, and execs into `sleep`. The retirement
// starts only after that line, so the fence sees only the descriptor.
const spawnDescriptorHolder = Effect.fn("YeetRetireTest.spawnDescriptorHolder")(function* (lane: string) {
  const holder = yield* ChildProcess.make("sh", ["-c", "exec 3<lane.txt; cd /; echo held; exec sleep 60"], {
    cwd: lane,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });
  const ready = yield* holder.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead);
  assertSome(ready, "held");
  return holder;
});

// The facts the retirement gate reads for a merged lane, as the support invoker
// states them: the lane's pull request is MERGED and heads its branch.
const retireMergedLane = (repoRoot: string, lane: string) =>
  retireInvokingWorktree(
    YeetRetirePlan.make({ worktreePath: lane, owningClone: repoRoot, name: "lane", branch: "claude/lane" }),
    SweepGitState.make({
      branch: "claude/lane",
      mainBranch: "main",
      headBranch: "claude/lane",
      worktreeDirty: false,
      mainCheckedOutElsewhere: false,
      branchCheckedOutElsewhere: false,
      branchMergedIntoBase: true,
      lockfileMovedOnMainUpdate: false,
      statusProbeUnreliable: false,
      worktreeProbeUnreliable: false,
      pullRequestState: O.some("MERGED"),
      pullRequestHeadBranch: O.some("claude/lane"),
    })
  );

const RETIRE_FENCE_INVOKER = NodeURL.fileURLToPath(new URL("./support/RetireFenceInvoker.ts", import.meta.url));

const RetireInvokerOutcome = S.Struct({ ok: S.Boolean, message: S.String });
const decodeRetireInvokerOutcome = S.decodeUnknownEffect(S.fromJsonString(RetireInvokerOutcome));
const encodeRetireInvokerOutcome = S.encodeEffect(S.fromJsonString(RetireInvokerOutcome));

// The retirement step in its own process, with this test process as the agent
// session above it: whatever CLAUDE_PID `env` carries lands in the invoker's
// real initial environment, which is the /proc view the fence proves against.
const runRetireInvoker = Effect.fn("YeetRetireTest.runRetireInvoker")(function* (
  lane: string,
  owningClone: string,
  env: Record<string, string>
) {
  const handle = yield* ChildProcess.make(
    "bun",
    ["run", RETIRE_FENCE_INVOKER, lane, owningClone, "lane", "claude/lane"],
    {
      cwd: lane,
      env,
      extendEnv: true,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    }
  );
  const output = yield* handle.all.pipe(Stream.decodeText(), Stream.runCollect, Effect.map(A.join("")));
  const exitCode = yield* handle.exitCode;
  const line = O.getOrElse(A.findLast(Str.split(Str.trim(output), "\n"), Str.startsWith("{")), () => output);
  const outcome = yield* decodeRetireInvokerOutcome(line);
  return { exitCode, ...outcome } as const;
});

describe("yeet sweep --retire", { concurrent: false }, () => {
  it.effect.prop(
    "roundtrips retirement plans through the JSON boundary",
    [Arbitrary.schema(YeetRetirePlan)],
    Effect.fn(function* ([plan]) {
      const codec = S.fromJsonString(YeetRetirePlan);
      const encoded = yield* S.encodeEffect(codec)(plan);
      const decoded = yield* S.decodeEffect(codec)(encoded);
      expect(S.toEquivalence(YeetRetirePlan)(plan, decoded)).toBe(true);
    }),
    { arbitrary: { runs: 20 } }
  );

  it.effect.prop(
    "roundtrips retirement verdicts through the JSON boundary",
    [Arbitrary.schema(YeetRetireVerdict)],
    Effect.fn(function* ([verdict]) {
      const codec = S.fromJsonString(YeetRetireVerdict);
      const encoded = yield* S.encodeEffect(codec)(verdict);
      const decoded = yield* S.decodeEffect(codec)(encoded);
      expect(S.toEquivalence(YeetRetireVerdict)(verdict, decoded)).toBe(true);
    }),
    { arbitrary: { runs: 20 } }
  );

  it("refuses a lane that stands on the main branch instead of its own branch", () => {
    const plan = YeetRetirePlan.make({
      worktreePath: "/clones/x/.claude/worktrees/lane",
      owningClone: "/clones/x",
      name: "lane",
      branch: "main",
    });
    const onMain = SweepGitState.make({
      branch: "main",
      mainBranch: "main",
      headBranch: "main",
      worktreeDirty: false,
      mainCheckedOutElsewhere: false,
      branchCheckedOutElsewhere: false,
      branchMergedIntoBase: true,
      lockfileMovedOnMainUpdate: false,
      statusProbeUnreliable: false,
      worktreeProbeUnreliable: false,
      localTip: O.some("1ed08f66df016a18c6d7d56bd97aa778912cb37b"),
    });
    expect(retireVerdict(plan, onMain)).toEqual(
      YeetRetireVerdict.cases.refused.make({
        reason:
          "the lane stands on main, not on its own branch; run `git switch -` (or `git switch <lane-branch>`) in /clones/x/.claude/worktrees/lane, then retry",
      })
    );
  });

  it("judges a lane by its pull request when one was observed, otherwise by git", () => {
    const plan = YeetRetirePlan.make({
      worktreePath: "/clones/x/.claude/worktrees/lane",
      owningClone: "/clones/x",
      name: "lane",
      branch: "claude/lane",
    });
    const tip = "1ed08f66df016a18c6d7d56bd97aa778912cb37b";
    const base = SweepGitState.make({
      branch: "claude/lane",
      mainBranch: "main",
      headBranch: "claude/lane",
      worktreeDirty: false,
      mainCheckedOutElsewhere: false,
      branchCheckedOutElsewhere: false,
      branchMergedIntoBase: true,
      lockfileMovedOnMainUpdate: false,
      statusProbeUnreliable: false,
      worktreeProbeUnreliable: false,
      localTip: O.some(tip),
    });
    // No pull request, tip on origin/main, clean tree: the lane landed some other way.
    const prLess = retireVerdict(plan, base);
    expect(prLess).toEqual(YeetRetireVerdict.cases["pr-less-on-main"].make({ tip, mainBranch: "main" }));
    expect(renderRetireGate(prLess)).toBe(
      `  gate: no pull request; tip ${tip} is already on origin/main and the lane is clean`
    );
    expect(pipe(plan, retireVerdict(base))).toEqual(prLess);
    // Without a pull request, only git can vouch: an unmerged tip or a dirty tree refuses.
    expect(retireVerdict(plan, SweepGitState.make({ ...base, branchMergedIntoBase: false }))).toEqual(
      YeetRetireVerdict.cases.refused.make({
        reason: `no pull request was observed for claude/lane and its tip ${tip} is not contained in origin/main`,
      })
    );
    expect(retireVerdict(plan, SweepGitState.make({ ...base, worktreeDirty: true }))).toEqual(
      YeetRetireVerdict.cases.refused.make({
        reason: "no pull request was observed for claude/lane and the lane has uncommitted changes",
      })
    );
    // An observed pull request decides on its own, whatever git says about the tip.
    const merged = SweepGitState.make({
      ...base,
      branchMergedIntoBase: false,
      pullRequestState: O.some("MERGED"),
      pullRequestHeadBranch: O.some("claude/lane"),
    });
    expect(retireVerdict(plan, merged)).toEqual(YeetRetireVerdict.cases["pr-merged"].make({}));
    expect(renderRetireGate(retireVerdict(plan, merged))).toBe("  gate: pull request MERGED");
    expect(retireVerdict(plan, SweepGitState.make({ ...merged, pullRequestState: O.some("OPEN") }))).toEqual(
      YeetRetireVerdict.cases.refused.make({ reason: "the pull request for claude/lane is OPEN, not MERGED" })
    );
    const elsewhere = retireVerdict(
      plan,
      SweepGitState.make({ ...merged, pullRequestHeadBranch: O.some("claude/other") })
    );
    expect(elsewhere).toEqual(
      YeetRetireVerdict.cases.refused.make({ reason: "the resolved pull request heads claude/other, not claude/lane" })
    );
    expect(renderRetireGate(elsewhere)).toBe(
      "  blocked: the resolved pull request heads claude/other, not claude/lane"
    );
  });

  it.effect.prop(
    "generated retire-invoker outcomes round-trip through the JSON line the invoker prints",
    { outcome: Arbitrary.schema(RetireInvokerOutcome) },
    ({ outcome }) =>
      Effect.gen(function* () {
        const line = yield* encodeRetireInvokerOutcome(outcome);
        const decodedRetireInvokerOutcome = yield* decodeRetireInvokerOutcome(line);
        expect(decodedRetireInvokerOutcome).toEqual(outcome);
      })
  );

  it.effect("retires the merged nested lane, deletes its branch, and fast-forwards the owning clone", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir, residueRoot }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        // `.beep/` is git-ignored, as in the repository, so the lane stays clean; its
        // material must still survive the retirement (#2167).
        yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
        yield* fs.makeDirectory(path.join(lane, ".beep", "quality"), { recursive: true });
        yield* fs.writeFileString(path.join(lane, ".beep", "quality", "report.json"), '{"ok":true}\n');
        yield* fs.makeDirectory(path.join(lane, ".beep", "ci"), { recursive: true });
        yield* fs.writeFileString(path.join(lane, ".beep", "ci", "run.log"), "disposable\n");
        const output = yield* captureOutput(
          withCwd(lane, sweep(packetDir)).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        const exists3 = yield* fs.exists(lane);
        expect(exists3).toBe(false);
        const resultGitText4 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
        expect(resultGitText4).toBe("");
        const resultGitText5 = yield* runGitText(repoRoot, ["rev-parse", "main"]);
        expect(resultGitText5).toBe(tip);
        const resultGitText6 = yield* runGitText(repoRoot, ["rev-parse", "origin/main"]);
        expect(resultGitText6).toBe(tip);
        expect(output).toContain("[yeet] retired");
        expect(output).toContain("branch claude/lane: deleted");
        // The retirement deleted the branch before the sweep observed the clone.
        expect(output).toContain("delete-local-branch: skipped: local branch claude/lane is already deleted");
        expect(output).not.toContain("local tip <absent>");
        expect(output).toContain("residue: clean (archived under ");
        const readDirectory63 = yield* fs.readDirectory(residueRoot);
        const fromOption7 = yield* Effect.fromOption(A.head(readDirectory63));
        const repositoryRoot = path.join(residueRoot, fromOption7);
        const readDirectory64 = yield* fs.readDirectory(repositoryRoot);
        const fromOption8 = yield* Effect.fromOption(A.head(readDirectory64));
        const laneRoot = path.join(repositoryRoot, fromOption8);
        const manifest = yield* fs
          .readFileString(path.join(laneRoot, "manifest.json"))
          .pipe(Effect.flatMap(decodeResidueManifest));
        expect(A.map(manifest.materialEntries, ({ name, files, bytes }) => [name, files, bytes])).toEqual([
          ["quality", 1, 12],
        ]);
        const readFileString9 = yield* fs.readFileString(
          path.join(laneRoot, "beep-material", "quality", "report.json")
        );
        expect(readFileString9).toBe('{"ok":true}\n');
        const exists10 = yield* fs.exists(path.join(laneRoot, "beep-material", "ci"));
        expect(exists10).toBe(false);

        // Restore is the exact inverse of the retirement's capture.
        const restorePath = path.join(path.dirname(repoRoot), "restored-lane");
        yield* runGit(repoRoot, ["worktree", "add", "--detach", restorePath, manifest.archiveRef]);
        const restoreBeepMaterial11 = yield* restoreBeepMaterial(manifest, restorePath);
        expect(restoreBeepMaterial11).toEqual(manifest.materialEntries);
        const readFileString12 = yield* fs.readFileString(path.join(restorePath, ".beep", "quality", "report.json"));
        expect(readFileString12).toBe('{"ok":true}\n');
        const exists13 = yield* fs.exists(path.join(laneRoot, "beep-material", "quality"));
        expect(exists13).toBe(false);
      })
    )
  );

  it.effect("lists no commit of the lane's own after a real rewrite, and lists one the pull request head lacks", () =>
    withScratchRepo(({ repoRoot }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const commit = Effect.fnUntraced(function* (file: string, subject: string) {
          yield* fs.writeFileString(path.join(repoRoot, file), `${subject}\n`);
          yield* runGit(repoRoot, ["add", file]);
          yield* runGit(repoRoot, ["commit", "-m", subject]);
          return yield* runGitText(repoRoot, ["rev-parse", "HEAD"]);
        });
        yield* runGit(repoRoot, ["switch", "-c", "adopted"]);
        const local = yield* commit("adopted.txt", "feat: the lane's change");
        yield* runGit(repoRoot, ["switch", "main"]);
        yield* commit("main.txt", "feat: main moved");
        // GitHub's rewrite: the same patch replayed onto the moved base under a new sha.
        yield* runGit(repoRoot, ["switch", "-c", "rewritten"]);
        yield* runGit(repoRoot, ["cherry-pick", local]);
        const head = yield* runGitText(repoRoot, ["rev-parse", "HEAD"]);
        expect(head).not.toBe(local);
        // A plain range lists the replayed commit; the patch comparison does not.
        const byAncestry = yield* runGitText(repoRoot, ["log", "--format=%s", `${head}..${local}`]);
        expect(byAncestry).toBe("feat: the lane's change");
        const afterRewrite = yield* runGitText(repoRoot, sweepAdoptionOwnCommitsArgs(head, local));
        expect(afterRewrite).toBe("");
        // A commit the lane never pushed sits on the old tip and is listed.
        yield* runGit(repoRoot, ["switch", "adopted"]);
        const ahead = yield* commit("own.txt", "fix: never pushed");
        const withOwnWork = yield* runGitText(repoRoot, sweepAdoptionOwnCommitsArgs(head, ahead));
        expect(withOwnWork).toContain("fix: never pushed");
        expect(withOwnWork).not.toContain("feat: the lane's change");
      })
    )
  );

  it.effect("refuses to retire a lane whose pull request is not MERGED", () =>
    withScratchRepo(({ lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const error = yield* withCwd(lane, sweep(packetDir)).pipe(
          Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "OPEN")),
          Effect.flip
        );
        expect(error._tag).toBe("YeetCommandError");
        expect(error.message).toContain("not MERGED");
        const exists14 = yield* fs.exists(lane);
        expect(exists14).toBe(true);
      })
    )
  );

  it.effect("refuses retirement from the clone itself", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const error = yield* withCwd(repoRoot, sweep(packetDir)).pipe(
          Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED")),
          Effect.flip
        );
        expect(error._tag).toBe("YeetCommandError");
        expect(error.message).toContain("is the clone itself");
        const exists15 = yield* fs.exists(lane);
        expect(exists15).toBe(true);
      })
    )
  );

  it.effect("prints the retirement plan and MERGED gate without removing the lane", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const before = yield* runGitText(repoRoot, ["rev-parse", "main"]);
        const output = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { plan: true })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        expect(output).toContain("[yeet] retire");
        expect(output).toContain("gate: pull request MERGED");
        const exists16 = yield* fs.exists(lane);
        expect(exists16).toBe(true);
        const resultGitText17 = yield* runGitText(repoRoot, ["rev-parse", "claude/lane"]);
        expect(resultGitText17).toBe(tip);
        const resultGitText18 = yield* runGitText(repoRoot, ["rev-parse", "main"]);
        expect(resultGitText18).toBe(before);
      })
    )
  );

  it.effect("archives untracked residue before retiring the merged lane", () =>
    withScratchRepo(({ lane, tip, packetDir, residueRoot }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.writeFileString(path.join(lane, "recovery.txt"), "recover me\n");
        const output = yield* captureOutput(
          withCwd(lane, sweep(packetDir)).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        const exists19 = yield* fs.exists(lane);
        expect(exists19).toBe(false);
        expect(output).toContain("archived under");
        const repositories = yield* fs.readDirectory(residueRoot);
        expect(repositories).toHaveLength(1);
        const repositoryRoot = path.join(residueRoot, O.getOrThrow(A.head(repositories)));
        const archives = yield* fs.readDirectory(repositoryRoot);
        expect(archives).toHaveLength(1);
        const archiveRoot = path.join(repositoryRoot, O.getOrThrow(A.head(archives)));
        const exists20 = yield* fs.exists(path.join(archiveRoot, "manifest.json"));
        expect(exists20).toBe(true);
        const readFileString21 = yield* fs.readFileString(path.join(archiveRoot, "untracked", "recovery.txt"));
        expect(readFileString21).toBe("recover me\n");
      })
    )
  );

  it.effect("prints the blocker in plan mode when the pull request is not MERGED", () =>
    withScratchRepo(({ lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const output = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { plan: true })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "OPEN"))
          )
        );
        expect(output).toContain("blocked: the pull request for claude/lane is OPEN, not MERGED");
        const exists22 = yield* fs.exists(lane);
        expect(exists22).toBe(true);
      })
    )
  );

  it.effect("retires a lane that never headed a pull request once origin/main contains its tip", () =>
    withScratchRepo(
      ({ repoRoot, lane, tip, packetDir }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          // The branch was never pushed and `gh pr view` finds nothing; the tip
          // reached origin/main some other way, so the lane is a leftover.
          const output = yield* captureOutput(
            withCwd(lane, sweep(packetDir)).pipe(
              Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "none"))
            )
          );
          const exists23 = yield* fs.exists(lane);
          expect(exists23).toBe(false);
          const resultGitText24 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
          expect(resultGitText24).toBe("");
          const resultGitText25 = yield* runGitText(repoRoot, ["rev-parse", "main"]);
          expect(resultGitText25).toBe(tip);
          expect(output).toContain("[yeet] retired");
          expect(output).toContain("branch claude/lane: deleted");
          expect(output).toContain(`gate: no pull request; tip ${tip} is already on origin/main and the lane is clean`);
        }),
      { remoteBranch: false }
    )
  );

  it.effect("refuses a pull-request-less lane whose tip origin/main does not contain", () =>
    withScratchRepo(
      ({ lane, packetDir }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* fs.writeFileString(path.join(lane, "ahead.txt"), "not on main\n");
          yield* runGit(lane, ["add", "ahead.txt"]);
          yield* runGit(lane, ["commit", "-m", "ahead"]);
          const tip = yield* runGitText(lane, ["rev-parse", "HEAD"]);
          const error = yield* withCwd(lane, sweep(packetDir)).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "none")),
            Effect.flip
          );
          expect(error._tag).toBe("YeetCommandError");
          expect(error.message).toContain(
            `no pull request was observed for claude/lane and its tip ${tip} is not contained in origin/main`
          );
          const exists26 = yield* fs.exists(lane);
          expect(exists26).toBe(true);
        }),
      { remoteBranch: false }
    )
  );

  it.effect("refuses a pull-request-less lane with uncommitted changes and says so in plan mode", () =>
    withScratchRepo(
      ({ lane, tip, packetDir }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* fs.writeFileString(path.join(lane, "lane.txt"), "edited after the push\n");
          const planOutput = yield* captureOutput(
            withCwd(lane, sweep(packetDir, { plan: true })).pipe(
              Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "none"))
            )
          );
          expect(planOutput).toContain(
            "blocked: no pull request was observed for claude/lane and the lane has uncommitted changes"
          );
          const error = yield* withCwd(lane, sweep(packetDir)).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "none")),
            Effect.flip
          );
          expect(error.message).toContain("the lane has uncommitted changes");
          const exists27 = yield* fs.exists(lane);
          expect(exists27).toBe(true);
          const resultGitText28 = yield* runGitText(lane, ["status", "--porcelain"]);
          expect(resultGitText28).toContain("lane.txt");
        }),
      { remoteBranch: false }
    )
  );

  it.effect("refuses a pull-request-less retirement once the lane's HEAD moved past the approved tip", () =>
    withScratchRepo(
      ({ repoRoot, lane, tip }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          // The gate approved `tip`; a commit lands in the lane before removal.
          const approved = SweepGitState.make({
            branch: "claude/lane",
            mainBranch: "main",
            headBranch: "claude/lane",
            worktreeDirty: false,
            mainCheckedOutElsewhere: false,
            branchCheckedOutElsewhere: false,
            branchMergedIntoBase: true,
            lockfileMovedOnMainUpdate: false,
            statusProbeUnreliable: false,
            worktreeProbeUnreliable: false,
            localTip: O.some(tip),
          });
          yield* fs.writeFileString(path.join(lane, "late.txt"), "landed after the gate\n");
          yield* runGit(lane, ["add", "late.txt"]);
          yield* runGit(lane, ["commit", "-m", "late"]);
          const error = yield* Effect.flip(
            retireInvokingWorktree(
              YeetRetirePlan.make({ worktreePath: lane, owningClone: repoRoot, name: "lane", branch: "claude/lane" }),
              approved
            )
          );
          expect(error.message).toContain(`is not the authorized ${tip}`);
          const exists29 = yield* fs.exists(lane);
          expect(exists29).toBe(true);
          const resultGitText30 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
          expect(resultGitText30).toContain("claude/lane");
        }),
      { remoteBranch: false }
    )
  );

  it.effect("prints the pull-request-less verdict in the JSON plan and report", () =>
    withScratchRepo(
      ({ lane, tip, packetDir }) =>
        Effect.gen(function* () {
          const planOutput = yield* captureOutput(
            withCwd(lane, sweep(packetDir, { plan: true, json: true })).pipe(
              Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "none"))
            )
          );
          const plan = yield* YeetRetireSweepPlanJson.decode(planOutput);
          expect(plan.verdict).toEqual(YeetRetireVerdict.cases["pr-less-on-main"].make({ tip, mainBranch: "main" }));
          const runOutput = yield* captureOutput(
            withCwd(lane, sweep(packetDir, { json: true })).pipe(
              Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "none"))
            )
          );
          const report = yield* YeetRetireSweepReportJson.decode(runOutput);
          expect(report.verdict._tag).toBe("pr-less-on-main");
          expect(report.receipt.branchDeleted).toBe(true);
          // The lane had no detached jobs; the field is still written, and a
          // report written before it existed decodes to the same empty list.
          assertTrue(Str.includes('"stoppedJobs":[]')(runOutput));
          const legacy = yield* YeetRetireSweepReportJson.decode(Str.replace(',"stoppedJobs":[]', "")(runOutput));
          expect(legacy.stoppedJobs).toEqual([]);
        }),
      { remoteBranch: false }
    )
  );

  it("names the lane jobs a refused retirement had already stopped", () => {
    const error = YeetCommandError.make({ message: "yeet sweep --retire could not retire /lane: refused." });
    const stopped = [
      StoppedLaneJob.make({ jobId: "0f5c9a3e-6d3b-4c1e-9a8f-2b7d1c4e5a60", outcome: "stop-requested" }),
      StoppedLaneJob.make({ jobId: "1e6d0b4f-7e4c-4d2f-8b9a-3c8e2d5f6b71", outcome: "unit-absent" }),
    ];

    expect(withStoppedLaneJobs(error, stopped).message).toBe(
      "yeet sweep --retire could not retire /lane: refused. Lane jobs stopped before the refusal: 0f5c9a3e-6d3b-4c1e-9a8f-2b7d1c4e5a60 (stop-requested), 1e6d0b4f-7e4c-4d2f-8b9a-3c8e2d5f6b71 (unit-absent)."
    );
    expect(withStoppedLaneJobs(error, [])).toBe(error);
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("reports a git failure while planning a retirement outside any repository", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const bare = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-retire-nongit-" });
        const context = RepoRunContext.make({
          base: "origin/main",
          branch: "claude/lane",
          cwd: bare,
          head: "HEAD",
          originalArgv: [],
          packetDir: bare,
          repoRoot: bare,
          turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
        });
        const error = yield* Effect.flip(planRetire(context, O.none()));
        expect(error._tag).toBe("YeetCommandError");
        expect(error.message).toContain("git rev-parse --path-format=absolute --git-common-dir exited with");
      })
    );

    it.effect("reports a git that never ran as could-not-run, naming the checkout", () =>
      Effect.gen(function* () {
        const context = RepoRunContext.make({
          base: "origin/main",
          branch: "claude/lane",
          cwd: "/lane",
          head: "HEAD",
          originalArgv: [],
          packetDir: "/lane",
          repoRoot: "/lane",
          turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
        });
        // `Git` is rebuilt over a spawner that cannot start git: the kit's spawn failure (W2b).
        const error = yield* Effect.flip(planRetire(context, O.none())).pipe(
          Effect.provideServiceEffect(Git, Git.make),
          provideSpawner(
            ScriptedSpawner.make(() => PlatformError.badArgument({ module: "ChildProcess", method: "spawn" }))
          )
        );
        expect(error.message).toBe("git rev-parse --path-format=absolute --git-common-dir could not run in /lane.");
      })
    );
  });

  it("appends the working form only when a holder blocked the retirement", () => {
    const plan = YeetRetirePlan.make({
      worktreePath: "/clones/x/.claude/worktrees/lane",
      owningClone: "/clones/x",
      name: "lane",
      branch: "claude/lane",
    });
    const blocked = retirementFailureMessage(plan, "pid 7 (zsh) via cwd still hold it, and any write would be lost.");
    expect(blocked).toContain("Those holders are outside this command's own session");
    expect(blocked).toContain(
      'cd "/clones/x" && bun run "/clones/x/.claude/worktrees/lane/packages/tooling/tool/cli/src/bin.ts" -- yeet sweep --retire --lane "/clones/x/.claude/worktrees/lane"'
    );
    expect(retirementFailureMessage(plan, "pid 7 via cwd still hold it, and any write would be lost.")).toContain(
      "redirect output to a file instead of piping it, and rerun from the lane: bun run beep yeet sweep --retire."
    );
    expect(retirementFailureMessage(plan, "Could not write the residue manifest.")).not.toContain("--lane");
    expect(pipe(plan, retirementFailureMessage("disk full"))).toBe(retirementFailureMessage(plan, "disk full"));
  });

  it.effect("refuses --lane that belongs to another clone of the repository", () =>
    withScratchRepo(({ repoRoot, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const origin = yield* runGitText(repoRoot, ["remote", "get-url", "origin"]);
        const other = path.join(path.dirname(repoRoot), "other");
        yield* runGit(path.dirname(repoRoot), ["clone", "--quiet", origin, other]);
        const otherLane = path.join(other, CLAUDE_WORKTREES_RELATIVE_ROOT, "lane");
        yield* fs.makeDirectory(path.dirname(otherLane), { recursive: true });
        yield* runGit(other, ["worktree", "add", "-b", "claude/elsewhere", otherLane]);
        const error = yield* Effect.flip(
          withCwd(repoRoot, sweep(packetDir, { lane: O.some(otherLane) })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        expect(error.message).toContain(`belongs to ${other}, not to the clone this command runs in`);
      })
    )
  );

  it("renders a retirement that archived nothing and kept its branch", () => {
    const plan = YeetRetirePlan.make({
      worktreePath: "/clones/x/.claude/worktrees/lane",
      owningClone: "/clones/x",
      name: "lane",
      branch: "claude/lane",
    });
    const receipt = WorktreeRemovalReceipt.make({
      targetPath: plan.worktreePath,
      branch: O.some(plan.branch),
      reason: "clean",
      manifest: O.none(),
      branchDeleted: false,
    });
    const text = renderRetirement(plan, receipt);
    expect(text).toContain("[yeet] retired /clones/x/.claude/worktrees/lane into /clones/x");
    expect(text).toContain("residue: clean");
    expect(text).not.toContain("archived under");
    expect(text).toContain("branch claude/lane: kept");
    expect(text).not.toContain("inotify");
    expect(pipe(plan, renderRetirement(receipt))).toBe(text);
  });

  it("warns about each inotify watcher the lane was removed under", () => {
    const plan = YeetRetirePlan.make({
      worktreePath: "/clones/x/.claude/worktrees/lane",
      owningClone: "/clones/x",
      name: "lane",
      branch: "claude/lane",
    });
    const receipt = WorktreeRemovalReceipt.make({
      targetPath: plan.worktreePath,
      branch: O.some(plan.branch),
      reason: "clean",
      manifest: O.none(),
      branchDeleted: true,
      inotifyWatchers: [
        WorktreeInotifyWatcher.make({ pid: 2966722, command: O.some("fsnotifier") }),
        WorktreeInotifyWatcher.make({ pid: 4242, command: O.none() }),
      ],
    });
    const text = renderRetirement(plan, receipt);
    expect(text).toContain(
      "warning: pid 2966722 (fsnotifier) held only an inotify watch on the lane, which cannot write into it, so the lane was removed under it; an editor watching the clone (WebStorm's fsnotifier, for one) stops doing this once `.claude/worktrees` is excluded from its project"
    );
    expect(text).toContain("warning: pid 4242 held only an inotify watch on the lane");
  });

  it.effect("retires a lane named with --lane from the owning clone", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const output = yield* captureOutput(
          withCwd(repoRoot, sweep(packetDir, { lane: O.some(lane) })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        const exists31 = yield* fs.exists(lane);
        expect(exists31).toBe(false);
        const resultGitText32 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
        expect(resultGitText32).toBe("");
        const resultGitText33 = yield* runGitText(repoRoot, ["rev-parse", "main"]);
        expect(resultGitText33).toBe(tip);
        expect(output).toContain(`[yeet] retired ${lane}`);
      })
    )
  );

  it.effect("retires a sibling lane named with --lane from another lane of the same clone", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        // A fresh lane at a current checkout is where a later session runs
        // once the desktop lane that owned the merged branch has closed.
        const sibling = path.join(repoRoot, CLAUDE_WORKTREES_RELATIVE_ROOT, "sibling");
        yield* runGit(repoRoot, ["worktree", "add", "-b", "claude/sibling", sibling]);
        const output = yield* captureOutput(
          withCwd(sibling, sweep(packetDir, { lane: O.some(lane) })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        const exists34 = yield* fs.exists(lane);
        expect(exists34).toBe(false);
        const exists35 = yield* fs.exists(sibling);
        expect(exists35).toBe(true);
        const resultGitText36 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
        expect(resultGitText36).toBe("");
        expect(output).toContain(`[yeet] retired ${lane}`);
      })
    )
  );

  it.effect("refuses --lane when it names the clone itself", () =>
    withScratchRepo(({ repoRoot, tip, packetDir }) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(
          withCwd(repoRoot, sweep(packetDir, { lane: O.some(repoRoot) })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        expect(error.message).toContain("is the clone itself");
      })
    )
  );

  it.effect("refuses --lane on a detached lane, which has no branch to retire", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir }) =>
      Effect.gen(function* () {
        yield* runGit(lane, ["checkout", "--detach"]);
        const error = yield* Effect.flip(
          withCwd(repoRoot, sweep(packetDir, { lane: O.some(lane) })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        expect(error.message).toContain("detached HEAD has nothing to retire");
      })
    )
  );

  it.effect("retires the lane the process is actually standing in", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // The real cwd is inside the lane, exactly where an agent's shell and
        // session sit; the CLI moves itself out and the fence exempts the rest.
        yield* withRealCwd(
          lane,
          Effect.gen(function* () {
            yield* captureOutput(
              withCwd(lane, sweep(packetDir)).pipe(
                Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
              )
            );
            expect(process.cwd()).toBe(repoRoot);
          })
        );
        const exists37 = yield* fs.exists(lane);
        expect(exists37).toBe(false);
        const resultGitText38 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
        expect(resultGitText38).toBe("");
      })
    )
  );

  it.effect("refuses while another process holds the lane and prints the working form", () =>
    withScratchRepo(({ repoRoot, lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const holder = yield* ChildProcess.make("sleep", ["60"], {
          cwd: lane,
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
        });
        const error = yield* Effect.flip(
          withCwd(lane, sweep(packetDir)).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        ).pipe(Effect.ensuring(Effect.ignore(holder.kill())));
        expect(error.message).toContain("still hold it");
        expect(error.message).toContain("(sleep) via cwd");
        expect(error.message).toContain(
          `cd "${repoRoot}" && bun run "${lane}/packages/tooling/tool/cli/src/bin.ts" -- yeet sweep --retire --lane "${lane}"`
        );
        const exists39 = yield* fs.exists(lane);
        expect(exists39).toBe(true);
      })
    )
  );

  it.effect("retires the lane under an idle Claude Desktop Terminal panel shell and says to cd out of it", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // The app starts this shell in the session folder whether or not the
        // operator ever opened the panel; at its prompt it writes nothing.
        const holder = yield* spawnSleepIn(lane);
        const receipt = yield* withCwd(lane, retireMergedLane(repoRoot, lane)).pipe(
          Effect.provideService(ProcessTable, desktopPanelTable(holder.pid)),
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(receipt.idleTerminalShells).toEqual([holder.pid]);
        expect(
          renderRetirement(
            YeetRetirePlan.make({ worktreePath: lane, owningClone: repoRoot, name: "lane", branch: "claude/lane" }),
            receipt
          )
        ).toContain(
          `note: the idle Claude Desktop Terminal panel shell (pid ${holder.pid}) stood in the lane and was left running; the lane was removed under it, so run \`cd ~\` in that Terminal tab before using it`
        );
        const exists40 = yield* fs.exists(lane);
        expect(exists40).toBe(false);
        const resultGitText41 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
        expect(resultGitText41).toBe("");
      })
    )
  );

  it.effect("reports stranded material in the retire error when rollback cannot restore an entry", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
        yield* fs.makeDirectory(path.join(lane, ".beep"), { recursive: true });
        for (const name of ["a.txt", "b.txt"]) {
          yield* fs.writeFileString(path.join(lane, ".beep", name), name);
        }
        const faultyFs = FileSystem.FileSystem.of({
          ...fs,
          rename: Effect.fn("YeetRetireTest.injectRollbackFailure")(function* (source, target) {
            if (Str.endsWith("/beep-material/b.txt")(source)) {
              return yield* PlatformError.systemError({
                _tag: "PermissionDenied",
                module: "FileSystem",
                method: "rename",
                pathOrDescriptor: source,
              });
            }
            yield* fs.rename(source, target);
            if (Str.endsWith("/beep-material/b.txt")(target)) yield* fs.writeFileString(target, "newest data");
          }),
        });
        const error = yield* Effect.flip(withCwd(lane, retireMergedLane(repoRoot, lane))).pipe(
          Effect.provideServiceEffect(
            WorktreeRemovalService,
            WorktreeRemovalServiceLive.pipe(
              Layer.fresh,
              Layer.provide(
                Layer.provideMerge(
                  Git.layer,
                  Layer.provideMerge(
                    Git.layer,
                    Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, Layer.succeed(FileSystem.FileSystem, faultyFs))
                  )
                )
              ),
              Layer.build,
              Effect.map(Context.get(WorktreeRemovalService))
            )
          )
        );
        expect(error.message).toContain("b.txt");
        expect(error.message).toContain("beep-material");
        expect(error.message).toContain("does not match its source");
        expect(error.message).not.toMatch(/\n\s+at /);
        const readFileString42 = yield* fs.readFileString(path.join(lane, ".beep", "a.txt"));
        expect(readFileString42).toBe("a.txt");
      })
    )
  );

  it.effect("restores a refused lane whose path a late writer recreated, so a rerun retires it", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const holder = yield* spawnSleepIn(lane);
        const error = yield* Effect.flip(withCwd(lane, retireMergedLane(repoRoot, lane))).pipe(
          Effect.provideService(ProcessTable, lateWriterTable(lane))
        );
        yield* holder.kill();
        yield* Effect.ignore(holder.exitCode);

        expect(error.message).toContain("still hold it");
        expect(error.message).not.toMatch(/\n\s+at /);
        expect(Str.split("still hold it")(error.message)).toHaveLength(2);
        expect(error.message).toContain(`preserved at ${lane}.late-writes-`);
        const siblings = yield* fs.readDirectory(path.dirname(lane));
        expect(A.filter(siblings, Str.startsWith(`${path.basename(lane)}.retiring-`))).toEqual([]);
        const lateWrites = yield* Effect.fromOption(
          A.head(A.filter(siblings, Str.startsWith(`${path.basename(lane)}.late-writes-`)))
        );
        const readFileString43 = yield* fs.readFileString(
          path.join(path.dirname(lane), lateWrites, ".beep/yeet/jobs/late.log")
        );
        expect(readFileString43).toBe("late\n");
        const resultGitText44 = yield* runGitText(lane, ["rev-parse", "--abbrev-ref", "HEAD"]);
        expect(resultGitText44).toBe("claude/lane");

        // The checkout and its branch are whole again, so a rerun finishes the retirement.
        yield* withCwd(lane, retireMergedLane(repoRoot, lane));
        const exists45 = yield* fs.exists(lane);
        expect(exists45).toBe(false);
        const resultGitText46 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
        expect(resultGitText46).toBe("");
      })
    )
  );

  it.effect("preserves the fenced copy when the idle panel shell woke between the fence's scans", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const holder = yield* spawnSleepIn(lane);
        const error = yield* Effect.flip(withCwd(lane, retireMergedLane(repoRoot, lane))).pipe(
          Effect.provideService(ProcessTable, wakingPanelTable(holder.pid)),
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        // Idle at both scans, yet it ran something in between: the archive may be
        // missing that write, so the fenced copy is kept rather than deleted.
        expect(error.message).toContain("became active, during capture; the fenced copy is preserved at");
        const readDirectory47 = yield* fs.readDirectory(path.dirname(lane));
        const fenced = A.filter(readDirectory47, Str.startsWith(`${path.basename(lane)}.retiring-`));
        expect(A.length(fenced)).toBe(1);
      })
    )
  );

  it.effect("preserves the fenced copy when an initially idle panel shell departs before the final scan", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const holder = yield* spawnSleepIn(lane);
        const table = desktopPanelTable(holder.pid);
        const reads = MutableRef.make(0);
        const departingTable = {
          ...table,
          status: (pid: number) =>
            pid === holder.pid
              ? Effect.gen(function* () {
                  const read = MutableRef.incrementAndGet(reads);
                  if (read === 2) yield* holder.kill();
                  return read > 2 ? O.none() : yield* table.status(pid);
                })
              : table.status(pid),
        };
        const error = yield* Effect.flip(withCwd(lane, retireMergedLane(repoRoot, lane))).pipe(
          Effect.provideService(ProcessTable, departingTable),
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(error.message).toContain("became active, during capture; the fenced copy is preserved at");
        const readDirectory48 = yield* fs.readDirectory(path.dirname(lane));
        const fenced = A.filter(readDirectory48, Str.startsWith(`${path.basename(lane)}.retiring-`));
        expect(A.length(fenced)).toBe(1);
      })
    )
  );

  it.effect("refuses an idle panel shell in a lane that --lane names from outside it", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // Not started inside the lane: the shell may belong to the session that
        // still has the lane open, so the lane is not removed under it.
        const holder = yield* spawnSleepIn(lane);
        const error = yield* Effect.flip(retireMergedLane(repoRoot, lane)).pipe(
          Effect.provideService(ProcessTable, desktopPanelTable(holder.pid)),
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(error.message).toContain(
          `pid ${holder.pid} (sleep) via cwd (the Claude Desktop Terminal panel shell) still hold it`
        );
        expect(error.message).toContain("run `cd ~` in that Terminal tab");
        const exists49 = yield* fs.exists(lane);
        expect(exists49).toBe(true);
      })
    )
  );

  it.effect("refuses a Claude Desktop Terminal panel shell running a command and says to cd ~ in its tab", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const holder = yield* spawnSleepIn(lane);
        const error = yield* Effect.flip(withCwd(lane, retireMergedLane(repoRoot, lane))).pipe(
          Effect.provideService(ProcessTable, desktopPanelTable(holder.pid, holder.pid + 1)),
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(error.message).toContain(
          `pid ${holder.pid} (sleep) via cwd (the Claude Desktop Terminal panel shell, running a command) still hold it`
        );
        expect(error.message).toContain("closing the tab does not free the checkout");
        expect(error.message).toContain("run `cd ~` in that Terminal tab, then rerun");
        const exists50 = yield* fs.exists(lane);
        expect(exists50).toBe(true);
      })
    )
  );

  it.effect("refuses an idle Claude Desktop Terminal panel shell that holds a descriptor in the lane", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // Only standing in the lane by cwd is harmless; an open file is a writer.
        const holder = yield* spawnDescriptorHolder(lane);
        const error = yield* Effect.flip(withCwd(lane, retireMergedLane(repoRoot, lane))).pipe(
          Effect.provideService(ProcessTable, desktopPanelTable(holder.pid)),
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(error.message).toContain(
          `pid ${holder.pid} (sleep) via descriptor (the Claude Desktop Terminal panel shell) still hold it`
        );
        const exists51 = yield* fs.exists(lane);
        expect(exists51).toBe(true);
      })
    )
  );

  it.effect("keeps an idle Claude Desktop Terminal panel shell blocking a removal that exempts no invoker", () =>
    withScratchRepo(({ repoRoot, lane }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const removal = yield* WorktreeRemovalService;
        const holder = yield* spawnSleepIn(lane);
        const error = yield* Effect.flip(
          removal.remove(
            WorktreeRemovalRequest.make({
              name: "lane",
              targetPath: lane,
              mainCheckout: repoRoot,
              branch: O.some("claude/lane"),
              archive: true,
              deleteBranch: true,
              expectedHead: O.none(),
            })
          )
        ).pipe(
          Effect.provideService(ProcessTable, desktopPanelTable(holder.pid)),
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(error.message).toContain(
          `pid ${holder.pid} (sleep) via cwd (the Claude Desktop Terminal panel shell) still hold it`
        );
        expect(error.message).toContain("run `cd ~` in that Terminal tab");
        const exists52 = yield* fs.exists(lane);
        expect(exists52).toBe(true);
      })
    )
  );

  it.effect("exempts holders under the session that exported CLAUDE_PID to the invoker", () =>
    withScratchRepo(({ repoRoot, lane, env }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // This test process is the session: it exports its own pid as CLAUDE_PID
        // to the invoker it spawns, and the lane holder is its other child, a
        // sibling of the invoker's chain, exactly where an MCP server sits.
        const holder = yield* spawnLaneHolder(lane);
        const outcome = yield* runRetireInvoker(lane, repoRoot, { ...env, CLAUDE_PID: String(process.pid) }).pipe(
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(outcome).toMatchObject({ ok: true, exitCode: 0 });
        const exists53 = yield* fs.exists(lane);
        expect(exists53).toBe(false);
        const resultGitText54 = yield* runGitText(repoRoot, ["branch", "--list", "claude/lane"]);
        expect(resultGitText54).toBe("");
      })
    )
  );

  it.effect("refuses the same holder when the invoker was started with CLAUDE_PID naming init", () =>
    withScratchRepo(({ repoRoot, lane, env }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // Same topology, but the marker in the invoker's real environment claims
        // pid 1: an ancestor of everything that never exported it, so nothing on
        // the invoker's path vouches for it and the sibling holder still blocks.
        const holder = yield* spawnLaneHolder(lane);
        const outcome = yield* runRetireInvoker(lane, repoRoot, { ...env, CLAUDE_PID: "1" }).pipe(
          Effect.ensuring(Effect.ignore(holder.kill()))
        );
        expect(outcome.ok).toBe(false);
        expect(outcome.message).toContain("still hold it");
        expect(outcome.message).toContain("(sh) via cwd");
        const exists55 = yield* fs.exists(lane);
        expect(exists55).toBe(true);
      })
    )
  );

  it.effect("refuses the holder when CLAUDE_PID names init, a universal ancestor", () =>
    withScratchRepo(({ lane, tip, packetDir, env }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const holder = yield* spawnLaneHolder(lane);
        // pid 1 sits on every invoker's chain, but no process on this path was
        // started by init carrying CLAUDE_PID=1, so the claim proves nothing.
        const error = yield* Effect.flip(
          withEnv({ ...env, CLAUDE_PID: "1" }, withCwd(lane, sweep(packetDir))).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        ).pipe(Effect.ensuring(Effect.ignore(holder.kill())));
        expect(error.message).toContain("still hold it");
        expect(error.message).toContain("(sh) via cwd");
        const exists56 = yield* fs.exists(lane);
        expect(exists56).toBe(true);
      })
    )
  );

  it.effect("refuses the holder when CLAUDE_PID names an ancestor that never exported it", () =>
    withScratchRepo(({ lane, tip, packetDir, env }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const holder = yield* spawnLaneHolder(lane);
        // This process's parent is a real ancestor, yet this process was not
        // started with CLAUDE_PID naming it, so the desktop-host case refuses.
        const error = yield* Effect.flip(
          withEnv({ ...env, CLAUDE_PID: String(process.ppid) }, withCwd(lane, sweep(packetDir))).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        ).pipe(Effect.ensuring(Effect.ignore(holder.kill())));
        expect(error.message).toContain("still hold it");
        const exists57 = yield* fs.exists(lane);
        expect(exists57).toBe(true);
      })
    )
  );

  it.effect("refuses the holder when CLAUDE_PID names a pid off the invoker's path", () =>
    withScratchRepo(({ lane, tip, packetDir, env }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const holder = yield* spawnLaneHolder(lane);
        // The holder's own pid sits in its ancestry but nowhere on the invoker's
        // path, so no process below it can carry the marker and the proof fails.
        const error = yield* Effect.flip(
          withEnv({ ...env, CLAUDE_PID: String(holder.pid) }, withCwd(lane, sweep(packetDir))).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        ).pipe(Effect.ensuring(Effect.ignore(holder.kill())));
        expect(error.message).toContain("still hold it");
        expect(error.message).toContain("(sh) via cwd");
        const exists58 = yield* fs.exists(lane);
        expect(exists58).toBe(true);
      })
    )
  );

  it.effect("treats a malformed session pid as no session at all", () =>
    withScratchRepo(({ lane, tip, packetDir, env }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const output = yield* captureOutput(
          withEnv({ ...env, CLAUDE_PID: "not-a-pid" }, withCwd(lane, sweep(packetDir))).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        expect(output).toContain("[yeet] retired");
        const exists59 = yield* fs.exists(lane);
        expect(exists59).toBe(false);
      })
    )
  );

  it.effect("refuses --branch alongside --retire", () =>
    withScratchRepo(({ lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const error = yield* Effect.flip(
          withCwd(lane, sweep(packetDir, { branch: "claude/other" })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        expect(error.message).toContain("--branch cannot override it");
        const exists60 = yield* fs.exists(lane);
        expect(exists60).toBe(true);
      })
    )
  );

  it.effect("names the touched goal packets the merged branch left active", () =>
    withScratchRepo(({ repoRoot, lane, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        // One packet the branch flipped (closed), one it left active, and one
        // left active with a statusNote saying why: only the unexplained open
        // one is an advisory, and a non-packet path under goals/ is ignored.
        for (const [slug, manifest] of [
          ["open-packet", { lifecycle: "active", blockedBy: [] }],
          ["blocked-packet", { lifecycle: "active", blockedBy: ["operator"] }],
          ["closed-packet", { lifecycle: "completed-retained" }],
          ["noted-packet", { lifecycle: "active", statusNote: "P8 is an operator gate." }],
        ] as const) {
          yield* fs.makeDirectory(path.join(lane, "goals", slug, "ops"), { recursive: true });
          yield* fs.writeFileString(
            path.join(lane, "goals", slug, "ops", "manifest.json"),
            `${yield* encodePacketLifecycle(manifest)}\n`
          );
        }
        yield* fs.writeFileString(path.join(lane, "goals", "INDEX.md"), "# index\n");
        yield* fs.makeDirectory(path.join(lane, "goals", "malformed-packet", "ops"), { recursive: true });
        yield* fs.writeFileString(
          path.join(lane, "goals", "malformed-packet", "ops", "manifest.json"),
          "invalid JSON\n"
        );
        yield* runGit(lane, ["add", "goals"]);
        yield* runGit(lane, ["commit", "-m", "packets"]);
        yield* runGit(lane, ["push", "origin", "claude/lane"]);
        yield* runGit(lane, ["push", "origin", "claude/lane:main"]);
        yield* runGit(repoRoot, ["fetch", "origin"]);
        const tip = yield* runGitText(lane, ["rev-parse", "HEAD"]);
        // A failed GitHub files read falls back to the branch's own diff.
        // A malformed manifest contributes no active-packet advisory.
        const planOutput = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { plan: true, json: true })).pipe(
            Effect.provideServiceEffect(
              ChildProcessSpawner.ChildProcessSpawner,
              ghSpawner(tip, "MERGED", [], ChildProcessSpawner.ExitCode(1))
            )
          )
        );
        const plan = yield* YeetRetireSweepPlanJson.decode(planOutput);
        expect(plan.activePackets).toEqual(["open-packet"]);
        // Once the clone's main already contains the merge, the diff is
        // empty and the pull request's own file list carries the packets. An
        // uncommitted edit closing the packet in the working tree does not
        // hide it: the lifecycle is read from the committed HEAD.
        yield* runGit(repoRoot, ["merge", "--ff-only", "origin/main"]);
        yield* fs.writeFileString(
          path.join(lane, "goals", "open-packet", "ops", "manifest.json"),
          `${yield* encodePacketLifecycle({ lifecycle: "completed-retained" })}\n`
        );
        const prFiles = ["goals/open-packet/ops/manifest.json", "goals/closed-packet/ops/manifest.json", "lane.txt"];
        const captureOutput61 = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { plan: true, json: true })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED", prFiles))
          )
        );
        const laterPlan = yield* YeetRetireSweepPlanJson.decode(captureOutput61);
        expect(laterPlan.activePackets).toEqual(["open-packet"]);
        const output = yield* captureOutput(
          withCwd(lane, sweep(packetDir)).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED", prFiles))
          )
        );
        expect(output).toContain("[yeet] packet still active after merge: goals/open-packet");
        expect(output).not.toContain("closed-packet");
        expect(output).not.toContain("noted-packet");
        const exists62 = yield* fs.exists(lane);
        expect(exists62).toBe(false);
      })
    )
  );

  it.effect("checks the touched packets' committed closeouts after the sweep and keeps the clone inbox in step", () =>
    withScratchRepo(({ repoRoot, lane, packetDir }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
        // One packet commits a closeout on main; another commits none, so it is never checked.
        const completionGate = {
          operator: "yeet",
          requiresPullRequest: true,
          requiresMergeable: true,
          statement: "Ship.",
          grandfathered: false,
        } as const;
        const manifests = [
          [
            "demo",
            GoalManifest.make({
              initiative: { id: "demo", status: "completed-retained" },
              completionGate,
              closeout: { status: "completed-retained", finalPullRequest: 7 },
            }),
          ],
          ["plain", GoalManifest.make({ initiative: { id: "plain", status: "active" }, completionGate })],
        ] as const;
        for (const [slug, manifest] of manifests) {
          const text = yield* encodeGoalManifestJson(manifest);
          yield* fs.makeDirectory(path.join(lane, "goals", slug, "ops"), { recursive: true });
          yield* fs.writeFileString(path.join(lane, "goals", slug, "ops", "manifest.json"), `${text}\n`);
        }
        yield* runGit(lane, ["add", "goals"]);
        yield* runGit(lane, ["commit", "-m", "packets"]);
        yield* runGit(lane, ["push", "origin", "claude/lane"]);
        yield* runGit(lane, ["push", "origin", "claude/lane:main"]);
        yield* runGit(repoRoot, ["fetch", "origin"]);
        const tip = yield* runGitText(lane, ["rev-parse", "HEAD"]);
        const prFiles = ["goals/demo/ops/manifest.json", "goals/plain/ops/manifest.json"];
        // Rows an earlier sweep raised for finals main no longer binds: demo was rebound to #7, plain reopened.
        for (const shard of ["goal-closeout:demo#6", "goal-closeout:plain#8"]) {
          yield* recordYeetLocalShardOutcome(
            repoRoot,
            YeetLocalShardOutcome.make({ command: "refresh", exitCode: 1, headSha: "older-main", shard })
          );
        }
        // The fixed checker answers for both slugs and records the claim scope; only the committed closeout reaches it.
        const scopes: Array<string> = [];
        const checkers = (outcome: GoalCloseoutCheckOutcome, reasons: ReadonlyArray<string> = []) => {
          const checks = [
            GoalCloseoutCheck.make({ packet: "demo", finalPullRequest: 7, outcome, reasons: [...reasons] }),
            GoalCloseoutCheck.make({ packet: "plain", finalPullRequest: 8, outcome: "unverified" }),
          ];
          return Effect.provideService(GoalCloseoutChecker, {
            check: (_root, slug, _manifest, scope) =>
              Effect.sync(() => scopes.push(scope ?? "checkout")).pipe(
                Effect.as(A.findFirst(checks, (check) => check.packet === slug))
              ),
          });
        };
        const rowsFor = (shard: string) =>
          Effect.map(loadYeetInboxView(repoRoot), (view) =>
            A.filter(
              view.entries,
              (entry) => entry.row.kind === "local-shard-failed" && entry.row.capsule.shard === shard
            )
          );
        const closeoutRows = rowsFor("goal-closeout:demo#7");
        const ackedFor = (shard: string) =>
          Effect.map(
            rowsFor(shard),
            A.map((entry) => entry.ack.acked)
          );
        const acked = ackedFor("goal-closeout:demo#7");

        // --plan classifies nothing and writes no row.
        const planOutput = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { plan: true })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED", prFiles)),
            checkers("unverified", ["unattributed red: Lint"])
          )
        );
        expect(planOutput).not.toContain("[yeet] P0 closeout");
        const beforeRun = yield* closeoutRows;
        expect(beforeRun).toEqual([]);

        // A blocking check raises one P0 row in the clone's inbox and says so; the sweep still succeeds.
        const runOutput = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { json: true })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED", prFiles)),
            checkers("unverified", ["unattributed red: Lint"])
          )
        );
        const report = yield* YeetRetireSweepReportJson.decode(runOutput);
        expect(A.map(report.closeoutChecks, (value) => [value.packet, value.outcome])).toEqual([
          ["demo", "unverified"],
        ]);
        const exists = yield* fs.exists(lane);
        expect(exists).toBe(false);
        const mainSha = yield* runGitText(repoRoot, ["rev-parse", "origin/main"]);
        const raised = yield* closeoutRows;
        expect(A.map(raised, (entry) => [entry.row.severity, entry.ack.acked])).toEqual([["P0", false]]);
        expect(
          A.map(raised, (entry) => (entry.row.kind === "local-shard-failed" ? { ...entry.row.capsule } : null))
        ).toEqual([
          {
            command: "bun run beep goals completion refresh --slug demo",
            exitCode: 1,
            headSha: mainSha,
            shard: "goal-closeout:demo#7",
          },
        ]);
        expect(renderCloseoutChecks(report.closeoutChecks)).toBe(
          "[yeet] P0 closeout-unverified goals/demo #7: unattributed red: Lint; fix with a redAttribution or operatorRuling decision file on main"
        );
        // The sweep speaks for main, so it counts only the claims on origin/main.
        expect(scopes).toEqual(["origin-main"]);
        // The rows of finals main no longer binds are acknowledged: demo's #6 and plain's #8.
        const superseded = yield* Effect.all([ackedFor("goal-closeout:demo#6"), ackedFor("goal-closeout:plain#8")], {
          concurrency: 1,
        });
        expect(superseded).toEqual([[true], [true]]);

        // A transient check prints an advisory and leaves the row open.
        const transient = yield* checkTouchedCloseouts(repoRoot, ["demo", "plain"], "origin/main").pipe(
          checkers("transient", ["final #7 unreadable: the pull request read failed"])
        );
        expect(renderCloseoutChecks(transient)).toBe(
          "[yeet] advisory completion-gate-unknown goals/demo #7: final #7 unreadable: the pull request read failed; rerun bun run beep goals completion refresh --slug demo once GitHub facts are readable"
        );
        const afterTransient = yield* acked;
        expect(afterTransient).toEqual([false]);

        // A verified check acknowledges the earlier row.
        const verified = yield* checkTouchedCloseouts(repoRoot, ["demo"], "origin/main").pipe(checkers("verified"));
        expect(renderCloseoutChecks(verified)).toBe("[yeet] closeout verified goals/demo #7");
        const afterVerified = yield* acked;
        expect(afterVerified).toEqual([true]);

        // An unreadable main ref checks nothing.
        const unreadable = yield* checkTouchedCloseouts(repoRoot, ["demo"], "origin/absent").pipe(
          checkers("unverified")
        );
        expect(unreadable).toEqual([]);

        // A touched slug with no manifest on main is neither checked nor reconciled.
        const absent = yield* checkTouchedCloseouts(repoRoot, ["absent"], "origin/main").pipe(checkers("unverified"));
        expect(absent).toEqual([]);

        // An inbox the sweep cannot write is reported, and the check still returns.
        yield* fs.remove(path.join(repoRoot, ".beep", "inbox"), { recursive: true });
        yield* fs.writeFileString(path.join(repoRoot, ".beep", "inbox"), "not a directory\n");
        const unwritable = yield* checkTouchedCloseouts(repoRoot, ["demo"], "origin/main").pipe(
          checkers("unverified", ["unattributed red: Lint"])
        );
        expect(A.map(unwritable, (check) => check.outcome)).toEqual(["unverified"]);
        const errors = yield* TestConsole.errorLines;
        assertTrue(
          A.some(errors, (line) =>
            Str.startsWith("[yeet] closeout check goals/demo: could not update the closeout inbox row:")(String(line))
          )
        );
      })
    )
  );

  it("renders every closeout outcome on one line", () => {
    const make = (
      outcome: GoalCloseoutCheckOutcome,
      extra: Partial<Pick<GoalCloseoutCheck, "attributedReds" | "reasons" | "rulingFile">> = {}
    ) => GoalCloseoutCheck.make({ packet: "demo", finalPullRequest: 7, outcome, ...extra });
    expect(renderCloseoutChecks([])).toBe("");
    expect(
      Str.split(
        renderCloseoutChecks([
          make("final-open", { reasons: ["final #7 open"] }),
          make("beyond-window", { reasons: ["final #7 merged more than 28 days ago"] }),
          make("operator-ruling", {
            reasons: ["unattributed red: Lint"],
            rulingFile: O.some("goals/demo/decisions/ruling.md"),
          }),
          make("operator-ruling"),
          make("verified", {
            attributedReds: [
              GoalAttributedRedFact.make({
                context: "Lint",
                checkRunId: O.some(1),
                conclusion: "failure",
                observed: "red",
                attribution: "inherited",
                fixPullRequest: 9,
                decisionFile: "goals/demo/decisions/red.md",
                source: "origin-main",
              }),
            ],
          }),
          make("unverified"),
        ]),
        "\n"
      )
    ).toEqual([
      "[yeet] closeout note goals/demo #7: final #7 open",
      "[yeet] closeout note goals/demo #7: final #7 merged more than 28 days ago",
      "[yeet] closeout goals/demo #7 closed by operator ruling goals/demo/decisions/ruling.md: unattributed red: Lint",
      "[yeet] closeout goals/demo #7 closed by operator ruling unknown",
      "[yeet] closeout verified goals/demo #7 (attributed: Lint (inherited, fix #9, goals/demo/decisions/red.md))",
      "[yeet] P0 closeout-unverified goals/demo #7; fix with a redAttribution or operatorRuling decision file on main",
    ]);
  });

  it.effect("prints one decodable document in JSON mode for the plan and the run", () =>
    withScratchRepo(({ lane, tip, packetDir }) =>
      Effect.gen(function* () {
        const planOutput = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { plan: true, json: true })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        const plan = yield* YeetRetireSweepPlanJson.decode(planOutput);
        expect(plan.retire.branch).toBe("claude/lane");
        expect(plan.verdict._tag).toBe("pr-merged");
        expect(plan.sweep.steps.length).toBeGreaterThan(0);
        const runOutput = yield* captureOutput(
          withCwd(lane, sweep(packetDir, { json: true })).pipe(
            Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ghSpawner(tip, "MERGED"))
          )
        );
        const report = yield* YeetRetireSweepReportJson.decode(runOutput);
        expect(report.verdict._tag).toBe("pr-merged");
        expect(report.receipt.branchDeleted).toBe(true);
        expect(report.sweep.steps.length).toBeGreaterThan(0);
      })
    )
  );
});
