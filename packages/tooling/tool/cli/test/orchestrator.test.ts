import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { orchestratorCommand } from "@beep/repo-cli/commands/Orchestrator/Orchestrator.command";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { printedLines } from "./support/PrCommandTest.ts";

type Files = ReadonlyArray<readonly [name: string, text: string]>;
type Env = Readonly<Record<string, string>>;

const START = "1970-01-01T00:00:00.000Z";
const TOO_LATE = "exit 1: Another session changed the role first, so nothing is changed. Run the command again.";

const holds = (session: string) => `${session} holds the role since ${START}.`;

const record = (holder: string) =>
  `{"holder":"${holder}","schemaVersion":"beep-orchestrator-role/v1","since":"${START}"}`;

const runOrchestrator = Command.runWith(orchestratorCommand, { version: "test" });

const runWithEnv = (env: Env, args: ReadonlyArray<string>) =>
  runOrchestrator(args).pipe(
    Effect.catch(({ message }) => Console.log(`exit 1: ${message}`)),
    printedLines(ScriptedSpawner.make(() => ({}))),
    Effect.map((lines) => A.join(A.filter(lines, P.isString), "\n")),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: { ...env } }))
  );

const runAs = (folder: string, session: string, ...args: ReadonlyArray<string>) =>
  runWithEnv({ BEEP_ORCHESTRATOR_STATE_ROOT: folder, T3CODE_THREAD_ID: session }, args);

const missingFolder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const parent = yield* fs.makeTempDirectoryScoped();
  return path.join(parent, "orchestrator");
});

const folderWith = Effect.fnUntraced(function* (files: Files) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* fs.makeTempDirectoryScoped();
  yield* Effect.forEach(files, ([name, text]) => fs.writeFileString(path.join(folder, name), text), {
    concurrency: 1,
    discard: true,
  });
  return folder;
});

const writingOnceBothHaveRead = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const bothHaveRead = yield* Deferred.make<void>();
  let writers = 0;
  const meet = Effect.gen(function* () {
    writers += 1;
    if (writers === 2) yield* Deferred.succeed(bothHaveRead, undefined);
    yield* Deferred.await(bothHaveRead);
  });
  return FileSystem.FileSystem.of({
    ...fs,
    writeFileString: Effect.fn("FileSystem.writeFileString")(function* (
      ...write: Parameters<FileSystem.FileSystem["writeFileString"]>
    ) {
      yield* meet;
      return yield* fs.writeFileString(...write);
    }),
  });
});

const stoppingInTheMiddleOfAWrite = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return FileSystem.FileSystem.of({
    ...fs,
    writeFileString: Effect.fn("FileSystem.writeFileString")(function* (
      ...[file, text, options]: Parameters<FileSystem.FileSystem["writeFileString"]>
    ) {
      yield* fs.writeFileString(file, Str.takeLeft(text, 9), options);
      return yield* PlatformError.systemError({
        _tag: "Unknown",
        module: "FileSystem",
        method: "writeFileString",
        description: "no space left",
      });
    }),
  });
});

const STEPS: ReadonlyArray<readonly [session: string, args: ReadonlyArray<string>, said: string]> = [
  ["one", ["who"], "The role is free."],
  ["one", ["release"], "exit 1: The role is free. Only its holder can pass it on, and this session is one."],
  ["one", ["claim"], holds("one")],
  ["two", ["claim"], `exit 1: ${holds("one")} To take it over, run: beep orchestrator claim --replace one`],
  [
    "two",
    ["claim", "--replace", "three"],
    `exit 1: ${holds("one")} To take it over, run: beep orchestrator claim --replace one`,
  ],
  ["two", ["claim", "--replace", "one"], holds("two")],
  [
    "one",
    ["handover", "--to", "three"],
    `exit 1: ${holds("two")} Only its holder can pass it on, and this session is one.`,
  ],
  ["two", ["handover", "--to", "three"], holds("three")],
  ["three", ["release"], "The role is free."],
  ["two", ["who"], "The role is free."],
  ["two", ["claim"], holds("two")],
];

const IDS: ReadonlyArray<{ readonly env: Env; readonly said: string }> = [
  {
    env: { T3CODE_THREAD_ID: "thread", CLAUDE_CODE_SESSION_ID: "claude", CODEX_THREAD_ID: "codex" },
    said: holds("thread"),
  },
  { env: { T3CODE_THREAD_ID: "", CLAUDE_CODE_SESSION_ID: "claude", CODEX_THREAD_ID: "codex" }, said: holds("claude") },
  { env: { CODEX_THREAD_ID: "codex" }, said: holds("codex") },
  {
    env: {},
    said: "exit 1: This session has no id: set T3CODE_THREAD_ID, CLAUDE_CODE_SESSION_ID or CODEX_THREAD_ID.",
  },
];

const BROKEN: ReadonlyArray<{ readonly what: string; readonly text: string }> = [
  { what: "is empty", text: "" },
  { what: "has another version", text: `{"holder":null,"schemaVersion":"v0","since":"${START}"}` },
  { what: "has no time", text: '{"holder":null,"schemaVersion":"beep-orchestrator-role/v1","since":"soon"}' },
];

const RACES: ReadonlyArray<{
  readonly what: string;
  readonly files: Files;
  readonly one: ReadonlyArray<string>;
  readonly two: ReadonlyArray<string>;
  readonly outcomes: ReadonlyArray<string>;
  readonly after: ReadonlyArray<string>;
}> = [
  {
    what: "two sessions claim the free role",
    files: [],
    one: ["claim"],
    two: ["claim"],
    outcomes: [holds("one"), holds("two")],
    after: ["1.json"],
  },
  {
    what: "a session takes the role over while its holder hands it on",
    files: [["1.json", record("two")]],
    one: ["claim", "--replace", "two"],
    two: ["handover", "--to", "three"],
    outcomes: [holds("one"), holds("three")],
    after: ["1.json", "2.json"],
  },
];

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep orchestrator", (it) => {
  it.effect(
    "passes the role from a free start to its release, one file for each change",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* missingFolder;
      const said = yield* Effect.forEach(STEPS, ([session, args]) => runAs(folder, session, ...args), {
        concurrency: 1,
      });
      expect(said).toEqual(A.map(STEPS, ([, , expected]) => expected));
      const names = yield* fs.readDirectory(folder);
      expect(names).toHaveLength(5);
      const first = path.join(folder, "1.json");
      const text = yield* fs.readFileString(first);
      expect(text).toBe(record("one"));
      const { mode } = yield* fs.stat(first);
      expect(mode % 0o1000).toBe(0o600);
    })
  );

  it.effect.each(RACES)("lets exactly one change through when $what", ({ after, files, one, outcomes, two }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const folder = yield* folderWith(files);
      const racing = yield* writingOnceBothHaveRead;
      const said = yield* Effect.all([runAs(folder, "one", ...one), runAs(folder, "two", ...two)], {
        concurrency: 2,
      }).pipe(Effect.provideService(FileSystem.FileSystem, racing));
      const present = yield* runAs(folder, "four", "who");
      expect(outcomes).toContain(present);
      expect(A.sort(said, Order.String)).toEqual(A.sort([TOO_LATE, present], Order.String));
      const names = yield* fs.readDirectory(folder);
      expect(A.sort(names, Order.String)).toEqual(after);
    })
  );

  it.effect(
    "leaves the role as it was when the write of its record stops half-way",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const folder = yield* folderWith([["1.json", record("two")]]);
      const failing = yield* stoppingInTheMiddleOfAWrite;
      const said = yield* runAs(folder, "two", "release").pipe(Effect.provideService(FileSystem.FileSystem, failing));
      expect(said).toContain("no space left");
      const present = yield* runAs(folder, "one", "who");
      expect(present).toBe(holds("two"));
      const names = yield* fs.readDirectory(folder);
      expect(names).toEqual(["1.json"]);
    })
  );

  it.effect(
    "reads the highest number and leaves other files of the folder alone",
    Effect.fnUntraced(function* () {
      const folder = yield* folderWith([
        ["10.json", record("ten")],
        ["9.json", record("nine")],
        ["11.json.old", "{}"],
        ["host__owner__repo.jsonl", "{}"],
      ]);
      const said = yield* runAs(folder, "one", "who");
      expect(said).toBe(holds("ten"));
    })
  );

  it.effect.each(BROKEN)("does not take the role for free when its record $what", ({ text }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const folder = yield* folderWith([
        ["1.json", record("one")],
        ["2.json", text],
      ]);
      const shown = yield* runAs(folder, "one", "who");
      expect(shown).toMatch(/^exit 1: The role record .*2\.json cannot be read, so its holder is unknown\./u);
      const claimed = yield* runAs(folder, "one", "claim");
      expect(claimed).toBe(shown);
      const names = yield* fs.readDirectory(folder);
      expect(names).toHaveLength(2);
    })
  );

  it.effect(
    "does not take the role for free when its folder cannot be read",
    Effect.fnUntraced(function* () {
      const path = yield* Path.Path;
      const folder = yield* folderWith([["file", ""]]);
      const said = yield* runAs(path.join(folder, "file"), "one", "who");
      expect(said).toMatch(/^exit 1: /u);
    })
  );

  it.effect.each(IDS)("claims with the first session id that is set: $said", ({ env, said }) =>
    Effect.gen(function* () {
      const folder = yield* missingFolder;
      const claimed = yield* runWithEnv({ BEEP_ORCHESTRATOR_STATE_ROOT: folder, ...env }, ["claim"]);
      expect(claimed).toBe(said);
    })
  );

  it.effect(
    "refuses a handover to nobody",
    Effect.fnUntraced(function* () {
      const folder = yield* folderWith([["1.json", record("one")]]);
      const said = yield* runAs(folder, "one", "handover", "--to", "");
      expect(said).toContain("exit 1: Help requested");
      const holder = yield* runAs(folder, "one", "who");
      expect(holder).toBe(holds("one"));
    })
  );
});

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep orchestrator a minute later", (it) => {
  it.effect(
    "keeps the time when the holder claims again and changes it with the holder",
    Effect.fnUntraced(function* () {
      const folder = yield* folderWith([["1.json", record("one")]]);
      yield* TestClock.adjust("1 minute");
      const again = yield* runAs(folder, "one", "claim");
      expect(again).toBe(holds("one"));
      const passed = yield* runAs(folder, "one", "handover", "--to", "two");
      expect(passed).toBe("two holds the role since 1970-01-01T00:01:00.000Z.");
    })
  );
});
