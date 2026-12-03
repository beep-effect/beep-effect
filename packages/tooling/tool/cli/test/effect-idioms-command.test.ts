import { EFFECT_MODULE_INDEX_DIRECTORY, EffectNeed, effectIdiomsCommand } from "@beep/repo-cli/commands/EffectIdioms";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { expectReportedExit, NodeTestLayer, temporaryWorkingDirectory } from "./support/CommandTest.ts";

const TestLayer = TestConsole.layer.pipe(Layer.provideMerge(NodeTestLayer));

const runEffectIdioms = Command.runWith(effectIdiomsCommand, { version: "0.0.0" });

const consoleMark = Effect.all(
  [Effect.map(TestConsole.logLines, A.length), Effect.map(TestConsole.errorLines, A.length)],
  { concurrency: 1 }
);

const printedSince = Effect.fn(function* ([logMark, errorMark]: readonly [number, number]) {
  const logs = yield* TestConsole.logLines;
  const errors = yield* TestConsole.errorLines;
  return A.join(A.map(A.appendAll(A.drop(logs, logMark), A.drop(errors, errorMark)), String), "\n");
});

const run = Effect.fn(function* (args: ReadonlyArray<string>) {
  const mark = yield* consoleMark;
  yield* runEffectIdioms(args);
  return yield* printedSince(mark);
});

const runFailing = Effect.fn(function* (args: ReadonlyArray<string>) {
  const mark = yield* consoleMark;
  const exit = yield* Effect.exit(runEffectIdioms(args));
  expectReportedExit(exit);
  return yield* printedSince(mark);
});

const fixtureRepository = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* findRepoRoot();
  const root = yield* temporaryWorkingDirectory;
  yield* fs.writeFileString(path.join(root, "bun.lock"), "{}\n");
  yield* fs.copyFile(path.join(repoRoot, "package.json"), path.join(root, "package.json"));
  yield* fs.makeDirectory(path.join(root, "node_modules"), { recursive: true });
  yield* fs.symlink(path.join(repoRoot, "node_modules", "effect"), path.join(root, "node_modules", "effect"));
  yield* fs.symlink(path.join(repoRoot, "node_modules", "@effect"), path.join(root, "node_modules", "@effect"));
  return root;
});

it.layer(TestLayer, { timeout: "180 seconds" })((it) => {
  it.effect("summarises, writes, checks and looks up the module index of the installed packages", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fixtureRepository;
      const summary = yield* run(["index"]);
      expect(Str.split(summary, "\n")).toHaveLength(A.length(EffectNeed.literals));
      expect(summary).toMatch(/^resilience\.md: \d+ modules$/m);
      const firstWrite = yield* run(["index", "--write"]);
      expect(firstWrite).toContain(`missing: ${EFFECT_MODULE_INDEX_DIRECTORY}/README.md`);
      expect(firstWrite).toContain(`effect-idioms index: wrote ${A.length(EffectNeed.literals) + 1} file(s).`);
      const secondWrite = yield* run(["index", "--write"]);
      const check = yield* run(["index", "--check"]);
      expect([secondWrite, check]).toEqual(["effect-idioms index: already current.", "effect-idioms index: current."]);
      const lookup = yield* run(["lookup", "resilience"]);
      expect(lookup).toMatch(/^# Effect module index: resilience/);
      expect(lookup).toContain("| `effect/Schedule` |");
      const directory = path.join(root, EFFECT_MODULE_INDEX_DIRECTORY);
      yield* fs.writeFileString(path.join(directory, "time.md"), "# edited by hand\n");
      yield* fs.writeFileString(path.join(directory, "stale.md"), "# stale\n");
      const failedCheck = yield* runFailing(["index", "--check"]);
      expect(failedCheck).toBe(
        A.join(
          [
            `extra: ${EFFECT_MODULE_INDEX_DIRECTORY}/stale.md`,
            `changed: ${EFFECT_MODULE_INDEX_DIRECTORY}/time.md`,
            "beep effect-idioms index --check: the committed module index differs from the installed Effect packages; run bun run beep effect-idioms index --write",
          ],
          "\n"
        )
      );
    })
  );

  it.effect("refuses --write with --check, lists the valid needs for an unknown one and prints usage", () =>
    Effect.gen(function* () {
      yield* fixtureRepository;
      const refused = yield* runFailing(["index", "--write", "--check"]);
      expect(refused).toBe("beep effect-idioms index: pass --write or --check, not both.");
      const mark = yield* consoleMark;
      const unknown = yield* Effect.exit(runEffectIdioms(["lookup", "telepathy"]));
      expect(unknown._tag).toBe("Failure");
      const unknownOutput = yield* printedSince(mark);
      expect(A.every(EffectNeed.literals, (need) => pipe(unknownOutput, Str.includes(need)))).toBe(true);
      const usage = yield* run([]);
      expect(usage).toContain("Effect module index commands:");
      expect(usage).toContain(`- bun run beep effect-idioms lookup <${A.join(EffectNeed.literals, "|")}>`);
    })
  );
});
