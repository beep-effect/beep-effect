import * as NodeURL from "node:url";
import { doctestFenceInfo, doctestSourceMarker, isDoctestSourcePath } from "@beep/repo-cli/test/Docgen";
import { StepExec } from "@beep/repo-cli/test/PackageScripts";
import { workspaceManifests } from "@beep/repo-cli/test/SharedInternals";
import { workspaceSubject } from "@beep/repo-cli-kit/CheckoutSubject";
import { FsUtils, FsUtilsLive, findRepoRoot, readPackageJsonFile, toSortedRecord } from "@beep/repo-utils";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Str from "effect/String";
// vitest 5: `resolveConfig` returns Vite's ResolvedConfig; the `test` key is a module augmentation from "vitest/config".
import "vitest/config";
import { resolveConfig } from "vitest/node";
import { currentCheckoutInventory, skipWhenCheckoutPruned } from "./support/CheckoutSkip.ts";
import { NodeTestLayer } from "./support/CommandTest.ts";

const PlatformLayer = FsUtilsLive.pipe(Layer.provideMerge(NodeTestLayer));
const fixture = NodeURL.fileURLToPath(new URL("./fixtures/doctest-lane/package/", import.meta.url));

// These packages' configs override test.include (coverage.include is a different selector). Each is
// read from wherever the workspace lives. Only a declared product leaf the checkout pruned skips
// (@beep/repo-cli-kit/ProductLeaves); any other missing package fails.
const includeOverrides = [
  "@beep/todox",
  "@beep/professional-desktop",
  "@beep/practice-kg-mcp",
  "@beep/oip-web",
  "@beep/trustgraph-workbench",
  "@beep/semantica",
  "@beep/lejeune-bolt-workbench",
  "@beep/ciops",
  "@beep/api-docs",
  "@beep/duckdb",
];

const ResolvedDoctestConfig = S.Struct({
  pool: S.String,
  include: S.Array(S.String),
  includeSource: S.Array(S.String),
  exclude: S.Array(S.String),
  passWithNoTests: S.Boolean,
  setupFiles: S.Array(S.String),
  globalSetup: S.Array(S.String),
  testTimeout: S.Finite,
});
const ConfigOrFailure = S.Union([ResolvedDoctestConfig, S.String]);
const decodeConfigs = S.decodeEffect(S.fromJsonString(S.Record(S.String, ConfigOrFailure)));
const TurboTask = S.Struct({ taskId: S.String, inputs: S.Record(S.String, S.String) });
const decodeTurboInputs = S.decodeEffect(S.fromJsonString(S.Struct({ tasks: S.Array(TurboTask) })));
// A fresh config process observes the startup flag exactly as the package script does.
// Vite and Effect retain boot snapshots in a long-lived test worker.
const resolvedConfigs = Effect.fn("DoctestTest.resolvedConfigs")(function* (
  root: string,
  packageRoots: ReadonlyArray<string>,
  active: boolean
) {
  const child = yield* StepExec.runCaptured({
    command: "bun",
    args: [
      "--eval",
      `
      import { resolveConfig } from "vitest/node";
      import { jsonStringifyPretty } from "@beep/repo-utils/JsonUtils";
      import * as Effect from "effect/Effect";
      const launchEnvironment = { ...process.env };
      const restoreLaunchEnvironment = () => {
        for (const name of Object.keys(process.env)) if (!(name in launchEnvironment)) delete process.env[name];
        Object.assign(process.env, launchEnvironment);
      };
      const resolveRoot = async (root) => {
        restoreLaunchEnvironment();
        process.chdir(root);
        const { test: c } = await resolveConfig({ root, config: root + "/vitest.config.ts", watch: false });
        return {
          pool: c.pool, include: c.include, includeSource: c.includeSource ?? [], exclude: c.exclude,
          passWithNoTests: c.passWithNoTests, setupFiles: c.setupFiles, globalSetup: c.globalSetup,
          testTimeout: c.testTimeout,
        };
      };
      const resolved = {};
      for (const root of process.argv.slice(1)) {
        resolved[root] = await resolveRoot(root).catch((error) => String(error?.stack ?? error));
      }
      console.log(await Effect.runPromise(jsonStringifyPretty(resolved)));
    `,
      ...packageRoots,
    ],
    cwd: root,
    source: "stdout",
    timeout: "120 seconds",
    env: { BEEP_VITEST_DOCTEST: active ? "1" : "0", VITEST_COVERAGE_REPORT_ONLY: "1" },
    extendEnv: true,
  });
  expect(child.exitCode, child.output).toBe(0);
  return yield* decodeConfigs(child.output);
});

const doctestTasks = Effect.fn("DoctestTest.doctestTasks")(function* (root: string, names: ReadonlyArray<string>) {
  const path = yield* Path.Path;
  const probe = yield* StepExec.runCaptured({
    command: path.join(root, "node_modules/.bin/turbo"),
    args: ["run", "doctest", ...A.map(names, (name) => `--filter=${name}`), "--dry-run=json", "--cache=local:rw"],
    cwd: root,
    source: "stdout",
    timeout: "120 seconds",
    env: { TURBO_TELEMETRY_DISABLED: "1" },
    extendEnv: true,
  });
  expect(probe.exitCode, probe.output).toBe(0);
  const summary = yield* decodeTurboInputs(probe.output);
  return summary.tasks;
});

const isDoctestOwner = (scripts: Readonly<Record<string, string>>): boolean =>
  "doctest" in scripts || "beep:doctest" in scripts;

class DoctestResolutions extends Context.Service<
  DoctestResolutions,
  {
    readonly configOf: (directory: string, active: boolean) => typeof ConfigOrFailure.Type | undefined;
    readonly tasks: ReadonlyArray<typeof TurboTask.Type>;
  }
>()("@beep/repo-cli/test/doctest-lane.test/DoctestResolutions") {}

// decision: cli-tests-share-immutable-fixtures
const DoctestResolutionsLive = Layer.effect(
  DoctestResolutions,
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const root = yield* findRepoRoot();
    const inventory = yield* currentCheckoutInventory;
    const workspaces = yield* workspaceManifests(root);
    const owners = A.filter(A.fromIterable(workspaces), ([, workspace]) =>
      pipe(workspace.manifest.scripts, toSortedRecord, isDoctestOwner)
    );
    const overrides = A.map(
      A.getSomes(A.map(includeOverrides, (name) => HashMap.get(inventory.workspaces, name))),
      (relative) => path.join(root, relative)
    );
    const active = A.dedupe([...A.map(owners, ([, workspace]) => workspace.dir), ...overrides]);
    const ownerNames = A.map(owners, ([name]) => name);
    const [doctest, ordinary, tasks] = yield* Effect.all(
      [resolvedConfigs(root, active, true), resolvedConfigs(root, overrides, false), doctestTasks(root, ownerNames)],
      { concurrency: "unbounded" }
    );
    const configOf = (directory: string, inDoctestMode: boolean) => (inDoctestMode ? doctest : ordinary)[directory];
    return { configOf, tasks };
  })
);

const resolvedConfig = Effect.fn("DoctestTest.resolvedConfig")(function* (directory: string, active: boolean) {
  const { configOf } = yield* DoctestResolutions;
  const config = configOf(directory, active);
  if (config === undefined || P.isString(config)) {
    return yield* Effect.die(`${directory}: doctest mode ${active}: ${config ?? "config was never resolved"}`);
  }
  return config;
});

// Every source that spells the marker must carry a marked fence (Amendment 1 parity).
const expectMarkedFencesOnly = Effect.fn("DoctestLaneTest.expectMarkedFencesOnly")(function* (
  dir: string,
  name: string
) {
  const fs = yield* FileSystem.FileSystem;
  const fsUtils = yield* FsUtils;
  const path = yield* Path.Path;
  const allSources = yield* fsUtils.globFiles(["src/**/*.{ts,tsx}"], { cwd: dir });
  for (const file of allSources) {
    const source = yield* fs.readFileString(path.join(dir, file));
    if (Str.includes(doctestSourceMarker)(source)) {
      expect(source, `${name}: ${file}`).toMatch(/^\s*\*?\s*`{3}(?:ts|tsx|typescript)\s+import\.meta\.vitest\b/m);
    }
  }
});

// Production Turbo input expansion must cover every resolved setup/global setup file.
const expectSetupInputsCovered = Effect.fn("DoctestLaneTest.expectSetupInputsCovered")(function* (
  dir: string,
  name: string,
  setupFiles: ReadonlyArray<string>
) {
  const path = yield* Path.Path;
  const { tasks } = yield* DoctestResolutions;
  const task = O.getOrThrow(A.findFirst(tasks, (entry) => entry.taskId === `${name}#doctest`));
  for (const setup of setupFiles) {
    const relative = path.relative(dir, setup);
    expect(task.inputs[relative], `${name}: ${relative}`).toBeDefined();
  }
});

const DoctestLaneLayer = Layer.provideMerge(DoctestResolutionsLive, PlatformLayer);

it.layer(DoctestLaneLayer, { concurrent: false, timeout: "150 seconds" })("doctest lane fixture", (it) => {
  it("admits only workspace source files under src, in either TypeScript flavour", () => {
    expect(isDoctestSourcePath("packages/example/src/index.ts")).toBe(true);
    expect(isDoctestSourcePath("apps/example/src/App.tsx")).toBe(true);
    expect(isDoctestSourcePath("packages/example/src/index.d.ts")).toBe(false);
    expect(isDoctestSourcePath("packages/example/src/index.js")).toBe(false);
    expect(isDoctestSourcePath("scripts/src/index.ts")).toBe(false);
    expect(isDoctestSourcePath("packages/example/test/index.ts")).toBe(false);
    expect(isDoctestSourcePath("packages/example/src/test/fixtures/index.ts")).toBe(false);
    expect(isDoctestSourcePath("packages/example/src/node_modules/dep/index.ts")).toBe(false);
    expect(isDoctestSourcePath("packages/example/src/.context/index.ts")).toBe(false);
  });

  it.effect(
    "resolves every owner to non-empty in-source discovery and hashes its setup files",
    Effect.fnUntraced(function* () {
      const root = yield* findRepoRoot();
      const fs = yield* FileSystem.FileSystem;
      const fsUtils = yield* FsUtils;
      const path = yield* Path.Path;
      const workspaces = yield* workspaceManifests(root);
      let owners = 0;
      for (const [name, workspace] of workspaces) {
        const dir = workspace.dir;
        const manifest = yield* readPackageJsonFile(path.join(dir, "package.json"));
        const scripts: Readonly<Record<string, string>> = toSortedRecord(manifest.scripts);
        if (!isDoctestOwner(scripts)) continue;
        owners++;
        const config = yield* resolvedConfig(dir, true);
        expect(config.include, name).toEqual([]);
        expect(config.includeSource, name).toEqual(["src/**/*.{ts,tsx}"]);
        expect(config.passWithNoTests, name).toBe(false);
        expect(config.pool, name).toBe("forks");
        // Package configs merge after the shared one; a literal testTimeout there would clamp
        // doctest mode back to the focused value (Greptile, PR #1102).
        expect(config.testTimeout, name).toBe(120_000);
        expect(scripts["beep:doctest"], name).toBe("BEEP_VITEST_DOCTEST=1 bunx vitest run");
        const sources = yield* fsUtils.globFiles(config.includeSource ?? [], { cwd: dir, ignore: config.exclude });
        const marked = yield* Effect.filter(sources, (file) =>
          fs.readFileString(path.join(dir, file)).pipe(Effect.map(Str.includes("import.meta.vitest")))
        );
        expect(marked.length, name).toBeGreaterThan(0);
        yield* expectMarkedFencesOnly(dir, name);
        yield* expectSetupInputsCovered(dir, name, [...config.setupFiles, ...config.globalSetup]);
      }
      yield* Console.log(`doctest discovery: ${owners} owners with non-empty source discovery and covered setup files`);
      expect(owners).toBeGreaterThan(0);
      expect(HashMap.has(workspaces, "@beep/storybook")).toBe(true);
    }),
    { timeout: 180_000 }
  );

  it.effect(
    "selects a marked fence but not a runtime-composed template in-process",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fsUtils = yield* FsUtils;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "doctest-marker-parity-" });
      yield* fs.makeDirectory(path.join(root, "src"));
      yield* fs.writeFileString(path.join(root, "src/template.ts"), 'export const marker = "import.meta." + "vitest";');
      yield* fs.writeFileString(
        path.join(root, "src/marked.ts"),
        A.join(
          [
            "/**",
            " * **Example** (Add numbers)",
            ` * \`\`\`${doctestFenceInfo("Add numbers")}`,
            " * 1 + 1 // => 2",
            " * ```",
            " */",
            "export const sum = 2;",
          ],
          "\n"
        )
      );
      const { test: config } = yield* Effect.promise(() =>
        resolveConfig({
          root,
          config: false,
          watch: false,
          include: [],
          includeSource: ["src/**/*.{ts,tsx}"],
          passWithNoTests: false,
        })
      );
      const sources = yield* fsUtils.globFiles(config.includeSource ?? [], { cwd: root, ignore: config.exclude });
      expect(sources).toContain("src/template.ts");
      expect(sources).toContain("src/marked.ts");
      const selected = yield* Effect.filter(sources, (file) =>
        fs.readFileString(path.join(root, file)).pipe(Effect.map(Str.includes("import.meta.vitest")))
      );
      expect(selected).toEqual(["src/marked.ts"]);
      expect(doctestSourceMarker).toBe("import.meta.vitest");
      expect(doctestFenceInfo("Add numbers")).toBe('ts import.meta.vitest name="Add numbers"');
    })
  );

  for (const name of includeOverrides) {
    it.effect(
      `keeps ordinary includes and suppresses the inheriting override of ${name} in doctest mode`,
      (ctx) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const inventory = yield* currentCheckoutInventory;
          skipWhenCheckoutPruned(ctx, inventory, [workspaceSubject(name)]);
          const root = yield* findRepoRoot();
          const relative = yield* Effect.fromOption(HashMap.get(inventory.workspaces, name));
          const directory = path.join(root, relative);
          for (const active of [false, true]) {
            const config = yield* resolvedConfig(directory, active);
            expect(config.include.length === 0, `${name}: mode=${active}`).toBe(active);
            expect(config.passWithNoTests, name).toBe(!active);
            expect(config.includeSource, name).toEqual(active ? ["src/**/*.{ts,tsx}"] : []);
          }
        }),
      { timeout: 120_000 }
    );
  }

  it.effect(
    "runs the package script through the shared doctest mode",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const temp = yield* fs.makeTempDirectoryScoped({ prefix: "doctest-lane-" });
      const resultPath = `${temp}/result.json`;
      const child = yield* StepExec.runCaptured({
        command: "bun",
        args: ["run", "doctest", "--maxWorkers=1", "--reporter=json", `--outputFile=${resultPath}`],
        cwd: fixture,
        env: { BEEP_VITEST_DOCTEST: "1", VITEST: "", VITEST_MODE: "", VITEST_POOL_ID: "", VITEST_WORKER_ID: "" },
        extendEnv: true,
        timeout: "60 seconds",
      });
      expect(child.exitCode, child.output).toBe(0);
      const result = yield* fs.readFileString(resultPath);
      expect(result).toContain('"numPassedTestSuites":2');
      expect(result).toContain('"numPassedTests":2');
    }),
    { timeout: 90_000 }
  );
});
