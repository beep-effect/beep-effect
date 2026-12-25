import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { replyCommand } from "@beep/repo-cli/commands/Pr/Reply.command";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { encodeJson, printedLines, stdinOf, threadNode, threadsAnswer } from "./support/PrCommandTest.ts";
import type { ScriptResult } from "@beep/commands/ScriptedSpawner";

type Fields = Readonly<Record<string, unknown>>;

const VIEWER = "helper";

const said = (...comments: ReadonlyArray<readonly [login: string, body: string, type?: string]>) => ({
  comments: {
    nodes: A.map(comments, ([login, body, type]) => ({
      author: { __typename: type ?? "User", login },
      body,
      viewerDidAuthor: login === VIEWER,
    })),
  },
});

const resolvedBy = (login: string) => ({ isResolved: true, resolvedBy: { login } });

const runPr = Command.runWith(Command.make("pr").pipe(Command.withSubcommands([replyCommand])), { version: "test" });

const decodeRequest = S.decodeEffect(S.fromJsonString(S.Struct({ query: S.String, variables: S.Unknown })));

const reply = Effect.fnUntraced(function* (file: Fields, answers: ReadonlyArray<ScriptResult.Encoded>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* fs.makeTempDirectoryScoped();
  const from = path.join(folder, "replies.json");
  const text = yield* encodeJson({ schemaVersion: "yeet-reply-drafts/v1", prNumber: 7, ...file });
  yield* fs.writeFileString(from, text);
  let calls = 0;
  const spawner = ScriptedSpawner.make(() => answers[calls++] ?? { stdout: "{}" });
  const lines = yield* runPr(["reply", "--from", from]).pipe(
    Effect.catch(({ message }) => Console.log(`exit 1: ${message}`)),
    printedLines(spawner)
  );
  const requests = yield* Effect.forEach(
    A.drop(spawner.spawns, 1),
    Effect.fnUntraced(function* (spawn) {
      expect(spawn.args).toEqual(["api", "graphql", "--input", "-"]);
      const stdin = yield* stdinOf(spawn);
      const { query, variables } = yield* decodeRequest(stdin);
      return [Str.includes("resolveReviewThread(")(query) ? "resolve" : "reply", variables] as const;
    }),
    { concurrency: 1 }
  );
  return { calls, lines, requests };
});

const RESULTS: ReadonlyArray<{
  readonly when: string;
  readonly thread: Fields;
  readonly draft: Fields;
  readonly line: string;
  readonly requests: ReadonlyArray<readonly [string, Fields]>;
}> = [
  {
    when: "posts and resolves an open thread",
    thread: {},
    draft: { body: "@file" },
    line: "resolved PRRT_1 src/a.ts:3: The reply is posted.",
    requests: [
      ["reply", { body: "@file", threadId: "PRRT_1" }],
      ["resolve", { threadId: "PRRT_1" }],
    ],
  },
  {
    when: "leaves an open thread open when the draft says so",
    thread: { line: null },
    draft: { body: "Fixed.", resolve: false },
    line: "replied PRRT_1 src/a.ts: The reply is posted.",
    requests: [["reply", { body: "Fixed.", threadId: "PRRT_1" }]],
  },
  {
    when: "only resolves an open thread that has the reply already",
    thread: said([VIEWER, "It is fixed.\r\nThank you."]),
    draft: { body: "It is fixed.\nThank you.\n" },
    line: "resolved PRRT_1 src/a.ts:3: The reply was on the thread already.",
    requests: [["resolve", { threadId: "PRRT_1" }]],
  },
  {
    when: "sends nothing to an open thread that has the reply and stays open",
    thread: said([VIEWER, "Fixed."]),
    draft: { body: "Fixed.", resolve: false },
    line: "replied PRRT_1 src/a.ts:3: The reply was on the thread already.",
    requests: [],
  },
  {
    when: "posts to an open thread again when a reviewer wrote after the same reply",
    thread: said([VIEWER, "Fixed."], ["reviewer", "No, still broken."]),
    draft: { body: "Fixed.", resolve: false },
    line: "replied PRRT_1 src/a.ts:3: The reply is posted.",
    requests: [["reply", { body: "Fixed.", threadId: "PRRT_1" }]],
  },
  {
    when: "does not count a bot that wrote after the reply",
    thread: said([VIEWER, "Fixed."], ["linter", "Thank you.", "Bot"]),
    draft: { body: "Fixed.", resolve: false },
    line: "replied PRRT_1 src/a.ts:3: The reply was on the thread already.",
    requests: [],
  },
  {
    when: "finds its own reply when it runs as a bot",
    thread: said([VIEWER, "Fixed.", "Bot"], ["linter", "Thank you.", "Bot"]),
    draft: { body: "Fixed.", resolve: false },
    line: "replied PRRT_1 src/a.ts:3: The reply was on the thread already.",
    requests: [],
  },
  {
    when: "posts to a thread that has only comments of other bots",
    thread: said(["linter", "Use a const.", "Bot"]),
    draft: { body: "Fixed.", resolve: false },
    line: "replied PRRT_1 src/a.ts:3: The reply is posted.",
    requests: [["reply", { body: "Fixed.", threadId: "PRRT_1" }]],
  },
  {
    when: "sends nothing to a resolved thread that waits but ends with the reply",
    thread: { ...resolvedBy("author"), ...said([VIEWER, "Fixed."]) },
    draft: { body: "Fixed." },
    line: "replied PRRT_1 src/a.ts:3: The reply was on the thread already.",
    requests: [],
  },
  {
    when: "posts to a resolved thread after a reviewer wrote on it, the same words included",
    thread: { ...resolvedBy("author"), ...said([VIEWER, "Fixed."], ["reviewer", "Fixed."]) },
    draft: { body: "Fixed." },
    line: "replied PRRT_1 src/a.ts:3: The reply is posted.",
    requests: [["reply", { body: "Fixed.", threadId: "PRRT_1" }]],
  },
  {
    when: "sends nothing to a thread that does not wait",
    thread: { ...resolvedBy("author"), ...said(["author", "Done."]) },
    draft: { body: "Fixed." },
    line: "stale PRRT_1 src/a.ts:3: The thread does not wait for an answer.",
    requests: [],
  },
];

const BAD_FILES: ReadonlyArray<{ readonly what: string; readonly file: Fields }> = [
  { what: "another version", file: { schemaVersion: "yeet-reply-drafts/v2", drafts: [] } },
  { what: "no pull request", file: { prNumber: 0, drafts: [] } },
  { what: "an empty reply", file: { drafts: [{ threadId: "PRRT_1", body: "" }] } },
  { what: "a draft without a thread", file: { drafts: [{ commentId: 12, body: "Fixed." }] } },
];

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep pr reply", (it) => {
  it.effect.each(RESULTS)("$when", ({ draft, line, requests, thread }) =>
    Effect.gen(function* () {
      const stdout = yield* threadsAnswer([threadNode(thread)]);
      const sent = yield* reply({ drafts: [{ threadId: "PRRT_1", ...draft }] }, [{ stdout }]);
      expect(sent.lines).toEqual([line]);
      expect(sent.requests).toEqual(requests);
    })
  );

  it.effect(
    "goes on after a failed draft and exits 1 at the end",
    Effect.fnUntraced(function* () {
      const stdout = yield* threadsAnswer([threadNode({}), threadNode({ id: "PRRT_2" }), threadNode({ id: "PRRT_3" })]);
      const drafts = A.map(["PRRT_9", "PRRT_1", "PRRT_1", "PRRT_2", "PRRT_3"], (threadId) => ({
        body: "Fixed.",
        threadId,
      }));
      const refused = { exit: 1, stderr: "Resource not accessible\n" };
      const sent = yield* reply({ drafts }, [{ stdout }, {}, {}, refused]);
      expect(sent.lines).toEqual([
        "failed PRRT_9: #7 has no such review thread.",
        "resolved PRRT_1 src/a.ts:3: The reply is posted.",
        "failed PRRT_1 src/a.ts:3: An earlier draft names this thread.",
        expect.stringMatching(/^failed PRRT_2 src\/a\.ts:3: [\s\S]*Resource not accessible/u),
        "resolved PRRT_3 src/a.ts:3: The reply is posted.",
        "exit 1: 3 of 5 drafts failed. Running the file again posts no reply twice.",
      ]);
      expect(A.map(sent.requests, ([kind]) => kind)).toEqual(["reply", "resolve", "reply", "reply", "resolve"]);
    })
  );

  it.effect(
    "posts nothing when bots wrote so much that an earlier reply is out of sight",
    Effect.fnUntraced(function* () {
      const { comments } = said(["linter", "Thank you.", "Bot"]);
      const thread = threadNode({ comments: { ...comments, pageInfo: { hasPreviousPage: true } } });
      const stdout = yield* threadsAnswer([thread]);
      const sent = yield* reply({ drafts: [{ threadId: "PRRT_1", body: "Fixed." }] }, [{ stdout }]);
      expect(sent.lines).toEqual([
        "failed PRRT_1 src/a.ts:3: Its newest 100 comments are all from bots, so an earlier reply cannot be seen. Answer it on GitHub.",
        "exit 1: 1 of 1 drafts failed. Running the file again posts no reply twice.",
      ]);
      expect(sent.requests).toEqual([]);
    })
  );

  it.effect(
    "posts nothing when GitHub gives only a part of the threads",
    Effect.fnUntraced(function* () {
      const whole = yield* threadsAnswer([threadNode({})]);
      const stdout = Str.replace('"hasNextPage":false', '"hasNextPage":true')(whole);
      const sent = yield* reply({ drafts: [{ threadId: "PRRT_1", body: "Fixed." }] }, [{ stdout }]);
      expect(sent.lines).toEqual([expect.stringContaining("exit 1: GitHub gave only a part of the review threads")]);
      expect(sent.requests).toEqual([]);
    })
  );

  it.effect(
    "posts nothing when the rate limit stops the read",
    Effect.fnUntraced(function* () {
      const limited = { exit: 1, stderr: "API rate limit exceeded\n" };
      const sent = yield* reply({ drafts: [{ threadId: "PRRT_1", body: "Fixed." }] }, [limited]);
      expect(sent.lines).toEqual([expect.stringMatching(/^exit 1: [\s\S]*API rate limit exceeded/u)]);
      expect(sent.requests).toEqual([]);
    })
  );

  it.effect.each(BAD_FILES)("starts nothing for a file with $what", ({ file }) =>
    Effect.gen(function* () {
      const sent = yield* reply(file, []);
      expect(sent.lines).toContain("exit 1: Help requested");
      expect(sent.calls).toBe(0);
    })
  );
});
