import { purgeCommand } from "@beep/repo-cli/commands/Purge";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestConsole from "effect/testing/TestConsole";
import {
  gitFixture,
  NodeCommandTestLayer,
  temporaryWorkingDirectory,
  writeProjectFile,
} from "./support/CommandTest.ts";

const TestLayer = Layer.mergeAll(NodeCommandTestLayer, TestConsole.layer);

const purge = Command.runWith(purgeCommand, { version: "0.0.0" });

const OUTPUTS = [
  "dist/app.js",
  "node_modules/left-pad/index.js",
  "docs/generated/index.md",
  "packages/kept/dist/index.js",
  "packages/kept/build/index.js",
  "packages/kept/tsconfig.tsbuildinfo",
] as const;

const KEPT = [
  "bun.lock",
  "docs/guide.md",
  "packages/kept/.env",
  "packages/kept/docs/tracked.md",
  "scratch/dist/other.js",
] as const;

const IGNORED = "dist/\nbuild/\nnode_modules/\n*.tsbuildinfo\n.env\nscratch/\n/docs/generated/\n";

const presentOf = Effect.fn("PurgeTest.presentOf")(function* (files: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  return yield* Effect.filter(files, (file) => fs.exists(file));
});

const expectPresent = Effect.fn("PurgeTest.expectPresent")(function* (
  files: ReadonlyArray<string>,
  expected: ReadonlyArray<string>
) {
  const present = yield* presentOf(files);
  expect(present).toEqual(expected);
});

const checkout = Effect.gen(function* () {
  const root = yield* temporaryWorkingDirectory;
  yield* writeProjectFile(".gitignore", IGNORED);
  yield* writeProjectFile("package.json", '{ "name": "@beep/root", "workspaces": ["packages/*"] }\n');
  yield* writeProjectFile("packages/kept/package.json", '{ "name": "@beep/kept", "version": "1.0.0" }\n');
  yield* Effect.forEach(KEPT, (file) => writeProjectFile(file, "keep\n"), { concurrency: 1 });
  yield* gitFixture(root);
  yield* Effect.forEach(OUTPUTS, (file) => writeProjectFile(file, "built\n"), { concurrency: 1 });
  return root;
});

it.layer(TestLayer, { timeout: "60 seconds" })((it) => {
  describe("beep purge", () => {
    it.effect(
      "removes the outputs of the root and its workspaces and keeps every other file",
      Effect.fnUntraced(function* () {
        yield* checkout;
        yield* purge([]);
        yield* expectPresent(OUTPUTS, []);
        yield* expectPresent(KEPT, KEPT);
        const lines = yield* TestConsole.logLines;
        expect(lines).toContain("Purged the root and 1 workspace(s). Run bun install to restore them.");
        yield* purge(["--lock"]);
        yield* expectPresent(KEPT, A.drop(KEPT, 1));
      })
    );

    it.effect(
      "keeps another Git repository inside an output and says which output it left",
      Effect.fnUntraced(function* () {
        const root = yield* checkout;
        yield* writeProjectFile("node_modules/linked/index.js", "keep\n");
        yield* gitFixture(`${root}/node_modules/linked`);
        yield* purge([]);
        yield* expectPresent(["node_modules/linked/index.js", ...OUTPUTS], ["node_modules/linked/index.js"]);
        const lines = yield* TestConsole.logLines;
        expect(lines).toContain("Left 1 output(s) that hold another Git repository: node_modules");
      })
    );

    it.effect(
      "keeps the files behind a link that leaves the repository",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const outside = yield* fs.makeTempDirectoryScoped();
        yield* fs.makeDirectory(`${outside}/dist`);
        yield* fs.writeFileString(`${outside}/dist/sentinel.txt`, "keep\n");
        yield* fs.writeFileString(`${outside}/package.json`, '{ "name": "@beep/outside", "version": "1.0.0" }\n');
        const root = yield* checkout;
        yield* fs.symlink(outside, `${root}/packages/outside`);
        yield* fs.symlink(`${outside}/dist`, `${root}/packages/kept/coverage`);
        yield* purge([]);
        const sentinel = yield* fs.readFileString(`${outside}/dist/sentinel.txt`);
        expect(sentinel).toBe("keep\n");
        yield* expectPresent(["packages/kept/coverage", ...OUTPUTS], []);
      })
    );

    it.effect(
      "purges a repository that is reached through a link",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const elsewhere = yield* fs.makeTempDirectoryScoped();
        const root = yield* checkout;
        yield* fs.symlink(root, `${elsewhere}/alias`);
        yield* Effect.sync(() => process.chdir(`${elsewhere}/alias`));
        yield* purge([]);
        yield* expectPresent(OUTPUTS, []);
      })
    );
  });
});
