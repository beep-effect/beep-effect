import * as NodeURL from "node:url";
import * as Core from "@beep/repo-docgen/Core";
import { it } from "@beep/test-runner";
import * as BunServices from "@effect/platform-bun/BunServices";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const fixturePath = NodeURL.fileURLToPath(new URL("./fixtures/section-example/", import.meta.url));
const docgenBinPath = NodeURL.fileURLToPath(new URL("../src/bin.ts", import.meta.url));

const expectFencedCode = (
  markdown: string,
  expectedExamples: ReadonlyArray<string>,
  expectedWarnings: ReadonlyArray<string>
) => expect(Core.extractFencedCode(markdown)).toEqual([expectedExamples, expectedWarnings]);

const sectionFixtureWithOutDir = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fixture = yield* fs.makeTempDirectoryScoped({
    directory: path.resolve(fixturePath, ".."),
    prefix: ".section-example-",
  });
  yield* Effect.forEach(
    ["src", "package.json", "docgen.json", "tsc-wrapper.sh"],
    (entry) => fs.copy(path.join(fixturePath, entry), path.join(fixture, entry)),
    { concurrency: "unbounded" }
  );
  yield* fs.makeDirectory(path.join(fixture, ".tmp-docgen"), { recursive: true });
  return fixture;
});

describe("Core", () =>
  void describe("[internal] extractFencedCode", () => {
    it("should extract fenced code blocks from markdown (backticks)", () =>
      expectFencedCode("a\n\n```ts\nconst a = 1\n```\n\nb", ["const a = 1"], []));

    it("should extract fenced code blocks from markdown (tildes)", () =>
      expectFencedCode("a\n\n~~~ts\nconst a = 1\n~~~~\n\nb", ["const a = 1"], []));

    it("should skip-type-checking (backticks)", () =>
      expectFencedCode("a\n\n```ts skip-type-checking a=1\nconst a = 1\n```\n\nb", [], []));

    it("should skip-type-checking (tildes)", () =>
      expectFencedCode("a\n\n~~~ts skip-type-checking a=1\nconst a = 1\n~~~~\n\nb", [], []));

    it("should handle metadata (backticks)", () =>
      expectFencedCode("a\n\n```ts a=1\nconst a = 1\n```\n\nb", ["const a = 1"], []));

    it("should handle metadata (tildes)", () =>
      expectFencedCode("a\n\n~~~ts a=1\nconst a = 1\n~~~~\n\nb", ["const a = 1"], []));

    it("should extract tsx fenced code blocks", () =>
      expectFencedCode("a\n\n```tsx\nconst view = <div />\n```\n\nb", ["const view = <div />"], []));

    it("should preserve tsx fenced code block extensions", () => {
      const [examples, warnings] = Core.extractFencedCodeBlocks("a\n\n```tsx\nconst view = <div />\n```\n\nb");

      expect(examples).toEqual([{ code: "const view = <div />", extension: ".tsx" }]);
      expect(warnings).toEqual([]);
    });

    it("should expose raw info strings and exact source offsets", () => {
      const source = "before\n```typescript import.meta.vitest name='sample'\nconst value = 1\n```\nafter";
      const [details, warnings] = Core.extractFencedCodeBlockDetails(source);
      const detail = details[0];

      expect(warnings).toEqual([]);
      expect(detail).toBeDefined();
      if (detail === undefined) return;
      expect(detail.infoString).toBe("typescript import.meta.vitest name='sample'");
      expect(pipe(source, Str.slice(detail.infoStart, detail.infoEnd))).toBe(detail.infoString);
      expect(pipe(source, Str.slice(detail.codeStart, detail.codeEnd))).toBe("const value = 1\n");
      expect(pipe(source, Str.slice(detail.fenceStart, detail.fenceEnd))).toBe(
        "```typescript import.meta.vitest name='sample'\nconst value = 1\n```"
      );
      expect(detail.extension).toBe(".ts");
    });

    it("should mark only verbatim fence bodies as spliceable in place", () => {
      const source =
        "```ts\r\nconst a = 1\r\n```\n\n> ```ts\n> const b = 2\n> ```\n\n- item\n\n  ```ts\n  const c = 3\n  ```\n\n```ts\nconst d = 4";
      const [details] = Core.extractFencedCodeBlockDetails(source);

      expect(A.map(details, (detail) => detail.inPlace)).toEqual([true, false, false, false]);
    });

    it("should not parse a text without a fence marker run", () => {
      expect(Core.extractFencedCodeBlockDetails("a `` b ~~ c")).toEqual([[], []]);
    });

    it("should preserve compatibility output beside detailed extraction", () => {
      const source = "~~~tsx custom=value\nconst view = <div />\n~~~";
      const [blocks] = Core.extractFencedCodeBlocks(source);
      const [details] = Core.extractFencedCodeBlockDetails(source);

      expect(blocks).toEqual([{ code: "const view = <div />", extension: ".tsx" }]);
      expect(A.map(details, ({ code, extension }) => ({ code, extension }))).toEqual(blocks);
      expect(details[0]?.infoString).toBe("tsx custom=value");
    });

    it("should skip-type-checking for tsx fenced code blocks", () =>
      expectFencedCode("a\n\n```tsx skip-type-checking\nconst view = <div />\n```\n\nb", [], []));

    it("should handle non closing fences (backticks)", () =>
      expectFencedCode(
        "a\n\n```ts\nconst a = 1",
        ["const a = 1"],
        ["Code block does not have a matching closing fence:\na\n\n```ts\nconst a = 1"]
      ));

    it("should handle non closing fences (tildes)", () =>
      expectFencedCode(
        "a\n\n~~~ts\nconst a = 1",
        ["const a = 1"],
        ["Code block does not have a matching closing fence:\na\n\n~~~ts\nconst a = 1"]
      ));

    it("should not open a fence on a marker run inside prose, only on a CommonMark fence", () =>
      expectFencedCode("Write ```ts to open one.\n\n```ts\nconst a = 1\n```", ["const a = 1"], []));

    it("should not close a backtick fence with a tilde run", () =>
      expectFencedCode(
        "```ts\nconst a = 1\n~~~\nconst b = 2",
        ["const a = 1\n~~~\nconst b = 2"],
        ["Code block does not have a matching closing fence:\n```ts\nconst a = 1\n~~~\nconst b = 2"]
      ));

    it("should keep a marker run inside a body line in the body", () =>
      expectFencedCode(
        '```ts\nconst f = extract("~~~ts\\n1\\n~~~")\n```',
        ['const f = extract("~~~ts\\n1\\n~~~")'],
        []
      ));

    it("should read a four-backtick TypeScript fence and end the span at the closing line", () => {
      const source = "````ts\nconst a = 1\n  ````\n";
      const [details, warnings] = Core.extractFencedCodeBlockDetails(source);
      expect(warnings).toEqual([]);
      expect(A.map(details, (detail) => [detail.infoString, detail.code])).toEqual([["ts", "const a = 1"]]);
      const detail = details[0];
      if (detail === undefined) return;
      expect(pipe(source, Str.slice(detail.codeStart, detail.codeEnd))).toBe("const a = 1\n");
      expect(pipe(source, Str.slice(detail.fenceStart, detail.fenceEnd))).toBe("````ts\nconst a = 1\n  ````");
    });

    describe("renderModuleToc", () => {
      it.effect("renders the module table of contents with dash bullets", () =>
        Effect.gen(function* () {
          const toc = yield* Core.renderModuleToc(["src", "Shallow.ts"], "# Shallow\n\n## utils\n\n### run\n");
          expect(toc).toBe("- [Shallow](#shallow)\n  - [utils](#utils)\n    - [run](#run)");
        })
      );

      it.effect("attributes a nesting-depth parse failure to the module path", () =>
        Effect.gen(function* () {
          const tooDeep = `${Str.repeat(300)(">")} foo\n`;
          const error = yield* Effect.flip(Core.renderModuleToc(["src", "Deep.ts"], tooDeep));
          expect(error._tag).toBe("DocgenError");
          expect(error.message).toContain(
            "[Core.renderModuleToc] Failed to render the table of contents of 'src/Deep.ts'"
          );
          expect(error.message).toContain("NestingDepthExceeded");
        })
      );
    });

    it.layer(BunServices.layer)("native compiler", (it) => {
      it.effect(
        "typechecks an Example section harvested from the description",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const completed = yield* Effect.scoped(
            Effect.gen(function* () {
              const fixture = yield* sectionFixtureWithOutDir;
              const outDir = path.join(fixture, ".tmp-docgen");
              const markerPath = path.join(outDir, "tsc-ran");
              const exampleFilesPath = path.join(outDir, "example-files");
              yield* Effect.forEach(
                ["seed.ts.md", "seed.tsx.md", "seed.mts.md", "seed.cts.md"],
                (file) => fs.writeFileString(path.join(outDir, file), ""),
                { concurrency: "unbounded" }
              );
              const child = yield* ChildProcess.make("bun", [docgenBinPath], {
                cwd: fixture,
                stdin: "ignore",
                stderr: "pipe",
                stdout: "pipe",
              });
              const [exitCode, stdout, stderr] = yield* Effect.all(
                [
                  child.exitCode,
                  child.stdout.pipe(
                    Stream.decodeText(),
                    Stream.runFold(
                      () => "",
                      (text, chunk) => text + chunk
                    )
                  ),
                  child.stderr.pipe(
                    Stream.decodeText(),
                    Stream.runFold(
                      () => "",
                      (text, chunk) => text + chunk
                    )
                  ),
                ],
                { concurrency: "unbounded" }
              );
              expect(exitCode, stderr).toBe(0);
              yield* fs.readFileString(markerPath);
              const exampleFiles = yield* fs.readFileString(exampleFilesPath);
              const result = { exampleFiles, exitCode, stderr, stdout, tscRan: true };

              expect(result.exitCode, result.stderr).toBe(0);
              expect(result.exampleFiles).toContain("SectionExampleOwner-property-answer");
              expect(result.tscRan).toBe(true);
              return { fixture, child };
            })
          );
          const exists1 = yield* fs.exists(completed.fixture);
          expect(exists1).toBe(false);
          const isRunning2 = yield* completed.child.isRunning;
          expect(isRunning2).toBe(false);
        })
      );

      it.effect(
        "fails the package that owns an example with a type error",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const failed = yield* Effect.scoped(
            Effect.gen(function* () {
              const fixture = yield* sectionFixtureWithOutDir;
              const sourcePath = path.join(fixture, "src", "index.ts");
              const source = yield* fs.readFileString(sourcePath);
              yield* fs.writeFileString(
                sourcePath,
                Str.replace("const answer: number = 42", 'const answer: number = "forty-two"')(source)
              );
              const child = yield* ChildProcess.make("bun", [docgenBinPath], {
                cwd: fixture,
                stdin: "ignore",
                stderr: "pipe",
                stdout: "pipe",
              });
              const [exitCode, output] = yield* Effect.all(
                [
                  child.exitCode,
                  child.all.pipe(
                    Stream.decodeText(),
                    Stream.runFold(
                      () => "",
                      (text, chunk) => text + chunk
                    )
                  ),
                ],
                { concurrency: "unbounded" }
              );
              return { exitCode, output };
            })
          );
          expect(failed.exitCode, failed.output).not.toBe(0);
          expect(failed.output).toContain("[@beep/docgen-section-example-fixture]");
          expect(failed.output).toContain("constant-sectionExample-0.ts");
          expect(failed.output).toContain("TS2322");
        })
      );
    });
  }));
