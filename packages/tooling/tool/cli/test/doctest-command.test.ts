import * as NodeURL from "node:url";
import { Git } from "@beep/git/Git";
import { docgenCommand } from "@beep/repo-cli/commands/Docgen";
import { DoctestReport } from "@beep/repo-cli/test/Docgen";
import { FsUtilsLive, TSMorphServiceLive } from "@beep/repo-utils";
import { A, Str } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Path from "effect/Path";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";

const CommandPlatformLayer = Layer.provideMerge(Git.layer, Layer.mergeAll(NodeServices.layer, NodeCrypto.layer));
const CommandTestLayer = Layer.mergeAll(
  CommandPlatformLayer,
  FsUtilsLive.pipe(Layer.provideMerge(CommandPlatformLayer)),
  TSMorphServiceLive.pipe(Layer.provideMerge(CommandPlatformLayer)),
  FetchHttpClient.layer
);
const runDocgenCommand = Command.runWith(docgenCommand, { version: "0.0.0" });
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const isString = (value: unknown): value is string => typeof value === "string";
const DOCTEST_FIXTURE_DIR = NodeURL.fileURLToPath(new URL("./fixtures/doctest/", import.meta.url));
const DOCTEST_FIXTURE_PACKAGE = "packages/doctest-fixture";
const decodeDoctestReport = S.decodeUnknownEffect(S.fromJsonString(DoctestReport));

const expectReportedExit = (exit: Exit.Exit<unknown, unknown>, exitCode = 1) => {
  assertTrue(exit._tag === "Failure");
  if (Exit.isFailure(exit)) {
    const error = Cause.squash(exit.cause);
    expect(Runtime.getErrorExitCode(error)).toBe(exitCode);
    expect(Runtime.getErrorReported(error)).toBe(false);
  }
};

const temporaryRepository = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tmpDir = yield* fs.makeTempDirectoryScoped();
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const previousCwd = process.cwd();
      process.chdir(tmpDir);
      return previousCwd;
    }),
    (previousCwd) => Effect.sync(() => process.chdir(previousCwd))
  );
  yield* fs.makeDirectory(path.join(tmpDir, ".git"), { recursive: true });
  return tmpDir;
});

const writeDoctestCommandFixtureRepo = Effect.fn("DoctestCommandTest.writeDoctestCommandFixtureRepo")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = process.cwd();
  const packageDir = path.join(repoRoot, DOCTEST_FIXTURE_PACKAGE);
  const srcDir = path.join(packageDir, "src");

  const argument8 = path.join(repoRoot, "package.json");
  const encodedJson9 = yield* encodeJson({
    name: "@beep/doctest-test-root",
    private: true,
    workspaces: ["packages/*"],
  });
  yield* fs.writeFileString(argument8, encodedJson9);
  yield* fs.makeDirectory(srcDir, { recursive: true });
  const argument9 = path.join(packageDir, "package.json");
  const encodedJson10 = yield* encodeJson({ name: "@beep/doctest-fixture", version: "0.0.0" });
  yield* fs.writeFileString(argument9, encodedJson10);
  yield* Effect.forEach(
    ["assertions", "console-rewrites", "markers", "purity"],
    Effect.fnUntraced(function* (fixtureName) {
      const fixture = yield* fs.readFileString(path.join(DOCTEST_FIXTURE_DIR, `${fixtureName}.ts.txt`));
      const fixtureLines = Str.split(fixture, "\n");
      const selectedLines =
        fixtureName === "console-rewrites"
          ? A.map(A.take(fixtureLines, 1), Str.replace('console.log("ok") // "ok"', "console.log(1 + 1) // 2"))
          : fixtureLines;
      const commentBody = A.join(
        A.map(selectedLines, (line) => ` * ${line}`),
        "\n"
      );
      const source = pipe(
        Match.value(fixtureName),
        Match.when(
          "console-rewrites",
          () => `/**
 * **Example** (Console rewrites)
 *
 * \`\`\`ts
${commentBody}
 * \`\`\`
 */
export const consoleRewriteFixture = true;
`
        ),
        Match.when(
          "assertions",
          () => `/**
 * **Example** (Assertion validation)
 *
 * \`\`\`ts
${commentBody}
 * \`\`\`
 */
export const assertionFixture = true;
`
        ),
        Match.when(
          "markers",
          () => `/**
 * **Example** (Marker fixtures)
 *
${commentBody}
 */
export const markerFixture = true;
`
        ),
        Match.orElse(() => fixture)
      );
      yield* fs.writeFileString(path.join(srcDir, `${fixtureName}.ts`), source);
    }),
    { concurrency: 1, discard: true }
  );

  return { packageDir, repoRoot, srcDir };
});

it.layer(CommandTestLayer, { concurrent: false, timeout: "5 seconds" })("doctest commands", (it) => {
  it.effect("previews selected doctest rewrites as a schema-valid JSON report without writing", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { srcDir } = yield* writeDoctestCommandFixtureRepo();
      const sourcePath = path.join(srcDir, "console-rewrites.ts");
      const before = yield* fs.readFileString(sourcePath);

      yield* runDocgenCommand([
        "doctest",
        "mark",
        "--filter",
        "@beep/doctest-fixture",
        "--include",
        `${DOCTEST_FIXTURE_PACKAGE}/src/console-rewrites.ts`,
        "--json",
      ]);

      const logLines40 = yield* TestConsole.logLines;
      const output = A.join(A.filter(logLines40, isString), "\n");
      const report = yield* decodeDoctestReport(output);
      expect(report.config).toMatchObject({
        filter: "@beep/doctest-fixture",
        include: [`${DOCTEST_FIXTURE_PACKAGE}/src/console-rewrites.ts`],
        json: true,
        write: false,
      });
      expect(report.counts.files).toBe(1);
      expect(report.counts.plannedConsoleRewrites).toBe(1);
      expect(report.changedFiles).toEqual([`${DOCTEST_FIXTURE_PACKAGE}/src/console-rewrites.ts`]);
      const readFileString41 = yield* fs.readFileString(sourcePath);
      expect(readFileString41).toBe(before);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("resolves a filtered Doctest include relative to the selected package src directory", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      yield* writeDoctestCommandFixtureRepo();

      yield* runDocgenCommand([
        "doctest",
        "mark",
        "--filter",
        "@beep/doctest-fixture",
        "--include",
        "console-rewrites.ts",
        "--json",
      ]);

      const logLines42 = yield* TestConsole.logLines;
      const output = A.join(A.filter(logLines42, isString), "\n");
      const report = yield* decodeDoctestReport(output);
      expect(report.config.include).toEqual(["console-rewrites.ts"]);
      expect(report.counts.files).toBe(1);
      expect(report.changedFiles).toEqual([`${DOCTEST_FIXTURE_PACKAGE}/src/console-rewrites.ts`]);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("writes canonical doctest markers and renders the human summary", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { srcDir } = yield* writeDoctestCommandFixtureRepo();
      const sourcePath = path.join(srcDir, "markers.ts");

      yield* runDocgenCommand([
        "doctest",
        "mark",
        "--write",
        "--filter",
        "@beep/doctest-fixture",
        "--include",
        `${DOCTEST_FIXTURE_PACKAGE}/src/markers.ts`,
      ]);

      const rewritten = yield* fs.readFileString(sourcePath);
      const logLines43 = yield* TestConsole.logLines;
      const output = A.join(A.filter(logLines43, isString), "\n");
      expect(rewritten).toContain('```ts import.meta.vitest name="Marker fixtures"');
      expect(output).toContain("doctest: 1 file(s), 3 fence(s)");
      expect(output).toContain("missing-example-title");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("keeps pure-unmarked doctest findings warning-only", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      yield* writeDoctestCommandFixtureRepo();
      yield* runDocgenCommand(["doctest", "verify", "--include", `${DOCTEST_FIXTURE_PACKAGE}/src/purity.ts`]);

      const logLines44 = yield* TestConsole.logLines;
      const output = A.join(A.filter(logLines44, isString), "\n");
      expect(output).toContain("pure-unmarked");
      const errorLines45 = yield* TestConsole.errorLines;
      expect(errorLines45).toEqual([]);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("returns a reported error exit for blocking doctest findings after rendering JSON", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      yield* writeDoctestCommandFixtureRepo();
      const exit = yield* Effect.exit(
        runDocgenCommand([
          "doctest",
          "verify",
          "--filter",
          "@beep/doctest-fixture",
          "--include",
          `${DOCTEST_FIXTURE_PACKAGE}/src/markers.ts`,
          "--json",
        ])
      );

      const logLines46 = yield* TestConsole.logLines;
      const output = A.join(A.filter(logLines46, isString), "\n");
      const report = yield* decodeDoctestReport(output);
      expect(A.map(report.findings, (finding) => finding.kind)).toContain("missing-example-title");
      const errorLines47 = yield* TestConsole.errorLines;
      expect(A.join(A.filter(errorLines47, isString), "\n")).toContain(
        "Doctest verification found 2 blocking finding(s)."
      );
      expectReportedExit(exit);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("reports an invalid doctest mark preview through the rewrite error boundary", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      yield* writeDoctestCommandFixtureRepo();
      const exit = yield* Effect.exit(
        runDocgenCommand(["doctest", "mark", "--include", `${DOCTEST_FIXTURE_PACKAGE}/src/assertions.ts`])
      );

      const errorLines48 = yield* TestConsole.errorLines;
      expect(A.join(A.filter(errorLines48, isString), "\n")).toContain(
        "Rewritten fence failed upstream doctest transform validation."
      );
      expectReportedExit(exit);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );
});
