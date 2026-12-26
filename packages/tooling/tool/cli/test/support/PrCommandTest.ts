/**
 * How the suites of the pull request commands run a command and script what `gh` answers.
 *
 * @packageDocumentation
 */
import { assertDefined, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Terminal from "effect/Terminal";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./ScriptedProcess.ts";
import type { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";

/** The services a command tree asks for, with an empty file system. */
export const PrCliLayer = Layer.mergeAll(
  FileSystem.layerNoop({}),
  Path.layer,
  SecureRandom.layerWebCrypto,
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

/** Runs a command against the scripted programs and answers with the lines it printed. */
export const printedLines =
  (spawner: ScriptedSpawner) =>
  <Output, E, R>(run: Effect.Effect<Output, E, R>) =>
    run.pipe(
      Effect.andThen(TestConsole.logLines),
      Effect.provideServiceEffect(Console.Console, TestConsole.make),
      provideSpawner(spawner)
    );

/** Reads what one recorded program was given on standard input. */
export const stdinOf = Effect.fnUntraced(function* (spawn: ScriptedSpawner["spawns"][number] | undefined) {
  assertDefined(spawn);
  const stdin = spawn.options.stdin;
  assertTrue(Stream.isStream(stdin));
  return yield* Stream.mkString(Stream.decodeText(stdin));
});

/** The recorded calls, in order, that are not known to only read: any other `gh` call and any `git push`. */
export const writesOf = (spawner: ScriptedSpawner) =>
  A.filter(
    A.map(spawner.spawns, (spawn) => A.join([spawn.command, ...spawn.args], " ")),
    (call) => /^(?:git push|gh (?!pr (?:view|checks) |api graphql --paginate ))/u.test(call)
  );

/** Writes a Markdown file that lives as long as the test and answers with its path. */
export const bodyFile = Effect.fnUntraced(function* (text: string) {
  const fs = yield* FileSystem.FileSystem;
  const file = yield* fs.makeTempFileScoped();
  yield* fs.writeFileString(file, text);
  return file;
});

/** Writes a value as the JSON text `gh` prints. */
export const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

/** One unresolved review thread as GitHub's GraphQL answers it, with the given fields changed. */
export const threadNode = (changed: Readonly<Record<string, unknown>>) => ({
  id: "PRRT_1",
  isResolved: false,
  isOutdated: false,
  path: "src/a.ts",
  line: 3,
  resolvedBy: null,
  comments: { nodes: [{ author: { __typename: "User", login: "reviewer" }, body: "Why?", viewerDidAuthor: false }] },
  ...changed,
});

/** What `gh api graphql --paginate --slurp` prints for the threads of a pull request by `author`. */
export const threadsAnswer = (...pages: ReadonlyArray<ReadonlyArray<ReturnType<typeof threadNode>>>) =>
  encodeJson(
    A.map(pages, (threads, index) => ({
      data: {
        repository: {
          pullRequest: {
            author: { login: "author" },
            reviewThreads: {
              nodes: A.map(threads, ({ comments, ...thread }) => ({
                ...thread,
                comments: { pageInfo: { hasPreviousPage: false }, ...comments },
              })),
              pageInfo: { endCursor: `${index}`, hasNextPage: index + 1 < pages.length },
            },
          },
        },
      },
    }))
  );
