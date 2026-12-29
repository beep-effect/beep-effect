import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git, GitCommandError, WorktreeEntry } from "@beep/git/Git";
import {
  addWorktree,
  branchDeleteCommand,
  CLAUDE_WORKTREES_RELATIVE_ROOT,
  copyLocalFiles,
  defaultWorktreeBranch,
  mergedPullRequestsForBranch,
  renderWorktreeRemovalReceipt,
  resolveWorktreeContext,
  restoreBeepMaterial,
  WORKTREE_LOCAL_FILE_ENTRIES,
  WorktreeArchivePlan,
  WorktreeCommandError,
  WorktreeDirtyError,
  WorktreeDoctorEntry,
  WorktreeExistsError,
  WorktreeInvokerExemption,
  WorktreeMergedPullRequestProbe,
  WorktreeMergedPullRequestProbeLive,
  WorktreePreservationError,
  WorktreeRemovalReceipt,
  WorktreeRemovalRequest,
  WorktreeRemovalService,
  WorktreeRemovalServiceLayer,
  WorktreeRemovalServiceLive,
  WorktreeRepositoryHash,
  WorktreeResidueManifest,
  WorktreeSessionMarker,
  WorktreeUnpushedInspection,
  worktreeArchivePlan,
  worktreeCommand,
  worktreeDoctorEntryLines,
  worktreeDoctorReportForContext,
  worktreeListEntriesFromGit,
  worktreeResidueReason,
} from "@beep/repo-cli/commands/Worktree";
import {
  ProcessTable,
  ProcessTableEntry,
  processTableWithLineage,
  procProcessTable,
} from "@beep/repo-cli/test/RepoRun";
import { GithubTransportFetch } from "@beep/repo-cli/test/SharedInternals";
import { AttemptJournalStore } from "@beep/repo-cli/test/Yeet";
import { GitObjectId } from "@beep/schema/Conformance";
import { it } from "@beep/test-runner";
import { A, O, P, Str } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestConsole from "effect/testing/TestConsole";
import { githubFetch, reply } from "./support/GithubFetch.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import { restPullRequest } from "./support/YeetGithub.ts";
import type { WorktreeUpstreamState, WorktreeUpstreamVerdict } from "@beep/repo-cli/commands/Worktree";
import type { GithubFetchCall } from "./support/GithubFetch.ts";

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

const PosInt = S.Int.check(S.isGreaterThan(0, { message: "Expected a positive integer" }));

const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer);
const worktreeRemovalTestLayer = WorktreeRemovalServiceLive.pipe(Layer.provide(platformLayer));
const testLayer = Layer.mergeAll(platformLayer, worktreeRemovalTestLayer);

const encodeResidueManifest = S.encodeEffect(S.fromJsonString(WorktreeResidueManifest));
const decodeResidueManifest = S.decodeUnknownEffect(S.fromJsonString(WorktreeResidueManifest));
const decodeResidueManifestValue = S.decodeUnknownEffect(WorktreeResidueManifest);
const residueManifestJson = S.fromJsonString(WorktreeResidueManifest);
const removalReceiptJson = S.fromJsonString(WorktreeRemovalReceipt);
const encodeUnknownJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const archivePlanJson = S.fromJsonString(WorktreeArchivePlan);
const isWorktreeRemovalName = S.is(WorktreeRemovalRequest.fields.name);

const collectRemovalReceiptLines = Effect.fn("WorktreeCommandTest.collectRemovalReceiptLines")(function* (
  receipt: WorktreeRemovalReceipt,
  archive: boolean
) {
  const logLines1 = yield* TestConsole.logLines;
  const existingLineCount = A.length(logLines1);
  yield* renderWorktreeRemovalReceipt(receipt, archive);
  const logLines2 = yield* TestConsole.logLines;
  return A.filter(A.drop(logLines2, existingLineCount), P.isString);
});

const residueManifest = (patchPath: O.Option<string>, untrackedFiles: ReadonlyArray<string>) =>
  WorktreeResidueManifest.make({
    name: "feature-x",
    branch: O.some("feat/feature-x"),
    head: GitObjectId.make("1ed08f66df016a18c6d7d56bd97aa778912cb37b"),
    archivedAt: "2026-09-02T12:34:56.000Z",
    archiveRef: "refs/archive/worktrees/feature-x/20260902-123456",
    repositoryHash: WorktreeRepositoryHash.make("0123456789ab"),
    patchPath,
    untrackedFiles,
    residueRoot: "/cache/beep-effect-0123456789ab/feature-x-20260902-123456",
    reason: "dirty+unpushed",
    upstream: { _tag: "live", ref: "refs/remotes/origin/feat/feature-x" },
  });

const residueConfigProvider = (worktreesRoot: string) =>
  ConfigProvider.fromEnv({
    env: { BEEP_WORKTREE_RESIDUE_ROOT: `${worktreesRoot}/test-residue`, HOME: worktreesRoot },
  });

const runGit = Effect.fn("WorktreeCommandTest.runGit")(function* (repoRoot: string, args: ReadonlyArray<string>) {
  const handle = yield* ChildProcess.make("git", [...args], {
    cwd: repoRoot,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = yield* Effect.all(
    [
      handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
      handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
      handle.exitCode,
    ],
    { concurrency: "unbounded" }
  );
  expect(exitCode, `git ${A.join(args, " ")}\n${stdout}\n${stderr}`).toBe(0);
});

const runGitText = Effect.fn("WorktreeCommandTest.runGitText")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  const handle = yield* ChildProcess.make("git", [...args], {
    cwd: repoRoot,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  const exitCode = yield* handle.exitCode;
  expect(exitCode).toBe(0);
  return Str.trim(output);
});

const initScratchRepo = Effect.fn("WorktreeCommandTest.initScratchRepo")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString(path.join(repoRoot, "README.md"), "# scratch\n");
  yield* fs.writeFileString(path.join(repoRoot, ".env"), "SECRET=local-only\n");
  yield* runGit(repoRoot, ["init", "-b", "main"]);
  yield* runGit(repoRoot, ["config", "user.email", "worktree-test@example.com"]);
  yield* runGit(repoRoot, ["config", "user.name", "Worktree Test"]);
  yield* runGit(repoRoot, ["config", "commit.gpgsign", "false"]);
  yield* runGit(repoRoot, ["add", "README.md"]);
  yield* runGit(repoRoot, ["commit", "-m", "init"]);
});

// Archive-retire one lane under the scratch residue root, with extra env (#2167 material cases).
const removeArchivedLane = Effect.fn("WorktreeCommandTest.removeArchivedLane")(function* (
  context: { readonly mainCheckout: string; readonly worktreesRoot: string },
  name: string,
  targetPath: string,
  env: Record<string, string> = {}
) {
  const service = yield* WorktreeRemovalService;
  return yield* service
    .remove(
      WorktreeRemovalRequest.make({
        name,
        targetPath,
        mainCheckout: context.mainCheckout,
        branch: O.some(defaultWorktreeBranch(name)),
        archive: true,
        deleteBranch: true,
        expectedHead: O.none(),
      })
    )
    .pipe(
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromEnv({
          env: {
            BEEP_WORKTREE_RESIDUE_ROOT: `${context.worktreesRoot}/test-residue`,
            HOME: context.worktreesRoot,
            ...env,
          },
        })
      )
    );
});

const makeFifo = Effect.fn("WorktreeCommandTest.makeFifo")(function* (fifoPath: string) {
  const handle = yield* ChildProcess.make("mkfifo", [fifoPath], {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  const exitCode3 = yield* handle.exitCode;
  expect(exitCode3).toBe(0);
});

const withScratchRepo = <A, E, R>(use: (repoRoot: string) => Effect.Effect<A, E, R>) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "worktree-command-test-" });
      const repoRoot = path.join(tmpDir, "main");
      yield* fs.makeDirectory(repoRoot);
      yield* initScratchRepo(repoRoot);
      const originRoot = path.join(tmpDir, "origin.git");
      yield* fs.makeDirectory(originRoot);
      yield* runGit(originRoot, ["init", "--bare"]);
      yield* runGit(repoRoot, ["remote", "add", "origin", originRoot]);
      yield* runGit(repoRoot, ["push", "--set-upstream", "origin", "main"]);
      return yield* use(repoRoot);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

// The probe builds its own client from `gh auth token` and `GH_REPO`; the transport fetch answers the REST reads.
const ghAuthToken = ScriptedSpawner.make((command, args) =>
  A.join([command, ...args], " ") === "gh auth token"
    ? { stdout: "ghs_fixture\n" }
    : { exit: 1, stderr: "the merged pull-request probe spawns only gh auth token" }
);
const withFakeGithub =
  (respond: (call: GithubFetchCall) => unknown) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    program.pipe(
      Effect.provideService(GithubTransportFetch, O.some(githubFetch(respond).fetch)),
      provideSpawner(ghAuthToken),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ GH_REPO: "beep/repo" }))
    );

const closedPullRequest = (number: number, sha: string, merged: boolean) =>
  restPullRequest({
    number,
    state: "closed",
    merged,
    merged_at: merged ? "2026-10-06T11:00:00Z" : null,
    head: { ref: "reused-branch", sha },
  });

it.layer(Layer.mergeAll(WorktreeMergedPullRequestProbeLive, NodeCrypto.layer), { timeout: "5 seconds" })(
  "merged pull-request probe",
  (it) => {
    it.effect("finds an older exact head when a branch name was reused", () => {
      const head = GitObjectId.make("1111111111111111111111111111111111111111");
      const paths: Array<string> = [];
      const respond = (call: GithubFetchCall) => {
        paths.push(call.path);
        return [
          closedPullRequest(1101, "4444444444444444444444444444444444444444", false),
          closedPullRequest(1100, "2222222222222222222222222222222222222222", true),
          closedPullRequest(1098, "1111111111111111111111111111111111111111", true),
        ];
      };
      return Effect.gen(function* () {
        const probe = yield* WorktreeMergedPullRequestProbe;
        const atHead = yield* probe.mergedAtHead("/repo", "reused-branch", head);
        expect(atHead).toEqual(PosInt.makeOption(1098));
        const atUnmerged = yield* probe.mergedAtHead(
          "/repo",
          "reused-branch",
          GitObjectId.make("4444444444444444444444444444444444444444")
        );
        expect(atUnmerged).toEqual(O.none());
        expect(paths[0]).toContain("/repos/beep/repo/pulls?");
        expect(paths[0]).toContain("head=beep%3Areused-branch");
        expect(paths[0]).toContain("state=closed");
      }).pipe(withFakeGithub(respond));
    });

    it.effect("answers none when GitHub refuses the listing or a row does not decode", () =>
      Effect.gen(function* () {
        const refused = yield* mergedPullRequestsForBranch("/repo", "reused-branch").pipe(
          withFakeGithub(() => reply(404)({ message: "Not Found" }))
        );
        expect(refused).toEqual(O.none());
        const undecodable = yield* mergedPullRequestsForBranch("/repo", "reused-branch").pipe(
          withFakeGithub(() => [closedPullRequest(0, "1111111111111111111111111111111111111111", true)])
        );
        expect(undecodable).toEqual(O.none());
        const unknownRepository = yield* mergedPullRequestsForBranch("/repo", "reused-branch").pipe(
          Effect.provideService(GithubTransportFetch, O.some(githubFetch(() => []).fetch)),
          provideSpawner(ghAuthToken),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ GH_REPO: "not a slug" }))
        );
        expect(unknownRepository).toEqual(O.none());
      })
    );
  }
);

describe("worktree argument builders", () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("builds deterministic residue paths and reasons", () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const plan = worktreeArchivePlan(
          path,
          "/cache",
          "beep-effect",
          WorktreeRepositoryHash.make("0123456789ab"),
          "feature-x",
          "20260902-123456"
        );
        const otherClonePlan = worktreeArchivePlan(
          path,
          "/cache",
          "beep-effect",
          WorktreeRepositoryHash.make("fedcba987654"),
          "feature-x",
          "20260902-123456"
        );
        const unsafeNamePlan = worktreeArchivePlan(
          path,
          "/cache",
          "beep-effect",
          WorktreeRepositoryHash.make("0123456789ab"),
          "feature x",
          "20260902-123456"
        );
        const reservedSuffixPlan = worktreeArchivePlan(
          path,
          "/cache",
          "beep-effect",
          WorktreeRepositoryHash.make("0123456789ab"),
          ".Feature_9.lock",
          "20260902-123456"
        );
        const emptySanitizedPlan = worktreeArchivePlan(
          path,
          "/cache",
          "beep-effect",
          WorktreeRepositoryHash.make("0123456789ab"),
          "🚀",
          "20260902-123456"
        );
        expect(plan.archiveRef).toBe("refs/archive/worktrees/feature-x/20260902-123456");
        expect(plan.residueRoot).toBe("/cache/beep-effect-0123456789ab/feature-x-20260902-123456");
        expect(plan.patchPath).toBe("/cache/beep-effect-0123456789ab/feature-x-20260902-123456/tracked.patch");
        expect(otherClonePlan.residueRoot).not.toBe(plan.residueRoot);
        expect(unsafeNamePlan.archiveRef).toBe("refs/archive/worktrees/feature-x/20260902-123456");
        expect(reservedSuffixPlan.archiveRef).toBe("refs/archive/worktrees/Feature_9.lock-worktree/20260902-123456");
        expect(emptySanitizedPlan.archiveRef).toBe("refs/archive/worktrees/worktree/20260902-123456");
        const traversalPlan = worktreeArchivePlan(
          path,
          "/cache",
          "beep-effect",
          WorktreeRepositoryHash.make("0123456789ab"),
          "../../../../outside",
          "20260902-123456"
        );
        expect(traversalPlan.residueRoot).toBe("/cache/beep-effect-0123456789ab/outside-20260902-123456");
        expect(worktreeResidueReason(true, false)).toBe("dirty");
        expect(worktreeResidueReason(false, true)).toBe("unpushed-commits");
        expect(worktreeResidueReason(true, true)).toBe("dirty+unpushed");
        expect(worktreeResidueReason(false, false)).toBe("clean");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("omits the unsupported force flag from remove help", () =>
      Effect.gen(function* () {
        const logLines6 = yield* TestConsole.logLines;
        const existingLineCount = A.length(logLines6);
        yield* Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", "--help"]);
        const logLines7 = yield* TestConsole.logLines;
        const help = A.join(A.filter(A.drop(logLines7, existingLineCount), P.isString), "\n");
        const errorLines8 = yield* TestConsole.errorLines;
        const existingErrorCount = A.length(errorLines8);
        yield* Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", "example", "--force"]).pipe(
          Effect.flip
        );
        const errorLines9 = yield* TestConsole.errorLines;
        const errors = A.join(A.filter(A.drop(errorLines9, existingErrorCount), P.isString), "\n");

        expect(help).toContain("--archive");
        expect(help).not.toContain("--force");
        expect(errors).toContain("Unrecognized flag: --force");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  it("derives the default branch and branch-delete hint from a name", () => {
    expect(defaultWorktreeBranch("feature-x")).toBe("feat/feature-x");
    expect(branchDeleteCommand("feat/feature-x")).toBe("git branch -D feat/feature-x");
  });

  it("copies a fixed set of local-only files", () => {
    expect(WORKTREE_LOCAL_FILE_ENTRIES).toEqual([
      ".env",
      ".claude/settings.local.json",
      "CLAUDE.local.md",
      ".idea/compiler.xml",
      ".idea/effect.intellij.xml",
    ]);
  });
});

describe("worktreeListEntriesFromGit", () => {
  it("drops an entry whose path carries control characters and keeps the rest", () => {
    const hostile = WorktreeEntry.make({
      path: "/repo-worktrees/real\nworktree /unrelated",
      head: "abc123",
      branch: "refs/heads/feature",
      detached: false,
      bare: false,
      prunable: false,
    });
    expect(worktreeListEntriesFromGit([hostile])).toEqual([]);
    expect(worktreeListEntriesFromGit([])).toEqual([]);
    expect(
      worktreeListEntriesFromGit([
        WorktreeEntry.make({ path: "/repo", head: "abc123", detached: false, bare: false, prunable: false }),
        hostile,
      ])
    ).toHaveLength(1);
  });

  it("rejects traversal and control characters in removal names", () => {
    for (const name of ["../outside", "/outside", "..", ".", "a/b", "a\\b", "a\nb", "a\rb", "a\0b"]) {
      expect(isWorktreeRemovalName(name)).toBe(false);
    }
    expect(isWorktreeRemovalName("feature-x")).toBe(true);
  });

  it("maps a branch entry, a detached+locked entry, and a prunable entry", () => {
    const entries = worktreeListEntriesFromGit([
      WorktreeEntry.make({
        path: "/repo",
        head: "1111111111111111111111111111111111111111",
        branch: "refs/heads/main",
        detached: false,
        bare: false,
        prunable: false,
      }),
      WorktreeEntry.make({
        path: "/repo-worktrees/pinned",
        head: "2222222222222222222222222222222222222222",
        detached: true,
        bare: false,
        locked: "pinned for a while",
        prunable: false,
      }),
      WorktreeEntry.make({
        path: "/tmp/stale",
        head: "3333333333333333333333333333333333333333",
        detached: true,
        bare: false,
        prunable: true,
      }),
    ]);

    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ path: "/repo", branch: "main", detached: false, locked: false });
    expect(entries[1]).toMatchObject({ path: "/repo-worktrees/pinned", branch: null, detached: true, locked: true });
    expect(entries[2]).toMatchObject({
      path: "/tmp/stale",
      head: "3333333333333333333333333333333333333333",
      detached: true,
      prunable: true,
    });
  });
});

describe("WorktreeResidueManifest", () => {
  it.effect("decodes archived manifests written before upstream evidence was recorded", () =>
    Effect.gen(function* () {
      const manifest = yield* decodeResidueManifest(`{
        "name": "feature-x",
        "branch": "feat/feature-x",
        "head": "1ed08f66df016a18c6d7d56bd97aa778912cb37b",
        "archivedAt": "2026-09-02T12:34:56.000Z",
        "archiveRef": "refs/archive/worktrees/feature-x/20260902-123456",
        "repositoryHash": "0123456789ab",
        "patchPath": null,
        "untrackedFiles": ["notes.txt"],
        "residueRoot": "/cache/beep-effect-0123456789ab/feature-x-20260902-123456",
        "reason": "dirty+unpushed"
      }`);
      expect(manifest.upstream).toEqual({ _tag: "unset" });
      expect(manifest.untrackedFiles).toEqual(["notes.txt"]);
      // Written before `.beep` material was preserved (#2167): no entries.
      expect(manifest.materialEntries).toEqual([]);
      expect(manifest.archiveRef).toBe("refs/archive/worktrees/feature-x/20260902-123456");
      const decoded = yield* encodeResidueManifest(manifest).pipe(Effect.flatMap(decodeResidueManifest));
      expect(decoded).toEqual(manifest);
    })
  );

  it.effect("round-trips through its JSON codec", () =>
    Effect.gen(function* () {
      const manifest = yield* decodeResidueManifestValue({
        name: "feature-x",
        branch: "feat/feature-x",
        head: "1ed08f66df016a18c6d7d56bd97aa778912cb37b",
        archivedAt: "2026-09-02T12:34:56.000Z",
        archiveRef: "refs/archive/worktrees/feature-x/20260902-123456",
        repositoryHash: "0123456789ab",
        patchPath: "/cache/beep-effect-0123456789ab/feature-x-20260902-123456/tracked.patch",
        untrackedFiles: ["notes.txt"],
        residueRoot: "/cache/beep-effect-0123456789ab/feature-x-20260902-123456",
        reason: "dirty+unpushed",
        upstream: {
          _tag: "pruned",
          ref: "refs/remotes/origin/feat/feature-x",
          verdict: { _tag: "merged-pull-request", number: 1098 },
        },
      });
      const decoded = yield* encodeResidueManifest(manifest).pipe(Effect.flatMap(decodeResidueManifest));
      expect(decoded).toEqual(manifest);
      expect(decoded.upstream).toEqual({
        _tag: "pruned",
        ref: "refs/remotes/origin/feat/feature-x",
        verdict: { _tag: "merged-pull-request", number: PosInt.make(1098) },
      });
      expect(O.getOrThrow(decoded.branch)).toBe("feat/feature-x");
      expect(O.getOrThrow(decoded.patchPath)).toContain("tracked.patch");
    })
  );

  it.effect("decodes a legacy receipt that predates the unpushed inspection", () =>
    Effect.gen(function* () {
      const argument1 = S.decodeEffect(removalReceiptJson);
      const encodedUnknownJson = yield* encodeUnknownJson({
        targetPath: "/repo-worktrees/feature-x",
        branch: "feat/feature-x",
        reason: "clean",
        manifest: null,
        branchDeleted: false,
      });
      const decoded = yield* argument1(encodedUnknownJson);

      expect(O.isNone(decoded.unpushedInspection)).toBe(true);
      expect(O.getOrThrow(decoded.branch)).toBe("feat/feature-x");
    })
  );

  it.effect.prop(
    "round-trips arbitrary archive models through their JSON codecs",
    [
      Arbitrary.schema(WorktreeResidueManifest),
      Arbitrary.schema(WorktreeRemovalReceipt),
      Arbitrary.schema(WorktreeArchivePlan),
    ],
    Effect.fnUntraced(function* ([manifest, receipt, plan]) {
      const manifestJson = yield* S.encodeEffect(residueManifestJson)(manifest);
      const receiptJson = yield* S.encodeEffect(removalReceiptJson)(receipt);
      const planJson = yield* S.encodeEffect(archivePlanJson)(plan);
      const value = yield* S.decodeEffect(residueManifestJson)(manifestJson);
      expect(value).toEqual(manifest);
      const value10 = yield* S.decodeEffect(removalReceiptJson)(receiptJson);
      expect(value10).toEqual(receipt);
      const value11 = yield* S.decodeEffect(archivePlanJson)(planJson);
      expect(value11).toEqual(plan);
    })
  );
});

describe("worktree error factories", () => {
  it("preserves command context in both WorktreeCommandError call forms", () => {
    const cause = { message: "spawn failed" };
    const direct = WorktreeCommandError.new(cause, "Could not run Git.", {
      command: "git status --short",
      exitCode: 17,
      path: "/repo-worktrees/feature-x",
    });
    const curried = WorktreeCommandError.new("Could not inspect Git.")(cause);

    expect(direct).toMatchObject({
      _tag: "WorktreeCommandError",
      cause,
      command: "git status --short",
      exitCode: 17,
      message: "Could not run Git.",
      path: "/repo-worktrees/feature-x",
    });
    expect(direct[Runtime.errorExitCode]).toBe(17);
    expect(curried).toMatchObject({ _tag: "WorktreeCommandError", cause, message: "Could not inspect Git." });
    expect(curried.command).toBeUndefined();
    expect(curried.exitCode).toBeUndefined();
    expect(curried.path).toBeUndefined();
    expect(curried[Runtime.errorExitCode]).toBe(1);
  });

  it("constructs dirty, preservation, and occupied-path errors", () => {
    const cause = { message: "write failed" };
    const dirty = WorktreeDirtyError.new("/repo-worktrees/dirty", 3);
    const minimalPreservation = WorktreePreservationError.new("write-manifest", "Could not write manifest.");
    const detailedPreservation = WorktreePreservationError.new("copy-untracked-files", "Could not copy file.", {
      cause,
      path: "/repo-worktrees/dirty/notes.txt",
    });
    const exists = WorktreeExistsError.new("/repo-worktrees/occupied");

    expect(dirty).toMatchObject({
      _tag: "WorktreeDirtyError",
      changeCount: 3,
      message: "Worktree /repo-worktrees/dirty has 3 uncommitted change(s); pass --archive to preserve and remove it.",
      path: "/repo-worktrees/dirty",
    });
    expect(dirty[Runtime.errorExitCode]).toBe(1);
    expect(minimalPreservation).toMatchObject({
      _tag: "WorktreePreservationError",
      message: "Preservation step write-manifest failed: Could not write manifest.",
      step: "write-manifest",
    });
    expect(minimalPreservation.cause).toBeUndefined();
    expect(minimalPreservation.path).toBeUndefined();
    expect(detailedPreservation).toMatchObject({
      cause,
      message: "Preservation step copy-untracked-files failed: Could not copy file.",
      path: "/repo-worktrees/dirty/notes.txt",
      step: "copy-untracked-files",
    });
    expect(detailedPreservation[Runtime.errorExitCode]).toBe(1);
    expect(exists).toMatchObject({
      _tag: "WorktreeExistsError",
      message: "A worktree already exists at /repo-worktrees/occupied.",
      path: "/repo-worktrees/occupied",
    });
    expect(exists[Runtime.errorExitCode]).toBe(1);
  });
});

describe("worktree output rendering", () => {
  it("formats clean and fully annotated doctor entries", () => {
    expect(
      worktreeDoctorEntryLines(
        WorktreeDoctorEntry.make({
          path: "/repo-worktrees/clean",
          branch: "feat/clean",
          detached: false,
          locked: false,
          prunable: false,
          clean: true,
          unpushed: false,
          changeCount: 0,
          hasEnv: true,
          hasNodeModules: true,
        })
      )
    ).toEqual(["- /repo-worktrees/clean", "    branch: feat/clean  status: clean  unpushed: no"]);
    expect(
      worktreeDoctorEntryLines(
        WorktreeDoctorEntry.make({
          path: "/repo-worktrees/dirty",
          branch: "feat/dirty",
          detached: false,
          locked: true,
          prunable: true,
          clean: false,
          unpushed: true,
          changeCount: 4,
          hasEnv: false,
          hasNodeModules: false,
        })
      )
    ).toEqual([
      "- /repo-worktrees/dirty",
      "    branch: feat/dirty  status: dirty (4)  unpushed: yes  notes: locked, prunable, missing .env, missing node_modules",
    ]);
  });

  it("distinguishes detached and unknown doctor branches", () => {
    const base = {
      path: "/repo-worktrees/detached",
      branch: null,
      locked: false,
      prunable: false,
      clean: true,
      unpushed: false,
      changeCount: 0,
      hasEnv: true,
      hasNodeModules: true,
    };

    expect(worktreeDoctorEntryLines(WorktreeDoctorEntry.make({ ...base, detached: true }))[1]).toContain(
      "branch: (detached)"
    );
    expect(worktreeDoctorEntryLines(WorktreeDoctorEntry.make({ ...base, detached: false }))[1]).toContain(
      "branch: (unknown)"
    );
  });

  it.effect("renders legacy attached and detached removal receipts", () =>
    Effect.gen(function* () {
      const attached = WorktreeRemovalReceipt.make({
        targetPath: "/repo-worktrees/feature-x",
        branch: O.some("feat/feature-x"),
        reason: "clean",
        manifest: O.none(),
        branchDeleted: false,
      });
      const detached = WorktreeRemovalReceipt.make({ ...attached, branch: O.none() });

      expect(Effect.isEffect(renderWorktreeRemovalReceipt(false)(attached))).toBe(true);
      const collectRemovalReceiptLines12 = yield* collectRemovalReceiptLines(attached, false);
      expect(collectRemovalReceiptLines12).toEqual([
        "Removed worktree /repo-worktrees/feature-x",
        "Branch retained. Delete it when ready:\n  git branch -D feat/feature-x",
      ]);
      const collectRemovalReceiptLines13 = yield* collectRemovalReceiptLines(detached, false);
      expect(collectRemovalReceiptLines13).toEqual([
        "Removed worktree /repo-worktrees/feature-x",
        "Branch retained; delete it manually when ready.",
      ]);
    })
  );

  it.effect("renders clean and residue-free archive retirement", () =>
    Effect.gen(function* () {
      const receipt = WorktreeRemovalReceipt.make({
        targetPath: "/repo-worktrees/feature-x",
        branch: O.some("feat/feature-x"),
        reason: "clean",
        manifest: O.none(),
        branchDeleted: false,
      });

      const collectRemovalReceiptLines14 = yield* collectRemovalReceiptLines(receipt, true);
      expect(collectRemovalReceiptLines14).toEqual([
        "",
        "Worktree retirement complete: /repo-worktrees/feature-x",
        "  reason: clean",
        "  archived: no residue needed (clean with no unpushed commits)",
        "  removed: /repo-worktrees/feature-x",
        "  branch retained. Delete it when ready:\n    git branch -D feat/feature-x",
      ]);
    })
  );

  it.effect("renders archived patches, untracked files, and retained branches", () =>
    Effect.gen(function* () {
      const receipt = WorktreeRemovalReceipt.make({
        targetPath: "/repo-worktrees/feature-x",
        branch: O.some("feat/feature-x"),
        reason: "dirty+unpushed",
        manifest: O.some(
          residueManifest(O.some("/cache/beep-effect-0123456789ab/feature-x-20260902-123456/tracked.patch"), [
            "notes.txt",
          ])
        ),
        branchDeleted: false,
      });
      const lines = yield* collectRemovalReceiptLines(receipt, true);

      expect(lines).toContain("  repository hash: 0123456789ab");
      expect(lines).toContain(
        "  tracked patch: /cache/beep-effect-0123456789ab/feature-x-20260902-123456/tracked.patch"
      );
      expect(lines).toContain("  untracked files: 1");
      expect(lines).toContain(
        "    git -C <restore-path> apply /cache/beep-effect-0123456789ab/feature-x-20260902-123456/tracked.patch"
      );
      expect(lines).toContain(
        "    copy /cache/beep-effect-0123456789ab/feature-x-20260902-123456/untracked/ contents back into <restore-path>"
      );
      expect(lines).toContain("  branch retained. Delete it when ready:\n    git branch -D feat/feature-x");
    })
  );

  it.effect("renders patch-free archived residue and deleted branch labels", () =>
    Effect.gen(function* () {
      const archived = WorktreeRemovalReceipt.make({
        targetPath: "/repo-worktrees/feature-x",
        branch: O.some("feat/feature-x"),
        reason: "unpushed-commits",
        manifest: O.some(residueManifest(O.none(), [])),
        branchDeleted: true,
      });
      const detached = WorktreeRemovalReceipt.make({ ...archived, branch: O.none() });
      const archivedLines = yield* collectRemovalReceiptLines(archived, true);
      const detachedLines = yield* collectRemovalReceiptLines(detached, true);

      expect(archivedLines).toContain("  tracked patch: (none)");
      expect(archivedLines).toContain("  untracked files: 0");
      expect(archivedLines).toContain("  branch deleted: feat/feature-x");
      expect(detachedLines).toContain("  branch deleted: (detached HEAD)");
    })
  );

  it.effect("names the default-branch range that judged a pruned upstream", () =>
    Effect.gen(function* () {
      const base = WorktreeRemovalReceipt.make({
        targetPath: "/repo-worktrees/feature-x",
        branch: O.some("feat/feature-x"),
        reason: "unpushed-commits",
        manifest: O.some(residueManifest(O.none(), [])),
        branchDeleted: true,
      });
      const inspected = (upstream: WorktreeUpstreamState) =>
        WorktreeRemovalReceipt.make({
          ...base,
          unpushedInspection: WorktreeUnpushedInspection.makeOption({
            unpushed: true,
            baseRange: "origin/main..HEAD",
            upstream,
          }),
        });
      const isUpstreamLine = Str.startsWith("  upstream:");
      const pruned = (verdict: WorktreeUpstreamVerdict) =>
        collectRemovalReceiptLines(
          inspected({ _tag: "pruned", ref: "refs/remotes/origin/feat/feature-x", verdict }),
          true
        );
      const prunedLines = yield* pruned({ _tag: "unverified" });
      const ancestorLines = yield* pruned({ _tag: "ancestor-of-base", base: "origin/main" });
      const mergedLines = yield* pruned({ _tag: "merged-pull-request", number: PosInt.make(1098) });
      const liveLines = yield* collectRemovalReceiptLines(
        inspected({ _tag: "live", ref: "refs/remotes/origin/feat/feature-x" }),
        true
      );
      const unsetLines = yield* collectRemovalReceiptLines(inspected({ _tag: "unset" }), true);
      const legacyLines = yield* collectRemovalReceiptLines(base, true);

      expect(O.isNone(base.unpushedInspection)).toBe(true);
      expect(prunedLines).toContain(
        "  upstream: refs/remotes/origin/feat/feature-x no longer resolves (pruned); unpushed commits were counted against origin/main..HEAD instead; tip not proven pushed"
      );
      expect(ancestorLines).toContain(
        "  upstream: refs/remotes/origin/feat/feature-x no longer resolves (pruned); unpushed commits were counted against origin/main..HEAD instead; tip is already on origin/main"
      );
      expect(mergedLines).toContain(
        "  upstream: refs/remotes/origin/feat/feature-x no longer resolves (pruned); unpushed commits were counted against origin/main..HEAD instead; merged as PR #1098 at this head"
      );
      expect(A.some(liveLines, isUpstreamLine)).toBe(false);
      expect(A.some(unsetLines, isUpstreamLine)).toBe(false);
      expect(A.some(legacyLines, isUpstreamLine)).toBe(false);
    })
  );
});

describe("worktree git operations", () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("rejects unsafe, missing, and unregistered removal arguments through the command", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          const bystander = path.join(context.worktreesRoot, "bystander");
          yield* fs.makeDirectory(bystander, { recursive: true });
          const sentinel = path.join(bystander, "keep.txt");
          yield* fs.writeFileString(sentinel, "unrelated work\n");
          const previousCwd = process.cwd;
          yield* Effect.acquireUseRelease(
            Effect.sync(() => {
              process.cwd = () => repoRoot;
            }),
            () =>
              Effect.forEach(
                [
                  { name: "../bystander", message: "Worktree name must be one non-empty path component" },
                  { name: "missing", message: "No worktree found" },
                  { name: "bystander", message: "Removal target is not a registered managed worktree" },
                ],
                Effect.fnUntraced(function* ({ name, message }) {
                  const errorLines15 = yield* TestConsole.errorLines;
                  const before = A.length(errorLines15);
                  yield* Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", name]).pipe(Effect.flip);
                  const errorLines16 = yield* TestConsole.errorLines;
                  expect(A.join(A.filter(A.drop(errorLines16, before), P.isString), "\n")).toContain(message);
                  const readFileString17 = yield* fs.readFileString(sentinel);
                  expect(readFileString17).toBe("unrelated work\n");
                }),
                { concurrency: 1, discard: true }
              ),
            () =>
              Effect.sync(() => {
                process.cwd = previousCwd;
              })
          );
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("removes a registered detached worktree through the command and preserves a dirty one", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          const detached = path.join(context.worktreesRoot, "detached");
          yield* runGit(repoRoot, ["worktree", "add", "--detach", detached, "HEAD"]);
          const dirty = yield* addWorktree(context, "dirty-command", defaultWorktreeBranch("dirty-command"));
          const sentinel = path.join(dirty, "keep.txt");
          yield* fs.writeFileString(sentinel, "uncommitted work\n");
          const previousCwd = process.cwd;
          yield* Effect.acquireUseRelease(
            Effect.sync(() => {
              process.cwd = () => repoRoot;
            }),
            () =>
              Effect.gen(function* () {
                yield* Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", "detached"]);
                const exists18 = yield* fs.exists(detached);
                expect(exists18).toBe(false);
                const errorLines19 = yield* TestConsole.errorLines;
                const before = A.length(errorLines19);
                yield* Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", "dirty-command"]).pipe(
                  Effect.flip
                );
                const errorLines20 = yield* TestConsole.errorLines;
                expect(A.join(A.filter(A.drop(errorLines20, before), P.isString), "\n")).toContain("pass --archive");
                const readFileString21 = yield* fs.readFileString(sentinel);
                expect(readFileString21).toBe("uncommitted work\n");
              }),
            () =>
              Effect.sync(() => {
                process.cwd = previousCwd;
              })
          );
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("preserves a registered worktree when its requested name does not match the target", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const service = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const targetPath = yield* addWorktree(context, "registered", defaultWorktreeBranch("registered"));
          const error = yield* service
            .remove(
              WorktreeRemovalRequest.make({
                name: "different",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch("registered")),
                archive: false,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.flip);
          expect(error).toMatchObject({ _tag: "WorktreeCommandError" });
          expect(error.message).toContain("exact registered worktree");
          const exists22 = yield* fs.exists(targetPath);
          expect(exists22).toBe(true);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("preserves data when a registered worktree path is replaced by an external symlink", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const service = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const targetPath = yield* addWorktree(context, "repointed", defaultWorktreeBranch("repointed"));
          const external = path.join(path.dirname(repoRoot), "external-worktree");
          yield* fs.rename(targetPath, external);
          yield* fs.symlink(external, targetPath);
          const error = yield* service
            .remove(
              WorktreeRemovalRequest.make({
                name: "repointed",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch("repointed")),
                archive: true,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.flip);
          expect(error).toMatchObject({ _tag: "WorktreeCommandError" });
          expect(error.message).toContain("exact registered worktree");
          const readFileString23 = yield* fs.readFileString(path.join(external, "README.md"));
          expect(readFileString23).toBe("# scratch\n");
          const readLink24 = yield* fs.readLink(targetPath);
          expect(readLink24).toBe(external);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("preserves a registered path whose Git common directory was redirected to another repository", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const service = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const targetPath = yield* addWorktree(context, "foreign-git", defaultWorktreeBranch("foreign-git"));
          const external = path.join(path.dirname(repoRoot), "other-repository");
          yield* fs.makeDirectory(external);
          yield* initScratchRepo(external);
          yield* fs.writeFileString(path.join(targetPath, ".git"), `gitdir: ${path.join(external, ".git")}\n`);
          const error = yield* service
            .remove(
              WorktreeRemovalRequest.make({
                name: "foreign-git",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch("foreign-git")),
                archive: true,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.flip);
          expect(error).toMatchObject({ _tag: "WorktreeCommandError" });
          expect(error.message).toContain("exact registered worktree");
          const readFileString25 = yield* fs.readFileString(path.join(targetPath, "README.md"));
          expect(readFileString25).toBe("# scratch\n");
          const resultGitText = yield* runGitText(external, ["rev-parse", "--is-inside-work-tree"]);
          expect(resultGitText).toBe("true");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("adapts Git spawn failures and non-zero exits", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const context = yield* resolveWorktreeContext(repoRoot);
          const nonZero = yield* addWorktree(context, "no-base", "feat/no-base", "refs/heads/does-not-exist").pipe(
            Effect.flip
          );
          const spawnFailure = yield* worktreeDoctorReportForContext({
            ...context,
            currentRoot: `${repoRoot}/does-not-exist`,
          }).pipe(Effect.flip);

          expect(nonZero).toMatchObject({
            _tag: "WorktreeCommandError",
            message: "Failed to resolve the worktree base. (exit 128).",
            command: expect.stringContaining("rev-parse --verify --end-of-options refs/heads/does-not-exist"),
            exitCode: 128,
          });
          expect(spawnFailure.message).toBe("Failed to compute prunable worktrees.");
          expect(spawnFailure.command).toBe("git worktree prune --dry-run");
          expect(spawnFailure.exitCode).toBeUndefined();
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "refuses a name registered under both roots and never lets a stale nested directory shadow a sibling",
      () =>
        withScratchRepo((repoRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const context = yield* resolveWorktreeContext(repoRoot);
            const sibling = yield* addWorktree(context, "dup", defaultWorktreeBranch("dup"));
            const nested = path.join(repoRoot, CLAUDE_WORKTREES_RELATIVE_ROOT, "dup");
            yield* fs.makeDirectory(path.dirname(nested), { recursive: true });
            yield* runGit(repoRoot, ["worktree", "add", "-b", "claude/dup", nested]);
            const previousCwd = process.cwd;
            yield* Effect.acquireUseRelease(
              Effect.sync(() => {
                process.cwd = () => repoRoot;
              }),
              () =>
                Effect.gen(function* () {
                  const errorLines26 = yield* TestConsole.errorLines;
                  const before = A.length(errorLines26);
                  yield* Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", "dup", "--archive"]).pipe(
                    Effect.flip
                  );
                  const errorLines27 = yield* TestConsole.errorLines;
                  expect(A.join(A.filter(A.drop(errorLines27, before), P.isString), "\n")).toContain(
                    "are registered worktrees named dup"
                  );
                  const exists28 = yield* fs.exists(sibling);
                  expect(exists28).toBe(true);
                  const exists29 = yield* fs.exists(nested);
                  expect(exists29).toBe(true);
                  // Unregister the nested lane but leave a stale directory behind:
                  // the registered sibling still wins and the stale one is untouched.
                  yield* runGit(repoRoot, ["worktree", "remove", "--force", nested]);
                  yield* runGit(repoRoot, ["branch", "-D", "claude/dup"]);
                  yield* fs.makeDirectory(nested, { recursive: true });
                  yield* Command.runWith(worktreeCommand, { version: "0.0.0" })(["remove", "dup", "--archive"]);
                  const exists30 = yield* fs.exists(sibling);
                  expect(exists30).toBe(false);
                  const exists31 = yield* fs.exists(nested);
                  expect(exists31).toBe(true);
                }),
              () =>
                Effect.sync(() => {
                  process.cwd = previousCwd;
                })
            );
          })
        )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("rejects branch deletion outside archive retirement", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const targetPath = yield* addWorktree(context, "delete-demo", defaultWorktreeBranch("delete-demo"));
          const error = yield* removalService
            .remove(
              WorktreeRemovalRequest.make({
                name: "delete-demo",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch("delete-demo")),
                archive: false,
                deleteBranch: true,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.flip);

          expect(error).toMatchObject({
            _tag: "WorktreeCommandError",
            message: "--delete-branch requires --archive so branch deletion cannot discard unreachable commits.",
          });
          const exists32 = yield* fs.exists(targetPath);
          expect(exists32).toBe(true);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("preserves an unregistered repository under the managed root", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const service = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const targetPath = path.join(context.worktreesRoot, "bystander");
          yield* fs.makeDirectory(targetPath, { recursive: true });
          yield* initScratchRepo(targetPath);
          const sentinel = path.join(targetPath, "keep.txt");
          yield* fs.writeFileString(sentinel, "unrelated work\n");
          const error = yield* service
            .remove(
              WorktreeRemovalRequest.make({
                name: "bystander",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some("main"),
                archive: true,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.flip);
          expect(error).toMatchObject({ _tag: "WorktreeCommandError" });
          expect(error.message).toContain("exact registered worktree");
          const readFileString33 = yield* fs.readFileString(sentinel);
          expect(readFileString33).toBe("unrelated work\n");
          const resultGitText34 = yield* runGitText(targetPath, ["rev-parse", "--is-inside-work-tree"]);
          expect(resultGitText34).toBe("true");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("adds a worktree, copies local files, and reports it via doctor", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const context = yield* resolveWorktreeContext(repoRoot);
          expect(context.currentRoot).toBe(repoRoot);
          expect(context.worktreesRoot).toBe(`${context.mainCheckout}-worktrees`);

          const targetPath = yield* addWorktree(context, "demo", defaultWorktreeBranch("demo"));
          const exists35 = yield* fs.exists(targetPath);
          expect(exists35).toBe(true);
          expect(targetPath).toBe(path.join(context.worktreesRoot, "demo"));

          const copies = yield* copyLocalFiles(context.mainCheckout, targetPath);
          const envCopy = O.getOrThrow(A.findFirst(copies, (copy) => copy.entry === ".env"));
          const claudeCopy = O.getOrThrow(A.findFirst(copies, (copy) => copy.entry === ".claude/settings.local.json"));
          expect(envCopy.status).toBe("copied");
          expect(claudeCopy.status).toBe("skipped");
          const exists36 = yield* fs.exists(path.join(targetPath, ".env"));
          expect(exists36).toBe(true);

          const refreshed = yield* resolveWorktreeContext(repoRoot);
          const report = yield* worktreeDoctorReportForContext(refreshed);
          expect(report.worktreesRoot).toBe(context.worktreesRoot);
          const demoEntry = O.getOrThrow(A.findFirst(report.entries, (entry) => entry.path === targetPath));
          expect(demoEntry.branch).toBe("feat/demo");
          expect(demoEntry.unpushed).toBe(false);
          expect(demoEntry.hasEnv).toBe(true);
          expect(demoEntry.hasNodeModules).toBe(false);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("fetches main instead of inheriting the primary checkout branch and accepts an explicit base", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const mainSha = yield* runGitText(repoRoot, ["rev-parse", "HEAD"]);
          yield* runGit(repoRoot, ["switch", "-c", "unrelated"]);
          yield* fs.writeFileString(path.join(repoRoot, "unrelated.txt"), "operator work");
          yield* runGit(repoRoot, ["add", "unrelated.txt"]);
          yield* runGit(repoRoot, ["commit", "-m", "unrelated work"]);
          const unrelatedSha = yield* runGitText(repoRoot, ["rev-parse", "HEAD"]);
          yield* runGit(repoRoot, ["update-ref", "refs/remotes/origin/main", unrelatedSha]);
          const context = yield* resolveWorktreeContext(repoRoot);
          const target = yield* addWorktree(context, "fresh-main", "feat/fresh-main");
          const resultGitText37 = yield* runGitText(target, ["rev-parse", "HEAD"]);
          expect(resultGitText37).toBe(mainSha);
          const override = yield* addWorktree(context, "explicit-base", "feat/explicit-base", "unrelated");
          const resultGitText38 = yield* runGitText(override, ["rev-parse", "HEAD"]);
          expect(resultGitText38).toBe(unrelatedSha);
          const resultGitText39 = yield* runGitText(repoRoot, ["branch", "--show-current"]);
          expect(resultGitText39).toBe("unrelated");
        })
      )
    );

    it.effect("warns and uses the tracking commit when fetching main fails", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const mainSha = yield* runGitText(repoRoot, ["rev-parse", "HEAD"]);
          yield* runGit(repoRoot, ["remote", "set-url", "origin", "/nonexistent/worktree-test-origin"]);
          const context = yield* resolveWorktreeContext(repoRoot);
          const console = yield* Console.Console;
          const target = yield* addWorktree(context, "cached-main", "feat/cached-main").pipe(
            Effect.provideService(Console.Console, {
              ...console,
              warn: console.error,
            })
          );
          const resultGitText40 = yield* runGitText(target, ["rev-parse", "HEAD"]);
          expect(resultGitText40).toBe(mainSha);
          const errorLines41 = yield* TestConsole.errorLines;
          expect(A.join(A.filter(errorLines41, P.isString), "\n")).toContain(
            "Failed to fetch origin/main; using the existing tracking commit"
          );
        })
      )
    );

    it.effect("fails with a typed error when fetching fails and no tracking base exists", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* runGit(repoRoot, ["remote", "remove", "origin"]);
          const context = yield* resolveWorktreeContext(repoRoot);
          const error = yield* addWorktree(context, "missing-main", "feat/missing-main").pipe(Effect.flip);
          expect(error).toMatchObject({
            _tag: "WorktreeCommandError",
            message: expect.stringContaining("no usable tracking base exists"),
          });
          const exists42 = yield* fs.exists(path.join(context.worktreesRoot, "missing-main"));
          expect(exists42).toBe(false);
        })
      )
    );

    it.effect("refuses to add a second worktree at an occupied path", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const context = yield* resolveWorktreeContext(repoRoot);
          yield* addWorktree(context, "demo", defaultWorktreeBranch("demo"));
          const error = yield* addWorktree(context, "demo", defaultWorktreeBranch("demo")).pipe(Effect.flip);
          expect(error._tag).toBe("WorktreeExistsError");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("refuses archive retirement when the residue root is inside the target", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const name = "contained-residue";
          const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
          const nestedResidueRoot = path.join(targetPath, "residue");
          const configuredRoots = [
            { configured: targetPath, expected: targetPath },
            { configured: path.relative(path.resolve(), nestedResidueRoot), expected: nestedResidueRoot },
          ];

          yield* fs.writeFileString(path.join(targetPath, "README.md"), "# dirty\n");
          for (const configuredRoot of configuredRoots) {
            const configProvider = ConfigProvider.fromEnv({
              env: { BEEP_WORKTREE_RESIDUE_ROOT: configuredRoot.configured, HOME: context.worktreesRoot },
            });
            const error = yield* removalService
              .remove(
                WorktreeRemovalRequest.make({
                  name,
                  targetPath,
                  mainCheckout: context.mainCheckout,
                  branch: O.some(defaultWorktreeBranch(name)),
                  archive: true,
                  deleteBranch: false,
                  expectedHead: O.none(),
                })
              )
              .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider), Effect.flip);

            expect(error).toMatchObject({
              _tag: "WorktreePreservationError",
              path: configuredRoot.expected,
              step: "resolve-residue-root",
            });
            expect(error.message).toContain("Choose a path outside");
          }

          const exists43 = yield* fs.exists(targetPath);
          expect(exists43).toBe(true);
          const resultGitText44 = yield* runGitText(repoRoot, [
            "for-each-ref",
            "--format=%(refname)",
            "refs/archive/worktrees/contained-residue",
          ]);
          expect(resultGitText44).toBe("");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("refuses archive retirement when an initialized submodule has uncommitted work", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const name = "submodule-demo";
          const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
          const submoduleSource = path.join(path.dirname(repoRoot), "submodule-source");
          const submoduleRelativePath = path.join("vendor", "local");
          const submodulePath = path.join(targetPath, submoduleRelativePath);
          const residueBase = path.join(context.worktreesRoot, "submodule-residue");

          yield* fs.makeDirectory(submoduleSource);
          yield* initScratchRepo(submoduleSource);
          yield* runGit(targetPath, [
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "add",
            submoduleSource,
            submoduleRelativePath,
          ]);
          yield* runGit(targetPath, ["commit", "-am", "add local submodule"]);
          yield* fs.writeFileString(path.join(submodulePath, "README.md"), "# dirty submodule\n");

          const configProvider = ConfigProvider.fromEnv({
            env: { BEEP_WORKTREE_RESIDUE_ROOT: residueBase, HOME: context.worktreesRoot },
          });
          const error = yield* removalService
            .remove(
              WorktreeRemovalRequest.make({
                name,
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch(name)),
                archive: true,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider), Effect.flip);

          expect(error).toMatchObject({
            _tag: "WorktreePreservationError",
            path: submodulePath,
            step: "inspect-submodules",
          });
          expect(error.message).toContain(`Submodule ${submoduleRelativePath} has uncommitted work`);
          expect(error.message).toContain("commit or clean it");
          const exists45 = yield* fs.exists(targetPath);
          expect(exists45).toBe(true);
          const exists46 = yield* fs.exists(residueBase);
          expect(exists46).toBe(false);
          const resultGitText47 = yield* runGitText(repoRoot, [
            "for-each-ref",
            "--format=%(refname)",
            "refs/archive/worktrees/submodule-demo",
          ]);
          expect(resultGitText47).toBe("");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("archives a worktree whose raw name contains a space under a validated encoded ref", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const name = "space lane";
          const targetPath = path.join(context.worktreesRoot, name);
          const residueBase = path.join(context.worktreesRoot, "space-residue");

          yield* fs.makeDirectory(context.worktreesRoot, { recursive: true });
          yield* runGit(repoRoot, ["worktree", "add", "--detach", targetPath, "HEAD"]);
          yield* fs.writeFileString(path.join(targetPath, "README.md"), "# dirty\n");

          const receipt = yield* removalService
            .remove(
              WorktreeRemovalRequest.make({
                name,
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.none(),
                archive: true,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromEnv({
                  env: { BEEP_WORKTREE_RESIDUE_ROOT: residueBase, HOME: context.worktreesRoot },
                })
              )
            );
          const manifest = O.getOrThrow(receipt.manifest);

          expect(manifest.name).toBe("space lane");
          expect(manifest.archiveRef).toContain("refs/archive/worktrees/space-lane/");
          expect(manifest.repositoryHash).toMatch(/^[0-9a-f]{12}$/u);
          expect(path.basename(path.dirname(manifest.residueRoot))).toBe(`main-${manifest.repositoryHash}`);
          yield* runGit(repoRoot, ["check-ref-format", manifest.archiveRef]);
          const exists48 = yield* fs.exists(targetPath);
          expect(exists48).toBe(false);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("separates same-name residue from clones with the same basename", () =>
      withScratchRepo((firstRepoRoot) =>
        withScratchRepo((secondRepoRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const removalService = yield* WorktreeRemovalService;
            const firstContext = yield* resolveWorktreeContext(firstRepoRoot);
            const secondContext = yield* resolveWorktreeContext(secondRepoRoot);
            const name = "collision-demo";
            const firstTarget = yield* addWorktree(firstContext, name, defaultWorktreeBranch(name));
            const secondTarget = yield* addWorktree(secondContext, name, defaultWorktreeBranch(name));
            const residueBase = path.join(path.dirname(firstRepoRoot), "shared-residue");
            const configProvider = ConfigProvider.fromEnv({
              env: { BEEP_WORKTREE_RESIDUE_ROOT: residueBase, HOME: firstContext.worktreesRoot },
            });

            yield* fs.writeFileString(path.join(firstTarget, "README.md"), "# first dirty clone\n");
            yield* fs.writeFileString(path.join(secondTarget, "README.md"), "# second dirty clone\n");

            const firstReceipt = yield* removalService
              .remove(
                WorktreeRemovalRequest.make({
                  name,
                  targetPath: firstTarget,
                  mainCheckout: firstContext.mainCheckout,
                  branch: O.some(defaultWorktreeBranch(name)),
                  archive: true,
                  deleteBranch: false,
                  expectedHead: O.none(),
                })
              )
              .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider));
            const secondReceipt = yield* removalService
              .remove(
                WorktreeRemovalRequest.make({
                  name,
                  targetPath: secondTarget,
                  mainCheckout: secondContext.mainCheckout,
                  branch: O.some(defaultWorktreeBranch(name)),
                  archive: true,
                  deleteBranch: false,
                  expectedHead: O.none(),
                })
              )
              .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider));
            const firstManifest = O.getOrThrow(firstReceipt.manifest);
            const secondManifest = O.getOrThrow(secondReceipt.manifest);

            expect(firstManifest.repositoryHash).not.toBe(secondManifest.repositoryHash);
            expect(firstManifest.residueRoot).not.toBe(secondManifest.residueRoot);
            expect(path.basename(path.dirname(firstManifest.residueRoot))).toBe(`main-${firstManifest.repositoryHash}`);
            expect(path.basename(path.dirname(secondManifest.residueRoot))).toBe(
              `main-${secondManifest.repositoryHash}`
            );
          })
        )
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("archives dirty and unpushed residue before removal and leaves clean removal residue-free", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const targetPath = yield* addWorktree(context, "archive-demo", defaultWorktreeBranch("archive-demo"));

          yield* fs.writeFileString(path.join(targetPath, "README.md"), "# committed lane change\n");
          yield* runGit(targetPath, ["add", "README.md"]);
          yield* runGit(targetPath, ["commit", "-m", "lane commit"]);
          const oldHead = yield* runGitText(targetPath, ["rev-parse", "HEAD"]);
          yield* fs.writeFileString(path.join(targetPath, "README.md"), "# working tree change\n");
          yield* fs.makeDirectory(path.join(targetPath, "notes"));
          yield* fs.writeFileString(path.join(targetPath, "notes", "recovery.txt"), "recover me\n");

          const doctorBeforeRemoval = yield* resolveWorktreeContext(repoRoot).pipe(
            Effect.flatMap(worktreeDoctorReportForContext)
          );
          const archiveDoctorEntry = A.findFirst(doctorBeforeRemoval.entries, (entry) => entry.path === targetPath);
          expect(O.getOrThrow(archiveDoctorEntry).unpushed).toBe(true);
          expect(O.getOrThrow(archiveDoctorEntry).clean).toBe(false);

          const residueBase = path.join(context.worktreesRoot, "test-residue");
          const configProvider = ConfigProvider.fromEnv({
            env: { BEEP_WORKTREE_RESIDUE_ROOT: residueBase, HOME: context.worktreesRoot },
          });
          const receipt = yield* removalService
            .remove(
              WorktreeRemovalRequest.make({
                name: "archive-demo",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch("archive-demo")),
                archive: true,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider));

          expect(receipt.reason).toBe("dirty+unpushed");
          const manifest = O.getOrThrow(receipt.manifest);
          const repositoryResidueRoot = path.dirname(manifest.residueRoot);
          expect(path.basename(repositoryResidueRoot)).toBe(`main-${manifest.repositoryHash}`);
          const resultGitText49 = yield* runGitText(repoRoot, ["rev-parse", manifest.archiveRef]);
          expect(resultGitText49).toBe(oldHead);
          const exists50 = yield* fs.exists(targetPath);
          expect(exists50).toBe(false);
          const readFileString51 = yield* fs.readFileString(
            path.join(manifest.residueRoot, "untracked", "notes", "recovery.txt")
          );
          expect(readFileString51).toBe("recover me\n");
          const persistedManifest = yield* fs
            .readFileString(path.join(manifest.residueRoot, "manifest.json"))
            .pipe(Effect.flatMap(decodeResidueManifest));
          expect(persistedManifest).toEqual(manifest);

          const restoredPath = path.join(context.worktreesRoot, "restored-demo");
          yield* runGit(repoRoot, ["worktree", "add", "--detach", restoredPath, manifest.archiveRef]);
          yield* runGit(restoredPath, ["apply", O.getOrThrow(manifest.patchPath)]);
          const readFileString52 = yield* fs.readFileString(path.join(restoredPath, "README.md"));
          expect(readFileString52).toBe("# working tree change\n");

          const cleanPath = yield* addWorktree(context, "clean-demo", defaultWorktreeBranch("clean-demo"));
          const beforeCleanRemoval = yield* fs.readDirectory(repositoryResidueRoot);
          const cleanReceipt = yield* removalService
            .remove(
              WorktreeRemovalRequest.make({
                name: "clean-demo",
                targetPath: cleanPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch("clean-demo")),
                archive: true,
                deleteBranch: true,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider));
          const afterCleanRemoval = yield* fs.readDirectory(repositoryResidueRoot);

          expect(cleanReceipt.reason).toBe("clean");
          expect(O.isNone(cleanReceipt.manifest)).toBe(true);
          expect(cleanReceipt.branchDeleted).toBe(true);
          const exists53 = yield* fs.exists(cleanPath);
          expect(exists53).toBe(false);
          expect(afterCleanRemoval).toEqual(beforeCleanRemoval);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "60 seconds" })((it) => {
    // One kit member fails; every other member is the real `Git`, so the archive flow runs as built.
    const kitFailures = [
      {
        name: "archive-ref-refused",
        member: "updateRef",
        error: GitCommandError.make({ kind: "refused", args: [], cwd: "/", stderr: "", detail: "bad refname" }),
        step: "create-archive-ref",
        message: "was not accepted by git check-ref-format",
      },
      {
        name: "archive-ref-lost",
        member: "updateRef",
        error: GitCommandError.make({
          kind: "failed",
          args: [],
          cwd: "/",
          exitCode: 128,
          stderr: "reference already exists",
        }),
        step: "create-archive-ref",
        message: "Could not create archive ref",
      },
      {
        name: "count-unparseable",
        member: "revListCount",
        error: GitCommandError.make({
          kind: "failed",
          args: [],
          cwd: "/",
          stderr: "",
          detail: "unparseable rev-list count output: x",
        }),
        step: "inspect-origin-main",
        message: "Git returned an invalid commit count.",
      },
    ] as const;
    for (const failure of kitFailures) {
      it.effect(
        `folds a kit ${failure.member} failure onto the ${failure.step} preservation error (${failure.name})`,
        () =>
          withScratchRepo((repoRoot) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const context = yield* resolveWorktreeContext(repoRoot);
              const targetPath = yield* addWorktree(context, failure.name, defaultWorktreeBranch(failure.name));
              yield* fs.writeFileString(path.join(targetPath, "dirty.txt"), "dirty\n");
              const real = yield* Git;
              const failing = Git.makeTest({ ...real, [failure.member]: () => Effect.fail(failure.error) });
              const failed = yield* removeArchivedLane(context, failure.name, targetPath).pipe(
                Effect.provideServiceEffect(
                  WorktreeRemovalService,
                  WorktreeRemovalServiceLive.pipe(
                    Layer.fresh,
                    Layer.provide(
                      Layer.merge(Layer.succeed(Git, failing), Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))
                    ),
                    Layer.build,
                    Effect.map(Context.get(WorktreeRemovalService))
                  )
                ),
                Effect.flip
              );
              expect(failed).toMatchObject({ _tag: "WorktreePreservationError", step: failure.step });
              expect(failed.message).toContain(failure.message);
              // The fenced checkout is renamed back, so nothing was lost.
              const dirty = yield* fs.readFileString(path.join(targetPath, "dirty.txt"));
              expect(dirty).toBe("dirty\n");
            })
          )
      );
    }
  });

  it.layer(testLayer, { timeout: "60 seconds" })((it) => {
    for (const failure of ["second-entry", "manifest"]) {
      it.effect(`restores every material entry after a ${failure} failure without a manifest`, () =>
        withScratchRepo((repoRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const context = yield* resolveWorktreeContext(repoRoot);
            yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
            const name = `rollback-${failure}`;
            const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
            yield* fs.makeDirectory(path.join(targetPath, ".beep"), { recursive: true });
            yield* fs.writeFileString(path.join(targetPath, ".beep", "notes.txt"), "notes\n");
            yield* fs.symlink("../missing-cache", path.join(targetPath, ".beep", "cache"));
            const injected = (method: string, target: string) =>
              Effect.fail(
                PlatformError.systemError({
                  _tag: "PermissionDenied",
                  module: "FileSystem",
                  method,
                  pathOrDescriptor: target,
                })
              );
            const faultyFs = FileSystem.FileSystem.of({
              ...fs,
              rename: Effect.fn("WorktreeCommandTest.injectRename")((source, target) =>
                failure === "second-entry" && Str.endsWith("/beep-material/notes.txt")(target)
                  ? injected("rename", target)
                  : fs.rename(source, target)
              ),

              writeFileString: Effect.fn("WorktreeCommandTest.injectManifest")((target, content, options) =>
                failure === "manifest" && Str.endsWith("/manifest.json")(target)
                  ? fs
                      .writeFileString(target, "partial manifest")
                      .pipe(Effect.andThen(injected("writeFileString", target)))
                  : fs.writeFileString(target, content, options)
              ),
            });
            const failed = yield* removeArchivedLane(context, name, targetPath).pipe(
              Effect.provideServiceEffect(
                WorktreeRemovalService,
                WorktreeRemovalServiceLive.pipe(
                  Layer.fresh,
                  Layer.provide(
                    Layer.provideMerge(
                      Git.layer,
                      Layer.mergeAll(
                        NodeServices.layer,
                        NodeCrypto.layer,
                        Layer.succeed(FileSystem.FileSystem, faultyFs)
                      )
                    )
                  ),
                  Layer.build,
                  Effect.map(Context.get(WorktreeRemovalService))
                )
              ),
              Effect.flip
            );
            expect(failed.message).toContain(failure === "manifest" ? "Could not write" : "Could not move");
            const cacheLink = yield* fs.readLink(path.join(targetPath, ".beep", "cache"));
            expect(cacheLink).toBe("../missing-cache");
            const notes = yield* fs.readFileString(path.join(targetPath, ".beep", "notes.txt"));
            expect(notes).toBe("notes\n");
            const toplevel = yield* runGitText(targetPath, ["rev-parse", "--show-toplevel"]);
            expect(toplevel).toContain(targetPath);
            const residue = yield* fs.readDirectory(path.join(context.worktreesRoot, "test-residue"), {
              recursive: true,
            });
            expect(A.some(residue, Str.endsWith("/manifest.json"))).toBe(false);
            expect(A.some(residue, Str.includes("/beep-material/"))).toBe(false);
          })
        )
      );
    }

    for (const rollbackFails of [false, true]) {
      it.effect(`restores all possible entries after a post-move change (rollback fails: ${rollbackFails})`, () =>
        withScratchRepo((repoRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const context = yield* resolveWorktreeContext(repoRoot);
            yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
            const name = rollbackFails ? "rollback-partial" : "rollback-changed";
            const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
            yield* fs.makeDirectory(path.join(targetPath, ".beep"), { recursive: true });
            for (const entry of ["a.txt", "b.txt", "c.txt"]) {
              yield* fs.writeFileString(path.join(targetPath, ".beep", entry), entry);
            }
            const faultyFs = FileSystem.FileSystem.of({
              ...fs,
              rename: Effect.fn("WorktreeCommandTest.injectPostMoveChange")(function* (source, target) {
                if (rollbackFails && Str.endsWith("/beep-material/b.txt")(source)) {
                  return yield* PlatformError.systemError({
                    _tag: "PermissionDenied",
                    module: "FileSystem",
                    method: "rename",
                    pathOrDescriptor: source,
                  });
                }
                yield* fs.rename(source, target);
                if (Str.endsWith("/beep-material/b.txt")(target)) {
                  yield* fs.writeFileString(target, "b.txt appended during capture");
                }
              }),
            });
            const failed = yield* removeArchivedLane(context, name, targetPath).pipe(
              Effect.provideServiceEffect(
                WorktreeRemovalService,
                WorktreeRemovalServiceLive.pipe(
                  Layer.fresh,
                  Layer.provide(
                    Layer.provideMerge(
                      Git.layer,
                      Layer.mergeAll(
                        NodeServices.layer,
                        NodeCrypto.layer,
                        Layer.succeed(FileSystem.FileSystem, faultyFs)
                      )
                    )
                  ),
                  Layer.build,
                  Effect.map(Context.get(WorktreeRemovalService))
                )
              ),
              Effect.exit
            );
            const isFailure = Exit.isFailure(failed);
            assertTrue(isFailure);
            if (!isFailure) return;
            const message = Cause.pretty(failed.cause);
            // Reap/retire render the primary failure message rather than Cause.pretty.
            const primary = yield* failed.cause.pipe(Effect.failCause, Effect.result);
            if (Result.isFailure(primary) && rollbackFails) {
              expect(primary.failure.message).toContain("b.txt");
              expect(primary.failure.message).toContain("beep-material");
            }
            expect(message).toContain("does not match its source");
            expect(Str.includes("Could not roll back the moved material")(message)).toBe(rollbackFails);
            const readFileString56 = yield* fs.readFileString(path.join(targetPath, ".beep", "a.txt"));
            expect(readFileString56).toBe("a.txt");
            const readFileString57 = yield* fs.readFileString(path.join(targetPath, ".beep", "c.txt"));
            expect(readFileString57).toBe("c.txt");
            const residueRoot = path.join(context.worktreesRoot, "test-residue");
            const residue = yield* fs.readDirectory(residueRoot, { recursive: true });
            expect(A.some(residue, Str.endsWith("/manifest.json"))).toBe(false);
            const archived = A.filter(residue, Str.endsWith("/beep-material/b.txt"));
            if (rollbackFails) {
              expect(archived).toHaveLength(1);
              const readFileString58 = yield* fs.readFileString(path.join(residueRoot, O.getOrThrow(A.head(archived))));
              expect(readFileString58).toBe("b.txt appended during capture");
              const exists59 = yield* fs.exists(path.join(targetPath, ".beep", "b.txt"));
              expect(exists59).toBe(false);
            } else {
              const readFileString60 = yield* fs.readFileString(path.join(targetPath, ".beep", "b.txt"));
              expect(readFileString60).toBe("b.txt appended during capture");
              expect(A.some(residue, Str.includes("/beep-material"))).toBe(false);
            }
          })
        )
      );
    }

    it.effect("hashes material incrementally without reading whole files", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
          const name = "material-stream";
          const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
          yield* fs.makeDirectory(path.join(targetPath, ".beep"), { recursive: true });
          const content = Str.repeat(256 * 1024)("x");
          yield* fs.writeFileString(path.join(targetPath, ".beep", "notes.txt"), content);
          const streamedBytes = yield* Ref.make(0);
          const faultyFs = FileSystem.FileSystem.of({
            ...fs,
            readFile: Effect.fn("WorktreeCommandTest.refuseWholeFileRead")((target) =>
              Str.includes("/.beep/")(target) || Str.includes("/beep-material/")(target)
                ? Effect.fail(
                    PlatformError.systemError({
                      _tag: "PermissionDenied",
                      module: "FileSystem",
                      method: "readFile",
                      pathOrDescriptor: target,
                    })
                  )
                : fs.readFile(target)
            ),
            stream: (target, options) =>
              fs
                .stream(target, options)
                .pipe(Stream.tap((chunk) => Ref.update(streamedBytes, (bytes) => bytes + chunk.byteLength))),
          });
          const receipt = yield* removeArchivedLane(context, name, targetPath).pipe(
            Effect.provideServiceEffect(
              WorktreeRemovalService,
              WorktreeRemovalServiceLive.pipe(
                Layer.fresh,
                Layer.provide(
                  Layer.provideMerge(
                    Git.layer,
                    Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, Layer.succeed(FileSystem.FileSystem, faultyFs))
                  )
                ),
                Layer.build,
                Effect.map(Context.get(WorktreeRemovalService))
              )
            )
          );
          const manifest = O.getOrThrow(receipt.manifest);
          expect(O.getOrThrow(A.head(manifest.materialEntries)).bytes).toBe(content.length);
          const got = yield* Ref.get(streamedBytes);
          expect(got).toBe(content.length * 2);
          const readFileString61 = yield* fs.readFileString(
            path.join(manifest.residueRoot, "beep-material", "notes.txt")
          );
          expect(readFileString61).toBe(content);
        })
      )
    );

    it.effect("preserves a clean lane's git-ignored .beep material and restores it as the exact inverse", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          // `.beep/` is git-ignored, as in the repository, so none of it is untracked residue.
          yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");

          const retireWithMaterial = Effect.fnUntraced(function* (name: string, env: Record<string, string>) {
            const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
            const report = path.join(targetPath, ".beep", "fallow", "report.json");
            yield* fs.makeDirectory(path.dirname(report), { recursive: true });
            yield* fs.writeFileString(report, '{"findings":[]}\n');
            yield* fs.makeDirectory(path.join(targetPath, ".beep", "yeet", "jobs"), { recursive: true });
            yield* fs.writeFileString(path.join(targetPath, ".beep", "yeet", "jobs", "job.log"), "disposable\n");
            for (const entry of ["qa", "ci", "run", "qualification-view", "active-worktree.json", "worker.pid"]) {
              yield* fs.writeFileString(path.join(targetPath, ".beep", entry), "disposable\n");
            }
            const sourceInode = (yield* fs.stat(report)).ino;
            const receipt = yield* removalService
              .remove(
                WorktreeRemovalRequest.make({
                  name,
                  targetPath,
                  mainCheckout: context.mainCheckout,
                  branch: O.some(defaultWorktreeBranch(name)),
                  archive: true,
                  deleteBranch: true,
                  expectedHead: O.none(),
                })
              )
              .pipe(
                Effect.provideService(
                  ConfigProvider.ConfigProvider,
                  ConfigProvider.fromEnv({
                    env: {
                      BEEP_WORKTREE_RESIDUE_ROOT: path.join(context.worktreesRoot, "test-residue"),
                      HOME: context.worktreesRoot,
                      ...env,
                    },
                  })
                )
              );
            return { receipt, sourceInode, targetPath };
          });

          // A clean lane still gets a residue root, because its ignored material would otherwise be deleted.
          const moved = yield* retireWithMaterial("material-demo", {});
          expect(moved.receipt.reason).toBe("clean");
          const manifest = O.getOrThrow(moved.receipt.manifest);
          expect(manifest.untrackedFiles).toEqual([]);
          expect(A.map(manifest.materialEntries, ({ name, files, bytes }) => [name, files, bytes])).toEqual([
            ["fallow", 1, 16],
          ]);
          const archived = path.join(manifest.residueRoot, "beep-material", "fallow", "report.json");
          const readFileString62 = yield* fs.readFileString(archived);
          expect(readFileString62).toBe('{"findings":[]}\n');
          // Within the rename cap and on one filesystem the entry is moved, not copied.
          expect((yield* fs.stat(archived)).ino).toEqual(moved.sourceInode);
          const exists63 = yield* fs.exists(path.join(manifest.residueRoot, "beep-material", "yeet"));
          expect(exists63).toBe(false);
          const exists64 = yield* fs.exists(moved.targetPath);
          expect(exists64).toBe(false);
          const persisted = yield* fs
            .readFileString(path.join(manifest.residueRoot, "manifest.json"))
            .pipe(Effect.flatMap(decodeResidueManifest));
          expect(persisted.materialEntries).toEqual(manifest.materialEntries);

          // Restore is the exact inverse: the entry returns under its recorded digest, and a second restore is refused.
          const restorePath = path.join(context.worktreesRoot, "material-restored");
          yield* runGit(repoRoot, ["worktree", "add", "--detach", restorePath, manifest.archiveRef]);
          const lines = yield* collectRemovalReceiptLines(moved.receipt, true);
          expect(A.some(lines, Str.includes("bun run beep worktree restore-material"))).toBe(true);
          yield* Command.runWith(worktreeCommand, { version: "0.0.0" })([
            "restore-material",
            manifest.residueRoot,
            restorePath,
          ]);
          const readFileString65 = yield* fs.readFileString(path.join(restorePath, ".beep", "fallow", "report.json"));
          expect(readFileString65).toBe('{"findings":[]}\n');
          const exists66 = yield* fs.exists(path.join(manifest.residueRoot, "beep-material", "fallow"));
          expect(exists66).toBe(false);
          const again = yield* Effect.flip(restoreBeepMaterial(manifest, restorePath));
          expect(again.message).toContain("already exists");

          // Above the cap the entry is copied and verified, so the archive holds a new inode.
          const copied = yield* retireWithMaterial("material-copy-demo", {
            BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES: "1",
          });
          const copiedManifest = O.getOrThrow(copied.receipt.manifest);
          const copiedReport = path.join(copiedManifest.residueRoot, "beep-material", "fallow", "report.json");
          const readFileString67 = yield* fs.readFileString(copiedReport);
          expect(readFileString67).toBe('{"findings":[]}\n');
          expect((yield* fs.stat(copiedReport)).ino).not.toEqual(copied.sourceInode);
          expect(A.map(copiedManifest.materialEntries, ({ digest }) => digest)).toEqual(
            A.map(manifest.materialEntries, ({ digest }) => digest)
          );
        })
      )
    );

    it.effect("preserves file, symlink and FIFO material verbatim by rename and by verified copy", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
          const seed = Effect.fnUntraced(function* (name: string, withFifo: boolean) {
            const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
            const beep = path.join(targetPath, ".beep");
            yield* fs.makeDirectory(beep, { recursive: true });
            yield* fs.writeFileString(path.join(beep, "notes.txt"), "n\n");
            yield* fs.symlink("../shared-cache", path.join(beep, "cache"));
            if (withFifo) {
              // The file puts the entry over a 1-byte cap, so copy mode reaches the FIFO.
              yield* fs.makeDirectory(path.join(beep, "pipes"));
              yield* fs.writeFileString(path.join(beep, "pipes", "note.txt"), "p\n");
              yield* makeFifo(path.join(beep, "pipes", "fifo"));
            }
            return targetPath;
          });

          // Renamed: a top-level file, a relative symbolic link and a FIFO survive, and restore inverts them.
          const renamedLane = yield* seed("material-kinds", true);
          const renamed = O.getOrThrow((yield* removeArchivedLane(context, "material-kinds", renamedLane)).manifest);
          expect(A.map(renamed.materialEntries, ({ name }) => name)).toEqual(["cache", "notes.txt", "pipes"]);
          const material = path.join(renamed.residueRoot, "beep-material");
          const readLink68 = yield* fs.readLink(path.join(material, "cache"));
          expect(readLink68).toBe("../shared-cache");
          expect((yield* fs.stat(path.join(material, "pipes", "fifo"))).type).toBe("FIFO");
          const restorePath = path.join(context.worktreesRoot, "material-kinds-restored");
          yield* runGit(repoRoot, ["worktree", "add", "--detach", restorePath, renamed.archiveRef]);
          yield* restoreBeepMaterial(renamed, restorePath);
          const readLink69 = yield* fs.readLink(path.join(restorePath, ".beep", "cache"));
          expect(readLink69).toBe("../shared-cache");
          const readFileString70 = yield* fs.readFileString(path.join(restorePath, ".beep", "notes.txt"));
          expect(readFileString70).toBe("n\n");

          // Copied (cap of 1 byte): the relative link is kept verbatim, not rewritten as an absolute path.
          const copiedLane = yield* seed("material-copy-kinds", false);
          const copied = O.getOrThrow(
            (yield* removeArchivedLane(context, "material-copy-kinds", copiedLane, {
              BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES: "1",
            })).manifest
          );
          const readLink71 = yield* fs.readLink(path.join(copied.residueRoot, "beep-material", "cache"));
          expect(readLink71).toBe("../shared-cache");

          // A special file cannot be copied, so a copy-mode retirement refuses and the lane stays in place.
          const fifoLane = yield* seed("material-copy-fifo", true);
          const refused = yield* Effect.flip(
            removeArchivedLane(context, "material-copy-fifo", fifoLane, {
              BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES: "1",
            })
          );
          expect(refused.message).toContain("Refused to copy the special file");
          expect((yield* fs.stat(path.join(fifoLane, ".beep", "pipes", "fifo"))).type).toBe("FIFO");
          const readLink72 = yield* fs.readLink(path.join(fifoLane, ".beep", "cache"));
          expect(readLink72).toBe("../shared-cache");
          const readFileString73 = yield* fs.readFileString(path.join(fifoLane, ".beep", "notes.txt"));
          expect(readFileString73).toBe("n\n");
        })
      )
    );

    it.effect("refuses a material restore once its archive no longer matches the manifest", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep/\n");
          const retire = Effect.fnUntraced(function* (name: string) {
            const targetPath = yield* addWorktree(context, name, defaultWorktreeBranch(name));
            yield* fs.makeDirectory(path.join(targetPath, ".beep", "fallow"), { recursive: true });
            yield* fs.writeFileString(path.join(targetPath, ".beep", "fallow", "report.json"), "original\n");
            yield* fs.makeDirectory(path.join(targetPath, ".beep", "quality"), { recursive: true });
            yield* fs.writeFileString(path.join(targetPath, ".beep", "quality", "report.json"), "original\n");
            const manifest = O.getOrThrow((yield* removeArchivedLane(context, name, targetPath)).manifest);
            const restorePath = path.join(context.worktreesRoot, `${name}-restored`);
            yield* runGit(repoRoot, ["worktree", "add", "--detach", restorePath, manifest.archiveRef]);
            return { manifest, restorePath, archived: path.join(manifest.residueRoot, "beep-material", "quality") };
          });

          const tampered = yield* retire("material-tampered");
          yield* fs.writeFileString(path.join(tampered.archived, "report.json"), "changed\n");
          const mismatch = yield* Effect.flip(restoreBeepMaterial(tampered.manifest, tampered.restorePath));
          expect(mismatch.message).toContain("no longer matches its manifest");
          const readFileString74 = yield* fs.readFileString(path.join(tampered.archived, "report.json"));
          expect(readFileString74).toBe("changed\n");
          const exists75 = yield* fs.exists(path.join(tampered.restorePath, ".beep", "fallow"));
          expect(exists75).toBe(false);
          const readFileString76 = yield* fs.readFileString(
            path.join(tampered.manifest.residueRoot, "beep-material", "fallow", "report.json")
          );
          expect(readFileString76).toBe("original\n");
          const errorLines77 = yield* TestConsole.errorLines;
          const beforeErrors = A.length(errorLines77);
          const cliMismatch = yield* Effect.flip(
            Command.runWith(worktreeCommand, { version: "0.0.0" })([
              "restore-material",
              tampered.manifest.residueRoot,
              tampered.restorePath,
            ])
          );
          expect(cliMismatch.message).toContain("no longer matches its manifest");
          const errorLines78 = yield* TestConsole.errorLines;
          expect(A.join(A.filter(A.drop(errorLines78, beforeErrors), P.isString), "\n")).toContain(cliMismatch.message);
          const readFileString79 = yield* fs.readFileString(path.join(tampered.archived, "report.json"));
          expect(readFileString79).toBe("changed\n");

          const missing = yield* retire("material-missing");
          yield* fs.remove(missing.archived, { recursive: true });
          const unreadable = yield* Effect.flip(restoreBeepMaterial(missing.manifest, missing.restorePath));
          expect(unreadable.message).toContain("Could not read");

          const badCap = yield* Effect.flip(
            restoreBeepMaterial(tampered.manifest, tampered.restorePath).pipe(
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromEnv({ env: { BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES: "not-a-number" } })
              )
            )
          );
          expect(badCap.message).toContain("Could not read BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES");

          // A manifest written before material was preserved restores nothing.
          const legacy = WorktreeResidueManifest.make({ ...tampered.manifest, materialEntries: [] });
          const restoreBeepMaterial80 = yield* restoreBeepMaterial(legacy, path.join(context.worktreesRoot, "absent"));
          expect(restoreBeepMaterial80).toEqual([]);
        })
      )
    );

    it.effect("refuses an archive retirement whose .beep cannot be listed or whose rename cap is malformed", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          yield* fs.writeFileString(path.join(repoRoot, ".git", "info", "exclude"), ".beep\n");

          const fileLane = yield* addWorktree(
            context,
            "material-beep-file",
            defaultWorktreeBranch("material-beep-file")
          );
          yield* fs.writeFileString(path.join(fileLane, ".beep"), "not a directory\n");
          const unlisted = yield* Effect.flip(removeArchivedLane(context, "material-beep-file", fileLane));
          expect(unlisted.message).toContain("Could not list the worktree's .beep directory");
          const exists81 = yield* fs.exists(path.join(fileLane, ".beep"));
          expect(exists81).toBe(true);

          const capLane = yield* addWorktree(context, "material-bad-cap", defaultWorktreeBranch("material-bad-cap"));
          yield* fs.makeDirectory(path.join(capLane, ".beep", "fallow"), { recursive: true });
          yield* fs.writeFileString(path.join(capLane, ".beep", "fallow", "report.json"), "kept\n");
          const badCap = yield* Effect.flip(
            removeArchivedLane(context, "material-bad-cap", capLane, {
              BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES: "nope",
            })
          );
          expect(badCap.message).toContain("Could not read BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES");
          const readFileString82 = yield* fs.readFileString(path.join(capLane, ".beep", "fallow", "report.json"));
          expect(readFileString82).toBe("kept\n");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("retires a lane whose upstream was pruned after merge and still preserves unpushed commits", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const configProvider = residueConfigProvider(context.worktreesRoot);
          const removeArchived = (name: string, targetPath: string) =>
            removalService
              .remove(
                WorktreeRemovalRequest.make({
                  name,
                  targetPath,
                  mainCheckout: context.mainCheckout,
                  branch: O.some(defaultWorktreeBranch(name)),
                  archive: true,
                  deleteBranch: false,
                  expectedHead: O.none(),
                })
              )
              .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider));
          const doctorUnpushed = (targetPath: string) =>
            resolveWorktreeContext(repoRoot).pipe(
              Effect.flatMap(worktreeDoctorReportForContext),
              Effect.map(
                (report) => O.getOrThrow(A.findFirst(report.entries, (entry) => entry.path === targetPath)).unpushed
              )
            );
          // GitHub deletes the head branch after the merge; the next `git fetch --prune`
          // drops the remote-tracking ref while branch configuration keeps naming it.
          const pruneUpstream = Effect.fn(function* (targetPath: string, branch: string) {
            yield* runGit(repoRoot, ["push", "origin", "--delete", branch]);
            yield* runGit(repoRoot, ["fetch", "--prune", "origin"]);
            const resultGitText83 = yield* runGitText(targetPath, [
              "for-each-ref",
              "--format=%(upstream)",
              `refs/heads/${branch}`,
            ]);
            expect(resultGitText83).toBe(`refs/remotes/origin/${branch}`);
            const resultGitText84 = yield* runGitText(targetPath, ["for-each-ref", `refs/remotes/origin/${branch}`]);
            expect(resultGitText84).toBe("");
          });

          const mergedBranch = defaultWorktreeBranch("merged-lane");
          const mergedPath = yield* addWorktree(context, "merged-lane", mergedBranch);
          yield* runGit(mergedPath, ["push", "--set-upstream", "origin", mergedBranch]);
          const doctorUnpushed85 = yield* doctorUnpushed(mergedPath);
          expect(doctorUnpushed85).toBe(false);
          yield* pruneUpstream(mergedPath, mergedBranch);
          const doctorUnpushed86 = yield* doctorUnpushed(mergedPath);
          expect(doctorUnpushed86).toBe(false);

          const mergedReceipt = yield* removeArchived("merged-lane", mergedPath);

          expect(mergedReceipt.reason).toBe("clean");
          expect(O.isNone(mergedReceipt.manifest)).toBe(true);
          expect(O.getOrThrow(mergedReceipt.unpushedInspection)).toEqual(
            WorktreeUnpushedInspection.make({
              unpushed: false,
              baseRange: "origin/main..HEAD",
              upstream: {
                _tag: "pruned",
                ref: `refs/remotes/origin/${mergedBranch}`,
                verdict: { _tag: "ancestor-of-base", base: "origin/main" },
              },
            })
          );
          const exists87 = yield* fs.exists(mergedPath);
          expect(exists87).toBe(false);

          // The default branch comes from origin/HEAD, not a hardcoded main.
          yield* runGit(repoRoot, ["branch", "trunk", "main"]);
          yield* runGit(repoRoot, ["push", "origin", "trunk"]);
          yield* runGit(repoRoot, ["remote", "set-head", "origin", "trunk"]);
          const unpushedBranch = defaultWorktreeBranch("unpushed-lane");
          const unpushedPath = yield* addWorktree(context, "unpushed-lane", unpushedBranch);
          yield* runGit(unpushedPath, ["push", "--set-upstream", "origin", unpushedBranch]);
          yield* fs.writeFileString(path.join(unpushedPath, "README.md"), "# unpushed lane change\n");
          yield* runGit(unpushedPath, ["commit", "-am", "unpushed lane commit"]);
          const unpushedHead = yield* runGitText(unpushedPath, ["rev-parse", "HEAD"]);
          yield* pruneUpstream(unpushedPath, unpushedBranch);
          const doctorUnpushed88 = yield* doctorUnpushed(unpushedPath);
          expect(doctorUnpushed88).toBe(true);

          const unpushedReceipt = yield* removeArchived("unpushed-lane", unpushedPath);
          const manifest = O.getOrThrow(unpushedReceipt.manifest);

          expect(unpushedReceipt.reason).toBe("unpushed-commits");
          const resultGitText89 = yield* runGitText(repoRoot, ["rev-parse", manifest.archiveRef]);
          expect(resultGitText89).toBe(unpushedHead);
          expect(O.getOrThrow(unpushedReceipt.unpushedInspection)).toEqual(
            WorktreeUnpushedInspection.make({
              unpushed: true,
              baseRange: "origin/trunk..HEAD",
              upstream: {
                _tag: "pruned",
                ref: `refs/remotes/origin/${unpushedBranch}`,
                verdict: { _tag: "unverified" },
              },
            })
          );
          // The manifest records the same upstream state the residue decision was made under.
          expect(manifest.upstream).toEqual(O.getOrThrow(unpushedReceipt.unpushedInspection).upstream);
          const persistedManifest = yield* fs
            .readFileString(path.join(manifest.residueRoot, "manifest.json"))
            .pipe(Effect.flatMap(decodeResidueManifest));
          expect(persistedManifest.upstream).toEqual(manifest.upstream);
          const collectRemovalReceiptLines90 = yield* collectRemovalReceiptLines(unpushedReceipt, true);
          expect(collectRemovalReceiptLines90).toContain(
            `  upstream: refs/remotes/origin/${unpushedBranch} no longer resolves (pruned); unpushed commits were counted against origin/trunk..HEAD instead; tip not proven pushed`
          );
          const exists91 = yield* fs.exists(unpushedPath);
          expect(exists91).toBe(false);

          // A dangling origin/HEAD names no default branch, so the probe falls back to main
          // instead of archiving a merged lane as unpushed.
          yield* runGit(repoRoot, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/gone"]);
          const danglingBranch = defaultWorktreeBranch("dangling-lane");
          const danglingPath = yield* addWorktree(context, "dangling-lane", danglingBranch);
          yield* runGit(danglingPath, ["push", "--set-upstream", "origin", danglingBranch]);
          yield* pruneUpstream(danglingPath, danglingBranch);

          const danglingReceipt = yield* removeArchived("dangling-lane", danglingPath);

          expect(danglingReceipt.reason).toBe("clean");
          expect(O.isNone(danglingReceipt.manifest)).toBe(true);
          expect(O.getOrThrow(danglingReceipt.unpushedInspection).baseRange).toBe("origin/main..HEAD");
          const exists92 = yield* fs.exists(danglingPath);
          expect(exists92).toBe(false);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("records the merged pull request that proves a pruned-upstream tip was pushed", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          const branch = defaultWorktreeBranch("squash-merged-lane");
          const targetPath = yield* addWorktree(context, "squash-merged-lane", branch);
          yield* fs.writeFileString(path.join(targetPath, "README.md"), "# squash-merged lane\n");
          yield* runGit(targetPath, ["commit", "-am", "squash-merged lane commit"]);
          const head = yield* runGitText(targetPath, ["rev-parse", "HEAD"]);
          // Branch configuration still names the upstream, but the ref was never fetched.
          yield* runGit(targetPath, ["config", `branch.${branch}.remote`, "origin"]);
          yield* runGit(targetPath, ["config", `branch.${branch}.merge`, `refs/heads/${branch}`]);

          const probeCalls = yield* Ref.make(0);
          // The probe answers only for the exact branch and head the service must ask about.
          const probe = Layer.succeed(
            WorktreeMergedPullRequestProbe,
            WorktreeMergedPullRequestProbe.of({
              mergedAtHead: Effect.fn("WorktreeMergedPullRequestProbe.mergedAtHead")((_cwd, askedBranch, askedHead) =>
                Effect.succeed(
                  Str.Equivalence(askedBranch, branch) && Str.Equivalence(askedHead, head)
                    ? PosInt.makeOption(1098)
                    : O.none()
                ).pipe(Effect.tap(() => Ref.update(probeCalls, (count) => count + 1)))
              ),
            })
          );
          const receipt = yield* Effect.gen(function* () {
            const removalService = yield* WorktreeRemovalService;
            const hasUnpushedCommits93 = yield* removalService.hasUnpushedCommits(targetPath, O.some(branch));
            expect(hasUnpushedCommits93).toBe(true);
            const got94 = yield* Ref.get(probeCalls);
            expect(got94).toBe(0);
            return yield* removalService.remove(
              WorktreeRemovalRequest.make({
                name: "squash-merged-lane",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(branch),
                archive: true,
                deleteBranch: true,
                expectedHead: O.none(),
              })
            );
          }).pipe(
            // The enclosing layer already contains the live probe. Build a fresh removal
            // service so this invocation captures the stub probe instead.
            Effect.provideServiceEffect(
              WorktreeRemovalService,
              WorktreeRemovalServiceLayer.pipe(
                Layer.fresh,
                Layer.provide([platformLayer, probe, AttemptJournalStore.layer]),
                Layer.build,
                Effect.map(Context.get(WorktreeRemovalService))
              )
            ),
            Effect.provideService(ConfigProvider.ConfigProvider, residueConfigProvider(context.worktreesRoot))
          );

          const got95 = yield* Ref.get(probeCalls);
          expect(got95).toBe(1);
          // A squash merge leaves the tip off origin/main, so the commits are still
          // archived; the manifest and receipt record which pull request proved them pushed.
          const expectedUpstream = {
            _tag: "pruned",
            ref: `refs/remotes/origin/${branch}`,
            verdict: { _tag: "merged-pull-request", number: PosInt.make(1098) },
          };
          expect(receipt.reason).toBe("unpushed-commits");
          expect(O.getOrThrow(receipt.manifest).upstream).toEqual(expectedUpstream);
          expect(O.getOrThrow(receipt.unpushedInspection).upstream).toEqual(expectedUpstream);
          const resultGitText96 = yield* runGitText(repoRoot, ["rev-parse", O.getOrThrow(receipt.manifest).archiveRef]);
          expect(resultGitText96).toBe(head);
          expect(receipt.branchDeleted).toBe(true);
          const exists97 = yield* fs.exists(targetPath);
          expect(exists97).toBe(false);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("refuses archive retirement while a process holds the checkout and restores it in place", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const branch = defaultWorktreeBranch("held-demo");
          const targetPath = yield* addWorktree(context, "held-demo", branch);
          const configProvider = ConfigProvider.fromEnv({
            env: {
              BEEP_WORKTREE_RESIDUE_ROOT: path.join(context.worktreesRoot, "test-residue"),
              HOME: context.worktreesRoot,
            },
          });
          const remove = removalService
            .remove(
              WorktreeRemovalRequest.make({
                name: "held-demo",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(branch),
                archive: true,
                deleteBranch: true,
                expectedHead: O.none(),
              })
            )
            .pipe(Effect.provideService(ConfigProvider.ConfigProvider, configProvider));
          const outcome = remove.pipe(
            Effect.as("retired"),
            Effect.catchTag("WorktreeCommandError", (error) => Effect.succeed(error.message))
          );

          // This process holds an open descriptor inside the checkout: the rename fence
          // cannot detach it, so it could still write into the fenced copy after the
          // residue is captured. Retirement must refuse and put the checkout back.
          const refusal = yield* Effect.scoped(
            Effect.gen(function* () {
              yield* fs.open(path.join(targetPath, "README.md"), { flag: "r" });
              return yield* outcome;
            })
          );
          // The fence names each holder by its kernel command name, which is the
          // runtime running this test (`bun` or `node`), so read it rather than guess.
          const readFileString98 = yield* fs.readFileString("/proc/self/comm");
          const ownName = Str.trim(readFileString98);
          expect(refusal).toContain(`Refusing to retire ${targetPath}: pid ${process.pid} (${ownName}) via descriptor`);
          const exists99 = yield* fs.exists(targetPath);
          expect(exists99).toBe(true);
          const readDirectory100 = yield* fs.readDirectory(context.worktreesRoot);
          expect(A.filter(readDirectory100, Str.includes(".retiring-"))).toEqual([]);
          const resultGitText101 = yield* runGitText(repoRoot, ["worktree", "list", "--porcelain"]);
          expect(resultGitText101).toContain(`worktree ${targetPath}`);
          const resultGitText102 = yield* runGitText(repoRoot, ["rev-parse", "--verify", `refs/heads/${branch}`]);
          expect(resultGitText102).toHaveLength(40);

          // With the descriptor closed the identical request retires the checkout.
          const outcome103 = yield* outcome;
          expect(outcome103).toBe("retired");
          const exists104 = yield* fs.exists(targetPath);
          expect(exists104).toBe(false);
          const resultGitText105 = yield* runGitText(repoRoot, ["branch", "--list", branch]);
          expect(resultGitText105).toBe("");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect.each(["claude", "ghostty"])(
      "enforces ancestry boundaries and explicit marker precedence (%s)",
      (rootCommand) =>
        withScratchRepo((repoRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const removalService = yield* WorktreeRemovalService;
            const context = yield* resolveWorktreeContext(repoRoot);
            const branch = defaultWorktreeBranch("session-demo");
            const targetPath = yield* addWorktree(context, "session-demo", branch);
            const configProvider = ConfigProvider.fromEnv({
              env: {
                BEEP_WORKTREE_RESIDUE_ROOT: path.join(context.worktreesRoot, "test-residue"),
                HOME: context.worktreesRoot,
              },
            });
            // The scripted session: the user manager (50) runs the agent session
            // (60), which owns the tool shell (70) running the CLI (100, the table's
            // `self`); another session's shell (90) hangs off the manager directly.
            // This test process holds an open descriptor in the checkout and is
            // placed under one shell, then the other.
            const session = [
              ProcessTableEntry.make({ pid: 1, parent: 0, command: "systemd" }),
              ProcessTableEntry.make({ pid: 50, parent: 1, command: "systemd" }),
              ProcessTableEntry.make({ pid: 60, parent: 50, command: "claude" }),
              ProcessTableEntry.make({ pid: 70, parent: 60, command: "zsh" }),
              ProcessTableEntry.make({ pid: 100, parent: 70, command: "bun" }),
              ProcessTableEntry.make({ pid: 90, parent: 50, command: "zsh" }),
              ProcessTableEntry.make({ pid: 95, parent: 60, command: "zsh" }),
            ];
            const removeUnder = (parent: number, sessionCommand = "claude", self = 100) =>
              removalService
                .remove(
                  WorktreeRemovalRequest.make({
                    name: "session-demo",
                    targetPath,
                    mainCheckout: context.mainCheckout,
                    branch: O.some(branch),
                    archive: true,
                    deleteBranch: true,
                    expectedHead: O.none(),
                    exemptInvokerSession: true,
                  })
                )
                .pipe(
                  Effect.provideService(ConfigProvider.ConfigProvider, configProvider),
                  Effect.provideService(
                    ProcessTable,
                    processTableWithLineage({
                      base: procProcessTable,
                      self,
                      entries: A.append(
                        A.map(session, (entry) =>
                          entry.pid === 60 ? ProcessTableEntry.make({ ...entry, command: sessionCommand }) : entry
                        ),
                        ProcessTableEntry.make({ pid: process.pid, parent, command: "vitest" })
                      ),
                    })
                  ),
                  Effect.as("retired"),
                  Effect.catchTag("WorktreeCommandError", (error) => Effect.succeed(error.message))
                );

            {
              yield* fs.open(path.join(targetPath, "README.md"), { flag: "r" });
              const readFileString106 = yield* fs.readFileString("/proc/self/comm");
              const ownName = Str.trim(readFileString106);
              // Under the other session's shell the descriptor is a foreign holder.
              const removeUnder107 = yield* removeUnder(90);
              expect(removeUnder107).toContain(
                `Refusing to retire ${targetPath}: pid ${process.pid} (${ownName}) via descriptor`
              );
              const exists108 = yield* fs.exists(targetPath);
              expect(exists108).toBe(true);
              // A shared terminal is not a proven agent session: both a sibling
              // pipeline and another tab below it must retain the archive fence.
              const removeUnder109 = yield* removeUnder(70, "ghostty");
              expect(removeUnder109).toContain(
                `Refusing to retire ${targetPath}: pid ${process.pid} (${ownName}) via descriptor`
              );
              const removeUnder110 = yield* removeUnder(95, "ghostty");
              expect(removeUnder110).toContain(
                `Refusing to retire ${targetPath}: pid ${process.pid} (${ownName}) via descriptor`
              );
              const exists111 = yield* fs.exists(targetPath);
              expect(exists111).toBe(true);
              // A recognized session exempts its descendants. A terminal fallback
              // must also permit the holder when it is the invoking process itself.
              const removeUnder112 = yield* removeUnder(70, rootCommand, rootCommand === "ghostty" ? process.pid : 100);
              expect(removeUnder112).toBe("retired");
              {
                const fs = yield* FileSystem.FileSystem;
                const path = yield* Path.Path;
                const removal = yield* WorktreeRemovalService;
                const context = yield* resolveWorktreeContext(repoRoot);
                const branch = defaultWorktreeBranch("marker-priority");
                const targetPath = yield* addWorktree(context, "marker-priority", branch);
                const holder = yield* ChildProcess.make("sleep", ["60"], {
                  cwd: targetPath,
                  stdin: "ignore",
                  stdout: "ignore",
                  stderr: "ignore",
                });
                const request = WorktreeRemovalRequest.make({
                  name: "marker-priority",
                  targetPath,
                  mainCheckout: context.mainCheckout,
                  branch: O.some(branch),
                  archive: true,
                  deleteBranch: true,
                  expectedHead: O.none(),
                  exemptInvokerSession: true,
                });
                const table = processTableWithLineage({
                  base: procProcessTable,
                  self: process.pid,
                  entries: [
                    ProcessTableEntry.make({ pid: 60, parent: 1, command: "claude" }),
                    ProcessTableEntry.make({ pid: process.pid, parent: 60, command: "bun" }),
                    ProcessTableEntry.make({ pid: holder.pid, parent: 60, command: "sleep" }),
                  ],
                });
                const config = ConfigProvider.fromEnv({
                  env: {
                    BEEP_WORKTREE_RESIDUE_ROOT: path.join(context.worktreesRoot, "test-residue"),
                    HOME: context.worktreesRoot,
                  },
                });
                yield* Effect.gen(function* () {
                  const error = yield* Effect.flip(
                    removal.remove(
                      WorktreeRemovalRequest.make({
                        ...request,
                        exemptInvoker: WorktreeInvokerExemption.make({
                          sessionMarker: WorktreeSessionMarker.makeOption({ name: "CLAUDE_PID", pid: 1 }),
                        }),
                      })
                    )
                  );
                  expect(error.message).toContain("still hold it");
                  const exists113 = yield* fs.exists(targetPath);
                  expect(exists113).toBe(true);
                  // The same scripted topology permits retirement only when the caller
                  // requests command-name inference without supplying an explicit proof.
                  yield* removal.remove(request);
                  const exists114 = yield* fs.exists(targetPath);
                  expect(exists114).toBe(false);
                }).pipe(
                  Effect.provideService(ProcessTable, table),
                  Effect.provideService(ConfigProvider.ConfigProvider, config),
                  Effect.ensuring(Effect.ignore(holder.kill()))
                );
              }
            }
            const exists115 = yield* fs.exists(targetPath);
            expect(exists115).toBe(false);
            const readDirectory116 = yield* fs.readDirectory(context.worktreesRoot);
            expect(A.filter(readDirectory116, Str.includes(".retiring-"))).toEqual([]);
            const resultGitText117 = yield* runGitText(repoRoot, ["branch", "--list", branch]);
            expect(resultGitText117).toBe("");
          })
        )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("removes a clean legacy worktree under its authorized head and refuses a dirty one", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const legacyRequest = (name: string, targetPath: string, expectedHead: O.Option<GitObjectId>) =>
            WorktreeRemovalRequest.make({
              name,
              targetPath,
              mainCheckout: context.mainCheckout,
              branch: O.some(defaultWorktreeBranch(name)),
              archive: false,
              deleteBranch: false,
              expectedHead,
            });

          const cleanPath = yield* addWorktree(context, "legacy-clean", defaultWorktreeBranch("legacy-clean"));
          const resultGitText118 = yield* runGitText(cleanPath, ["rev-parse", "HEAD"]);
          const head = GitObjectId.make(resultGitText118);
          const stale = yield* Effect.flip(
            removalService.remove(legacyRequest("legacy-clean", cleanPath, GitObjectId.makeOption(Str.repeat(40)("a"))))
          );
          expect(stale._tag).toBe("WorktreeCommandError");
          const exists119 = yield* fs.exists(cleanPath);
          expect(exists119).toBe(true);

          const receipt = yield* removalService.remove(legacyRequest("legacy-clean", cleanPath, O.some(head)));
          expect(receipt.reason).toBe("clean");
          expect(O.isNone(receipt.manifest)).toBe(true);
          expect(receipt.branchDeleted).toBe(false);
          const exists120 = yield* fs.exists(cleanPath);
          expect(exists120).toBe(false);

          const dirtyPath = yield* addWorktree(context, "legacy-dirty", defaultWorktreeBranch("legacy-dirty"));
          yield* fs.writeFileString(path.join(dirtyPath, "scratch.txt"), "unsaved\n");
          const dirty = yield* Effect.flip(removalService.remove(legacyRequest("legacy-dirty", dirtyPath, O.none())));
          expect(dirty._tag).toBe("WorktreeDirtyError");
          const exists121 = yield* fs.exists(dirtyPath);
          expect(exists121).toBe(true);
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("reports a fence that cannot be placed and leaves the checkout untouched", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const targetPath = yield* addWorktree(context, "fence-demo", defaultWorktreeBranch("fence-demo"));
          const outcome = removalService
            .remove(
              WorktreeRemovalRequest.make({
                name: "fence-demo",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(defaultWorktreeBranch("fence-demo")),
                archive: true,
                deleteBranch: false,
                expectedHead: O.none(),
              })
            )
            .pipe(
              Effect.provideService(ConfigProvider.ConfigProvider, residueConfigProvider(context.worktreesRoot)),
              Effect.as("retired"),
              Effect.catchTag("WorktreeCommandError", (error) => Effect.succeed(error.message))
            );

          // A read-only worktrees root denies the rename that would fence the checkout.
          const refusal = yield* Effect.acquireUseRelease(
            fs.chmod(context.worktreesRoot, 0o500),
            () => outcome,
            () => fs.chmod(context.worktreesRoot, 0o755)
          );
          expect(refusal).toContain(`Failed to fence ${targetPath} for retirement`);
          const exists122 = yield* fs.exists(targetPath);
          expect(exists122).toBe(true);
          const resultGitText123 = yield* runGitText(targetPath, ["status", "--porcelain"]);
          expect(resultGitText123).toBe("");
        })
      )
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("archives the residue and names the fenced copy when its deletion is denied", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const removalService = yield* WorktreeRemovalService;
          const context = yield* resolveWorktreeContext(repoRoot);
          const branch = defaultWorktreeBranch("sticky-demo");
          const targetPath = yield* addWorktree(context, "sticky-demo", branch);
          const sealed = path.join(targetPath, "sealed");
          yield* fs.makeDirectory(sealed);
          yield* fs.writeFileString(path.join(sealed, "keep.txt"), "sealed\n");
          const fencedCopies = fs
            .readDirectory(context.worktreesRoot)
            .pipe(Effect.map(A.filter(Str.startsWith("sticky-demo.retiring-"))));
          const unseal = fencedCopies.pipe(
            Effect.flatMap((copies) =>
              Effect.forEach(copies, (copy) => fs.chmod(path.join(context.worktreesRoot, copy, "sealed"), 0o755), {
                concurrency: 1,
              })
            ),
            Effect.ignore
          );
          const outcome = removalService
            .remove(
              WorktreeRemovalRequest.make({
                name: "sticky-demo",
                targetPath,
                mainCheckout: context.mainCheckout,
                branch: O.some(branch),
                archive: true,
                deleteBranch: true,
                expectedHead: O.none(),
              })
            )
            .pipe(
              Effect.provideService(ConfigProvider.ConfigProvider, residueConfigProvider(context.worktreesRoot)),
              Effect.as("retired"),
              Effect.catchTag("WorktreeCommandError", (error) => Effect.succeed(error.message))
            );

          // A read-only directory inside the checkout is captured fine (capture only reads
          // it) but denies the recursive deletion of the fenced copy that follows.
          const failure = yield* Effect.acquireUseRelease(
            fs.chmod(sealed, 0o500),
            () => outcome,
            () => unseal
          );
          expect(failure).toContain(
            `Archived ${targetPath} but could not delete the fenced copy; it remains at ${targetPath}.retiring-`
          );
          const exists124 = yield* fs.exists(targetPath);
          expect(exists124).toBe(false);
          const copies = yield* fencedCopies;
          expect(A.length(copies)).toBe(1);
          const survivor = path.join(context.worktreesRoot, O.getOrThrow(A.head(copies)), "sealed", "keep.txt");
          const readFileString125 = yield* fs.readFileString(survivor);
          expect(readFileString125).toBe("sealed\n");
          // Retirement stopped before the branch compare-and-swap, so the archive ref
          // exists and the branch survives alongside the named fenced copy.
          const resultGitText126 = yield* runGitText(repoRoot, ["for-each-ref", "refs/archive/worktrees/sticky-demo/"]);
          expect(resultGitText126).not.toBe("");
          const resultGitText127 = yield* runGitText(repoRoot, ["branch", "--list", branch]);
          expect(resultGitText127).not.toBe("");
        })
      )
    );
  });
});

describe("nested worktree removal", { concurrent: false }, () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("removes a nested lane and its branch while retaining the sibling context root", () =>
      withScratchRepo((repoRoot) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const context = yield* resolveWorktreeContext(repoRoot);
          const siblingRoot = path.join(path.dirname(repoRoot), `${path.basename(repoRoot)}-worktrees`);
          expect(context.worktreesRoot).toBe(siblingRoot);
          const targetPath = path.join(repoRoot, CLAUDE_WORKTREES_RELATIVE_ROOT, "nested-lane");
          yield* runGit(repoRoot, ["worktree", "add", "-b", "feat/nested-lane", targetPath]);
          const previousCwd = process.cwd;
          yield* Effect.acquireUseRelease(
            Effect.sync(() => {
              process.cwd = () => repoRoot;
            }),
            () =>
              Command.runWith(worktreeCommand, { version: "0.0.0" })([
                "remove",
                "nested-lane",
                "--archive",
                "--delete-branch",
              ]).pipe(Effect.provideService(ConfigProvider.ConfigProvider, residueConfigProvider(siblingRoot))),
            () =>
              Effect.sync(() => {
                process.cwd = previousCwd;
              })
          );
          const exists128 = yield* fs.exists(targetPath);
          expect(exists128).toBe(false);
          const resultGitText129 = yield* runGitText(repoRoot, ["branch", "--list", "feat/nested-lane"]);
          expect(resultGitText129).toBe("");
          expect((yield* resolveWorktreeContext(repoRoot)).worktreesRoot).toBe(siblingRoot);
        })
      )
    );
  });
});
