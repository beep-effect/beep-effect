import { $RepoCliId } from "@beep/identity/packages";
import { StepExec } from "@beep/repo-cli/test/PackageScripts";
import { FsUtilsLive, findRepoRoot, jsonStringifyPretty } from "@beep/repo-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("test/deprecated-apis-turbo-inputs");

class DryRunSummary extends S.Opaque<DryRunSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    tasks: S.Array(S.Struct({ taskId: S.String, hash: S.String, dependencies: S.Array(S.String) })),
  }).pipe(
    $I.annoteSchema("DryRunSummary", {
      description: "Task hashes and dependency identities from a real Turbo dry run.",
    })
  )
) {}

class PolicyTaskDefinition extends S.Opaque<PolicyTaskDefinition, { readonly brand: unique symbol }>()(
  S.Struct({
    cache: S.Boolean,
    outputs: S.Array(S.String),
    inputs: S.Array(S.String),
    dependsOn: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("PolicyTaskDefinition", {
      description: "Cached policy task declaration copied into the real hash fixture.",
    })
  )
) {}

const PolicyTaskConfiguration = S.Struct({
  tasks: S.Struct({
    "lint:deprecated-apis": PolicyTaskDefinition,
    transit: S.Struct({ dependsOn: S.Array(S.String) }),
  }),
});
const decodePolicyTasks = S.decodeEffect(S.fromJsonString(PolicyTaskConfiguration));

const decodeSummary = S.decodeEffect(S.fromJsonString(DryRunSummary));
const platform = FsUtilsLive.pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

const writeFile = Effect.fn("DeprecatedApisTurboTest.writeFile")(function* (
  root: string,
  file: string,
  content: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(root, file);
  yield* fs.makeDirectory(path.dirname(target), { recursive: true });
  yield* fs.writeFileString(target, content);
});

const writeJson = Effect.fn("DeprecatedApisTurboTest.writeJson")(function* (
  root: string,
  file: string,
  value: unknown
) {
  yield* writeFile(root, file, `${yield* jsonStringifyPretty(value)}\n`);
});

const deprecatedApisTask = Effect.fn("DeprecatedApisTurboTest.deprecatedApisTask")(function* (
  root: string,
  binary: string
) {
  const run = yield* StepExec.runCaptured({
    command: binary,
    args: ["run", "lint:deprecated-apis", "--filter=@fixture/consumer", "--dry-run=json", "--cache=local:rw"],
    cwd: root,
    source: "stdout",
    timeout: "20 seconds",
    env: { TURBO_TELEMETRY_DISABLED: "1", TURBO_UI: "stream" },
    extendEnv: true,
  });
  expect(run.exitCode, run.output).toBe(0);
  expect(run.truncated).toBe(false);
  const summary = yield* decodeSummary(run.output);
  return O.getOrThrow(A.findFirst(summary.tasks, (row) => row.taskId === "@fixture/consumer#lint:deprecated-apis"));
});

describe("Deprecated API task inputs", { concurrent: false }, () => {
  it.layer(platform, { timeout: "30 seconds" })("native policy hashes", (it) => {
    it.effect(
      "caches the package task behind the dependency sources alone",
      Effect.fnUntraced(function* () {
        const root = yield* findRepoRoot();
        const fs = yield* FileSystem.FileSystem;
        const readFileString19 = yield* fs.readFileString(`${root}/turbo.json`);
        const config = yield* decodePolicyTasks(readFileString19);
        expect(config.tasks["lint:deprecated-apis"]).toMatchObject({
          cache: true,
          outputs: [],
          dependsOn: ["^transit"],
        });
      })
    );

    it.effect(
      "replays a package for its own sources, its dependencies and the checker configuration",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repoRoot = yield* findRepoRoot();
        const readFileString21 = yield* fs.readFileString(`${repoRoot}/turbo.json`);
        const config = yield* decodePolicyTasks(readFileString21);
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "deprecated-apis-turbo-" });
        const binary = path.join(repoRoot, "node_modules", ".bin", "turbo");
        yield* writeJson(root, "package.json", {
          name: "deprecated-apis-fixture",
          private: true,
          packageManager: "bun@1.4.2",
          workspaces: ["packages/*"],
        });
        yield* writeJson(root, "packages/consumer/package.json", {
          name: "@fixture/consumer",
          dependencies: { "@fixture/dependency": "workspace:*" },
          scripts: { "lint:deprecated-apis": "oxlint ." },
        });
        yield* writeJson(root, "packages/dependency/package.json", { name: "@fixture/dependency" });
        yield* writeJson(root, "packages/unrelated/package.json", { name: "@fixture/unrelated" });
        yield* writeFile(root, ".gitignore", "node_modules\n.turbo\n");
        const sourceFiles = [
          "packages/consumer/src/index.ts",
          "packages/dependency/src/index.ts",
          "packages/unrelated/src/index.ts",
          "scripts/check.ts",
          "tools/check.ts",
          "packages/probe/.context/check.ts",
          "infra/standalone/check.ts",
        ];
        yield* Effect.forEach(sourceFiles, (file) => writeFile(root, file, "export const value = 1;\n"), {
          concurrency: 1,
        });
        yield* writeFile(root, ".oxlintrc.deprecated-apis.jsonc", "{}\n");
        yield* writeFile(root, "tsconfig.proof.json", "{}\n");
        yield* writeFile(root, "bun.lock", '{ "lockfileVersion": 1, "workspaces": {} }\n');
        yield* writeFile(root, "bunfig.toml", "[install]\n");
        yield* writeFile(root, "patches/dependency@1.0.0.patch", "--- a\n+++ b\n");
        yield* writeJson(root, "turbo.json", {
          futureFlags: { affectedUsingTaskInputs: true, filterUsingTasks: true, globalConfiguration: true },
          tasks: config.tasks,
        });
        const baseline = yield* deprecatedApisTask(root, binary);
        expect(baseline.dependencies).toContain("@fixture/dependency#transit");
        const assertMutation = Effect.fnUntraced(function* (file: string, replays: boolean) {
          const original = yield* fs.readFileString(path.join(root, file));
          yield* writeFile(root, file, `${original}\n`);
          const mutated = yield* deprecatedApisTask(root, binary);
          expect(mutated.hash !== baseline.hash, file).toBe(replays);
          yield* writeFile(root, file, original);
          const restored = yield* deprecatedApisTask(root, binary);
          expect(restored).toEqual(baseline);
        });
        yield* Effect.forEach(
          [
            "packages/consumer/src/index.ts",
            "packages/dependency/src/index.ts",
            "packages/unrelated/package.json",
            "tsconfig.proof.json",
            ".oxlintrc.deprecated-apis.jsonc",
            "bun.lock",
            "bunfig.toml",
            "patches/dependency@1.0.0.patch",
          ],
          (file) => assertMutation(file, true),
          { concurrency: 1 }
        );
        yield* Effect.forEach(
          [
            "packages/unrelated/src/index.ts",
            "scripts/check.ts",
            "tools/check.ts",
            "packages/probe/.context/check.ts",
            "infra/standalone/check.ts",
          ],
          (file) => assertMutation(file, false),
          { concurrency: 1 }
        );
      }),
      { timeout: 180_000 }
    );
  });
});
