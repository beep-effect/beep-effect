import { Git } from "@beep/git/Git";
import { lintCommand } from "@beep/repo-cli";
import { TSMorphServiceLive } from "@beep/repo-utils";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { provideScopedLayer } from "@beep/test-utils";
import { A } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as TestConsole from "effect/testing/TestConsole";
import { expectReportedExit } from "./support/CommandTest.ts";

const platform = Layer.provideMerge(Git.layer, Layer.mergeAll(NodeServices.layer, NodeCrypto.layer));
const testLayer = Layer.provideMerge(Layer.mergeAll(FsUtilsLive, TSMorphServiceLive), platform);

const runLintCommand = Command.runWith(lintCommand, { version: "0.0.0" });

const named = "packages/example/src/Named.ts";
const other = "packages/example/src/Other.ts";
const consumer = "packages/example/test/Named.test.ts";

const dataInterface = (name: string) => `export interface ${name} { readonly id: string }`;
const plainDataClass = (name: string) =>
  A.join(
    [
      'import * as S from "effect/Schema";',
      `export class ${name} extends S.Class<${name}>("${name}")({ id: S.String }) {}`,
    ],
    "\n"
  );

const writeSource = Effect.fn("SchemaFirstFilesTest.writeSource")(function* (file: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(file), { recursive: true });
  yield* fs.writeFileString(file, `${text}\n`);
});

const enterRepository = Effect.fn("SchemaFirstFilesTest.enterRepository")(function* (
  sources: ReadonlyArray<readonly [file: string, text: string]>
) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "schema-first-files-" });
  const originalDirectory = process.cwd();
  yield* Effect.acquireRelease(
    Effect.sync(() => process.chdir(directory)),
    () => Effect.sync(() => process.chdir(originalDirectory))
  );
  yield* fs.writeFileString("package.json", '{"name":"@beep/test-root","private":true,"workspaces":["packages/*"]}\n');
  yield* fs.writeFileString("tsconfig.json", '{"compilerOptions":{"strictNullChecks":true}}\n');
  yield* writeSource("packages/example/package.json", '{"name":"@beep/example"}');
  yield* Effect.forEach(sources, ([file, text]) => writeSource(file, text), { concurrency: 1, discard: true });
});

const consoleText = (entries: ReadonlyArray<unknown>): string => A.join(A.filter(entries, P.isString), "\n");

const runSchemaFirst = Effect.fn("SchemaFirstFilesTest.run")(
  function* (args: ReadonlyArray<string>) {
    const exit = yield* Effect.exit(runLintCommand(["schema-first", ...args]));
    const logLines = yield* TestConsole.logLines;
    const errorLines = yield* TestConsole.errorLines;
    return { exit, log: consoleText(logLines), error: consoleText(errorLines) };
  },
  provideScopedLayer(Layer.fresh(TestConsole.layer))
);

it.layer(testLayer, { timeout: "60 seconds" })("lint schema-first --files", (it) => {
  it.effect("reports findings in the named file and none from the rest of the repository", () =>
    Effect.gen(function* () {
      yield* enterRepository([
        [named, dataInterface("NamedPayload")],
        [other, dataInterface("OtherPayload")],
      ]);

      const scoped = yield* runSchemaFirst(["--files", `./${named}`, "--report-scanned-files"]);
      expectReportedExit(scoped.exit);
      expect(scoped.log).toContain("[schema-first] files=1 (scoped; the full run covers the repository)");
      expect(scoped.log).toContain(`[schema-first:scanned] ["${named}"]`);
      expect(scoped.error).toContain(`- ${named} :: NamedPayload [exported-interface]`);
      expect(scoped.error).not.toContain("OtherPayload");

      const full = yield* runSchemaFirst([]);
      expectReportedExit(full.exit);
      expect(full.log).not.toContain("(scoped;");
      expect(full.error).toContain("OtherPayload");
    })
  );

  it.effect("agrees with the full run on whether a class is referenced elsewhere", () =>
    Effect.gen(function* () {
      const finding = `- ${named} :: Payload [plain-data-schema-class]`;
      yield* enterRepository([
        [named, plainDataClass("Payload")],
        [consumer, "export const isPayload = (value: unknown) => value instanceof Payload;"],
      ]);
      const referenced = yield* runSchemaFirst(["--files", named]);
      const referencedFull = yield* runSchemaFirst([]);
      expect(referenced.error).not.toContain(finding);
      expect(referencedFull.error).not.toContain(finding);

      yield* writeSource(consumer, 'export const mention = "Payload";');
      const unreferenced = yield* runSchemaFirst(["--files", named]);
      const unreferencedFull = yield* runSchemaFirst([]);
      expect(unreferenced.error).toContain(finding);
      expect(unreferencedFull.error).toContain(finding);
    })
  );

  it.effect("compares the named files with their own committed rows, including a deleted file's", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const normalizer = A.join(
        [
          'import * as S from "effect/Schema";',
          "export function normalizeName(input: unknown): string {",
          "  return S.decodeUnknownSync(S.String)(input).trim();",
          "}",
        ],
        "\n"
      );
      yield* enterRepository([
        [named, normalizer],
        [other, normalizer],
      ]);
      yield* runSchemaFirst(["--write"]);

      const tracked = yield* runSchemaFirst(["--files", named]);
      expect(tracked.log).toContain("[schema-first] tracked_entries=1");
      expect(tracked.log).toContain("[schema-first] missing_entries=0");
      expect(tracked.log).toContain("[schema-first] stale_entries=0");

      yield* fs.remove(other);
      const untouched = yield* runSchemaFirst(["--files", named]);
      expect(untouched.log).toContain("[schema-first] stale_entries=0");
      const deleted = yield* runSchemaFirst(["--files", other]);
      expectReportedExit(deleted.exit);
      expect(deleted.log).toContain("[schema-first] stale_entries=1");
      expect(deleted.error).toContain(`- ${other} :: normalizeName.trim`);
    })
  );

  it.effect("names the files it skips and passes when none is in scope", () =>
    Effect.gen(function* () {
      yield* enterRepository([[named, dataInterface("NamedPayload")]]);
      const skipped = yield* runSchemaFirst(["--files", "README.md"]);
      expect(skipped.exit).toMatchObject({ _tag: "Success" });
      expect(skipped.log).toContain("[schema-first] skipped 1 file(s) outside the scan scope: README.md");
      expect(skipped.log).toContain("[schema-first] files=0 ");
    })
  );

  it.effect("refuses to write an inventory from a scoped run", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* enterRepository([[named, dataInterface("NamedPayload")]]);
      for (const flag of ["--write", "--admit-parity-backlog"]) {
        const refused = yield* Effect.flip(runLintCommand(["schema-first", "--files", named, flag]));
        expect(refused).toMatchObject({
          _tag: "SchemaFirstFilesModeError",
          message: expect.stringContaining("cannot be combined with --write"),
        });
      }
      const written = yield* fs.exists("standards/schema-first.inventory.jsonc");
      expect(written).toBe(false);
    })
  );
});
