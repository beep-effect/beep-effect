import { Git } from "@beep/git/Git";
import { parseQualityTaskInvocation, runQualityTask } from "@beep/repo-cli/commands/Quality/Tasks";
import { withCheckoutMoveReport } from "@beep/repo-cli/test/Quality";
import { runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun";
import { assert, describe, it } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as MutableRef from "effect/MutableRef";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { FIXTURE_GIT_ENV, gitFixture, NodeTestLayer } from "./support/CommandTest.ts";

const OLD_HEAD = "19d8b3df005dd9768e003a9efc716d84bf0ad12a";
const NEW_HEAD = "9fc17c2ed94893ac831ed12b4370c70dfc48a0af";

const warningText = Effect.map(TestConsole.warnLines, (lines) =>
  A.join(
    A.map(lines, (line) => `${line}`),
    "\n"
  )
);

const withCapturedConsole = Effect.provideServiceEffect(Console.Console, TestConsole.make);

const movableHead = (initial: string) => {
  const head = MutableRef.make(initial);
  return {
    git: Git.makeTest({ revParse: () => Effect.sync(() => MutableRef.get(head)) }),
    moveTo: (sha: string) => Effect.sync(() => MutableRef.set(head, sha)),
  };
};

describe("checkout move report", () => {
  it.effect("names both commits after a failed run and keeps its failure", () =>
    Effect.gen(function* () {
      const { git, moveTo } = movableHead(OLD_HEAD);
      const run = Effect.andThen(moveTo(NEW_HEAD), Effect.fail("lint is red"));
      const failure = yield* withCheckoutMoveReport("/repo", "lint", run).pipe(
        Effect.provideService(Git, git),
        Effect.flip
      );
      const text = yield* warningText;
      assert.strictEqual(failure, "lint is red");
      assert.include(text, "lint: HEAD moved from 19d8b3df005 to 9fc17c2ed94 during this run");
      assert.include(text, "These failures may exist on neither commit.");
      assert.include(text, "git reflog");
    }).pipe(withCapturedConsole)
  );

  it.effect("warns after a passing run and keeps its value", () =>
    Effect.gen(function* () {
      const { git, moveTo } = movableHead(OLD_HEAD);
      const value = yield* withCheckoutMoveReport("/repo", "check", Effect.as(moveTo(NEW_HEAD), "green")).pipe(
        Effect.provideService(Git, git)
      );
      const text = yield* warningText;
      assert.strictEqual(value, "green");
      assert.include(text, "check: HEAD moved from 19d8b3df005 to 9fc17c2ed94");
      assert.include(text, "This pass may hold for neither commit.");
    }).pipe(withCapturedConsole)
  );

  it.effect("stays silent when HEAD did not move, named no commit, or the run was interrupted", () =>
    Effect.gen(function* () {
      const settled = movableHead(OLD_HEAD);
      yield* withCheckoutMoveReport("/repo", "lint", Effect.void).pipe(Effect.provideService(Git, settled.git));
      const unreadable = movableHead("not-a-commit");
      yield* withCheckoutMoveReport("/repo", "lint", unreadable.moveTo(NEW_HEAD)).pipe(
        Effect.provideService(Git, unreadable.git)
      );
      const interrupted = movableHead(OLD_HEAD);
      yield* withCheckoutMoveReport(
        "/repo",
        "lint",
        Effect.andThen(interrupted.moveTo(NEW_HEAD), Effect.interrupt)
      ).pipe(Effect.provideService(Git, interrupted.git), Effect.exit);
      const text = yield* warningText;
      assert.strictEqual(text, "");
    }).pipe(withCapturedConsole)
  );
});

const assignVariable = (name: string, value: string | undefined) => {
  if (value === undefined) delete Bun.env[name];
  else Bun.env[name] = value;
};

const environmentVariable = (name: string, value: string | undefined) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const saved = Bun.env[name];
      assignVariable(name, value);
      return saved;
    }),
    (saved) => Effect.sync(() => assignVariable(name, saved))
  );

const pinCwd = (directory: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const original = process.cwd;
      process.cwd = () => directory;
      return original;
    }),
    (original) =>
      Effect.sync(() => {
        process.cwd = original;
      })
  );

const UNSIGNED_WITHOUT_HOOKS = ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"];
const COMMIT = [...UNSIGNED_WITHOUT_HOOKS, "commit", "--quiet", "--allow-empty", "-m"];

const TURBO_STUB_THAT_MOVES_HEAD = `#!/bin/sh
git ${A.join(COMMIT, " ")} pulled
echo 'error: Script not found "lint:deprecated-apis"' >&2
exit 1
`;

const movingCheckout = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* fs.makeTempDirectoryScoped({ prefix: "quality-checkout-move-" });
  const bin = path.join(repoRoot, "bin");
  yield* fs.makeDirectory(bin);
  yield* fs.writeFileString(path.join(repoRoot, "turbo.json"), "{}");
  yield* fs.writeFileString(path.join(repoRoot, "package.json"), '{"name":"root","workspaces":["packages/*"]}');
  yield* fs.writeFileString(path.join(bin, "bun"), TURBO_STUB_THAT_MOVES_HEAD, { mode: 0o755 });
  yield* gitFixture(repoRoot);
  yield* pinCwd(repoRoot);
  yield* environmentVariable("PATH", `${bin}:${Bun.env.PATH ?? ""}`);
  yield* Effect.forEach(R.keys(FIXTURE_GIT_ENV), (name) => environmentVariable(name, undefined), {
    concurrency: 1,
    discard: true,
  });
  return repoRoot;
});

const failedLint = Effect.suspend(() =>
  parseQualityTaskInvocation(["lint", "--filter=@beep/demo"]).pipe(O.getOrThrow, runQualityTask, Effect.flip)
);

describe("root task in a checkout that moves", { concurrent: false }, () => {
  it.layer(NodeTestLayer, { timeout: "30 seconds" })((it) => {
    it.effect("reports the move after `beep lint` fails", () =>
      Effect.gen(function* () {
        const git = yield* Git;
        const repoRoot = yield* movingCheckout;
        const planned = yield* runRepoCommandCapture("git", [...COMMIT, "planned"], repoRoot);
        assert.strictEqual(planned.exitCode, 0, planned.output);
        const before = yield* git.revParse(repoRoot, "HEAD");
        const failure = yield* failedLint;
        const after = yield* git.revParse(repoRoot, "HEAD");
        const text = yield* warningText;
        assert.strictEqual(failure._tag, "QualityTaskFailed");
        assert.notStrictEqual(after, before);
        assert.include(
          text,
          `lint: HEAD moved from ${Str.takeLeft(11)(before)} to ${Str.takeLeft(11)(after)} during this run`
        );
      }).pipe(withCapturedConsole)
    );

    it.effect("says nothing when the checkout had no commit to start from", () =>
      Effect.gen(function* () {
        const git = yield* Git;
        const repoRoot = yield* movingCheckout;
        const before = yield* Effect.option(git.revParse(repoRoot, "HEAD"));
        const failure = yield* failedLint;
        const after = yield* git.revParse(repoRoot, "HEAD");
        const text = yield* warningText;
        assert.strictEqual(failure._tag, "QualityTaskFailed");
        assertNone(before);
        assert.isNotEmpty(after);
        assert.notInclude(text, "HEAD moved");
      }).pipe(withCapturedConsole)
    );
  });
});
