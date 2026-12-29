import { $RepoCliId } from "@beep/identity/packages";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { A } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const encodeUnknownJsonEffect = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const $I = $RepoCliId.create("test/test-tsgo-turbo-inputs");

const EXPECTED_TEST_TSGO_INPUTS: ReadonlyArray<string> = [
  "package.json",
  "scripts/**",
  "server/**",
  "src/**",
  "test/**",
  "tsconfig*.json",
  "$TURBO_ROOT$/tsconfig.base.json",
  "$TURBO_ROOT$/packages/tooling/tool/cli/src/commands/Quality/Quality.command.ts",
  "$TURBO_ROOT$/packages/tooling/tool/cli/src/commands/Quality/internal/TestTsgoSyntheticConfig.ts",
];

class TurboTaskSummary extends S.Opaque<TurboTaskSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    hash: S.String,
    taskId: S.String,
  }).pipe(
    $I.annoteSchema("TurboTaskSummary", {
      description: "Task identity and input hash read from a Turbo run summary fixture.",
    })
  )
) {}

class TurboRunSummary extends S.Opaque<TurboRunSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    tasks: S.Array(TurboTaskSummary),
  }).pipe(
    $I.annoteSchema("TurboRunSummary", {
      description: "Subset of a Turbo run summary needed by the tsgo tests input tripwire.",
    })
  )
) {}

const TurboConfiguration = S.Struct({
  tasks: S.Struct({
    "package-test-typecheck": S.Struct({
      cache: S.Boolean,
      dependsOn: S.Array(S.String),
      inputs: S.Array(S.String),
    }),
  }),
}).pipe(
  $I.annoteSchema("TurboConfiguration", {
    description: "Tsgo tests input declaration decoded from the repository Turbo configuration.",
  })
);

const TurboConfigurationJson = S.fromJsonString(TurboConfiguration);
const decodeTurboConfiguration = S.decodeUnknownEffect(TurboConfigurationJson);
const TurboRunSummaryJson = S.fromJsonString(TurboRunSummary);
const decodeTurboRunSummary = S.decodeUnknownEffect(TurboRunSummaryJson);

const writeFixtureFile = Effect.fn("TestTsgoTurboInputsTest.writeFixtureFile")(function* (
  root: string,
  relativePath: string,
  content: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolutePath = path.join(root, relativePath);

  yield* fs.makeDirectory(path.dirname(absolutePath), { recursive: true });
  yield* fs.writeFileString(absolutePath, content);
});

const writeFixtureJson = Effect.fn("TestTsgoTurboInputsTest.writeFixtureJson")(function* (
  root: string,
  relativePath: string,
  document: unknown
) {
  yield* writeFixtureFile(root, relativePath, `${yield* encodeUnknownJsonEffect(document)}\n`);
});

const testTsgoHashFromSummary = Effect.fn("TestTsgoTurboInputsTest.testTsgoHashFromSummary")(function* (
  root: string,
  turboBinary: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runsDirectory = path.join(root, ".turbo", "runs");

  yield* fs.remove(runsDirectory, { recursive: true, force: true });
  const run = Bun.spawnSync(
    [turboBinary, "run", "package-test-typecheck", "--filter=@fixture/test-tsgo", "--cache=local:rw", "--summarize"],
    {
      cwd: root,
      env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1", TURBO_UI: "stream" },
      stderr: "pipe",
      stdout: "pipe",
    }
  );
  expect(run.exitCode, `${run.stdout.toString()}\n${run.stderr.toString()}`).toBe(0);

  const readDirectory1 = yield* fs.readDirectory(runsDirectory);
  const summaryFiles = pipe(readDirectory1, A.filter(Str.endsWith(".json")));
  expect(summaryFiles).toHaveLength(1);

  const readFileString2 = yield* fs.readFileString(path.join(runsDirectory, summaryFiles[0] ?? "missing-summary.json"));
  const summary = yield* decodeTurboRunSummary(readFileString2);
  const packageTask = A.findFirst(summary.tasks, (task) => task.taskId === "@fixture/test-tsgo#package-test-typecheck");

  expect(O.isSome(packageTask)).toBe(true);
  return pipe(
    packageTask,
    O.map((task) => task.hash),
    O.getOrElse(() => "missing-test-tsgo-hash")
  );
});

it.layer(NodeServices.layer)("tsgo tests Turbo inputs", (it) => {
  it.effect(
    "keeps docs outside the package hash and invalidates every declared tsgo input class",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "test-tsgo-turbo-inputs-" });
      const turboBinary = path.join(repoRoot, "node_modules", ".bin", "turbo");
      const readFileString3 = yield* fs.readFileString(path.join(repoRoot, "turbo.json"));
      const turboConfiguration = yield* decodeTurboConfiguration(readFileString3);
      const packageTask = turboConfiguration.tasks["package-test-typecheck"];

      expect(packageTask.cache).toBe(false);
      expect(packageTask.dependsOn).toEqual(["^transit"]);
      expect(packageTask.inputs).toEqual(EXPECTED_TEST_TSGO_INPUTS);

      yield* writeFixtureJson(root, "package.json", {
        name: "test-tsgo-turbo-input-fixture",
        packageManager: "bun@1.4.0",
        private: true,
        workspaces: ["packages/*"],
      });
      yield* writeFixtureFile(root, ".gitignore", ".turbo\nnode_modules\n");
      yield* writeFixtureJson(root, "packages/test-tsgo/package.json", {
        dependencies: { "@fixture/config": "workspace:*" },
        name: "@fixture/test-tsgo",
        private: true,
        scripts: { "package-test-typecheck": "echo test-tsgo" },
      });
      yield* writeFixtureJson(root, "packages/config/package.json", {
        name: "@fixture/config",
        private: true,
      });
      yield* writeFixtureJson(root, "turbo.json", {
        tasks: {
          transit: {
            dependsOn: ["^transit"],
          },
          "package-test-typecheck": {
            cache: packageTask.cache,
            dependsOn: packageTask.dependsOn,
            inputs: packageTask.inputs,
          },
        },
      });
      yield* writeFixtureFile(root, "tsconfig.base.json", "{}\n");
      yield* writeFixtureFile(
        root,
        "packages/tooling/tool/cli/src/commands/Quality/Quality.command.ts",
        "export const worker = true;\n"
      );
      yield* writeFixtureFile(
        root,
        "packages/tooling/tool/cli/src/commands/Quality/internal/TestTsgoSyntheticConfig.ts",
        "export const template = true;\n"
      );
      yield* writeFixtureFile(root, "packages/test-tsgo/test/index.test.ts", "export const expected = 1;\n");
      yield* writeFixtureFile(root, "packages/test-tsgo/src/index.ts", "export const value = 1;\n");
      yield* writeFixtureFile(root, "packages/test-tsgo/tsconfig.json", "{}\n");
      yield* writeFixtureFile(root, "packages/test-tsgo/README.md", "# Initial docs\n");
      yield* writeFixtureFile(root, "packages/config/src/index.ts", "export const config = 1;\n");

      const baselineHash = yield* testTsgoHashFromSummary(root, turboBinary);

      yield* writeFixtureFile(root, "packages/test-tsgo/README.md", "# Docs-only edit\n");
      const testTsgoHashFromSummary4 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary4).toBe(baselineHash);

      yield* writeFixtureFile(root, "packages/test-tsgo/test/index.test.ts", "export const expected = 2;\n");
      const testTsgoHashFromSummary6 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary6).not.toBe(baselineHash);
      yield* writeFixtureFile(root, "packages/test-tsgo/test/index.test.ts", "export const expected = 1;\n");

      yield* writeFixtureFile(root, "packages/test-tsgo/src/index.ts", "export const value = 2;\n");
      const testTsgoHashFromSummary7 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary7).not.toBe(baselineHash);
      yield* writeFixtureFile(root, "packages/test-tsgo/src/index.ts", "export const value = 1;\n");

      yield* writeFixtureFile(root, "packages/config/src/index.ts", "export const config = 2;\n");
      const testTsgoHashFromSummary8 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary8).not.toBe(baselineHash);
      yield* writeFixtureFile(root, "packages/config/src/index.ts", "export const config = 1;\n");

      yield* writeFixtureFile(root, "packages/test-tsgo/tsconfig.json", '{"compilerOptions":{}}\n');
      const testTsgoHashFromSummary9 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary9).not.toBe(baselineHash);
      yield* writeFixtureFile(root, "packages/test-tsgo/tsconfig.json", "{}\n");

      yield* writeFixtureFile(root, "tsconfig.base.json", '{"compilerOptions":{}}\n');
      const testTsgoHashFromSummary10 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary10).not.toBe(baselineHash);
      yield* writeFixtureFile(root, "tsconfig.base.json", "{}\n");

      yield* writeFixtureFile(
        root,
        "packages/tooling/tool/cli/src/commands/Quality/Quality.command.ts",
        "export const worker = false;\n"
      );
      const testTsgoHashFromSummary11 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary11).not.toBe(baselineHash);
      yield* writeFixtureFile(
        root,
        "packages/tooling/tool/cli/src/commands/Quality/Quality.command.ts",
        "export const worker = true;\n"
      );

      yield* writeFixtureFile(
        root,
        "packages/tooling/tool/cli/src/commands/Quality/internal/TestTsgoSyntheticConfig.ts",
        "export const template = false;\n"
      );
      const testTsgoHashFromSummary12 = yield* testTsgoHashFromSummary(root, turboBinary);
      expect(testTsgoHashFromSummary12).not.toBe(baselineHash);
    })
  );
});

const encodeTurboConfiguration = S.encodeEffect(TurboConfigurationJson);
const encodeTurboRunSummary = S.encodeEffect(TurboRunSummaryJson);

it.effect.prop(
  "preserves compiler input declarations and task summaries through their JSON codecs",
  [Arbitrary.schema(TurboConfiguration), Arbitrary.schema(TurboRunSummary)],
  ([configuration, summary]) =>
    Effect.gen(function* () {
      const encodedTurboConfiguration = yield* encodeTurboConfiguration(configuration);
      const decodedTurboConfiguration = yield* decodeTurboConfiguration(encodedTurboConfiguration);
      expect(decodedTurboConfiguration).toEqual(configuration);
      const encodedTurboRunSummary = yield* encodeTurboRunSummary(summary);
      const decodedTurboRunSummary = yield* decodeTurboRunSummary(encodedTurboRunSummary);
      expect(decodedTurboRunSummary).toEqual(summary);
    }),
  { arbitrary: fcRuns(30) }
);
