import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { pushCommand } from "@beep/repo-cli/commands/Pr/Push.command";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stdio from "effect/Stdio";
import * as Str from "effect/String";
import * as Terminal from "effect/Terminal";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { ScriptResult } from "@beep/commands/ScriptedSpawner";

const ORIGIN = "git@github.com:beep-effect/beep-effect.git";
const FORK = "git@github.com:someone-else/beep-effect.git";
const REF = "refs/heads/feat/x";
const LONGER_REF = `refs/heads/old/${REF}`;
const HEAD = Str.repeat(40)("a");
const OLD = Str.repeat(40)("b");

const BRANCH = "branch --show-current";
const EFFECTIVE_URL = "remote get-url --push origin";
const FOLLOW_TAGS = "config --get push.followTags";
const READ_REMOTE = `ls-remote ${ORIGIN} ${REF}`;
const READ_BACK = `${READ_REMOTE} after the push`;
const ANCESTRY = `merge-base --is-ancestor ${OLD} ${HEAD}`;
const PUSH_ARGS = ["push", "--set-upstream", "origin", `${REF}:${REF}`];
const PUSH = A.join(PUSH_ARGS, " ");

type Answers = Readonly<Record<string, ScriptResult.Encoded>>;

const NEW_BRANCH: Answers = {
  [BRANCH]: { stdout: "feat/x\n" },
  "config --get-all -z remote.origin.url": { stdout: `${ORIGIN}\0` },
  [EFFECTIVE_URL]: { stdout: `${ORIGIN}\n` },
  "rev-parse --verify HEAD": { stdout: `${HEAD}\n` },
  [READ_REMOTE]: {},
  [PUSH]: {},
  [READ_BACK]: { stdout: `${HEAD}\t${REF}\n` },
};

const BRANCH_BEHIND: Answers = { [READ_REMOTE]: { stdout: `${OLD}\t${REF}\n` }, [ANCESTRY]: {} };

const gitWith = (answers: Answers) => {
  const script: Answers = { ...NEW_BRANCH, ...answers };
  let pushed = false;
  return ScriptedSpawner.make((_command, args) => {
    const call = A.join(args, " ");
    const question = pushed && call === READ_REMOTE ? READ_BACK : call;
    pushed = pushed || call === PUSH;
    return script[question] ?? { exit: 1 };
  });
};

const pushesOf = (git: ScriptedSpawner) =>
  A.filter(
    A.map(git.spawns, (spawn) => spawn.args),
    (args) => args[0] === "push"
  );

const runPush = Command.runWith(pushCommand, { version: "test" });

const linesOf = (git: ScriptedSpawner, args: ReadonlyArray<string>) =>
  runPush(args).pipe(
    Effect.andThen(TestConsole.logLines),
    Effect.provideServiceEffect(Console.Console, TestConsole.make),
    provideSpawner(git)
  );

const ACCEPTED: ReadonlyArray<{ readonly when: string; readonly answers: Answers }> = [
  { when: "origin does not have the branch", answers: {} },
  {
    when: "origin also has a longer name that ends the same",
    answers: {
      [READ_REMOTE]: { stdout: `${OLD}\t${LONGER_REF}\n` },
      [READ_BACK]: { stdout: `${OLD}\t${LONGER_REF}\n${HEAD}\t${REF}\n` },
    },
  },
  { when: "the branch on origin is behind", answers: BRANCH_BEHIND },
  { when: "push.followTags is false", answers: { [FOLLOW_TAGS]: { stdout: "false\n" } } },
];

const REFUSED: ReadonlyArray<{ readonly when: string; readonly answers: Answers; readonly says: string }> = [
  {
    when: "main is checked out",
    answers: { [BRANCH]: { stdout: "main\n" } },
    says: "main changes only through a pull request",
  },
  { when: "HEAD is detached", answers: { [BRANCH]: {} }, says: "HEAD is detached" },
  {
    when: "origin is another repository",
    answers: { [EFFECTIVE_URL]: { stdout: `${FORK}\n` } },
    says: "origin must have exactly one push URL",
  },
  {
    when: "push.followTags is true",
    answers: { [FOLLOW_TAGS]: { stdout: "true\n" } },
    says: "push.followTags would send tags as well",
  },
  {
    when: "origin cannot be read",
    answers: { [READ_REMOTE]: { exit: 128, stderr: "Permission denied (publickey)." } },
    says: "Permission denied (publickey).",
  },
  {
    when: "origin has a known commit that HEAD lacks",
    answers: { ...BRANCH_BEHIND, [ANCESTRY]: { exit: 1 } },
    says: "origin has commits on feat/x that this checkout does not have",
  },
  {
    when: "origin has a commit this checkout never fetched",
    answers: { ...BRANCH_BEHIND, [ANCESTRY]: { exit: 128, stderr: `fatal: Not a valid commit name ${OLD}\n` } },
    says: "origin has commits on feat/x that this checkout does not have",
  },
];

const FAILED: ReadonlyArray<{ readonly when: string; readonly answers: Answers; readonly says: string }> = [
  {
    when: "origin rejects the push",
    answers: { [PUSH]: { exit: 1, stderr: " ! [rejected] feat/x -> feat/x (fetch first)\n" } },
    says: "rejected as non-fast-forward",
  },
  {
    when: "the pre-push hook fails",
    answers: { [PUSH]: { exit: 1, stderr: "the hook said no\n" } },
    says: "the hook said no",
  },
  {
    when: "origin shows another commit afterwards",
    answers: { [READ_BACK]: { stdout: `${OLD}\t${REF}\n` } },
    says: `origin does not show ${HEAD} on feat/x`,
  },
  {
    when: "origin does not show the branch afterwards",
    answers: { [READ_BACK]: {} },
    says: `origin does not show ${HEAD} on feat/x`,
  },
];

const CliLayer = Layer.mergeAll(
  FileSystem.layerNoop({}),
  Path.layer,
  Stdio.layerTest({}),
  Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("unused"),
      readInput: Effect.die("unused"),
      readLine: Effect.die("unused"),
      display: () => Effect.void,
    })
  )
);

it.layer(CliLayer, { timeout: "60 seconds" })("beep push", (it) => {
  it.effect.each(ACCEPTED)("sends one unforced ref and prints what origin shows when $when", ({ answers }) =>
    Effect.gen(function* () {
      const git = gitWith(answers);
      const lines = yield* linesOf(git, []);
      expect(lines).toEqual([`${HEAD}\t${REF}`]);
      expect(pushesOf(git)).toEqual([PUSH_ARGS]);
      expect(A.dedupe(A.map(git.spawns, (spawn) => spawn.cwd))).toEqual([process.cwd()]);
    })
  );

  it.effect.each(REFUSED)("does not push when $when", ({ answers, says }) =>
    Effect.gen(function* () {
      const git = gitWith(answers);
      const refusal = yield* Effect.flip(linesOf(git, []));
      expect(refusal.message).toContain(says);
      expect(pushesOf(git)).toEqual([]);
    })
  );

  it.effect.each(FAILED)("fails after one attempt when $when", ({ answers, says }) =>
    Effect.gen(function* () {
      const git = gitWith(answers);
      const failure = yield* Effect.flip(linesOf(git, []));
      expect(failure.message).toContain(says);
      expect(pushesOf(git)).toEqual([PUSH_ARGS]);
    })
  );

  it.effect.each(["--force", "-f", "--force-with-lease", "--tags", "--no-verify", "origin", `+${REF}`])(
    "runs no git at all when it is given %s",
    (argument) =>
      Effect.gen(function* () {
        const git = gitWith({});
        const refusal = yield* Effect.flip(linesOf(git, [argument]));
        expect(refusal._tag).toBe("ShowHelp");
        expect(git.spawns).toEqual([]);
      })
  );
});
