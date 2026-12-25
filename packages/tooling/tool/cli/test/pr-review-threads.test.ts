import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { readReviewThreads } from "@beep/repo-cli/commands/Pr/internal/ReviewThreads";
import { prCommand } from "@beep/repo-cli/commands/Pr/Pr.command";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import { PrCliLayer, printedLines, stdinOf, threadNode, threadsAnswer } from "./support/PrCommandTest.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const saidLast = (author: { readonly __typename: string; readonly login: string } | null) => ({
  isResolved: true,
  resolvedBy: { login: "author" },
  comments: { nodes: [{ author, body: "Done.", viewerDidAuthor: false }] },
});

const WAITING: ReadonlyArray<{
  readonly when: string;
  readonly changed: Readonly<Record<string, unknown>>;
  readonly waiting: boolean;
}> = [
  { when: "it is unresolved", changed: {}, waiting: true },
  { when: "it is unresolved and outdated", changed: { isOutdated: true, line: null }, waiting: true },
  {
    when: "the author resolved it and a person spoke last",
    changed: saidLast({ __typename: "User", login: "reviewer" }),
    waiting: true,
  },
  {
    when: "the author resolved it and a bot spoke last",
    changed: saidLast({ __typename: "Bot", login: "helper" }),
    waiting: false,
  },
  {
    when: "the author resolved it and spoke last",
    changed: saidLast({ __typename: "User", login: "author" }),
    waiting: false,
  },
  { when: "the account that spoke last is gone", changed: saidLast(null), waiting: false },
  {
    when: "the reviewer resolved it",
    changed: { isResolved: true, resolvedBy: { login: "reviewer" } },
    waiting: false,
  },
];

const runPr = Command.runWith(prCommand, { version: "test" });

it.layer(PrCliLayer, { timeout: "60 seconds" })("beep pr threads", (it) => {
  it.effect.each(WAITING)("reads waiting as $waiting when $when", ({ changed, waiting }) =>
    Effect.gen(function* () {
      const stdout = yield* threadsAnswer([threadNode(changed)]);
      const spawner = ScriptedSpawner.make(() => ({ stdout }));
      const threads = yield* readReviewThreads("/work/repo", 7).pipe(provideSpawner(spawner));
      expect(A.map(threads, (thread) => thread.waiting)).toEqual([waiting]);
    })
  );

  it.effect(
    "lets gh follow the pages and keeps the threads of each page",
    Effect.fnUntraced(function* () {
      const stdout = yield* threadsAnswer([threadNode({})], [threadNode({ id: "PRRT_2" })]);
      const spawner = ScriptedSpawner.make(() => ({ stdout }));
      const threads = yield* readReviewThreads("/work/repo", 7).pipe(provideSpawner(spawner));
      expect(A.map(threads, (thread) => thread.id)).toEqual(["PRRT_1", "PRRT_2"]);
      expect(spawner.spawns).toHaveLength(1);
      expect(A.join(spawner.spawns[0]?.args ?? [], " ")).toBe(
        "api graphql --paginate --slurp -F owner={owner} -F name={repo} -F number=7 -F query=@-"
      );
      const query = yield* stdinOf(spawner.spawns[0]);
      expect(query).toContain("reviewThreads(first: 100, after: $endCursor)");
      expect(query).toContain("pageInfo { hasNextPage endCursor }");
    })
  );

  it.effect(
    "prints the comments of the threads that wait and counts them",
    Effect.fnUntraced(function* () {
      const answered = threadNode({ id: "PRRT_3", ...saidLast({ __typename: "Bot", login: "helper" }) });
      const stdout = yield* threadsAnswer([
        threadNode({}),
        threadNode({
          id: "PRRT_2",
          line: null,
          comments: { nodes: [{ author: null, body: "One.\nTwo.", viewerDidAuthor: false }] },
        }),
        answered,
      ]);
      const lines = yield* runPr(["threads", "7"]).pipe(printedLines(ScriptedSpawner.make(() => ({ stdout }))));
      expect(lines).toEqual([
        "PRRT_1 src/a.ts:3\n@reviewer:\nWhy?\n",
        "PRRT_2 src/a.ts\n@ghost:\nOne.\nTwo.\n",
        "2 review thread(s) of #7 wait for an answer.",
      ]);
    })
  );

  it.effect(
    "fails when GitHub gives only a part of the threads",
    Effect.fnUntraced(function* () {
      const whole = yield* threadsAnswer([]);
      const stdout = Str.replace('"hasNextPage":false', '"hasNextPage":true')(whole);
      const spawner = ScriptedSpawner.make(() => ({ stdout }));
      const failure = yield* runPr(["threads", "7"]).pipe(printedLines(spawner), Effect.flip);
      expect(failure.message).toContain("GitHub gave only a part of the review threads of #7");
    })
  );

  it.effect(
    "fails with what gh said when the read fails",
    Effect.fnUntraced(function* () {
      const spawner = ScriptedSpawner.make(() => ({ exit: 1, stderr: "API rate limit exceeded\n" }));
      const failure = yield* runPr(["threads", "7"]).pipe(printedLines(spawner), Effect.flip);
      expect(failure.message).toContain("API rate limit exceeded");
    })
  );
});
