import * as NodeURL from "node:url";
import { Git } from "@beep/git/Git";
import { pushGuardOutput } from "@beep/repo-cli/commands/Git";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const HOME = O.some("/home/someone");
const ON_FEATURE = "/work/repo";
const UNNAMED = "/work/unnamed";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const payload = (command: string, cwd: string) => encodeJson({ tool_name: "Bash", tool_input: { command }, cwd });

const refusalIn = Effect.fn("test.refusalIn")(function* (cwd: string, command: string) {
  const stdin = yield* payload(command, cwd);
  return yield* pushGuardOutput(stdin, HOME);
});

const onFeature = (command: string) => refusalIn(ON_FEATURE, command);
const onMain = (command: string) => refusalIn("/work/on-main", command);
const refusalText = (refusal: O.Option<string>) => O.getOrElse(refusal, () => "");

const GitByFolder = Git.layerTest({
  currentBranch: (directory) =>
    Effect.succeed(
      directory === UNNAMED ? O.none() : Str.endsWith("/on-main")(directory) ? O.some("main") : O.some("feat/x")
    ),
});

it.layer(GitByFolder, { timeout: "30 seconds" })("the push guard", (it) => {
  describe("what it refuses", () => {
    it.effect.each([
      "git push --force",
      "git push -f origin feat/x",
      "git push -uf origin feat/x",
      "git push --force-with-lease origin feat/x",
      "git push --force-with-lease=feat/x:abc origin feat/x",
      "git push origin +feat/x",
      "git push --mirror origin",
      "git push --all origin",
      "git push --tags",
      "git push origin --follow-tags",
      "git push origin main",
      "git push origin feat/x:main",
      "git push origin HEAD:main",
      "git push origin HEAD:refs/heads/main",
      "git push origin refs/heads/main",
      "git push origin :main",
      "git push origin --delete main",
      "git push origin refs/tags/beep-ci-abc",
      "git -C /elsewhere push origin main",
      "git -c push.default=current push origin main",
      "/usr/bin/git push origin main",
      "cd /work/repo && git add -A && git commit -m x && git push origin main",
      "git commit -m 'fix: x'; git push origin main",
      "echo $(git push origin main)",
    ])("refuses %s", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertTrue(O.isSome(refusal));
      })
    );

    it.effect.each(["git push", "git push origin", "git push -u origin HEAD", "git push origin @"])(
      "refuses %s from a checkout of main",
      (command) =>
        Effect.gen(function* () {
          const refusal = yield* onMain(command);
          assertTrue(O.isSome(refusal));
        })
    );

    it.effect.each([
      "git push",
      "git push -u origin feat/x",
      "git push origin HEAD",
      "git push --set-upstream origin feat/x",
      "git push origin feat/x:feat/x",
      "git push origin --delete feat/old",
      "git push -o ci.skip origin feat/x",
      "git push --repo origin feat/x",
      "git push origin feat/main-screen",
      "git push --dry-run origin feat/x",
      'git commit -m "docs: never git push origin main"',
      "echo 'git push --force'",
      "rg 'git push origin main' docs",
      "git log --oneline -1 && git status",
      "git stash push -u -m tag",
    ])("lets %s through", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertNone(refusal);
      })
    );

    it.effect("refuses a push naming no destination when the branch cannot be named, and asks for it", () =>
      Effect.gen(function* () {
        const bare = yield* refusalIn(UNNAMED, "git push");
        const head = yield* refusalIn(UNNAMED, "git push origin HEAD");
        const named = yield* refusalIn(UNNAMED, "git push -u origin feat/x");
        expect(refusalText(bare)).toContain("Name the branch: `git push origin <branch>`");
        assertTrue(O.isSome(head));
        assertNone(named);
      })
    );

    it.effect("says nothing for a payload it cannot read, or one for another tool", () =>
      Effect.gen(function* () {
        const otherTool = yield* encodeJson({ tool_name: "Write", tool_input: {} });
        const unreadable = yield* pushGuardOutput("not json", HOME);
        const notBash = yield* pushGuardOutput(otherTool, HOME);
        assertNone(unreadable);
        assertNone(notBash);
      })
    );
  });

  describe("what it says", () => {
    it.effect("names what it refused, the rule, and the push to write instead", () =>
      Effect.gen(function* () {
        const toMain = yield* onFeature("git push origin main").pipe(Effect.map(refusalText));
        const fromMain = yield* onMain("git push").pipe(Effect.map(refusalText));
        const deletion = yield* onFeature("git push origin :main").pipe(Effect.map(refusalText));
        const force = yield* onFeature("git push origin +feat/x").pipe(Effect.map(refusalText));
        assertTrue(Str.startsWith("Refused: a push to `main`. `main` is PR-only")(toMain));
        expect(toMain).toContain("`git push -u origin <branch>`");
        expect(fromMain).toContain("a push to the checked-out branch, `main`");
        expect(deletion).toContain("a deletion of `main`");
        expect(force).toContain("a force push (`+feat/x`)");
      })
    );
  });

  describe("the folder a push is read in", () => {
    it.effect.each([
      ["/x/on-main", "git push"],
      [ON_FEATURE, "cd /other/on-main && git push"],
      [ON_FEATURE, "cd on-main && git push"],
      [ON_FEATURE, "cd ~/on-main && git push origin HEAD"],
      [ON_FEATURE, "git -C /other/on-main push"],
      [ON_FEATURE, "cd /other; git -C on-main push"],
    ] as const)("from %s, refuses %s on main", ([cwd, command]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn(cwd, command);
        expect(refusalText(refusal)).toContain("the checked-out branch, `main`");
      })
    );

    it.effect.each([
      ["/x/on-main", "cd /work/repo && git push"],
      [ON_FEATURE, "cd /other/on-main/sub && git push"],
      [ON_FEATURE, "git -C /other/on-main push -u origin feat/x"],
    ] as const)("from %s, lets %s through", ([cwd, command]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn(cwd, command);
        assertNone(refusal);
      })
    );
  });
});

const SCRIPT = NodeURL.fileURLToPath(new URL("../../../../../.claude/hooks/push-guard.sh", import.meta.url));

it.layer(NodeServices.layer, { timeout: "60 seconds" })("the hook script, on a real checkout", (it) => {
  it.effect("refuses a bare git push from a checkout of main and lets a branch's push through", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-push-guard-" });
      const repo = path.join(root, "repo");
      const run = Effect.fn("test.run")(function* (command: string, args: ReadonlyArray<string>, stdin?: string) {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const handle = yield* spawner.spawn(
          ChildProcess.make(command, args, {
            ...(stdin === undefined ? {} : { stdin: Stream.make(stdin).pipe(Stream.encodeText) }),
          })
        );
        const [stderr, code] = yield* Effect.all(
          [handle.stderr.pipe(Stream.decodeText, Stream.mkString), handle.exitCode],
          { concurrency: "unbounded" }
        );
        return { stderr, code: Number(code) };
      }, Effect.scoped);
      const barePush = yield* payload("git push", repo);
      const namedPush = yield* payload("git push -u origin feat/x", repo);
      yield* run("git", ["init", "-q", "-b", "main", repo]);
      const bare = yield* run("bash", [SCRIPT], barePush);
      const named = yield* run("bash", [SCRIPT], namedPush);
      yield* run("git", ["-C", repo, "switch", "-q", "-c", "feat/x"]);
      const onBranch = yield* run("bash", [SCRIPT], barePush);
      expect(bare.code).toBe(2);
      expect(bare.stderr).toContain("Refused: a push to the checked-out branch, `main`.");
      expect([named.code, named.stderr]).toEqual([0, ""]);
      expect([onBranch.code, onBranch.stderr]).toEqual([0, ""]);
    })
  );
});
