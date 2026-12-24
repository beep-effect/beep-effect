import { it } from "@beep/test-runner";
import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { ts } from "ts-morph";

// Process-wide state a suite can leak into the next file of a shared (`isolate: false`) worker.
const leakPatterns = [
  /process\.chdir\(/,
  /\b(?:temporaryWorkingDirectory|temporaryGitWorkingDirectory|withTempWorkingDirectory)\b/,
  // Any reassignment, anywhere on a line; `exitCode` only appears in child-process scripts.
  /(?<![\w$.])process\.(?!exitCode\b)[A-Za-z_$][\w$]*\s*=(?!=)/,
  /(?<![\w$.])globalThis\.[A-Za-z_$][\w$]*\s*=(?!=)/,
  /\bObject\.defineProperty\(\s*(?:process|globalThis)\b/,
  /\bvi\.spyOn\(\s*process\s*,/,
  /\bvi\.(?:mock|doMock|stubGlobal|stubEnv)\(/,
  /process\.env(?:\.[A-Za-z_$][\w$]*|\[[^\]]+\])\s*=(?!=)/,
  /\bdelete\s+process\.env\b/,
];

type TextRange = readonly [start: number, end: number];

const isLiteralText = (node: ts.Node): boolean =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddleOrTemplateTail(node) ||
  ts.isRegularExpressionLiteral(node);

const literalRanges = (tree: ts.SourceFile): ReadonlyArray<TextRange> => {
  const ranges = A.empty<TextRange>();
  const visit = (node: ts.Node): void => {
    if (isLiteralText(node)) ranges.push([node.getStart(tree), node.end]);
    else ts.forEachChild(node, visit);
  };
  visit(tree);
  return ranges;
};

const withoutLiteralText = (file: string, source: string): string => {
  const ranges = literalRanges(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
  const [end, pieces] = A.mapAccum(ranges, 0, (previous, [start, stop]) => [
    stop,
    `${Str.slice(previous, start)(source)}${Str.repeat(stop - start)(" ")}`,
  ]);
  return `${A.join(pieces, "")}${Str.slice(end)(source)}`;
};

const matchesLeak = (text: string): boolean => A.some(leakPatterns, (pattern) => pattern.test(text));

const cannotBeLiteralText = (source: string, index: number): boolean => {
  const before = Str.slice(0, index)(source);
  const lineStart = O.match(Str.lastIndexOf("\n")(before), { onNone: () => 0, onSome: (newline) => newline + 1 });
  const line = Str.slice(lineStart)(before);
  return !Str.includes("`")(before) && !/['"/]/.test(line);
};

const matchesLeakOutsideAnyQuote = (source: string): boolean =>
  A.some(leakPatterns, (pattern) => {
    const match = pattern.exec(source);
    return match !== null && cannotBeLiteralText(source, match.index);
  });

const leaksProcessState = (file: string, source: string): boolean =>
  matchesLeak(source) && (matchesLeakOutsideAnyQuote(source) || matchesLeak(withoutLiteralText(file, source)));

const censusInputs = Effect.fn("VitestIsolationCensus.inputs")(function* (packageRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const testRoot = path.join(packageRoot, "test");
  const readDirectory1 = yield* fs.readDirectory(testRoot, { recursive: true });
  const testFiles = A.filter(
    readDirectory1,
    (entry) => /\.test\.tsx?$/.test(entry) && !Str.startsWith("fixtures/")(entry)
  );
  const leaking = yield* Effect.forEach(
    testFiles,
    (entry) =>
      Effect.map(fs.readFileString(path.join(testRoot, entry)), (source) =>
        leaksProcessState(entry, source) ? [`test/${entry}`] : []
      ),
    { concurrency: 1 }
  );
  const config = yield* fs.readFileString(path.join(packageRoot, "vitest.config.ts"));
  const listed = Str.split(config, "const isolatedSuites = [")[1] ?? "";
  const declared = A.map(
    A.fromIterable(Str.matchAll(/"([^"]+)"/g)(Str.split(listed, "];")[0] ?? "")),
    (match) => match[1] ?? ""
  );
  return {
    leaking: A.sort(A.flatten(leaking), Str.Order),
    declared,
  };
});

it.each([
  ["process.chdir(root);", true],
  ["process.cwd = () => root;", true],
  ["globalThis.fetch = fake;", true],
  ['const text = "process.cwd = a"; process.cwd = b;', true],
  ['process.env["HOME"] = root;', true],
  ["const label = `${process.chdir(root)}`;", true],
  ['const html = "globalThis.pwned=true";', false],
  ["const fixture = 'vi.mock(\"subject\")';", false],
  ["const fixture = `process.env.HOME = ${home}; delete process.env.CI`;", false],
] as const)("judges %s as a leak: %s", (source, leaks) => {
  expect(leaksProcessState("sample.test.ts", source)).toBe(leaks);
});

it.layer(NodeServices.layer)("repo-cli vitest isolation census", (it) => {
  it.effect("keeps exactly the state-leaking suites in the isolated project", () =>
    Effect.gen(function* () {
      // The census reads this checkout's real test sources.
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fromFileUrl2 = yield* path.fromFileUrl(new URL("..", import.meta.url));
      const packageRoot = yield* fs.realPath(fromFileUrl2);
      const { leaking, declared } = yield* censusInputs(packageRoot);
      expect(declared.length).toBeGreaterThan(0);
      expect(declared).toEqual(A.sort(declared, Str.Order));
      expect(declared).toEqual(leaking);
    })
  );
});
