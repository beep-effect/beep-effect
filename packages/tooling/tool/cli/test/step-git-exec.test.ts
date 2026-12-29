import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git, GitCommandError, NotARepositoryError, UnknownRefError } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import {
  adaptGitKitError,
  collectStagedPaths,
  collectUnstagedPaths,
  collectUntrackedPaths,
  currentBranch,
  GitRenameEntry,
  gitPathListFromNulOutput,
  isSafeOriginBranch,
  originBranchFromBase,
  PATIENT_GIT_OPTIONS,
  patientGit,
  readGitRenames,
  resolveGitCommit,
  resolveGitMergeBase,
  runRepoCommandCapture,
  safeOriginBranchFromBase,
  sortedUniquePaths,
} from "@beep/repo-cli/test/RepoRun";
import { Str } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it, layer } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { GitCommandErrorAdapter } from "@beep/repo-cli/test/RepoRun";

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

it("allows long Git mutations fifteen minutes and preserves the default output bound", () => {
  expect(Duration.equals(PATIENT_GIT_OPTIONS.timeout, Duration.minutes(15))).toBe(true);
  expect(PATIENT_GIT_OPTIONS.maxOutputBytes).toBe(16 * 1024 * 1024);
  expect(Effect.isEffect(patientGit)).toBe(true);
});

describe("GitExec path parsing", () => {
  it("parses NUL-delimited output into sorted unique paths", () => {
    expect(gitPathListFromNulOutput("src/z.ts\0src/a.ts\0src/a.ts\0")).toEqual(["src/a.ts", "src/z.ts"]);
  });

  it("sorts, dedupes, and drops empty path entries", () => {
    expect(sortedUniquePaths(["src/z.ts", "", "src/a.ts", "src/a.ts"])).toEqual(["src/a.ts", "src/z.ts"]);
  });
});

describe("GitExec origin-branch refname safety", () => {
  it("accepts safe plain branch names", () => {
    expect(isSafeOriginBranch("main")).toBe(true);
    expect(isSafeOriginBranch("feat/some-thing")).toBe(true);
  });

  it("rejects option-like, empty, and refname-metacharacter names", () => {
    expect(isSafeOriginBranch("")).toBe(false);
    expect(isSafeOriginBranch("--upload-pack=x")).toBe(false);
    expect(isSafeOriginBranch("a b")).toBe(false);
    expect(isSafeOriginBranch("a:b")).toBe(false);
    expect(isSafeOriginBranch("a~b")).toBe(false);
    expect(isSafeOriginBranch("a..b")).toBe(false);
    expect(isSafeOriginBranch("/leading")).toBe(false);
    expect(isSafeOriginBranch("trailing/")).toBe(false);
    expect(isSafeOriginBranch("locked.lock")).toBe(false);
  });

  it("extracts the branch from an origin base ref", () => {
    assertSome(originBranchFromBase("origin/main"), "main");
    assertNone(originBranchFromBase("HEAD"));
    assertNone(originBranchFromBase("origin/"));
  });

  it("extracts only safe branches from an origin base ref", () => {
    assertSome(safeOriginBranchFromBase("origin/main"), "main");
    assertNone(safeOriginBranchFromBase("origin/--upload-pack=x"));
  });
});

// W1a (repo-cli-gh-git-consolidation D-08): the typed readers run through `Git`, and one fold maps
// every kit error back onto the caller's adapter.
describe("GitExec kit error fold", () => {
  type Folded =
    | { readonly kind: "spawn"; readonly commandLine: string; readonly cause: unknown }
    | { readonly kind: "exit"; readonly commandLine: string; readonly exitCode: number; readonly output: string }
    | { readonly kind: "truncated"; readonly commandLine: string }
    | { readonly kind: "malformed" };
  const recording = (truncated: boolean): GitCommandErrorAdapter<Folded> => ({
    onSpawnFailure: (commandLine) => (cause) => ({ kind: "spawn", commandLine, cause }),
    onNonZeroExit: ({ commandLine, exitCode, output }) => ({ kind: "exit", commandLine, exitCode, output }),
    onTruncated: truncated ? O.some((commandLine) => ({ kind: "truncated", commandLine })) : O.none(),
  });
  const malformed = (): Folded => ({ kind: "malformed" });
  const invocation = GitCommand.revParse("nope", { peel: "commit" });
  const commandLine = "git rev-parse --verify --end-of-options nope^{commit}";
  type CommandFields = Parameters<typeof GitCommandError.make>[0];
  const command = (fields: Omit<CommandFields, "args" | "cwd" | "stderr"> & { readonly stderr?: string }) =>
    GitCommandError.make({ args: ["rev-parse"], cwd: "/repo", stderr: "", ...fields });

  it("maps the typed ref and repository errors onto exit 128 with the kit's message", () => {
    const fold = adaptGitKitError(invocation, recording(false));
    expect(fold(UnknownRefError.make({ ref: "nope", cwd: "/repo" }))).toEqual({
      kind: "exit",
      commandLine,
      exitCode: 128,
      output: "unknown ref 'nope' in /repo",
    });
    expect(fold(NotARepositoryError.make({ cwd: "/outside" }))).toEqual({
      kind: "exit",
      commandLine,
      exitCode: 128,
      output: "not a git repository: /outside",
    });
  });

  it("maps a nonzero exit onto onNonZeroExit with the kit's stderr", () => {
    const failure = command({ kind: "failed", exitCode: 1, stderr: "fatal: nope" });
    expect(adaptGitKitError(failure, invocation, recording(false))).toEqual({
      kind: "exit",
      commandLine,
      exitCode: 1,
      output: "fatal: nope",
    });
  });

  it("maps a refusal, a spawn failure and a timeout (no exit code) onto onSpawnFailure with the error as cause", () => {
    const refused = command({ kind: "refused", detail: "refused a ref argument git would parse as an option" });
    const folded = adaptGitKitError(refused, invocation, recording(false));
    expect(folded.kind).toBe("spawn");
    if (folded.kind === "spawn") {
      expect(folded.commandLine).toBe(commandLine);
      expect(folded.cause).toBe(refused);
    }
    const spawn = command({ kind: "failed", detail: "git is not installed (or the working directory does not exist)" });
    expect(adaptGitKitError(spawn, invocation, recording(false)).kind).toBe("spawn");
  });

  it("routes truncation to onTruncated when set, otherwise to exit 1 with the kit's detail", () => {
    const truncated = command({
      kind: "truncated",
      detail: "stdout exceeded the 16 byte output limit (maxOutputBytes)",
    });
    expect(adaptGitKitError(truncated, invocation, recording(true))).toEqual({ kind: "truncated", commandLine });
    expect(adaptGitKitError(truncated, invocation, recording(false))).toEqual({
      kind: "exit",
      commandLine,
      exitCode: 1,
      output: "stdout exceeded the 16 byte output limit (maxOutputBytes)",
    });
  });

  it("routes a kit parser refusal to onMalformed when the reader supplies one, else to onSpawnFailure", () => {
    const unparseable = command({ kind: "failed", detail: "unparseable ls-tree output: a record was odd" });
    expect(adaptGitKitError(unparseable, invocation, recording(false), O.some(malformed))).toEqual({
      kind: "malformed",
    });
    expect(adaptGitKitError(unparseable, invocation, recording(false)).kind).toBe("spawn");
  });

  it("offers the fold data-first and data-last", () => {
    const error = UnknownRefError.make({ ref: "nope", cwd: "/repo" });
    expect(adaptGitKitError(error, invocation, recording(false))).toEqual(
      adaptGitKitError(invocation, recording(false))(error)
    );
  });
});

layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "GitExec typed readers over a real repository",
  (it) => {
    type Folded =
      | { readonly exitCode: number; readonly output: string }
      | { readonly spawn: string }
      | "truncated"
      | "malformed";
    const adapter: GitCommandErrorAdapter<Folded> = {
      onSpawnFailure: (commandLine) => () => ({ spawn: commandLine }),
      onNonZeroExit: ({ exitCode, output }) => ({ exitCode, output }),
      onTruncated: O.some(() => "truncated" as const),
    };
    const malformed = (): Folded => "malformed";
    const runGit = (cwd: string, args: ReadonlyArray<string>): string => {
      const result = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "W1a",
          GIT_AUTHOR_EMAIL: "w1a@example.com",
          GIT_COMMITTER_NAME: "W1a",
          GIT_COMMITTER_EMAIL: "w1a@example.com",
        },
        stderr: "pipe",
        stdout: "pipe",
      });
      if (result.exitCode !== 0) {
        throw new Error(`git ${A.join(args, " ")} failed: ${result.stderr.toString()}`);
      }
      return Str.trim(result.stdout.toString());
    };

    it.effect(
      "reads commits, merge bases, renames, dirty paths and the branch through Git",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repo = yield* fs.makeTempDirectoryScoped({ prefix: "beep-git-readers-" });
        runGit(repo, ["-c", "init.defaultBranch=main", "init", "--quiet"]);
        yield* fs.makeDirectory(path.join(repo, "src"));
        yield* fs.writeFileString(
          path.join(repo, "src/a.ts"),
          A.join(
            A.makeBy(20, (i) => `line ${i}`),
            "\n"
          )
        );
        yield* fs.writeFileString(path.join(repo, "src/b with space.ts"), "b\n");
        runGit(repo, ["add", "-A"]);
        runGit(repo, ["-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "c1"]);
        const c1 = runGit(repo, ["rev-parse", "HEAD"]);
        runGit(repo, ["mv", "src/a.ts", "src/moved.ts"]);
        runGit(repo, ["-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "c2"]);
        const c2 = runGit(repo, ["rev-parse", "HEAD"]);

        const resolvedGitCommit = yield* resolveGitCommit(repo, "HEAD", adapter);
        expect(resolvedGitCommit).toBe(c2);
        const pipe9 = yield* resolveGitCommit(repo, "nope", adapter).pipe(Effect.flip);
        expect(pipe9).toEqual({
          exitCode: 128,
          output: `unknown ref 'nope' in ${repo}`,
        });
        const resolvedGitMergeBase = yield* resolveGitMergeBase(repo, c1, c2, adapter);
        expect(resolvedGitMergeBase).toBe(c1);

        const readGitRenames11 = yield* readGitRenames(repo, c1, c2, [], adapter, malformed);
        expect(readGitRenames11).toEqual([
          GitRenameEntry.make({ sourcePath: "src/a.ts", targetPath: "src/moved.ts", score: S.Natural.make(100) }),
        ]);
        const readGitRenames12 = yield* readGitRenames(repo, c1, c2, ["docs/"], adapter, malformed);
        expect(readGitRenames12).toEqual([]);

        yield* fs.writeFileString(path.join(repo, "src/moved.ts"), "changed\n");
        yield* fs.writeFileString(path.join(repo, "src/b with space.ts"), "changed\n");
        runGit(repo, ["add", "src/moved.ts"]);
        yield* fs.writeFileString(path.join(repo, "untracked.txt"), "u\n");
        const collectStagedPaths13 = yield* collectStagedPaths(repo, adapter);
        expect(collectStagedPaths13).toEqual(["src/moved.ts"]);
        const collectUnstagedPaths14 = yield* collectUnstagedPaths(repo, adapter);
        expect(collectUnstagedPaths14).toEqual(["src/b with space.ts"]);
        const collectUntrackedPaths15 = yield* collectUntrackedPaths(repo, adapter);
        expect(collectUntrackedPaths15).toEqual(["untracked.txt"]);

        const currentBranch16 = yield* currentBranch(repo, adapter);
        expect(currentBranch16).toBe("main");
        runGit(repo, ["checkout", "--quiet", "--detach", "HEAD"]);
        const currentBranch17 = yield* currentBranch(repo, adapter, "abbrev-ref");
        expect(currentBranch17).toBe("HEAD");
        const currentBranch18 = yield* currentBranch(repo, adapter, "show-current");
        expect(currentBranch18).toBe("");

        const outside = yield* fs.makeTempDirectoryScoped({ prefix: "beep-git-readers-outside-" });
        const pipe19 = yield* collectUntrackedPaths(outside, adapter).pipe(Effect.flip);
        expect(pipe19).toEqual({
          exitCode: 128,
          output: `not a git repository: ${outside}`,
        });
      })
    );
  }
);

layer(NodeCrypto.layer, { timeout: "30 seconds" })((it) => {
  it.effect("returns the gh child exit code and trimmed output", () =>
    Effect.gen(function* () {
      const spawner = ScriptedSpawner.make(() => ({ stdout: "ok\n" }));
      const result = yield* runRepoCommandCapture("gh", ["pr", "view"], ".").pipe(provideSpawner(spawner));
      expect([result.exitCode, result.output]).toEqual([0, "ok"]);
    })
  );
});
