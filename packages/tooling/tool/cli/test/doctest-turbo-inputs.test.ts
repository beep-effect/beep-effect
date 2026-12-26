import { $RepoCliId } from "@beep/identity/packages";
import { StepExec } from "@beep/repo-cli/test/PackageScripts";
import { workspacePackages } from "@beep/repo-cli-kit/RepoWorkspaces";
import { computeTransitiveClosure, FsUtilsLive, findRepoRoot, jsonStringifyPretty } from "@beep/repo-utils";
import { DependencyGraph } from "@beep/repo-workspaces/DependencyGraph";
import { fcRuns } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Project } from "ts-morph";

const $I = $RepoCliId.create("test/doctest-turbo-inputs");
class DoctestTaskDefinition extends S.Opaque<DoctestTaskDefinition, { readonly brand: unique symbol }>()(
  S.Struct({
    cache: S.Boolean,
    outputs: S.Array(S.String),
    inputs: S.Array(S.String),
    dependsOn: S.Array(S.String),
    env: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("DoctestTaskDefinition", {
      description: "Production doctest task declaration for the real hash fixture.",
    })
  )
) {}
class DoctestTaskSummary extends S.Opaque<DoctestTaskSummary, { readonly brand: unique symbol }>()(
  S.Struct({ taskId: S.String, hash: S.String, dependencies: S.Array(S.String) }).pipe(
    $I.annoteSchema("DoctestTaskSummary", { description: "Doctest identity, hash and transit edges from Turbo." })
  )
) {}
const Configuration = S.Struct({
  global: S.Struct({ env: S.Array(S.String), passThroughEnv: S.Array(S.String) }),
  tasks: S.Struct({
    doctest: DoctestTaskDefinition,
    transit: S.Unknown,
    test: S.Unknown,
    "test:property": S.Unknown,
    docgen: S.Unknown,
  }),
});
const TransitTask = S.Struct({ dependsOn: S.Array(S.String) });
const SetupTask = S.Struct({ ...TransitTask.fields, cache: S.optionalKey(S.Boolean), inputs: S.Array(S.String) });
const decodeTransit = S.decodeUnknownEffect(TransitTask);
const decodeSetupTask = S.decodeUnknownEffect(SetupTask);
const encodeSetupTask = S.encodeEffect(SetupTask);
const setupTaskEquivalence = S.toEquivalence(SetupTask);
const Summary = S.Struct({ tasks: S.Array(DoctestTaskSummary) });
const decodeConfiguration = S.decodeEffect(S.fromJsonString(Configuration));
const decodeSummary = S.decodeEffect(S.fromJsonString(Summary));
const PlatformLayer = FsUtilsLive.pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

const writeFile = Effect.fn("DoctestTurboTest.writeFile")(function* (root: string, file: string, content: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(root, file);
  yield* fs.makeDirectory(path.dirname(target), { recursive: true });
  yield* fs.writeFileString(target, content);
});
const writeJson = Effect.fn("DoctestTurboTest.writeJson")(function* (root: string, file: string, value: unknown) {
  yield* writeFile(root, file, `${yield* jsonStringifyPretty(value)}\n`);
});

it.effect.prop(
  "preserves generated setup inputs, cache settings and the ordered transit dependencies",
  [Arbitrary.schema(SetupTask)],
  Effect.fnUntraced(function* ([task]) {
    const encoded = yield* encodeSetupTask(task);
    const decoded = yield* decodeSetupTask(encoded);
    const transit = yield* decodeTransit(encoded);
    expect(setupTaskEquivalence(decoded, task)).toBe(true);
    expect("cache" in decoded).toBe("cache" in task);
    expect(transit.dependsOn).toEqual(task.dependsOn);
    yield* Effect.flip(decodeSetupTask({ ...encoded, inputs: [...encoded.inputs, false] }));
    yield* Effect.flip(decodeTransit({ ...encoded, dependsOn: [...encoded.dependsOn, false] }));
  }),
  { arbitrary: fcRuns(32) }
);

it.layer(PlatformLayer, { timeout: "30 seconds" })("shared Vitest inputs", (it) => {
  it.effect(
    "keys each cacheable test family on every workspace imported by shared setup",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repoRoot = yield* findRepoRoot();
      const text = yield* fs.readFileString(`${repoRoot}/turbo.json`);
      const config = yield* decodeConfiguration(text);
      const workspaces = yield* workspacePackages(repoRoot);
      const graph = DependencyGraph.make({ packages: workspaces });
      const project = new Project({ useInMemoryFileSystem: true });
      const files = ["vitest.setup.ts", "vitest.shared.ts"];
      const imports = yield* Effect.forEach(
        files,
        Effect.fnUntraced(function* (file) {
          const contents = yield* fs.readFileString(`${repoRoot}/${file}`);
          const source = project.createSourceFile(file, contents);
          const specifiers = A.map(source.getImportStringLiterals(), (literal) => literal.getLiteralText());
          return A.map(A.filter(specifiers, Str.startsWith("@beep/")), (specifier) =>
            A.join(A.take(Str.split(specifier, "/"), 2), "/")
          );
        }),
        { concurrency: 1 }
      );
      const packages = A.dedupe(A.flatten(imports));
      expect(packages).toContain("@beep/glob");
      const transit = yield* decodeTransit(config.tasks.transit);
      expect(transit.dependsOn).toContain("^transit");
      for (const family of ["test", "test:property", "doctest"] as const) {
        const task = yield* decodeSetupTask(config.tasks[family]);
        expect(task.cache, family).not.toBe(false);
        for (const file of files) expect(task.inputs, family).toContain(`$TURBO_ROOT$/${file}`);
        const edges = A.filter(task.dependsOn, Str.endsWith("#transit"));
        const roots = HashSet.fromIterable(A.map(edges, Str.slice(0, -"#transit".length)));
        const reachable = yield* computeTransitiveClosure(HashMap.set(graph.adjacency, family, roots), family);
        for (const name of packages)
          expect(HashSet.has(reachable, name), `${family} must reach ${name}#transit`).toBe(true);
      }
    })
  );
});

it.layer(PlatformLayer, { timeout: "30 seconds" })("doctest Turbo inputs", (it) => {
  it.effect(
    "tracks source, tests, setup, config and transit dependencies while ignoring docs",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString1 = yield* fs.readFileString(`${repoRoot}/turbo.json`);
      const config = yield* decodeConfiguration(readFileString1);
      expect(config.tasks.doctest.cache).toBe(true);
      expect(config.tasks.doctest.outputs).toEqual([]);
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "doctest-turbo-" });
      yield* writeJson(root, "package.json", {
        name: "doctest-fixture",
        private: true,
        packageManager: "bun@1.4.2",
        workspaces: ["packages/*", "packages/foundation/modeling/*"],
      });
      yield* writeJson(root, "packages/consumer/package.json", {
        name: "@fixture/consumer",
        dependencies: { "@fixture/upstream": "workspace:*" },
        scripts: { doctest: "echo doctest" },
      });
      yield* writeJson(root, "packages/upstream/package.json", { name: "@fixture/upstream" });
      yield* writeJson(root, "packages/foundation/modeling/utils/package.json", {
        name: "@beep/utils",
        dependencies: { "@beep/identity": "workspace:*" },
      });
      yield* writeJson(root, "packages/identity/package.json", { name: "@beep/identity" });
      yield* writeJson(root, "packages/glob/package.json", { name: "@beep/glob" });

      yield* writeJson(root, "packages/unrelated/package.json", { name: "@fixture/unrelated" });
      yield* writeJson(root, "turbo.json", { tasks: { doctest: config.tasks.doctest, transit: config.tasks.transit } });
      yield* writeFile(root, ".gitignore", "node_modules\n.turbo\n");
      const inputs = [
        "packages/consumer/src/index.ts",
        "packages/consumer/test/example.tsx",
        "packages/consumer/test/setup.ts",
        "packages/consumer/vitest.config.ts",
        "packages/consumer/tsconfig.test.json",
        "packages/consumer/package.json",
        "vitest.shared.ts",
        "vitest.setup.ts",
        "vitest.aliases.generated.json",
        "packages/foundation/modeling/utils/src/index.ts",
        "packages/glob/src/GlobPattern.ts",
        "packages/identity/src/index.ts",
        "packages/tooling/tool/cli/test/global-cleanup.ts",
        "packages/upstream/src/index.ts",
      ];
      // A fixture package's own Vitest result cache lives under a nested `node_modules`;
      // it is rewritten by every run and must never feed the doctest hash (audit G4).
      const unrelated = [
        "README.md",
        "packages/consumer/README.md",
        "packages/unrelated/src/index.ts",
        "packages/consumer/test/fixtures/pkg/node_modules/.vite/vitest/da39a3ee/results.json",
      ];
      yield* Effect.forEach(
        A.filter([...inputs, ...unrelated], (file) => file !== "packages/consumer/package.json"),
        (file) => writeFile(root, file, "{}\n"),
        { concurrency: 1 }
      );
      const hash = Effect.fnUntraced(function* (flag = "1") {
        const run = yield* StepExec.runCaptured({
          command: path.join(repoRoot, "node_modules/.bin/turbo"),
          args: ["run", "doctest", "--filter=@fixture/consumer", "--dry-run=json", "--cache=local:rw"],
          cwd: root,
          source: "stdout",
          timeout: "20 seconds",
          env: { BEEP_VITEST_DOCTEST: flag, TURBO_TELEMETRY_DISABLED: "1" },
          extendEnv: true,
        });
        expect(run.exitCode, run.output).toBe(0);
        const summary = yield* decodeSummary(run.output);
        const task = O.getOrThrow(A.findFirst(summary.tasks, (row) => row.taskId === "@fixture/consumer#doctest"));
        expect(task.dependencies).toEqual(["@beep/glob#transit", "@beep/utils#transit", "@fixture/upstream#transit"]);
        return task.hash;
      });
      const baseline = yield* hash();
      for (const file of [...inputs, ...unrelated]) {
        const original = yield* fs.readFileString(path.join(root, file));
        yield* writeFile(root, file, `${original}\n`);
        expect((yield* hash()) === baseline, file).toBe(A.contains(unrelated, file));
        yield* writeFile(root, file, original);
        const hash2 = yield* hash();
        expect(hash2, `${file}: restored`).toBe(baseline);
      }
      const hash3 = yield* hash("0");
      expect(hash3).not.toBe(baseline);
    }),
    { timeout: 180_000 }
  );
});

it.layer(PlatformLayer, { timeout: "30 seconds" })("test and docgen Turbo cache boundaries", (it) => {
  it.effect(
    "ignores local and upstream artifacts but hashes aliases, source and generator dependencies",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString4 = yield* fs.readFileString(`${repoRoot}/turbo.json`);
      const config = yield* decodeConfiguration(readFileString4);
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "test-docgen-turbo-" });
      yield* writeJson(root, "package.json", {
        name: "test-docgen-fixture",
        private: true,
        packageManager: "bun@1.4.2",
        workspaces: ["packages/*"],
      });
      yield* writeJson(root, "packages/consumer/package.json", {
        name: "@fixture/consumer",
        dependencies: { "@fixture/upstream": "workspace:*" },
        scripts: { test: "echo test", "test:property": "echo property", docgen: "echo docgen" },
      });
      yield* writeJson(root, "packages/upstream/package.json", { name: "@fixture/upstream" });
      yield* writeJson(root, "packages/docgen/package.json", {
        name: "@beep/repo-docgen",
        dependencies: { "@fixture/helper": "workspace:*" },
      });
      yield* writeJson(root, "packages/helper/package.json", { name: "@fixture/helper" });
      yield* writeJson(root, "packages/utils/package.json", { name: "@beep/utils" });
      yield* writeJson(root, "packages/glob/package.json", { name: "@beep/glob" });
      yield* writeJson(root, "packages/gate-vitest/package.json", { name: "@beep/repo-gate-vitest" });
      yield* writeJson(root, "turbo.json", {
        futureFlags: { globalConfiguration: true },
        global: config.global,
        tasks: config.tasks,
      });
      yield* writeFile(root, ".gitignore", "node_modules\n.turbo\ndocs\ndist\n.beep\ncoverage\n.env\n.env.*\n");
      const files = [
        "packages/consumer/src/index.ts",
        "packages/consumer/.env",
        "packages/upstream/src/index.ts",
        "packages/docgen/src/index.ts",
        "packages/helper/src/index.ts",
        "packages/utils/src/index.ts",
        "packages/glob/src/GlobPattern.ts",
        "vitest.shared.ts",
        "vitest.setup.ts",
        "vitest.aliases.generated.json",
      ];
      yield* Effect.forEach(files, (file) => writeFile(root, file, "{}\n"), { concurrency: 1 });
      const hashes = Effect.fnUntraced(function* (regeneration = "0") {
        const run = yield* StepExec.runCaptured({
          command: path.join(repoRoot, "node_modules/.bin/turbo"),
          args: [
            "run",
            "test",
            "test:property",
            "docgen",
            "--filter=@fixture/consumer",
            "--dry-run=json",
            "--cache=local:rw",
          ],
          cwd: root,
          source: "stdout",
          timeout: "20 seconds",
          env: { TURBO_TELEMETRY_DISABLED: "1", REGEN_GOLDENS: regeneration },
          extendEnv: true,
        });
        expect(run.exitCode, run.output).toBe(0);
        const summary = yield* decodeSummary(run.output);
        return A.map(
          ["test", "test:property", "docgen"],
          (task) => O.getOrThrow(A.findFirst(summary.tasks, (row) => row.taskId === `@fixture/consumer#${task}`)).hash
        );
      });
      const git = yield* StepExec.runCaptured({
        command: "git",
        args: ["init", "--quiet"],
        cwd: root,
        source: "all",
        timeout: "20 seconds",
        extendEnv: true,
      });
      expect(git.exitCode, git.output).toBe(0);
      for (const args of [
        ["add", "."],
        [
          "-c",
          "user.name=Turbo Fixture",
          "-c",
          "user.email=turbo-fixture@example.invalid",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "--quiet",
          "-m",
          "fixture",
        ],
      ]) {
        const committed = yield* StepExec.runCaptured({
          command: "git",
          args,
          cwd: root,
          source: "all",
          timeout: "20 seconds",
          extendEnv: true,
        });
        expect(committed.exitCode, committed.output).toBe(0);
      }

      const baseline = yield* hashes();
      const hashes5 = yield* hashes();
      expect(hashes5).toEqual(baseline);
      const regenerated = yield* hashes("1");
      A.forEach(regenerated, (hash, index) => {
        expect(hash, `regeneration task ${index}`).not.toBe(baseline[index]);
      });
      const hashes6 = yield* hashes("0");
      expect(hashes6, "normal hashes restored after regeneration").toEqual(baseline);
      for (const owner of ["consumer", "upstream", "docgen", "helper"]) {
        for (const directory of ["docs", "dist", ".beep", "coverage"]) {
          const file = `packages/${owner}/${directory}/generated.ts`;
          yield* writeFile(root, file, "export const generated = 1;\n");
          const hashes7 = yield* hashes();
          expect(hashes7, file).toEqual(baseline);
        }
      }
      for (const file of files) {
        const original = yield* fs.readFileString(path.join(root, file));
        yield* writeFile(root, file, `${original}\n`);
        const mutated = yield* hashes();
        const generator = A.contains(["packages/docgen/src/index.ts", "packages/helper/src/index.ts"], file);
        const sharedTestConfig = A.contains(
          [
            "vitest.shared.ts",
            "vitest.setup.ts",
            "vitest.aliases.generated.json",
            "packages/utils/src/index.ts",
            "packages/glob/src/GlobPattern.ts",
          ],
          file
        );
        expect(mutated[0] === baseline[0], `${file}: test`).toBe(generator);
        expect(mutated[1] === baseline[1], `${file}: property`).toBe(generator);
        expect(mutated[2] === baseline[2], `${file}: docgen`).toBe(sharedTestConfig);
        yield* writeFile(root, file, original);
        const hashes8 = yield* hashes();
        expect(hashes8, `${file}: restored`).toEqual(baseline);
      }
    }),
    { timeout: 180_000 }
  );
});

it.layer(PlatformLayer, { timeout: "30 seconds" })("CLI Turbo configuration consumers", (it) => {
  it.effect(
    "invalidates CLI tests for an unrelated root task edit and CLI doctests for a division edit, not ordinary packages",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString9 = yield* fs.readFileString(`${repoRoot}/turbo.json`);
      const config = yield* decodeConfiguration(readFileString9);
      const override = yield* fs.readFileString(`${repoRoot}/packages/tooling/tool/cli/turbo.json`);
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "cli-turbo-inputs-" });
      yield* writeJson(root, "package.json", {
        name: "cli-turbo-fixture",
        private: true,
        packageManager: "bun@1.4.2",
        workspaces: ["packages/*"],
      });
      for (const [directory, name] of [
        ["cli", "@beep/repo-cli"],
        ["ordinary", "@fixture/ordinary"],
      ]) {
        yield* writeJson(root, `packages/${directory}/package.json`, {
          name,
          scripts: { doctest: "echo doctest", test: "echo test", "test:property": "echo property" },
        });
      }
      yield* writeJson(root, "packages/utils/package.json", { name: "@beep/utils" });
      yield* writeJson(root, "packages/glob/package.json", { name: "@beep/glob" });
      yield* writeJson(root, "packages/gate-vitest/package.json", { name: "@beep/repo-gate-vitest" });
      yield* writeFile(root, "packages/cli/turbo.json", override);
      const divisionFiles = ["vitest.sequencer.ts", "vitest.timings.json"];
      yield* Effect.forEach(divisionFiles, (file) => writeFile(root, `packages/cli/${file}`, "{}\n"), {
        concurrency: 1,
      });
      const writeConfiguration = (inputs: ReadonlyArray<string>) =>
        writeJson(root, "turbo.json", {
          tasks: {
            doctest: config.tasks.doctest,
            test: config.tasks.test,
            "test:property": config.tasks["test:property"],
            transit: config.tasks.transit,
            unrelated: { inputs },
          },
        });
      const hashes = Effect.fnUntraced(function* () {
        const run = yield* StepExec.runCaptured({
          command: path.join(repoRoot, "node_modules/.bin/turbo"),
          args: [
            "run",
            "doctest",
            "test",
            "test:property",
            "--filter=@beep/repo-cli",
            "--filter=@fixture/ordinary",
            "--dry-run=json",
          ],
          cwd: root,
          source: "stdout",
          timeout: "20 seconds",
          env: { TURBO_TELEMETRY_DISABLED: "1" },
          extendEnv: true,
        });
        expect(run.exitCode, run.output).toBe(0);
        const summary = yield* decodeSummary(run.output);
        return A.map(
          [
            "@beep/repo-cli#test",
            "@beep/repo-cli#test:property",
            "@fixture/ordinary#test",
            "@beep/repo-cli#doctest",
            "@fixture/ordinary#doctest",
          ],
          (taskId) => O.getOrThrow(A.findFirst(summary.tasks, (task) => task.taskId === taskId)).hash
        );
      });
      yield* writeConfiguration(["src/**"]);
      const baseline = yield* hashes();
      yield* writeConfiguration(["src/**", "fixtures/**"]);
      const mutated = yield* hashes();
      expect(mutated[0]).not.toBe(baseline[0]);
      expect(mutated[1]).not.toBe(baseline[1]);
      expect(mutated[2]).toBe(baseline[2]);
      yield* writeConfiguration(["src/**"]);
      const hashes10 = yield* hashes();
      expect(hashes10).toEqual(baseline);
      for (const file of divisionFiles) {
        yield* writeFile(root, `packages/cli/${file}`, "{ }\n");
        const divided = yield* hashes();
        expect(divided[3], file).not.toBe(baseline[3]);
        expect(divided[4], file).toBe(baseline[4]);
        yield* writeFile(root, `packages/cli/${file}`, "{}\n");
      }
    }),
    { timeout: 60_000 }
  );
});
