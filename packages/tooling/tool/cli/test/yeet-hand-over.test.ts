import { Git } from "@beep/git/Git";
import { layerPrGithub } from "@beep/repo-cli/commands/Pr/internal/MergeRead";
import {
  GH_ENDED,
  handOverMerge,
  handOverMergeGate,
  MemoryStats,
  PUBLISH_ENDED,
  QualitySchedulerLive,
  yeetCommand,
} from "@beep/repo-cli/test/Yeet";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { encodeJson, threadNode, threadsAnswer } from "./support/PrCommandTest.ts";
import { HEAD, MERGE, openThreads, PULL, pull, RULES, runOnScene, THREADS } from "./support/PrGithub.ts";
import type { PrScene } from "./support/PrGithub.ts";

const BRANCH = "feat/a-change";
const VIEW_NUMBER = `gh pr view ${BRANCH} --json number --jq .number`;
const VIEW_PULL = "gh pr view 7 --json body,headRefOid,isDraft,labels,state";
const OLD_GATE = "the old gate judges";

const onBranch =
  (branch: string, answers: Readonly<Record<string, string>> = {}) =>
  (line: string) => {
    if (answers[line] !== undefined) return { stdout: answers[line] };
    if (line === VIEW_NUMBER) return { stdout: "7\n" };
    if (Str.includes("--show-current")(line)) return { stdout: `${branch}\n` };
    return Str.startsWith("git ")(line) && Str.endsWith(" HEAD")(line) ? { stdout: `${HEAD}\n` } : undefined;
  };

const runYeet = (args: ReadonlyArray<string>, scene: PrScene = {}) =>
  runOnScene(
    Command.runWith(yeetCommand, { version: "test" })(args).pipe(Effect.provideServiceEffect(Git, Git.make)),
    scene
  );

const judge = (
  given: { readonly sha?: string; readonly tolerate?: ReadonlyArray<string>; readonly dryRun?: boolean },
  scene: PrScene = {}
) =>
  runOnScene(
    Command.runWith(
      Command.make("judge", {}, () =>
        handOverMergeGate({ dryRun: false, pr: 7, sha: HEAD, tolerate: [], ...given }, Console.log(OLD_GATE))
      ).pipe(Command.provide(() => layerPrGithub("."))),
      { version: "test" }
    )([]),
    scene
  );

const TestLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  QualitySchedulerLive,
  Layer.succeed(
    MemoryStats,
    MemoryStats.of({
      availableGib: Effect.succeed(50),
      totalGib: Effect.succeed(128),
      ceilingGib: Effect.succeed(128),
    })
  )
);

const ENDED: ReadonlyArray<readonly [string, ReadonlyArray<string>, string]> = [
  ["the bare command", [], PUBLISH_ENDED],
  ["publish with its old flags", ["publish", "--message", "fix: a thing", "--no-monitor"], PUBLISH_ENDED],
  ["gh", ["gh"], GH_ENDED],
  ["gh with an old operation", ["gh", "pr", "comment", "7"], GH_ENDED],
];

const REFUSED_OPENS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["without a title", ["--body-file", "body.md"]],
  ["without a body", ["--title", "fix: a thing"]],
  ["as a draft", ["--title", "fix: a thing", "--body-file", "body.md", "--draft"]],
  ["as a plan", ["--title", "fix: a thing", "--body-file", "body.md", "--plan"]],
];

const OLD_GATE_ONLY: ReadonlyArray<readonly [string, PrScene]> = [
  [
    "a layer of a stack",
    { answers: { [PULL]: [{ body: pull({ stack: { number: 12, position: 1, size: 2, base: { ref: "main" } } }) }] } },
  ],
  ["a base that is not main", { answers: { [PULL]: [{ body: pull({ base: { ref: "feat/parent", sha: HEAD } }) }] } }],
  [
    "a required reviewer check",
    {
      answers: {
        [RULES]: [
          {
            body: [
              {
                type: "required_status_checks",
                parameters: { required_status_checks: [{ context: "beep-reviewer" }] },
              },
            ],
          },
        ],
      },
    },
  ],
];

it.layer(TestLayer, { timeout: "30 seconds" })("the old commands that ended", (it) => {
  it.effect.each(ENDED)("%s names what to run and fails", ([, args, message]) =>
    Effect.gen(function* () {
      const { calls, refusal, spawns } = yield* runYeet(args);
      expect(refusal).toBe(message);
      expect([calls, spawns]).toEqual([[], []]);
    })
  );
});

it.layer(TestLayer, { timeout: "30 seconds" })("yeet merge-gate", (it) => {
  it.effect("merges with the new command at the full commit of a short one", () =>
    Effect.gen(function* () {
      const { merges, refusal, stdout } = yield* runYeet(["merge-gate", "7", Str.takeLeft(HEAD, 10)]);
      expect(refusal).toBe("");
      expect(merges).toMatchObject([{ sha: HEAD }]);
      expect(stdout).toContain("MERGED #7 -> dddddddddd");
    })
  );

  it.effect("decides without merging for --dry-run", () =>
    Effect.gen(function* () {
      const { merges, refusal } = yield* judge({ dryRun: true });
      expect([merges, refusal]).toEqual([[], ""]);
    })
  );

  it.effect("holds a pull request with an open thread", () =>
    Effect.gen(function* () {
      const { merges, refusal } = yield* judge({}, { answers: { [THREADS]: [openThreads(1)] } });
      expect(refusal).toBe("#7 does not merge: threads-unresolved.");
      expect(merges).toEqual([]);
    })
  );

  it.effect("passes each tolerated check on, so a malformed one is refused", () =>
    Effect.gen(function* () {
      const good = yield* judge({ tolerate: ["Docs=red on main too"] });
      const malformed = yield* judge({ tolerate: ["Docs"] });
      expect(good.refusal).toBe("");
      expect(malformed.refusal).not.toBe("");
      expect(malformed.merges).toEqual([]);
    })
  );

  it.effect.each(["bbbbbbbbbb", "aaaaaaaaa"])("refuses %s, which does not name the head", (sha) =>
    Effect.gen(function* () {
      const { merges, refusal } = yield* judge({ sha });
      expect(refusal).toBe(`#7 is at ${HEAD}, not at ${sha}.`);
      expect(merges).toEqual([]);
    })
  );

  it.effect.each(OLD_GATE_ONLY)("leaves %s to the old gate", ([, scene]) =>
    Effect.gen(function* () {
      const { calls, stdout } = yield* judge({}, scene);
      expect(stdout).toBe(OLD_GATE);
      expect(calls).not.toContain(MERGE);
    })
  );

  it.effect("judges with the new command when the rules of main cannot be read, and holds", () =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* judge(
        {},
        { answers: { [RULES]: [{ status: 404, body: { message: "Not Found" } }] } }
      );
      expect(stdout).not.toContain(OLD_GATE);
      expect(refusal).toContain("#7 does not merge: required-contexts-unknown");
    })
  );

  it.effect.each(["--relaxed", "--force-window", "--alone"])("%s stays with the old gate", (flag) =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* runYeet(["merge-gate", "7", HEAD, "--tolerate", "Docs", flag]);
      expect(refusal).toContain('--tolerate needs "<check name>=<attribution>"');
      expect(stdout).toBe("");
    })
  );
});

it.layer(TestLayer, { timeout: "30 seconds" })("yeet merge", (it) => {
  it.effect("merges the pull request of the branch at the local commit", () =>
    Effect.gen(function* () {
      const { merges, refusal } = yield* runOnScene(handOverMerge().pipe(Effect.provideServiceEffect(Git, Git.make)), {
        programs: onBranch(BRANCH),
      });
      expect(refusal).toBe("");
      expect(merges).toMatchObject([{ sha: HEAD }]);
    })
  );

  it.effect("sweeps nothing when the pull request is held", () =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* runYeet(["merge"], {
        answers: { [THREADS]: [openThreads(1)] },
        programs: onBranch(BRANCH),
      });
      expect(refusal).toBe("#7 does not merge: threads-unresolved.");
      expect(stdout).not.toContain("sweep");
    })
  );
});

it.layer(TestLayer, { timeout: "30 seconds" })("yeet ready, reply and open", (it) => {
  it.effect("ready asks the new command about the pull request of the branch", () =>
    Effect.gen(function* () {
      const view = yield* encodeJson({ body: "", headRefOid: HEAD, isDraft: false, labels: [], state: "OPEN" });
      const { refusal, stdout } = yield* runYeet(["ready", "--inherited", "Lint=red on main"], {
        programs: onBranch(BRANCH, { [VIEW_PULL]: view }),
      });
      expect([refusal, stdout]).toEqual(["", "#7 is ready for review already."]);
    })
  );

  it.effect("reply reads the drafts of the checkout", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const drafts = yield* encodeJson({
        schemaVersion: "yeet-reply-drafts/v1",
        prNumber: 7,
        drafts: [{ threadId: "PRRT_9", body: "Fixed." }],
      });
      yield* fs.makeDirectory(path.join(root, ".beep/yeet"), { recursive: true });
      yield* fs.writeFileString(path.join(root, ".beep/yeet/reply-drafts.json"), drafts);
      const threads = yield* threadsAnswer([threadNode({})]);
      const { stdout } = yield* runYeet(["reply"], {
        programs: (line) => {
          if (Str.includes("--show-toplevel")(line)) return { stdout: `${root}\n` };
          return Str.startsWith("gh api graphql")(line) ? { stdout: threads } : undefined;
        },
      });
      expect(stdout).toBe("failed PRRT_9: #7 has no such review thread.");
    })
  );

  it.effect("open hands its title and body to the new command", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const body = yield* fs.makeTempFileScoped();
      const { refusal } = yield* runYeet(["open", "--title", "fix: a thing", "--body-file", body], {
        programs: onBranch("main"),
      });
      expect(refusal).toBe("main changes only through a pull request. Check out a feature branch.");
    })
  );

  it.effect.each(REFUSED_OPENS)("open is refused %s", ([, args]) =>
    Effect.gen(function* () {
      const { refusal, spawns } = yield* runYeet(["open", ...args]);
      expect(refusal).toContain("beep yeet open now runs `bun run beep pr open");
      expect(spawns).toEqual([]);
    })
  );

  it.effect("open --stack-on stays with the old command", () =>
    Effect.gen(function* () {
      const { refusal } = yield* runYeet(["open", "--stack-on", "5", "--title", "fix: a thing", "--plan"]);
      expect(refusal).not.toContain("beep pr open");
      expect(refusal).not.toBe("");
    })
  );
});
