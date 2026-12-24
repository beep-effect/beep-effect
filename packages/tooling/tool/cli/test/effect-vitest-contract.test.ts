import * as NodeURL from "node:url";
import { fcRuns } from "@beep/fc-runs";
import {
  applyEffectVitestPrimitiveGraph,
  countEffectVitestSourceLines,
  decodeEffectVitestFindingJson,
  detectEffectVitestFindings,
  diffEffectVitestFindings,
  discoverEffectVitestBrowserModePaths,
  discoverEffectVitestSourcePaths,
  EffectVitestCensusPath,
  EffectVitestCensusRow,
  EffectVitestFinding,
  EffectVitestInventoryDocument,
  EffectVitestInventoryPath,
  EffectVitestLintOptions,
  EffectVitestPackageTiming,
  EffectVitestPrimitive,
  EffectVitestPrimitiveGraphDocument,
  EffectVitestReplacement,
  EffectVitestSourceFileGlobs,
  formatEffectVitestIntroducedReport,
  makeEffectVitestFindingKey,
  preserveEffectVitestExceptions,
  readEffectVitestInventory,
  readEffectVitestPrimitiveGraph,
  runEffectVitestLint,
  verifyEffectVitestPin,
} from "@beep/repo-cli/commands/Lint";
import { FsUtils, FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { A, Str } from "@beep/utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { NodeCrypto, NodePath, NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { Project } from "ts-morph";
import type { FsUtilsShape } from "@beep/repo-utils/FsUtils";

// The discovery scan's include globs. A test double answers only that call with its fixture files;
// every other glob (workspace manifests among them) reaches the real filesystem.
const discoveryIncludes = A.join(
  A.filter(EffectVitestSourceFileGlobs, (glob) => !Str.startsWith("!")(glob)),
  "\n"
);
const withDiscoveredSources = (fsUtils: FsUtilsShape, files: ReadonlyArray<string>): FsUtilsShape => ({
  ...fsUtils,
  globFiles: (pattern, options) =>
    A.join(A.ensure(pattern), "\n") === discoveryIncludes ? Effect.succeed(files) : fsUtils.globFiles(pattern, options),
});

const encodeInventoryJson = S.encodeEffect(S.fromJsonString(EffectVitestInventoryDocument));
const encodeCensusJson = S.encodeEffect(S.fromJsonString(S.Array(EffectVitestCensusRow)));
const decodeCensusJson = S.decodeUnknownEffect(S.fromJsonString(S.Array(EffectVitestCensusRow)));
const isEffectVitestFinding = S.is(EffectVitestFinding);
const isEffectVitestPackageTiming = S.is(EffectVitestPackageTiming);

const discoveryLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)))
);
const repositoryRoot = NodeURL.fileURLToPath(new URL("../../../../..", import.meta.url));
// A checked-in test whose native-subject EV010 row is a reviewed exception, so the scan
// below always reports at least one finding for it.
const scannedTestFile = "packages/tooling/tool/cli/test/build-turbo-outputs.test.ts";

const fixtureInventoryFileSystem = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const inventory = path.join(repositoryRoot, EffectVitestInventoryPath);
  const content = yield* encodeInventoryJson(
    EffectVitestInventoryDocument.make({
      schemaVersion: "effect-vitest-inventory/v1",
      effectVitestVersion: "4.2.2",
      scope: [],
      findings: [],
    })
  );
  return {
    ...fs,
    exists: (file: string) => (file === inventory ? Effect.succeed(true) : fs.exists(file)),
    readFileString: (file: string) => (file === inventory ? Effect.succeed(content) : fs.readFileString(file)),
  };
});

const finding = (line: number, evidence: string, ordinal = 1): EffectVitestFinding =>
  EffectVitestFinding.make({
    id: `EV001:packages/example/test/a.test.ts:${line}:runSync@4#${ordinal}`,
    lens: "detector",
    ruleId: "EV001",
    package: "@beep/example",
    file: "packages/example/test/a.test.ts",
    line,
    endLine: O.some(line),
    symbol: O.some("runSync"),
    testName: O.some("example"),
    class: "runtime-boundary-in-test",
    evidence,
    replacement: EffectVitestReplacement.make({ primitive: "it.effect", sketch: "Return the Effect." }),
    severity: "major",
    confidence: 0.95,
    mechanization: "detector",
    status: "open",
    reason: O.none(),
    fixSha: O.none(),
  });

it.effect.prop(
  "preserves every census row through its persisted JSON codec",
  { rows: S.Array(EffectVitestCensusRow) },
  ({ rows }) =>
    Effect.gen(function* () {
      const encoded = yield* encodeCensusJson(rows);
      const decoded = yield* decodeCensusJson(encoded);
      deepStrictEqual(
        decoded,
        A.map(rows, (row) => EffectVitestCensusRow.make(row))
      );
      const encodedCensusJson = yield* encodeCensusJson(decoded);
      deepStrictEqual(encodedCensusJson, encoded);
    }),
  { arbitrary: fcRuns(25) }
);

it("keeps symbol absence and literal ordinal suffixes distinct in canonical keys", () => {
  const base = finding(4, "Fx.runSync(program)");
  const absent = EffectVitestFinding.make({ ...base, symbol: O.none() });
  assertTrue(
    makeEffectVitestFindingKey(absent) ===
      "EV001::packages/example/test/a.test.ts::::runtime-boundary-in-test::Fx.runSync(program)::#1"
  );
  assertFalse(makeEffectVitestFindingKey(absent) === makeEffectVitestFindingKey(base));
  for (const [id, suffix] of [
    ["legacy", "#legacy"],
    ["legacy#", "#"],
    ["legacy#2#3", "#3"],
  ]) {
    assertTrue(id !== undefined && suffix !== undefined);
    const row = EffectVitestFinding.make({ ...base, id });
    assertTrue(Str.endsWith(`::${suffix}`)(makeEffectVitestFindingKey(row)));
  }
});

it("uses the P0a physical-line convention", () => {
  assertTrue(countEffectVitestSourceLines("") === 0);
  assertTrue(countEffectVitestSourceLines("one") === 1);
  assertTrue(countEffectVitestSourceLines("one\ntwo") === 2);
  assertTrue(countEffectVitestSourceLines("one\ntwo\n") === 2);
});

it.layer(discoveryLayer, { timeout: "30 seconds" })("discovery filesystem", (it) => {
  it.effect(
    "persists the scanned inventory and census to their configured artifact paths",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fsUtils = yield* FsUtils;
      const output = yield* fs.makeTempDirectoryScoped({ prefix: "effect-vitest-write-contract-" });
      const inputs = A.map(["z.test.ts", "a.test.ts"], (name) => path.join(output, name));
      yield* Effect.forEach(
        inputs,
        (input) =>
          fs.writeFileString(
            input,
            'import { it } from "@effect/vitest"; import { Effect } from "effect"; it("fixture", () => Effect.runSync(Effect.void));\n'
          ),
        { concurrency: 1 }
      );
      const timing = yield* runEffectVitestLint(EffectVitestLintOptions.make({ census: true, write: true })).pipe(
        Effect.provideService(FsUtils, withDiscoveredSources(fsUtils, inputs)),
        Effect.provideService(Path.Path, {
          ...path,
          resolve: (...segments) =>
            segments.length === 2 &&
            (segments[1] === EffectVitestInventoryPath || segments[1] === EffectVitestCensusPath)
              ? path.resolve(output, segments[1])
              : path.resolve(...segments),
        })
      );
      const inventory = yield* readEffectVitestInventory(output).pipe(Effect.map(O.getOrThrow));
      assertTrue(inventory.effectVitestVersion === "4.2.2");
      assertTrue(inventory.findings.length === timing.findingCount);
      assertTrue(A.some(inventory.findings, (row) => row.ruleId === "EV001"));
      const findingIds = A.map(inventory.findings, (row) => row.id);
      deepStrictEqual(findingIds, A.sort(findingIds, Str.Order));
      const census = yield* fs
        .readFileString(path.join(output, EffectVitestCensusPath))
        .pipe(Effect.flatMap(decodeCensusJson));
      deepStrictEqual(
        A.map(census, (row) => path.basename(row.file)),
        ["a.test.ts", "z.test.ts"]
      );
      assertTrue(timing.fileCount === census.length);
    })
  );

  it.effect(
    "rejects newly detected membership when the baseline is absent, without reading any census",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fsUtils = yield* FsUtils;
      const absolute = path.join(repositoryRoot, scannedTestFile);
      const inventory = path.join(repositoryRoot, EffectVitestInventoryPath);
      // The census is a measurement, not a ratchet input: neither its ignored
      // path nor the retired committed copy may be touched by the default mode.
      const censusPaths = A.map([EffectVitestCensusPath, "standards/effect-vitest.census.json"], (file) =>
        path.join(repositoryRoot, file)
      );
      const refuseCensus = (file: string) =>
        A.contains(censusPaths, file) ? Effect.die(`the ratchet touched the census at ${file}`) : Effect.void;
      let reported = A.empty<string>();
      const currentConsole = yield* Console.Console;
      const capturingConsole: Console.Console = {
        ...currentConsole,
        error: (...args) => {
          reported = A.appendAll(reported, A.map(args, String));
        },
      };
      const failure = yield* runEffectVitestLint(EffectVitestLintOptions.make({ census: false, write: false })).pipe(
        Effect.provideService(FsUtils, withDiscoveredSources(fsUtils, [absolute])),
        Effect.provideService(FileSystem.FileSystem, {
          ...fs,
          exists: (file) =>
            Effect.andThen(refuseCensus(file), file === inventory ? Effect.succeed(false) : fs.exists(file)),
          readFileString: (file, encoding) => Effect.andThen(refuseCensus(file), fs.readFileString(file, encoding)),
          writeFileString: (file, data, options) =>
            Effect.andThen(refuseCensus(file), fs.writeFileString(file, data, options)),
        }),
        Effect.provideService(Console.Console, capturingConsole),
        Effect.flip
      );
      assertTrue(failure._tag === "CliReportedExit");
      assertTrue(failure.message === "effect-vitest: ratchet failed on new instances.");
      assertTrue(O.exists(A.head(reported), (line) => /^\[effect-vitest\] \d+ new finding\(s\)$/u.test(line)));
      assertTrue(A.some(reported, Str.startsWith(`[effect-vitest]   ${scannedTestFile}: `)));
      assertTrue(O.exists(A.last(reported), Str.startsWith("[effect-vitest] total: ")));
    })
  );

  it.effect(
    "rejects a mismatched baseline pin even when discovery is empty",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fsUtils = yield* FsUtils;
      const inventory = path.join(repositoryRoot, EffectVitestInventoryPath);
      const content = yield* encodeInventoryJson(
        EffectVitestInventoryDocument.make({
          schemaVersion: "effect-vitest-inventory/v1",
          effectVitestVersion: "4.0.0-rc.111",
          scope: [],
          findings: [],
        })
      );
      const failure = yield* runEffectVitestLint(EffectVitestLintOptions.make({ census: false, write: false })).pipe(
        Effect.provideService(FsUtils, withDiscoveredSources(fsUtils, [])),
        Effect.provideService(FileSystem.FileSystem, {
          ...fs,
          exists: (file) => (file === inventory ? Effect.succeed(true) : fs.exists(file)),
          readFileString: (file, encoding) =>
            file === inventory ? Effect.succeed(content) : fs.readFileString(file, encoding),
        }),
        Effect.flip
      );
      assertTrue(failure._tag === "EffectVitestLintError");
      assertTrue(
        Str.includes("Baseline pin 4.0.0-rc.111 does not match graph pin 4.2.2")(failure.message),
        failure.message
      );
    })
  );

  it.effect(
    "retains resource-wrapper definitions but filters test-only rules from support inputs",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fsUtils = yield* FsUtils;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "effect-vitest-support-" });
      const input = path.join(root, "support.ts");
      const output = path.join(root, "rows");
      yield* fs.writeFileString(
        input,
        A.join(
          [
            'import { it } from "@effect/vitest";',
            'import { Effect } from "effect";',
            "export const withRepo = () => Effect.acquireRelease(acquire, release);",
            'it("plain runtime", () => Effect.runSync(program));',
          ],
          "\n"
        )
      );
      const timing = yield* runEffectVitestLint(
        EffectVitestLintOptions.make({ census: false, write: false, rows: O.some(output) })
      ).pipe(
        Effect.provideService(FsUtils, withDiscoveredSources(fsUtils, [input])),
        Effect.provideServiceEffect(FileSystem.FileSystem, fixtureInventoryFileSystem())
      );
      assertTrue(timing.fileCount === 1);
      assertTrue(timing.findingCount === 1);
      const files = yield* fs.readDirectory(output);
      assertTrue(files.length === 1);
      const file = files[0];
      assertTrue(file !== undefined);
      const text = yield* fs.readFileString(path.join(output, file));
      const row = decodeEffectVitestFindingJson(Str.trim(text));
      assertTrue(O.isSome(row), "Expected the support definition row");
      assertTrue(row.value.ruleId === "EV003");
      assertTrue(O.contains(row.value.symbol, "withRepo"));
    })
  );

  it.effect(
    "rejects missing, malformed and wrongly named installed package metadata before version comparison",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const graph = yield* readEffectVitestPrimitiveGraph(repositoryRoot);
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "effect-vitest-invalid-pin-" });
      const packagePath = path.join(root, "node_modules/@effect/vitest/package.json");
      const missing = yield* verifyEffectVitestPin(root, graph).pipe(Effect.flip);
      assertTrue(Str.includes("Unable to read the installed @effect/vitest package metadata")(missing.message));
      yield* fs.makeDirectory(path.dirname(packagePath), { recursive: true });
      for (const content of ["{broken", '{"name":"other-package","version":"4.0.2"}']) {
        yield* fs.writeFileString(packagePath, content);
        const malformed = yield* verifyEffectVitestPin(root, graph).pipe(Effect.flip);
        assertTrue(Str.includes("Unable to decode installed @effect/vitest package metadata")(malformed.message));
        assertFalse(Str.includes("does not match graph pin")(malformed.message));
      }
    })
  );

  it.effect(
    "passes the default membership ratchet for an empty discovered scope without writing artifacts",
    Effect.fnUntraced(function* () {
      const fsUtils = yield* FsUtils;
      const timing = yield* runEffectVitestLint(EffectVitestLintOptions.make({ census: false, write: false })).pipe(
        Effect.provideService(FsUtils, withDiscoveredSources(fsUtils, [])),
        Effect.provideServiceEffect(FileSystem.FileSystem, fixtureInventoryFileSystem())
      );
      assertTrue(timing.fileCount === 0);
      assertTrue(timing.findingCount === 0);
    })
  );

  it.effect(
    "routes scanner identities through platform-relative paths and canonicalizes Windows separators",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fsUtils = yield* FsUtils;
      const windowsContext = yield* Layer.build(NodePath.layerWin32);
      const windows = Context.get(windowsContext, Path.Path);
      const output = yield* fs.makeTempDirectoryScoped({ prefix: "effect-vitest-paths-" });
      const file = scannedTestFile;
      const absolute = path.join(repositoryRoot, file);
      const scan = Effect.fnUntraced(function* (prefix: string, index: number) {
        const calls = A.empty<readonly [string, string]>();
        const rows = path.join(output, `${index}`);
        const relative = (from: string, to: string): string => {
          calls.push([from, to]);
          return windows.relative(`${prefix}${from}`, `${prefix}${to}`);
        };
        const timing = yield* runEffectVitestLint(
          EffectVitestLintOptions.make({ census: false, write: false, rows: O.some(rows) })
        ).pipe(
          Effect.provideService(FsUtils, withDiscoveredSources(fsUtils, [absolute])),
          Effect.provideService(Path.Path, { ...path, relative }),
          Effect.provideServiceEffect(FileSystem.FileSystem, fixtureInventoryFileSystem())
        );
        assertTrue(timing.fileCount === 1);
        assertTrue(timing.findingCount > 0);
        assertTrue(
          A.some(calls, ([from, to]) => path.resolve(from) === path.resolve(repositoryRoot) && to === absolute)
        );
        const names = yield* fs.readDirectory(rows);
        assertTrue(names.length === 1);
        const name = names[0];
        assertTrue(name !== undefined);
        const text = yield* fs.readFileString(path.join(rows, name));
        const findings = A.map(A.filter(Str.split("\n")(text), Str.isNonEmpty), (line) => {
          const finding = decodeEffectVitestFindingJson(line);
          assertTrue(O.isSome(finding), "Expected a schema-valid scanner row");
          assertTrue(finding.value.file === file);
          assertFalse(Str.includes("\\")(finding.value.id));
          return finding.value;
        });
        return findings;
      });
      const drive = yield* scan("C:", 0);
      const unc = yield* scan("\\\\server\\share", 1);
      deepStrictEqual(unc, drive);
    })
  );

  it.effect(
    "discovers the exact D9 fixture set through FsUtils before constructing the Project",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "effect-vitest-discovery-" });
      const included = [
        "apps/labs/demo/test/App.test.ts",
        "packages/demo/test/Example.test.ts",
        "packages/demo/test/support.ts",
      ];
      const excluded = [
        "effect-vitest-lab/test/Stale.test.ts",
        "goals/effect-vitest-canon/test/Packet.test.ts",
        "packages/demo/node_modules/dep/test/Dependency.test.ts",
        "packages/demo/src/Subject.ts",
        // `tsc` build output: declarations a built package emits beside its tests.
        "packages/demo/dist/test/Example.test-kit.d.ts",
        "packages/demo/dist/internal/test/Support.d.ts",
        "apps/labs/demo/dist/App.test.js",
      ];
      yield* Effect.forEach(
        [...included, ...excluded],
        Effect.fnUntraced(function* (relativePath) {
          const absolutePath = path.join(root, relativePath);
          yield* fs.makeDirectory(path.dirname(absolutePath), { recursive: true });
          yield* fs.writeFileString(absolutePath, "export const fixture = true;\n");
        }),
        { concurrency: 1, discard: true }
      );

      const discovered = yield* discoverEffectVitestSourcePaths(root);
      const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true });
      project.addSourceFilesAtPaths(discovered);
      const projectPaths = A.map(project.getSourceFiles(), (sourceFile) =>
        Str.replace(`${root}/`, "")(sourceFile.getFilePath())
      );
      assertTrue(
        projectPaths.length === included.length &&
          A.every(included, (relativePath) => A.contains(projectPaths, relativePath))
      );
    })
  );

  it.effect(
    "reads browser-mode configs only where the source walk and the Turbo row look",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "effect-vitest-browser-discovery-" });
      const browserConfig = (include: string) =>
        `export default { test: { include: ["${include}"], browser: { enabled: true, instances: [{ browser: "chromium" }] } } };\n`;
      const files: ReadonlyArray<readonly [string, string]> = [
        ["packages/live/vitest.config.ts", browserConfig("test/**/*.test.ts")],
        ["packages/live/test/Live.test.ts", "export const fixture = true;\n"],
        // A `dist` or dot-directory config is outside the `//#lint:effect-vitest` key, so it must not
        // reach real tests either: the Turbo row negates both for the config globs too.
        ["packages/built/dist/vitest.config.js", browserConfig("../test/**/*.test.ts")],
        ["packages/built/.cache/vitest.config.ts", browserConfig("../test/**/*.test.ts")],
        ["packages/built/test/Built.test.ts", "export const fixture = true;\n"],
      ];
      yield* Effect.forEach(
        files,
        Effect.fnUntraced(function* ([relativePath, text]) {
          const absolutePath = path.join(root, relativePath);
          yield* fs.makeDirectory(path.dirname(absolutePath), { recursive: true });
          yield* fs.writeFileString(absolutePath, text);
        }),
        { concurrency: 1, discard: true }
      );

      const browserMode = yield* discoverEffectVitestBrowserModePaths(root);
      assertTrue(HashSet.has(browserMode, path.join(root, "packages/live/test/Live.test.ts")));
      assertFalse(HashSet.has(browserMode, path.join(root, "packages/built/test/Built.test.ts")));
      assertTrue(HashSet.size(browserMode) === 1);
    })
  );

  it.effect(
    "rejects an installed Effect Vitest version outside the 4.2.2 pin",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const graph = yield* readEffectVitestPrimitiveGraph(repositoryRoot);
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "effect-vitest-pin-" });
      const packagePath = path.join(root, "node_modules/@effect/vitest/package.json");
      yield* fs.makeDirectory(path.dirname(packagePath), { recursive: true });
      yield* fs.writeFileString(packagePath, '{"name":"@effect/vitest","version":"4.0.0-rc.111"}\n');

      const failure = yield* verifyEffectVitestPin(root, graph).pipe(Effect.flip);
      assertTrue(failure._tag === "EffectVitestLintError");
      assertTrue(Str.includes("graph pin @effect/vitest@4.2.2 (")(failure.message));
    })
  );
});

it("accepts EV and lens rule identifiers at the shared finding boundary", () => {
  assertTrue(isEffectVitestFinding(finding(4, "Fx.runSync(program)")));
  assertTrue(
    isEffectVitestFinding(EffectVitestFinding.make({ ...finding(4, "resource"), ruleId: "L-RES-01", lens: "resource" }))
  );
});

it("rejects unordered lines and exceptions without reasons", () => {
  const base = finding(4, "Fx.runSync(program)");
  assertFalse(isEffectVitestFinding({ ...base, endLine: O.some(3) }));
  assertFalse(isEffectVitestFinding({ ...base, status: "exception", reason: O.none() }));
  assertFalse(isEffectVitestFinding({ ...base, class: "flaky-test-wrap", reason: O.none() }));
  assertTrue(
    isEffectVitestFinding(
      EffectVitestFinding.make({
        ...base,
        status: "exception",
        reason: O.some("legacy integration boundary. Owner: @beep/example. Exit: retire with the boundary."),
      })
    )
  );
  // An exception names who owns it and what retires it.
  for (const reason of [
    "legacy integration boundary",
    "legacy integration boundary. Owner: @beep/example.",
    "legacy integration boundary. Exit: retire with the boundary.",
  ])
    assertFalse(isEffectVitestFinding({ ...base, status: "exception", reason: O.some(reason) }), reason);
  assertTrue(
    isEffectVitestFinding(
      EffectVitestFinding.make({ ...base, class: "flaky-test-wrap", reason: O.some("external OS timing") })
    )
  );
});

it("keeps package test timing distinct from detector scan timing", () => {
  assertTrue(
    isEffectVitestPackageTiming(
      EffectVitestPackageTiming.make({
        package: "@beep/example",
        runner: "node-vitest",
        capturedAt: "2026-09-08T20:00:00.000Z",
        totalMs: 12,
        testCount: 1,
        files: [{ file: "test/a.test.ts", ms: 12, tests: 1 }],
        slowest: [{ file: "test/a.test.ts", testName: "example", ms: 12 }],
      })
    )
  );
});

it("classifies baseline growth and resolution with the shared membership semantics", () => {
  const row = finding(4, "Fx.runSync(program)");
  assertTrue(diffEffectVitestFindings([row], []).introduced.length === 1);
  assertTrue(diffEffectVitestFindings([], [row]).resolved.length === 1);
});

it("reports introduced findings grouped by file in path order behind the stable count line", () => {
  const inFile = (file: string, line: number): EffectVitestFinding =>
    EffectVitestFinding.make({
      ...finding(line, "Effect.runSync(program)"),
      id: `EV001:${file}:${line}:runSync@4#1`,
      file,
    });
  const introduced = [
    inFile("packages/zeta/test/z.test.ts", 3),
    inFile("packages/example/test/a.test.ts", 4),
    inFile("apps/labs/demo/test/App.test.ts", 5),
    inFile("packages/example/test/a.test.ts", 9),
  ];
  deepStrictEqual(formatEffectVitestIntroducedReport(introduced), [
    "[effect-vitest] 4 new finding(s)",
    "[effect-vitest]   apps/labs/demo/test/App.test.ts: 1 new finding(s) at line 5 EV001",
    "[effect-vitest]   packages/example/test/a.test.ts: 2 new finding(s) at line 4 EV001, line 9 EV001",
    "[effect-vitest]   packages/zeta/test/z.test.ts: 1 new finding(s) at line 3 EV001",
    "[effect-vitest] total: 4 new finding(s) in 3 file(s); refresh with `bun run beep lint effect-vitest --write` after reviewing them",
  ]);
  deepStrictEqual(formatEffectVitestIntroducedReport([]), []);
});

it("keeps control-bearing filenames inside one prefixed report line", () => {
  const row = EffectVitestFinding.make({
    ...finding(4, "Effect.runSync(program)"),
    file: "packages/example/test/evil\n::error::forged\r\u001b[2J\u0085\u2028\u2029.test.ts",
  });
  deepStrictEqual(
    formatEffectVitestIntroducedReport([row])[1],
    "[effect-vitest]   packages/example/test/evil[control]::error::forged[control][control][2J[control][control][control].test.ts: 1 new finding(s) at line 4 EV001"
  );
});

it("caps the lines one file's report line lists and counts the rest", () => {
  const rows = A.map(A.range(1, 13), (line) => finding(line, "Effect.runSync(program)"));
  assertTrue(
    Str.endsWith(
      ": 13 new finding(s) at line 1 EV001, line 2 EV001, line 3 EV001, line 4 EV001, line 5 EV001, line 6 EV001, line 7 EV001, line 8 EV001, line 9 EV001, line 10 EV001, and 3 more"
    )(formatEffectVitestIntroducedReport(rows)[1] ?? "")
  );
});

it("preserves a justified exception on the matching live row", () => {
  const live = EffectVitestFinding.make({
    ...finding(8, "Fx.runSync(program)"),
    occurrence: O.some(`v2:${Str.repeat(64)("a")}`),
  });
  const baselineFinding = EffectVitestFinding.make({
    ...live,
    line: 4,
    endLine: O.some(4),
    status: "exception",
    reason: O.some("legacy runtime boundary. Owner: @beep/example. Exit: retire with the boundary."),
  });
  const document = EffectVitestInventoryDocument.make({
    schemaVersion: "effect-vitest-inventory/v1",
    effectVitestVersion: "4.2.2",
    scope: [],
    findings: [baselineFinding],
  });
  const preserved = preserveEffectVitestExceptions([live], O.some(document));
  assertTrue(preserved[0]?.status === "exception");
  assertTrue(
    O.contains(
      preserved[0]?.reason ?? O.none(),
      "legacy runtime boundary. Owner: @beep/example. Exit: retire with the boundary."
    )
  );
  assertTrue(preserved[0]?.line === 8);
});

it("ignores unrelated line shifts but distinguishes same-fingerprint occurrences", () => {
  const before = finding(4, "Fx.runSync(program)");
  const shifted = finding(14, "Fx.runSync(program)");
  const duplicate = finding(14, "Fx.runSync(program)", 2);
  assertTrue(makeEffectVitestFindingKey(before) === makeEffectVitestFindingKey(shifted));
  assertFalse(makeEffectVitestFindingKey(shifted) === makeEffectVitestFindingKey(duplicate));
  assertTrue(diffEffectVitestFindings([shifted], [before]).introduced.length === 0);
});

const occurrences = Effect.fnUntraced(function* (body: string) {
  const source = new Project({ useInMemoryFileSystem: true }).createSourceFile(
    "identity.test.ts",
    `import { Effect } from "effect"; import { it } from "@effect/vitest"; ${body}`
  );
  const detectEffectVitestFindings1 = yield* detectEffectVitestFindings(
    source,
    "packages/example/test/identity.test.ts",
    "@beep/example"
  );
  return A.filter(detectEffectVitestFindings1, (row) => row.ruleId === "EV001");
});
const withException = (rows: ReadonlyArray<EffectVitestFinding>) =>
  EffectVitestInventoryDocument.make({
    schemaVersion: "effect-vitest-inventory/v1",
    effectVitestVersion: "4.2.2",
    scope: [],
    findings: A.map(rows, (row, index) =>
      index === 0
        ? EffectVitestFinding.make({
            ...row,
            status: "exception",
            reason: O.some("reviewed first occurrence only. Owner: @beep/example. Exit: retire on review."),
          })
        : row
    ),
  });

it.layer(BunCrypto.layer, { timeout: "10 seconds" })((it) => {
  it.effect("keeps named occurrences stable across reordering and deletion without transferring exceptions", () =>
    Effect.gen(function* () {
      const a = 'it("first", () => { Effect.runSync(program); });';
      const b = 'it("second", () => { Effect.runSync(program); });';
      const before = yield* occurrences(a + b);
      const reordered = yield* occurrences(`\n${b}\n${a}`);
      assertTrue(diffEffectVitestFindings(reordered, before).introduced.length === 0);
      const preserved = preserveEffectVitestExceptions(reordered, O.some(withException(before)));
      assertTrue(preserved[0]?.status === "open");
      assertTrue(preserved[1]?.status === "exception");
      const occurrences2 = yield* occurrences(b);
      const remaining = preserveEffectVitestExceptions(occurrences2, O.some(withException(before)));
      assertTrue(remaining[0]?.status === "open");
    })
  );

  it.effect("keeps a duplicate's exception on unchanged source but refuses it once a duplicate disappears", () =>
    Effect.gen(function* () {
      const before = yield* occurrences('it("same", () => { Effect.runSync(program); Effect.runSync(program); });');
      const after = yield* occurrences('it("same", () => { Effect.runSync(program); });');
      assertTrue(before.length === 2 && after.length === 1);
      // Regenerating unchanged source: every duplicate keeps its exact id, so the
      // reviewed exception stays on the occurrence it was written for.
      const regenerated = preserveEffectVitestExceptions(before, O.some(withException(before)));
      assertTrue(regenerated[0]?.status === "exception");
      assertTrue(
        O.contains(
          regenerated[0]?.reason ?? O.none(),
          "reviewed first occurrence only. Owner: @beep/example. Exit: retire on review."
        )
      );
      assertTrue(regenerated[1]?.status === "open");
      // One duplicate gone: the survivor cannot prove which occurrence it is.
      assertTrue(preserveEffectVitestExceptions(after, O.some(withException(before)))[0]?.status === "open");
    })
  );

  it.effect("reopens a duplicate group whose lines shifted", () =>
    Effect.gen(function* () {
      const body = 'it("same", () => { Effect.runSync(program); Effect.runSync(program); });';
      const before = yield* occurrences(body);
      const shifted = yield* occurrences(`\n${body}`);
      assertTrue(diffEffectVitestFindings(shifted, before).introduced.length === 0);
      assertTrue(
        A.every(preserveEffectVitestExceptions(shifted, O.some(withException(before))), (row) => row.status === "open")
      );
    })
  );

  // Regression (2026-10-14): `lint effect-vitest --write` reset both EV002
  // exceptions in AgentMessage.layer.test.ts to open because two identical
  // `query(directory)` calls on one line share an occurrence anchor.
  // This fixture forwards a real Layer while retaining that duplicate call shape.
  it.effect("keeps both reviewed EV002 exceptions on two identical helper calls in one statement", () =>
    Effect.gen(function* () {
      const source = new Project({ useInMemoryFileSystem: true }).createSourceFile(
        "agent-message.test.ts",
        A.join(
          [
            'import { it } from "@effect/vitest";',
            'import * as Effect from "effect/Effect";',
            'import * as Layer from "effect/Layer";',
            "declare const storeLayer: Layer.Layer<never>;",
            "const query = Effect.fn(function* (layer: Layer.Layer<never>) {",
            "  const context = yield* Layer.build(layer);",
            "  return yield* Effect.void.pipe(Effect.provide(context));",
            "});",
            'it.effect("races first opens", () =>',
            "  Effect.gen(function* () {",
            "    const layer = storeLayer;",
            '    yield* Effect.all([query(layer), query(layer)], { concurrency: "unbounded" });',
            "  })",
            ");",
          ],
          "\n"
        )
      );
      const detectEffectVitestFindings3 = yield* detectEffectVitestFindings(
        source,
        "packages/example/test/agent-message.test.ts",
        "@beep/example"
      );
      const live = A.filter(
        detectEffectVitestFindings3,
        (row) => row.ruleId === "EV002" && O.contains(row.symbol, "query")
      );
      assertTrue(live.length === 2);
      assertTrue(live[0]?.line === live[1]?.line);
      const reviewed = EffectVitestInventoryDocument.make({
        schemaVersion: "effect-vitest-inventory/v1",
        effectVitestVersion: "4.0.2",
        scope: [],
        findings: A.map(live, (row) =>
          EffectVitestFinding.make({
            ...row,
            status: "exception",
            reason: O.some("dynamic Layer.build is the subject. Owner: @beep/example. Exit: retire with the subject."),
          })
        ),
      });
      const regenerated = preserveEffectVitestExceptions(live, O.some(reviewed));
      assertTrue(
        A.every(
          regenerated,
          (row) =>
            row.status === "exception" &&
            O.contains(
              row.reason,
              "dynamic Layer.build is the subject. Owner: @beep/example. Exit: retire with the subject."
            )
        )
      );
    })
  );

  it.effect("bridges only unique legacy fingerprints and keeps legacy duplicate migrations visible", () =>
    Effect.gen(function* () {
      const live = yield* occurrences('it("same", () => { Effect.runSync(program); });');
      const legacy = A.map(live, (row) => EffectVitestFinding.make({ ...row, occurrence: O.none() }));
      assertTrue(diffEffectVitestFindings(live, legacy).introduced.length === 0);
      assertTrue(preserveEffectVitestExceptions(live, O.some(withException(legacy)))[0]?.status === "open");
      const duplicates = [
        ...legacy,
        ...A.map(legacy, (row) => EffectVitestFinding.make({ ...row, id: Str.replace("#1", "#2")(row.id) })),
      ];
      assertTrue(diffEffectVitestFindings(live, duplicates).introduced.length === 1);
      assertTrue(preserveEffectVitestExceptions(live, O.some(withException(duplicates)))[0]?.status === "open");
    })
  );

  it.effect("retains full token evidence beyond the display limit and significant literal whitespace", () =>
    Effect.gen(function* () {
      const prefix = Str.repeat(240)("a");
      const before = yield* occurrences(`it("x", () => { Effect.runSync(subject("${prefix}a  b")); });`);
      const after = yield* occurrences(`it("x", () => { Effect.runSync(subject("${prefix}a b")); });`);
      assertTrue(before[0]?.evidence === after[0]?.evidence);
      assertTrue(diffEffectVitestFindings(after, before).introduced.length === 1);
    })
  );

  it.effect("validates optional occurrence anchors without rejecting legacy inventory rows", () =>
    Effect.gen(function* () {
      const base = finding(4, "Fx.runSync(program)");
      assertTrue(isEffectVitestFinding(base));
      assertFalse(isEffectVitestFinding({ ...base, occurrence: O.some("v2:not-a-digest") }));
      const occurrences4 = yield* occurrences('it("x", () => Effect.runSync(program));');
      assertTrue(A.every(occurrences4, isEffectVitestFinding));
    })
  );

  it.effect("requires re-review of a unique legacy exception when historical statement or context is unknowable", () =>
    Effect.gen(function* () {
      const prefix = Str.repeat(240)("a");
      const original = yield* occurrences(`it("original", () => { Effect.runSync(subject("${prefix}before")); });`);
      const legacy = A.map(original, (row) => EffectVitestFinding.make({ ...row, occurrence: O.none() }));
      const document = O.some(withException(legacy));
      const changedTail = yield* occurrences(`it("original", () => { Effect.runSync(subject("${prefix}after")); });`);
      const changedContext = yield* occurrences(
        `it("different", () => { Effect.runSync(subject("${prefix}before")); });`
      );
      for (const live of [original, changedTail, changedContext, legacy]) {
        assertTrue(live.length === 1 && live[0]?.evidence === legacy[0]?.evidence);
        assertTrue(diffEffectVitestFindings(live, legacy).introduced.length === 0);
        const merged = preserveEffectVitestExceptions(live, document);
        assertTrue(merged[0]?.status === "open");
        deepStrictEqual(merged[0]?.reason ?? O.none(), O.none(), "Unproved legacy exception reasons must not transfer");
      }
    })
  );

  it.effect("preserves accepted full-token occurrence digests through iterative leaf traversal", () =>
    Effect.gen(function* () {
      // Digests were obtained from the immutable pre-performance occurrenceAnchor,
      // including comment leaves, empty syntax lists, escapes, JSX and helper scope.
      const vectors = [
        {
          body: 'it("empty", () => Effect.runSync({ empty: [], value: "a  b" }));',
          expected: "v2:0a9fb46ffd8f8a490ca94483458b28ea9c1316850ae883d43155a5b5eb0e21db",
        },
        {
          body: 'describe("outer", () => { it("comments", () => { return Effect.runSync(() => { /* retained comment */ return /a\\\\s+/u; }); }); });',
          expected: "v2:768dd5d08992f9831bf31b535c059800f1f2e05004ce1f44c77228d7fb4d6743",
        },
        {
          body: 'it("unicode", () => Effect.runSync(`π\\n${1} \\u{1F680}`));',
          expected: "v2:5eb6f2963008dd966879c7531e091f81aa87e9affb4becd4121ec23160cc9098",
        },
        {
          body: 'it("jsx", () => Effect.runSync(<Box title="a  b">{value}</Box>));',
          expected: "v2:37380087a3bc39e9d9394fdb0476891ecc6f11cb1fedb8a3a6be4604681fb431",
        },
        {
          body: 'function helper() { /** @type {string} */ const label = "kept"; return Effect.runSync(label); } it("helper", () => helper());',
          expected: "v2:c1902c0f48558f336ed37ffc00467ea1452049e794451a458d5ae59d6fec45a0",
        },
      ];
      const prefix = 'import { Effect } from "effect"; import { it, describe } from "@effect/vitest";\n';
      for (const { body, expected } of vectors) {
        const project = new Project({ useInMemoryFileSystem: true, skipAddingFilesFromTsConfig: true });
        const source = project.createSourceFile("anchor.test.tsx", prefix + body);
        const detectEffectVitestFindings5 = yield* detectEffectVitestFindings(
          source,
          "packages/example/test/anchor.test.tsx",
          "@beep/example"
        );
        const row = A.findFirst(detectEffectVitestFindings5, (finding) => finding.ruleId === "EV001");
        assertSome(
          O.flatMap(row, (finding) => finding.occurrence),
          expected
        );
      }
    })
  );
});

it("retains unmatched duplicate payloads and stable equal-id order in both membership directions", () => {
  const first = finding(4, "first");
  const second = EffectVitestFinding.make({ ...first, evidence: "second", confidence: 0.7 });
  const duplicate = EffectVitestFinding.make({ ...first, confidence: 0.6, testName: O.some("metadata") });
  const absent = finding(8, "absent");
  const rows = [second, duplicate, first];
  deepStrictEqual(diffEffectVitestFindings(rows, [absent]), {
    currentCount: 3,
    baselineCount: 1,
    introduced: rows,
    resolved: [absent],
  });
  deepStrictEqual(diffEffectVitestFindings([absent], rows), {
    currentCount: 1,
    baselineCount: 3,
    introduced: [absent],
    resolved: rows,
  });
  deepStrictEqual(diffEffectVitestFindings(rows, [first, second]), {
    currentCount: 3,
    baselineCount: 2,
    introduced: [],
    resolved: [],
  });
  deepStrictEqual(diffEffectVitestFindings([], []), {
    currentCount: 0,
    baselineCount: 0,
    introduced: [],
    resolved: [],
  });
  deepStrictEqual(diffEffectVitestFindings(rows, []).introduced, rows);
  deepStrictEqual(diffEffectVitestFindings([], rows).resolved, rows);
  deepStrictEqual(diffEffectVitestFindings([first, second], []).introduced, [first, second]);
});

it("keeps indexed legacy membership separate from anchored exception eligibility", () => {
  const current = EffectVitestFinding.make({ ...finding(4, "same"), occurrence: O.some(`v2:${Str.repeat(64)("a")}`) });
  const legacy = EffectVitestFinding.make({ ...current, occurrence: O.none() });
  const changed = EffectVitestFinding.make({ ...current, occurrence: O.some(`v2:${Str.repeat(64)("b")}`) });
  deepStrictEqual(diffEffectVitestFindings([current], [legacy]), {
    currentCount: 1,
    baselineCount: 1,
    introduced: [],
    resolved: [],
  });
  deepStrictEqual(diffEffectVitestFindings([changed], [current]), {
    currentCount: 1,
    baselineCount: 1,
    introduced: [changed],
    resolved: [current],
  });
  const duplicates = [current, EffectVitestFinding.make({ ...current, id: `${Str.slice(0, -1)(current.id)}2` })];
  deepStrictEqual(diffEffectVitestFindings(duplicates, [legacy]), {
    currentCount: 2,
    baselineCount: 1,
    introduced: duplicates,
    resolved: [legacy],
  });
  for (const rows of [[legacy], duplicates]) {
    const merged = preserveEffectVitestExceptions(rows, O.some(withException(rows)));
    deepStrictEqual(merged, rows);
    deepStrictEqual(diffEffectVitestFindings(merged, rows).introduced, []);
    assertTrue(A.every(merged, (row) => row.status === "open" && O.isNone(row.reason)));
  }
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("round 2 contextual graph routing", (it) => {
  it.effect(
    "retains primary assertion polarity and uncertainty after graph hydration",
    Effect.fnUntraced(function* () {
      const graph = yield* readEffectVitestPrimitiveGraph(repositoryRoot);
      const project = new Project({ useInMemoryFileSystem: true, skipAddingFilesFromTsConfig: true });
      const source = project.createSourceFile(
        "routing.test.ts",
        `
      import { it, expect, vi } from "@effect/vitest";
      import { Option, Result } from "effect";
      it("none", () => expect(Option.isNone(value)).toBe(true));
      it("branch", () => expect(Result.isFailure(value)).toBe(true));
      it("compound", () => expect(Option.isNone(a) && Result.isFailure(b)).toBe(true));
      vi.mock("@beep/codec", () => ({ decode: fake }));
    `
      );
      const detected = yield* detectEffectVitestFindings(source, "routing.test.ts", "@beep/example");
      const hydrated = yield* applyEffectVitestPrimitiveGraph(detected, graph);
      deepStrictEqual(
        A.map(hydrated, (row) => [row.id, row.class, row.mechanization, row.replacement.primitive]),
        A.map(detected, (row) => [row.id, row.class, row.mechanization, row.replacement.primitive])
      );
      deepStrictEqual(
        A.map(
          A.filter(hydrated, (row) => row.ruleId === "EV006"),
          (row) => row.replacement.primitive
        ),
        ["utils.assertNone", "utils.assertTrue", "utils.deepStrictEqual"]
      );
      deepStrictEqual(
        A.map(
          A.filter(hydrated, (row) => row.ruleId === "EV012"),
          (row) => [row.id, row.class, row.symbol, row.evidence]
        ),
        [
          [
            "EV012:routing.test.ts:7:vi.mock@6#1",
            "unproven-module-mock-review",
            O.some("vi.mock"),
            'vi.mock("@beep/codec", () => ({ decode: fake }))',
          ],
        ]
      );
      assertTrue(
        A.every(
          A.filter(hydrated, (row) => row.ruleId === "EV012"),
          (row) => Str.includes("real service key")(row.replacement.sketch)
        )
      );
    })
  );

  it.effect(
    "rejects an assertion route whose selected graph edge is absent",
    Effect.fnUntraced(function* () {
      const graph = yield* readEffectVitestPrimitiveGraph(repositoryRoot);
      const changed = EffectVitestPrimitiveGraphDocument.make({
        ...graph,
        entries: A.map(graph.entries, (entry) =>
          entry.id === "utils.assertTrue"
            ? EffectVitestPrimitive.make({
                ...entry,
                whenToUse: "No detector replacement: synthetic absent-edge contract fixture.",
                replaces: A.filter(entry.replaces, (rule) => rule !== "EV006"),
              })
            : entry
        ),
      });
      const selected = EffectVitestFinding.make({
        ...finding(1, "expect(Result.isFailure(value)).toBe(true)"),
        ruleId: "EV006",
        replacement: EffectVitestReplacement.make({
          primitive: "utils.assertTrue",
          sketch: "Keep the Boolean predicate; no error payload was supplied.",
        }),
      });
      const error = yield* applyEffectVitestPrimitiveGraph([selected], changed).pipe(Effect.flip);
      assertTrue(Str.includes("without a EV006 graph edge")(error.message));
    })
  );
});

const encodeP1FindingFixture = S.encodeEffect(S.fromJsonString(S.Unknown));

it.effect(
  "decodes charter NONE coverage and numeric findings for each exact lens",
  Effect.fnUntraced(function* () {
    for (const [lens, prefix] of [
      ["resource", "RES"],
      ["flake", "FLAKE"],
      ["property", "PROP"],
      ["observability", "OBS"],
    ]) {
      const coverage = {
        id: `coverage:${lens}`,
        lens,
        ruleId: `L-${prefix}-NONE`,
        package: "@beep/example",
        file: "packages/example/test/a.test.ts",
        line: 1,
        endLine: 1,
        class: "no-findings",
        evidence: "The complete file has no finding for this lens.",
        replacement: {
          primitive: "module.@effect/vitest",
          sketch: "No change required: this lens found no actionable issue.",
        },
        severity: "info",
        confidence: 1,
        mechanization: "judgment",
        status: "open",
      };
      const coverageJson = yield* encodeP1FindingFixture(coverage);
      assertSome(
        O.map(decodeEffectVitestFindingJson(coverageJson, { onExcessProperty: "error" }), (row) => row.ruleId),
        coverage.ruleId
      );
      const actionableJson = yield* encodeP1FindingFixture({
        ...coverage,
        ruleId: `L-${prefix}-01`,
        class: "review-needed",
        severity: "major",
      });
      assertSome(
        O.map(decodeEffectVitestFindingJson(actionableJson, { onExcessProperty: "error" }), (row) => row.ruleId),
        `L-${prefix}-01`
      );
      const mismatchedJson = yield* encodeP1FindingFixture({
        ...coverage,
        lens: lens === "resource" ? "flake" : "resource",
      });
      assertNone(decodeEffectVitestFindingJson(mismatchedJson, { onExcessProperty: "error" }));
    }
  })
);

it.effect(
  "rejects misleading NONE/actionable relationships without weakening boundary checks",
  Effect.fnUntraced(function* () {
    const coverage = {
      id: "coverage:resource",
      lens: "resource",
      ruleId: "L-RES-NONE",
      package: "@beep/example",
      file: "packages/example/test/a.test.ts",
      line: 1,
      endLine: 1,
      class: "no-findings",
      evidence: "No shared effectful resources.",
      replacement: { primitive: "module.@effect/vitest", sketch: "No change required." },
      severity: "info",
      confidence: 1,
      mechanization: "judgment",
      status: "open",
    };
    for (const change of [
      { ruleId: "L-RES-01" },
      { class: "resource-leak" },
      { lens: "detector" },
      { ruleId: "EV001" },
      { ruleId: "L-RES-None" },
      { ruleId: "L-RES-001" },
      { severity: "major" },
      { confidence: 0.5 },
      { mechanization: "detector" },
      { status: "fixed" },
      { fixSha: "fabricated" },
      { endLine: 0 },
      { replacement: { primitive: "it.layer", sketch: "Rebuild it." } },
      { extra: true },
      { replacement: { ...coverage.replacement, extra: true } },
    ]) {
      const json = yield* encodeP1FindingFixture({ ...coverage, ...change });
      assertNone(decodeEffectVitestFindingJson(json, { onExcessProperty: "error" }));
    }
    const actionable = { ...coverage, ruleId: "L-RES-01", class: "flaky-test-wrap", status: "exception" };
    const missingReason = yield* encodeP1FindingFixture(actionable);
    assertNone(decodeEffectVitestFindingJson(missingReason, { onExcessProperty: "error" }));
    const withReason = yield* encodeP1FindingFixture({
      ...actionable,
      reason: "Documented external boundary. Owner: @beep/example. Exit: retire with the boundary.",
    });
    assertSome(
      O.map(decodeEffectVitestFindingJson(withReason, { onExcessProperty: "error" }), (row) => row.ruleId),
      "L-RES-01"
    );
  })
);

it.effect(
  "preserves detector-origin resource judgments alongside human lens rules",
  Effect.fnUntraced(function* () {
    const json = yield* encodeP1FindingFixture({
      id: "EV010:resource",
      lens: "resource",
      ruleId: "EV010",
      package: "@beep/example",
      file: "packages/example/test/a.test.ts",
      line: 1,
      class: "platform-resource-provenance-review",
      evidence: "NodeServices.layer",
      replacement: { primitive: "it.layer", sketch: "Review the actual resource boundary." },
      severity: "info",
      confidence: 0.55,
      mechanization: "judgment",
      status: "open",
    });
    assertSome(
      O.map(decodeEffectVitestFindingJson(json, { onExcessProperty: "error" }), (row) => row.ruleId),
      "EV010"
    );
  })
);
