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
      const aliases = "type HiddenAlias = { readonly id: string };\nexport type TextAlias = string;";
      yield* enterRepository([
        [named, `${dataInterface("NamedPayload")}\n${aliases}`],
        [other, dataInterface("OtherPayload")],
      ]);

      const scoped = yield* runSchemaFirst(["--files", `./${named}`, "--report-scanned-files"]);
      expectReportedExit(scoped.exit);
      expect(scoped.log).toContain("[schema-first] files=1 (scoped; the full run covers the repository)");
      expect(scoped.log).toContain(`[schema-first:scanned] ["${named}"]`);
      expect(scoped.error).toContain(`- ${named} :: NamedPayload [exported-interface]`);
      expect(scoped.error).not.toContain("OtherPayload");
      expect(scoped.error).not.toMatch(/HiddenAlias|TextAlias/u);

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
        [other, "export const unrelated = 1;"],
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

  it.effect("counts a reference elsewhere that spells the class with a unicode escape", () =>
    Effect.gen(function* () {
      yield* enterRepository([
        [named, plainDataClass("Payload")],
        [consumer, "export const matches = (value: unknown) => value instanceof \\u0050ayload;"],
      ]);
      const scoped = yield* runSchemaFirst(["--files", named]);
      const full = yield* runSchemaFirst([]);
      for (const run of [scoped, full]) expect(run.error).not.toContain("[plain-data-schema-class]");
    })
  );

  it.effect("types a named file with the ambient modules the full run loads, without reporting on them", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const declaration = "packages/example/src/vendor.d.ts";
      const finding = `- ${named} :: Probe [exported-interface]`;
      yield* enterRepository([
        [named, 'import type { Timer } from "ambient-vendor";\nexport interface Probe { readonly timer: Timer }'],
        [
          declaration,
          'declare module "ambient-vendor" {\n  export interface Timer { readonly stop: () => void }\n  export interface VendorPayload { readonly id: string }\n}',
        ],
      ]);
      const scoped = yield* runSchemaFirst(["--files", named, "--report-scanned-files"]);
      const full = yield* runSchemaFirst(["--report-scanned-files"]);
      for (const run of [scoped, full]) {
        expect(run.error).not.toContain(finding);
        expect(run.error).not.toContain(declaration);
        expect(run.log).toContain(`[schema-first:scanned] ["${named}"]`);
      }
      expect(scoped.log).toContain("[schema-first] files=1 ");

      yield* fs.remove(declaration);
      const untyped = yield* runSchemaFirst(["--files", named]);
      expect(untyped.error).toContain(finding);
    })
  );

  it.effect("leaves out an ambient module that the full run loads in another chunk", () =>
    Effect.gen(function* () {
      const finding = `- ${named} :: Probe [exported-interface]`;
      yield* enterRepository([
        ["packages/a-vendor/src/vendor.d.ts", 'declare module "ambient-vendor" { export type Timer = () => void }'],
        ...A.makeBy(500, (index): readonly [string, string] => [`packages/b-filler/src/File${index}.ts`, "export {};"]),
        [named, 'import type { Timer } from "ambient-vendor";\nexport interface Probe { readonly timer: Timer }'],
      ]);
      const scoped = yield* runSchemaFirst(["--files", named]);
      const full = yield* runSchemaFirst([]);
      expect(full.error).toContain(finding);
      expect(scoped.error).toContain(finding);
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
      const parityOccurrence = A.join(
        [
          'import { SchemaUtils } from "@beep/schema";',
          'const Title = S.String.pipe(SchemaUtils.withEncodeDefault(() => ""));',
        ],
        "\n"
      );
      yield* enterRepository([
        [named, normalizer],
        [other, `${normalizer}\n${parityOccurrence}`],
      ]);
      const written = yield* runSchemaFirst(["--write", "--admit-parity-backlog"]);
      expect(written.log).toContain("[schema-first] parity backlog admitted: occurrences=1 ");

      const tracked = yield* runSchemaFirst(["--files", named]);
      expect(tracked.log).toContain("[schema-first] tracked_entries=1");
      expect(tracked.log).toContain("[schema-first] missing_entries=0");
      expect(tracked.log).toContain("[schema-first] stale_entries=0");
      expect(tracked.log).toContain("[schema-first] parity ratchet ok: current=0 baseline=0 introduced=0 resolved=0");

      yield* fs.remove(other);
      const untouched = yield* runSchemaFirst(["--files", named]);
      expect(untouched.log).toContain("[schema-first] stale_entries=0");
      const deleted = yield* runSchemaFirst(["--files", other]);
      expectReportedExit(deleted.exit);
      expect(deleted.log).toContain("[schema-first] stale_entries=1");
      expect(deleted.log).toContain("[schema-first] parity ratchet ok: current=0 baseline=1 introduced=0 resolved=1");
      expect(deleted.error).toContain(`- ${other} :: normalizeName.trim`);

      yield* fs.makeDirectory(other);
      const replaced = yield* Effect.flip(runLintCommand(["schema-first", "--files", other]));
      expect(replaced).toMatchObject({
        _tag: "SchemaFirstFilesPathError",
        message: expect.stringContaining(`${other} is a directory`),
      });
    })
  );

  it.effect("names the files it skips and passes when none is in scope", () =>
    Effect.gen(function* () {
      yield* enterRepository([
        [named, dataInterface("NamedPayload")],
        ["README.md", "# Example"],
      ]);
      const skipped = yield* runSchemaFirst(["--files", "README.md"]);
      expect(skipped.exit).toMatchObject({ _tag: "Success" });
      expect(skipped.log).toContain("[schema-first] skipped 1 file(s) outside the scan scope: README.md");
      expect(skipped.log).toContain("[schema-first] files=0 ");
    })
  );

  it.effect("fails on a directory and on a path that neither exists nor has committed rows", () =>
    Effect.gen(function* () {
      yield* enterRepository([[named, dataInterface("NamedPayload")]]);
      for (const [file, reason] of [
        ["packages/example/src", "is a directory"],
        ["packages/example/src/Nope.ts", "does not exist"],
      ] as const) {
        const refused = yield* Effect.flip(runLintCommand(["schema-first", "--files", named, "--files", file]));
        expect(refused).toMatchObject({
          _tag: "SchemaFirstFilesPathError",
          message: expect.stringContaining(`${file} ${reason}`),
        });
      }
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
