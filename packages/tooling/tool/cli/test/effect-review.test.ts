import {
  EFFECT_READER_PAGE,
  EffectAdviceLine,
  EffectAdviceLineJson,
  EffectProblem,
  EffectReview,
  readEffectChange,
  renderEffectOutcome,
  renderEffectReview,
} from "@beep/repo-cli/commands/EffectIdioms";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeTestLayer } from "./support/CommandTest.ts";
import {
  ADVICE_FILE,
  commitFixture,
  DEMO_FILE,
  DEMO_TEXT,
  demoLines,
  effectReviewRepository,
  runFixtureGit,
  suggest,
  withAdviceRecord,
  writeFixtureFile,
} from "./support/EffectReviewFixture.ts";

const TestLayer = Layer.provideMerge(EffectReview.layer, NodeTestLayer);

const BrokenDiskLayer = EffectReview.layer.pipe(
  Layer.provide(
    Layer.effect(
      FileSystem.FileSystem,
      Effect.map(Effect.service(FileSystem.FileSystem), (fs) =>
        FileSystem.FileSystem.of({
          ...fs,
          makeTempDirectoryScoped: Effect.fn("BrokenDisk.makeTempDirectoryScoped")(() => Effect.die("disk gone")),
          writeFileString: Effect.fn("BrokenDisk.writeFileString")((file, text, options) =>
            fs.writeFileString(Str.endsWith(ADVICE_FILE)(file) ? `${file}/unwritable` : file, text, options)
          ),
        })
      )
    )
  ),
  Layer.provideMerge(NodeTestLayer)
);

const EFFECT_IMPORT = 'import * as Effect from "effect/Effect";\n';

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporary = yield* fs.makeTempDirectoryScoped({ prefix: "effect-review-" });
  const parent = yield* fs.realPath(temporary);
  const root = path.join(parent, "demo");
  const advice = path.join(parent, "advice");
  yield* effectReviewRepository(root);
  return {
    parent,
    root,
    advice,
    recordLines: fs
      .readFileString(path.join(advice, ADVICE_FILE))
      .pipe(Effect.map((text) => A.filter(Str.split(text, "\n"), Str.isNonEmpty))),
    copies: fs.readDirectory(path.join(root, ".beep")).pipe(Effect.orElseSucceed(() => A.empty<string>())),
  };
});

const replaceChecker = Effect.fn(function* (root: string, script: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const checker = path.join(root, "node_modules", ".bin", "tsrs");
  yield* fs.remove(checker);
  yield* fs.writeFileString(checker, `#!/bin/sh\n${script}\n`);
  yield* fs.chmod(checker, 0o755);
});

it.layer(TestLayer, { timeout: "120 seconds" })((it) => {
  it.effect("keeps a correct suggestion and drops a planted wrong export, whatever the file already had", () =>
    Effect.gen(function* () {
      const { root, advice, copies } = yield* fixture;
      const service = yield* EffectReview;
      const outcomeOf = (...edits: Parameters<typeof suggest>[0]["edits"]) =>
        service.tryOut(root, suggest({ edits })).pipe(
          Effect.map((line) => line.outcome),
          withAdviceRecord({ advice })
        );
      const kept = yield* outcomeOf(["xs.length", "A.length(xs)"]);
      expect(kept).toEqual({ _tag: "kept" });
      const wrongExport = yield* outcomeOf(["xs.length", "A.countEverything(xs)"]);
      expect(wrongExport).toMatchObject({ _tag: "dropped", problems: [{ rule: "TS2339", line: 5 }] });
      const secondOfAKind = yield* outcomeOf(["xs.length", "new Map([[1, xs.length]]).size"]);
      expect(secondOfAKind).toMatchObject({ _tag: "dropped", problems: [{ rule: "native-runtime", line: 5 }] });
      const unimported = yield* outcomeOf(["xs[0]", "O.getOrUndefined(A.head(xs))"]);
      expect(unimported).toMatchObject({ _tag: "dropped" });
      const imported = yield* outcomeOf(
        ["xs[0]", "O.getOrUndefined(A.head(xs))"],
        ['from "effect/Array";', 'from "effect/Array";\nimport * as O from "effect/Option";']
      );
      expect(imported).toEqual({ _tag: "kept" });
      const moved = yield* outcomeOf(
        ["export const seen = new Map<string, number>();", "export const seen = MutableHashMap.empty();"],
        ["=> xs[0];", "=>\n  new Map([[0, xs[0]]]).get(0);"],
        ['from "effect/Array";', 'from "effect/Array";\nimport * as MutableHashMap from "effect/MutableHashMap";']
      );
      expect(moved).toMatchObject({ _tag: "dropped", problems: [{ rule: "native-runtime", line: 9 }] });
      const left = yield* copies;
      expect(left).toEqual([]);
    })
  );

  it.effect("reports what each of the four package laws finds, on the line it stands", () =>
    Effect.gen(function* () {
      const { root, advice } = yield* fixture;
      const service = yield* EffectReview;
      const added = [
        'import * as Effect from "effect/Effect";',
        "declare const FrozenGrantSet: { make: (input: object) => unknown };",
        "export const grants = FrozenGrantSet.make({});",
        "export const one = (n: number) => Effect.gen(function* () { return yield* Effect.succeed(n); });",
        "export const names = new Set<string>();",
        "type Options = Readonly<{ name: string }>;",
        "export function named(name: string, options: Options): Options;",
        "export function named(name: string): (options: Options) => Options;",
        "export function named(name: string, options?: Options): Options | ((options: Options) => Options) {",
        "  return options === undefined ? (self) => ({ ...self, name }) : { ...options, name };",
        "}",
      ];
      const { outcome } = yield* service
        .tryOut(
          root,
          suggest({
            edits: [
              ['import * as A from "effect/Array";', A.join(['import * as A from "effect/Array";', ...added], "\n")],
            ],
          })
        )
        .pipe(withAdviceRecord({ advice }));
      expect(outcome).toMatchObject({
        _tag: "dropped",
        problems: expect.arrayContaining([
          expect.objectContaining({ rule: "frozen-grant-set", line: 4 }),
          expect.objectContaining({ rule: "effect-fn", line: 5 }),
          expect.objectContaining({ rule: "native-runtime", line: 6 }),
          expect.objectContaining({ rule: "terse-effect", line: 10, message: "dual-overload" }),
        ]),
      });
    })
  );

  it.effect("keeps a suggestion that shifts old problems or edits the lines they stand on", () =>
    Effect.gen(function* () {
      const { root, advice } = yield* fixture;
      const service = yield* EffectReview;
      const outcomeOf = (...edits: Parameters<typeof suggest>[0]["edits"]) =>
        service.tryOut(root, suggest({ edits })).pipe(
          Effect.map((line) => line.outcome),
          withAdviceRecord({ advice })
        );
      const inPlace = yield* outcomeOf(
        ["export const wrong", "\nexport const one = 1;\nexport const stillWrong"],
        ["string = 1;", "string = 2;"]
      );
      expect(inPlace).toEqual({ _tag: "kept" });
    })
  );

  it.effect("does not try a missing, repeated or overlapping oldText, or a file it cannot check", () =>
    Effect.gen(function* () {
      const { root, advice, recordLines } = yield* fixture;
      const service = yield* EffectReview;
      yield* writeFixtureFile(root, "packages/demo/src/Folder.ts/note.txt", "a directory with the name of a file");
      const outcomes = yield* Effect.forEach(
        [
          suggest({ edits: [["nowhere", "A"]] }),
          suggest({ edits: [["export const", "const"]] }),
          suggest({
            edits: [
              ["xs.length", "A.length(xs)"],
              ["=> xs.length;", "=> 1;"],
            ],
          }),
          suggest({ edits: [["xs.length", "xs.length"]] }),
          suggest({ edits: [["a", "b"]], file: "packages/demo/src/Gone.ts" }),
          suggest({ edits: [["a", "b"]], file: "packages/demo/src/Folder.ts" }),
          suggest({ edits: [["{}", "[]"]], file: "bun.lock" }),
        ],
        (suggestion) => Effect.map(service.tryOut(root, suggestion), (line) => line.outcome),
        { concurrency: 1 }
      ).pipe(withAdviceRecord({ advice }));
      expect(outcomes).toEqual([
        { _tag: "not-tried", reason: "an oldText does not stand in the file" },
        { _tag: "not-tried", reason: "an oldText stands more than once in the file" },
        { _tag: "not-tried", reason: "two edits overlap" },
        { _tag: "not-tried", reason: "the edits change nothing" },
        { _tag: "not-tried", reason: "there is no such file" },
        { _tag: "not-tried", reason: "the file could not be read" },
        { _tag: "not-tried", reason: "the file is not TypeScript" },
      ]);
      const recorded = yield* recordLines;
      expect(recorded).toHaveLength(7);
    })
  );

  it.effect("refuses a file outside the repository, also through a link, and records nothing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { root, parent, advice } = yield* fixture;
      const service = yield* EffectReview;
      yield* writeFixtureFile(parent, "Outside.ts", DEMO_TEXT);
      yield* fs.symlink(path.join(parent, "Outside.ts"), path.join(root, "packages/demo/src/Linked.ts"));
      const refused = ["../Outside.ts", path.join(parent, "Outside.ts"), "packages/demo/src/Linked.ts"];
      const errors = yield* Effect.forEach(
        refused,
        (file) => Effect.flip(service.tryOut(root, suggest({ edits: [["xs.length", "A.length(xs)"]], file }))),
        { concurrency: 1 }
      ).pipe(withAdviceRecord({ advice }));
      expect(A.map(errors, (error) => error.message)).toEqual(
        A.map(refused, (file) => `${file} is outside the repository`)
      );
      const recorded = yield* fs.exists(advice);
      expect(recorded).toBe(false);
    })
  );

  it.effect("removes its copy when the type check breaks and when it is interrupted", () =>
    Effect.gen(function* () {
      const { root, advice, copies } = yield* fixture;
      const service = yield* EffectReview;
      const attempt = service
        .tryOut(root, suggest({ edits: [["xs.length", "A.length(xs)"]] }))
        .pipe(withAdviceRecord({ advice }));
      yield* replaceChecker(root, "echo broken; exit 3");
      const { outcome } = yield* attempt;
      expect(outcome).toMatchObject({ _tag: "not-tried", reason: expect.stringContaining("exited 3: broken") });
      const afterFailure = yield* copies;
      expect(afterFailure).toEqual([]);
      yield* replaceChecker(root, "exec sleep 60");
      const running = yield* Effect.forkChild(attempt);
      const during = yield* copies.pipe(Effect.repeat({ until: A.isReadonlyArrayNonEmpty }));
      expect(during).toEqual([expect.stringMatching(/^effect-try-/)]);
      yield* Fiber.interrupt(running);
      const afterInterruption = yield* copies;
      expect(afterInterruption).toEqual([]);
    })
  );

  it.effect("records runs, suggestions and answers without a home path, user name or session id", () =>
    Effect.gen(function* () {
      const { root, parent, advice, recordLines } = yield* fixture;
      const service = yield* EffectReview;
      const home = `${parent}/somebody`;
      yield* writeFixtureFile(root, "packages/demo/src/Added.ts", `${EFFECT_IMPORT}${demoLines(12)}`);
      const id = yield* Effect.gen(function* () {
        yield* service.review(root, O.none());
        const line = yield* service.tryOut(
          root,
          suggest({ edits: [["nowhere", `"${home}/notes"`]], reason: `Seen in ${home}/notes.` })
        );
        yield* service.answer(root, line.id, "left");
        const unknown = yield* Effect.flip(service.answer(root, "00000000", "followed"));
        expect(unknown.message).toBe("the record holds no suggestion 00000000");
        return line.id;
      }).pipe(withAdviceRecord({ advice, home }));
      const lines = yield* recordLines;
      const decoded = yield* Effect.forEach(lines, EffectAdviceLineJson.decode, { concurrency: 1 });
      expect(decoded).toMatchObject([
        { _tag: "run", harness: "claude-code", source: "last-commit", files: 1, addedLines: 12 },
        { _tag: "suggestion", id, file: DEMO_FILE, reason: "Seen in ~/notes." },
        { _tag: "answer", id, answer: "left" },
      ]);
      const text = A.join(lines, "\n");
      expect(A.filter([parent, "somebody", "session-one"], (secret) => Str.includes(secret)(text))).toEqual([]);
    })
  );

  it.effect("still gives the outcome and takes the answer when the record cannot be written", () =>
    Effect.gen(function* () {
      const { root, parent } = yield* fixture;
      const service = yield* EffectReview;
      yield* writeFixtureFile(parent, "blocked", "a file, not a directory");
      const { outcome } = yield* service
        .tryOut(root, suggest({ edits: [["nowhere", "A"]] }))
        .pipe(withAdviceRecord({ advice: `${parent}/blocked` }));
      expect(outcome._tag).toBe("not-tried");
      const answered = yield* service
        .answer(root, "00000000", "left")
        .pipe(withAdviceRecord({ advice: `${parent}/blocked` }));
      expect(answered).toBeUndefined();
      const warnings = yield* TestConsole.warnLines;
      expect(A.map(warnings, String)).toEqual([
        expect.stringContaining("[effect-idioms] not recorded: "),
        expect.stringContaining("[effect-idioms] not recorded: "),
      ]);
    })
  );

  it.effect("records without a home directory", () =>
    Effect.gen(function* () {
      const { root, advice, recordLines } = yield* fixture;
      const service = yield* EffectReview;
      const advised = withAdviceRecord({ advice, home: "" });
      const { id } = yield* service.tryOut(root, suggest({ edits: [["nowhere", "A"]] })).pipe(advised);
      yield* service.answer(root, id, "left").pipe(advised);
      const lines = yield* recordLines;
      expect(lines).toHaveLength(2);
    })
  );

  it.effect("reads a file whose name git quotes, and counts only the added lines of a changed one", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture;
      const quoted = 'packages/demo/src/café "one"\ttwo.ts';
      yield* writeFixtureFile(root, quoted, demoLines(12));
      yield* writeFixtureFile(root, DEMO_FILE, Str.replace("xs.length", "A.length(xs)")(DEMO_TEXT));
      const added = Effect.map(readEffectChange(root, O.none()), (change) =>
        A.map(change.files, ({ file, addedCode }) => [file, A.length(addedCode)])
      );
      const unstaged = yield* added;
      yield* runFixtureGit(root, ["add", "-A"]);
      const staged = yield* added;
      yield* runFixtureGit(root, ["config", "diff.noprefix", "true"]);
      const unprefixed = yield* added;
      expect(unprefixed).toEqual(staged);
      expect(unstaged).toEqual([
        [quoted, 12],
        [DEMO_FILE, 1],
      ]);
      expect(staged).toEqual(unstaged);
    })
  );

  it.effect("reads what is staged, else what differs from the last commit, and what followed a commit", () =>
    Effect.gen(function* () {
      const { root, advice } = yield* fixture;
      const service = yield* EffectReview;
      const review = (since: O.Option<string>) => service.review(root, since).pipe(withAdviceRecord({ advice }));
      yield* writeFixtureFile(
        root,
        "packages/demo/src/Small.ts",
        `${EFFECT_IMPORT}\n/**\n * Doc.\n */\nexport const all = {\n  one: Effect.void,\n};\n`
      );
      const small = yield* review(O.none());
      expect(small).toContain("There is nothing to read: the change adds 2 line(s) of TypeScript code");
      expect(small).toContain("Nothing is staged");
      yield* writeFixtureFile(root, "packages/demo/src/Added.ts", `${EFFECT_IMPORT}${demoLines(10)}`);
      yield* writeFixtureFile(root, "packages/demo/test/Added.test.ts", demoLines(40));
      yield* writeFixtureFile(root, "packages/demo/src/Types.d.ts", demoLines(40));
      yield* writeFixtureFile(root, "packages/demo/src/_generated/Made.ts", demoLines(40));
      const unstaged = yield* review(O.none());
      expect(unstaged).toContain("Nothing is staged, so this is what differs from the last commit.");
      expect(unstaged).toContain("+++ b/packages/demo/src/Added.ts");
      expect(unstaged).toContain("## effect/Effect\n");
      expect(unstaged).not.toContain("## effect/Cron");
      expect(unstaged).not.toMatch(/Added\.test\.ts|Types\.d\.ts|_generated/);
      yield* runFixtureGit(root, ["add", "packages/demo/src/Added.ts"]);
      const staged = yield* review(O.none());
      expect(staged).toContain("This is what is staged.");
      expect(staged).not.toContain("Small.ts");
      yield* commitFixture(root);
      const since = yield* review(O.some("HEAD~1"));
      expect(since).toContain("This is what was committed after the named commit.");
      expect(since).toContain("+++ b/packages/demo/src/Added.ts");
    })
  );

  it.effect("prints the page word for word between the task and the change", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const page = yield* fs.readFileString(path.join(repoRoot, EFFECT_READER_PAGE));
      const { root, advice } = yield* fixture;
      const service = yield* EffectReview;
      yield* writeFixtureFile(root, "packages/demo/src/Added.ts", `${EFFECT_IMPORT}${demoLines(10)}`);
      const text = yield* service.review(root, O.none()).pipe(withAdviceRecord({ advice }));
      const parts = ["# Your task", page, "# Recent changes in the Effect modules", "# The change\n"];
      const places = A.getSomes(A.map(parts, (part) => Str.indexOf(part)(text)));
      expect(places).toHaveLength(4);
      expect(places).toEqual(A.sort(places, Order.Number));
    })
  );

  it.effect("puts the largest files in first and names each file past the limit", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture;
      yield* writeFixtureFile(root, "packages/demo/src/Tiny.ts", demoLines(3));
      yield* writeFixtureFile(root, "packages/demo/src/Second.ts", demoLines(600));
      yield* writeFixtureFile(root, "packages/demo/src/Large.ts", demoLines(1_600));
      const change = yield* readEffectChange(root, O.none());
      const { text, files, addedLines } = renderEffectReview(change, { page: "", changes: "" });
      expect([files, addedLines]).toEqual([2, 1_603]);
      expect(text).toContain("Left out, because the change is over 100000 characters: packages/demo/src/Second.ts");
    })
  );
});

it.layer(BrokenDiskLayer, { timeout: "120 seconds" })((it) => {
  it.effect("does not try a suggestion when the check itself breaks off", () =>
    Effect.gen(function* () {
      const { root, advice } = yield* fixture;
      const service = yield* EffectReview;
      const { outcome } = yield* service
        .tryOut(root, suggest({ edits: [["xs.length", "A.length(xs)"]] }))
        .pipe(withAdviceRecord({ advice }));
      expect(outcome).toMatchObject({ _tag: "not-tried", reason: expect.stringContaining("the check broke off") });
    })
  );

  it.effect("warns when the answer to a known suggestion cannot be written", () =>
    Effect.gen(function* () {
      const { root, advice, recordLines } = yield* fixture;
      const service = yield* EffectReview;
      const line = yield* EffectAdviceLineJson.encode(
        EffectAdviceLine.cases.suggestion.make({
          ...suggest({ edits: [["nowhere", "A"]] }),
          id: "0a1b2c3d",
          at: DateTime.makeUnsafe(0),
          outcome: { _tag: "kept" },
        })
      );
      yield* writeFixtureFile(advice, ADVICE_FILE, `${line}\n`);
      const earlier = yield* TestConsole.warnLines;
      yield* service.answer(root, "0a1b2c3d", "left").pipe(withAdviceRecord({ advice }));
      const lines = yield* recordLines;
      expect(lines).toEqual([line]);
      const warnings = yield* TestConsole.warnLines;
      expect(A.drop(warnings, A.length(earlier))).toEqual([expect.stringContaining("[effect-idioms] not recorded: ")]);
    })
  );
});

it("prints the id with each outcome, and one line per new problem", () => {
  const problem = EffectProblem.make({ rule: "TS2339", line: 5, message: "No such export." });
  expect(renderEffectOutcome({ id: "a1", outcome: { _tag: "kept" } })).toBe("kept a1");
  expect(renderEffectOutcome({ id: "a1", outcome: { _tag: "dropped", problems: [problem] } })).toBe(
    "dropped a1\n  line 5: TS2339 No such export."
  );
});
