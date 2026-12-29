import { Git } from "@beep/git/Git";
import { yeetCommand } from "@beep/repo-cli/commands/Yeet";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { encodeJson, threadNode, threadsAnswer } from "./support/PrCommandTest.ts";
import { HEAD, openThreads, PULL, pull, RULES, runOnScene, THREADS } from "./support/PrGithub.ts";
import type { PrScene } from "./support/PrGithub.ts";

const BRANCH = "feat/a-change";
const VIEW_NUMBER = `gh pr view ${BRANCH} --json number --jq .number`;
const VIEW_PULL = "gh pr view 7 --json body,headRefOid,isDraft,labels,state";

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

const TestLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const judge = (
  given: { readonly sha?: string; readonly tolerate?: ReadonlyArray<string>; readonly dryRun?: boolean },
  scene: PrScene = {}
) =>
  runYeet(
    [
      "merge-gate",
      "7",
      given.sha ?? HEAD,
      ...(given.dryRun === true ? ["--dry-run"] : []),
      ...A.flatMap(given.tolerate ?? [], (value) => ["--tolerate", value]),
    ],
    scene
  );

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

  it.effect.each([
    { stack: { number: 12, position: 1, size: 2, base: { ref: "main" } } },
    { base: { ref: "feat/parent", sha: HEAD } },
  ])("refuses a stacked pull request", (fields) =>
    Effect.gen(function* () {
      const { refusal, merges } = yield* judge({}, { answers: { [PULL]: [{ body: pull(fields) }] } });
      expect(refusal).toContain("Stacked");
      expect(merges).toEqual([]);
    })
  );

  it.effect("judges with the new command when the rules of main cannot be read, and holds", () =>
    Effect.gen(function* () {
      const { refusal } = yield* judge({}, { answers: { [RULES]: [{ status: 404, body: { message: "Not Found" } }] } });

      expect(refusal).toContain("#7 does not merge: required-contexts-unknown");
    })
  );

  it.effect.each(["--relaxed", "--force-window"])("refuses %s", (flag) =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* runYeet(["merge-gate", "7", HEAD, "--tolerate", "Docs", flag]);
      expect(refusal).toContain("beep pr merge");
      expect(stdout).toBe("");
    })
  );
});

it.layer(TestLayer, { timeout: "30 seconds" })("yeet merge", (it) => {
  it.effect("merges the pull request of the branch at the local commit", () =>
    Effect.gen(function* () {
      const { merges, refusal } = yield* runYeet(["merge"], {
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

  it.effect("names a replacement for an unknown word", () =>
    Effect.gen(function* () {
      const { refusal } = yield* runYeet(["unknown"]);
      expect(refusal).toContain("beep push");
    })
  );

  it.effect.each([
    ["--title", "a"],
    ["--body-file", "body"],
  ])("requires both open arguments when given %s", (args) =>
    Effect.gen(function* () {
      const { refusal, spawns } = yield* runYeet(["open", ...args]);
      expect(refusal).toContain("beep pr open");
      expect(spawns).toEqual([]);
    })
  );
  it.effect("refuses a stacked base", () =>
    Effect.gen(function* () {
      const { refusal } = yield* runYeet([
        "open",
        "--stack-on",
        "5",
        "--title",
        "fix: a thing",
        "--body-file",
        "body.md",
      ]);
      expect(refusal).toContain("Stacked");
      expect(refusal).not.toBe("");
    })
  );
});
