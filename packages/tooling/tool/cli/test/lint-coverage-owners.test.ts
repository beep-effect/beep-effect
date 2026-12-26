import { Git } from "@beep/git/Git";
import { lintCommand } from "@beep/repo-cli";
import { COVERAGE_SCANNED_OWNER_ROWS } from "@beep/repo-cli/test/Quality";
import { TSMorphServiceLive } from "@beep/repo-utils";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe } from "@effect/vitest";
import { assertInclude, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { expectReportedExit } from "./support/CommandTest.ts";
import { readerListText, rowOwnerNames, rowOwnerPackagePath, rowReaderPathsOf } from "./support/CoverageOwnerRows.ts";

// `beep lint coverage-owners` runs in Repo Sanity (hosted-setup-tax TURB-01):
// these cases drive the real command over scoped fixture checkouts.

const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

const testLayer = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    TestConsole.layer,
    FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer))),
    TSMorphServiceLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer)))
  )
);

const runLintCommand = Command.runWith(lintCommand, { version: "0.0.0" });

const READER_PATHS = A.dedupe(A.map(COVERAGE_SCANNED_OWNER_ROWS, ([readerPath]) => readerPath));
const FALLOW_PATH = "standards/fallow.boundaries.generated.jsonc";
const PROJECTION_PATH = "standards/root-package.projection.generated.json";
const REPO_CLI = "@beep/repo-cli";
const REPO_CONFIGS = "@beep/repo-configs";

const writeFile = Effect.fn("LintCoverageOwnersTest.writeFile")(function* (root: string, file: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(root, file);
  yield* fs.makeDirectory(path.dirname(target), { recursive: true });
  yield* fs.writeFileString(target, text);
});

const workspacePackage = (name: string): string =>
  `{ "name": "${name}", "version": "0.0.0", "private": true, "scripts": { "coverage": "vitest run --coverage" } }\n`;

/** A scoped fixture checkout: a workspace root plus the given package manifests and sources. */
const writeFixture = Effect.fn("LintCoverageOwnersTest.writeFixture")(function* (
  files: ReadonlyArray<readonly [string, string]>,
  workspaces: boolean
) {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "lint-coverage-owners-" });
  yield* writeFile(
    root,
    "package.json",
    workspaces
      ? '{ "name": "fixture-root", "private": true, "workspaces": ["packages/*"] }\n'
      : '{ "name": "fixture-root", "private": true }\n'
  );
  yield* Effect.forEach(files, ([file, text]) => writeFile(root, file, text), { concurrency: 1, discard: true });
  return root;
});

/**
 * One package per row owner, its test tree reading the owner's reader paths after `edit` adjusts
 * them, so the unedited fixture's scan equals the rows.
 */
const rowOwnerFiles = (
  edit: (packageName: string, readerPaths: ReadonlyArray<string>) => ReadonlyArray<string> = (_, readerPaths) =>
    readerPaths
): ReadonlyArray<readonly [string, string]> =>
  A.flatMap(rowOwnerNames(COVERAGE_SCANNED_OWNER_ROWS), (packageName) => [
    [`${rowOwnerPackagePath(packageName)}/package.json`, workspacePackage(packageName)] as const,
    [
      `${rowOwnerPackagePath(packageName)}/test/readers.test.ts`,
      readerListText(edit(packageName, rowReaderPathsOf(COVERAGE_SCANNED_OWNER_ROWS, packageName))),
    ] as const,
  ]);

const enterDirectory = (directory: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const previous = process.cwd();
      process.chdir(directory);
      return previous;
    }),
    (previous) => Effect.sync(() => process.chdir(previous))
  );

/** Error lines this run printed, after the lines earlier cases left in the shared TestConsole. */
const runAndCollectErrors = Effect.fn("LintCoverageOwnersTest.runAndCollectErrors")(function* (root: string) {
  const priorErrorLines = yield* TestConsole.errorLines;
  const before = A.length(priorErrorLines);
  const exit = yield* Effect.exit(runLintCommand(["coverage-owners", "--repo-root", root]));
  const errorLines = yield* TestConsole.errorLines;
  const lines = pipe(errorLines, A.drop(before), A.filter(P.isString));
  return { exit, lines } as const;
});

describe("coverage-owners lint command", { concurrent: false }, () => {
  it.layer(testLayer, { timeout: "60 seconds" })((it) => {
    it.effect("passes when the only readers are the row owner's", () =>
      Effect.gen(function* () {
        const root = yield* writeFixture(rowOwnerFiles(), true);
        const { exit, lines } = yield* runAndCollectErrors(root);
        exit.pipe(Exit.isSuccess, assertTrue);
        deepStrictEqual(lines, []);
      })
    );

    it.effect("fails on a reader the rows miss and on a row whose reader is gone", () =>
      Effect.gen(function* () {
        const root = yield* writeFixture(
          rowOwnerFiles((packageName, readerPaths) =>
            Match.value(packageName).pipe(
              Match.when(REPO_CLI, () => A.filter(readerPaths, (path) => path !== FALLOW_PATH)),
              Match.when(REPO_CONFIGS, () => A.append(readerPaths, PROJECTION_PATH)),
              Match.orElse(() => readerPaths)
            )
          ),
          true
        );
        const { exit, lines } = yield* runAndCollectErrors(root);
        expectReportedExit(exit);
        const report = A.join(A.filter(lines, Str.startsWith("[coverage-owners] ")), "\n");
        assertInclude(
          report,
          `[coverage-owners] ${PROJECTION_PATH}: rows @beep/repo-cli; scan @beep/repo-cli, @beep/repo-configs`
        );
        assertInclude(report, `[coverage-owners] ${FALLOW_PATH}: rows @beep/repo-cli; scan (none)`);
      })
    );

    it.effect("defaults to the enclosing checkout, whose rows equal its scan", () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const root = yield* writeFixture([["bun.lock", ""], ...rowOwnerFiles()], true);
        yield* enterDirectory(path.join(root, rowOwnerPackagePath(REPO_CLI), "test"));
        const priorLogLines = yield* TestConsole.logLines;
        const exit = yield* Effect.exit(runLintCommand(["coverage-owners"]));
        exit.pipe(Exit.isSuccess, assertTrue);
        const logLines = yield* TestConsole.logLines;
        const lines = pipe(logLines, A.drop(A.length(priorLogLines)), A.filter(P.isString));
        deepStrictEqual(A.filter(lines, Str.startsWith("[coverage-owners] ")), [
          `[coverage-owners] sources=${A.length(rowOwnerNames(COVERAGE_SCANNED_OWNER_ROWS))} drift=0`,
        ]);
      })
    );

    it.effect("fails when the scan finds no workspace sources", () =>
      Effect.gen(function* () {
        const root = yield* writeFixture([], false);
        const priorLogLines = yield* TestConsole.logLines;
        const before = A.length(priorLogLines);
        const { exit } = yield* runAndCollectErrors(root);
        expectReportedExit(exit);
        exit.pipe(Exit.isFailure, assertTrue);
        const logLines = yield* TestConsole.logLines;
        const logs = A.join(A.filter(A.drop(logLines, before), P.isString), "\n");
        assertInclude(logs, `[coverage-owners] sources=0 drift=${A.length(READER_PATHS)}`);
      })
    );
  });
});
