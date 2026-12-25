import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git, GitOptions } from "@beep/git/Git";
import { runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun";
import { RepoRunContext, readYeetChangedPaths, readYeetChangedPathsStrict } from "@beep/repo-cli/test/Yeet";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import { NodeCommandTestLayer } from "./support/CommandTest.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const GIT_ENV = { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
const GIT_IDENTITY = [
  "-c",
  "user.name=Changed Paths",
  "-c",
  "user.email=paths@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

const context = (repoRoot: string, base = "origin/main"): RepoRunContext =>
  RepoRunContext.make({
    base,
    branch: "feature",
    cwd: repoRoot,
    head: "HEAD",
    originalArgv: [],
    packetDir: ".beep/yeet",
    repoRoot,
    turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
  });

const gitOver =
  (spawner: ScriptedSpawner, maxOutputBytes = 1024) =>
  <A, E, R>(self: Effect.Effect<A, E, R>) =>
    self.pipe(
      Effect.provideServiceEffect(Git, Git.makeWith(GitOptions.make({ maxOutputBytes }))),
      provideSpawner(spawner)
    );

it.layer(NodeCommandTestLayer, { timeout: "30 seconds" })("yeet changed paths", (it) => {
  it.effect("reads the committed diff NUL-separated and rename-free, keeping paths verbatim", () =>
    Effect.gen(function* () {
      const invocations: Array<ReadonlyArray<string>> = [];
      const paths = yield* readYeetChangedPathsStrict(context("/repo")).pipe(
        gitOver(
          ScriptedSpawner.make((command, args) => {
            invocations.push([command, ...args]);
            return {
              stdout:
                " packages/x/src/leading.ts\0packages/y/src/with space.ts\0packages/x/src/caf\u00e9.ts\0packages/x/src/trailing.ts \0",
            };
          })
        )
      );
      expect(paths).toStrictEqual([
        " packages/x/src/leading.ts",
        "packages/y/src/with space.ts",
        "packages/x/src/caf\u00e9.ts",
        "packages/x/src/trailing.ts ",
      ]);
      expect(invocations).toStrictEqual([
        ["git", "diff", "--name-only", "-z", "--no-relative", "--no-renames", "origin/main...HEAD"],
      ]);
    })
  );

  it.effect("fails a strict read that exits non-zero, overruns the bound or never starts", () =>
    Effect.gen(function* () {
      const exited = yield* readYeetChangedPathsStrict(context("/repo")).pipe(
        Effect.flip,
        gitOver(ScriptedSpawner.make(() => ({ exit: 128, stderr: "fatal: not a git repository" })))
      );
      expect(exited.message).toContain("exited with code 128");

      const truncated = yield* readYeetChangedPathsStrict(context("/repo")).pipe(
        Effect.flip,
        gitOver(
          ScriptedSpawner.make(() => ({ stdout: "packages/x/src/a.ts\0" })),
          8
        )
      );
      expect(truncated.message).toContain("more output than the capture bound");

      const unstarted = yield* readYeetChangedPathsStrict(context("/repo")).pipe(
        Effect.flip,
        gitOver(ScriptedSpawner.make(() => PlatformError.badArgument({ module: "ChildProcess", method: "spawn" })))
      );
      expect(unstarted.message).toBe("Failed to read the paths changed across origin/main...HEAD.");
    })
  );

  it.effect("yields no paths from the tolerant read when git fails", () =>
    Effect.gen(function* () {
      const paths = yield* readYeetChangedPaths(context("/repo")).pipe(
        gitOver(ScriptedSpawner.make(() => ({ exit: 128, stderr: "fatal: bad revision" })))
      );
      expect(paths).toStrictEqual([]);
    })
  );

  it.effect("reports both sides of a committed rename from a real repository", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-changed-paths-" });
      const git = Effect.fn("YeetChangedPathsTest.git")(function* (...args: ReadonlyArray<string>) {
        const result = yield* runRepoCommandCapture("git", [...GIT_IDENTITY, ...args], root, GIT_ENV);
        expect(result.exitCode).toBe(0);
      });
      yield* git("init", "--quiet", "--template=", "--initial-branch=main", ".");
      yield* fs.writeFileString(path.join(root, "renamed from.ts"), "export const b = 2;\n");
      yield* git("add", "--all");
      yield* git("commit", "--quiet", "--no-verify", "-m", "base");
      yield* git("branch", "base-ref");
      yield* git("mv", "renamed from.ts", "renamed to.ts");
      yield* git("commit", "--quiet", "--no-verify", "-m", "rename");
      const paths = yield* readYeetChangedPathsStrict(context(root, "base-ref"));
      expect(paths).toStrictEqual(["renamed from.ts", "renamed to.ts"]);
    })
  );
});
