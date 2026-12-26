import { QualityConcurrencyPlan } from "@beep/repo-cli/commands/Quality";
import {
  DOCS_OXLINT_CONFIG,
  docsPluginBundleArgs,
  LintPolicyAffectedTargets,
  lintPolicyAffectedTargetsFromDryRun,
  localQualityConcurrencyPlan,
  PREBUILT_DOCS_OXLINT_CONFIG,
  prepareDocsOxlintConfig,
  rootLintPolicyStagesForTesting,
} from "@beep/repo-cli/test/Quality";
import { it } from "@beep/test-runner";
import { A, Str } from "@beep/utils";
import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeTestLayer } from "./support/CommandTest.ts";
import type { QualityTaskStep } from "@beep/repo-cli/test/Quality";

const testLayer = Layer.mergeAll(NodeTestLayer, TestConsole.layer);

const turboTaskNames = (step: QualityTaskStep): ReadonlyArray<string> =>
  A.takeWhile(A.drop(step.args, 2), (arg) => !Str.startsWith("--")(arg));
const labels = (stages: ReadonlyArray<ReadonlyArray<QualityTaskStep>>) =>
  A.map(stages, (stage) => A.map(stage, (step) => step.label));
const stepLabelled = (stages: ReadonlyArray<ReadonlyArray<QualityTaskStep>>, label: string): QualityTaskStep =>
  O.getOrThrow(A.findFirst(A.flatten(stages), (step) => step.label === label));

const targets = LintPolicyAffectedTargets.make({
  deprecatedApis: ["packages/a", "packages/c"],
});

const decodeJsonRecord = S.decodeUnknownEffect(S.fromJsonString(S.Record(S.String, S.Unknown)));
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

describe("lint policy target probe", () => {
  it.effect("reads the selected package directories of the target task", () =>
    Effect.gen(function* () {
      const plan = {
        tasks: [
          { task: "lint:deprecated-apis", directory: "packages/c", command: "oxlint ." },
          { task: "lint:deprecated-apis", directory: "packages/a", command: "oxlint ." },
          { task: "lint:oxlint", directory: "packages/b", command: "oxlint ." },
          { task: "lint:deprecated-apis", directory: "packages/d", command: "<NONEXISTENT>" },
          { task: "transit", directory: "packages/e", command: "<NONEXISTENT>" },
          { task: "lint:deprecated-apis", directory: "packages/c", command: "oxlint ." },
        ],
      };
      const encodedJson = yield* encodeJson(plan);
      const parsed = yield* lintPolicyAffectedTargetsFromDryRun(encodedJson);
      expect(parsed).toEqual(
        LintPolicyAffectedTargets.make({
          deprecatedApis: ["packages/a", "packages/c"],
        })
      );
      expect((yield* Effect.flip(lintPolicyAffectedTargetsFromDryRun("")))._tag).toBe("QualityTaskConfigurationError");
    })
  );
});

describe("lint policy plan stages", () => {
  const width = localQualityConcurrencyPlan().policyLint;
  const parallelPlan = QualityConcurrencyPlan.make({
    profile: "ci",
    rootTurbo: 4,
    policyLint: 4,
    cheapGates: 4,
    prePushLanes: 1,
    oxlintThreads: 4,
    notes: [],
  });

  it("runs every root policy task unfiltered at the full policy width when a base is given", () => {
    const stages = rootLintPolicyStagesForTesting("/repo", {
      base: "origin/main",
      hosted: true,
      docsConfig: PREBUILT_DOCS_OXLINT_CONFIG,
      targets,
      plan: parallelPlan,
    });
    expect(labels(stages)).toEqual([
      ["lint:policy:cheap"],
      ["lint:policy:medium"],
      ["lint:jsdoc"],
      ["lint:deprecated-apis"],
      ["quality:test-tsgo"],
    ]);
    const full = rootLintPolicyStagesForTesting("/repo", { hosted: true, plan: parallelPlan });
    for (const label of ["lint:policy:cheap", "lint:policy:medium"]) {
      const step = stepLabelled(stages, label);
      expect(turboTaskNames(step)).toEqual(turboTaskNames(stepLabelled(full, label)));
      expect(step.args).toContain("--concurrency=4");
      expect(step.args).not.toContain("--affected");
      expect(step.env?.TURBO_SCM_BASE).toBeUndefined();
    }
    expect(turboTaskNames(stepLabelled(stages, "lint:policy:medium"))).toEqual(
      expect.arrayContaining(["goals:doctor", "lint:oxlint", "lint:decisions", "jsdoc:ratchet:check"])
    );
  });

  it("runs one root oxlint over the tree for documentation and one over Turbo's selected directories for deprecated APIs", () => {
    const stages = rootLintPolicyStagesForTesting("/repo", {
      base: "origin/main",
      hosted: true,
      docsConfig: PREBUILT_DOCS_OXLINT_CONFIG,
      targets,
      plan: parallelPlan,
    });
    expect(stepLabelled(stages, "lint:jsdoc")).toMatchObject({
      command: "bunx",
      args: ["oxlint", ".", "--config", PREBUILT_DOCS_OXLINT_CONFIG, "--max-warnings=0", "--threads=4"],
    });
    expect(stepLabelled(stages, "lint:deprecated-apis")).toMatchObject({
      command: "bunx",
      args: [
        "oxlint",
        "--config",
        ".oxlintrc.deprecated-apis.jsonc",
        "--disable-nested-config",
        "--threads=4",
        "packages/a",
        "packages/c",
      ],
    });
    const empty = rootLintPolicyStagesForTesting("/repo", {
      base: "origin/main",
      hosted: true,
      targets: LintPolicyAffectedTargets.make({ deprecatedApis: [] }),
      plan: parallelPlan,
    });
    expect(A.flatten(labels(empty))).toContain("lint:jsdoc");
    expect(A.flatten(labels(empty))).not.toContain("lint:deprecated-apis");
  });

  it("keeps the per-package Turbo task when no target probe answered", () => {
    const stages = rootLintPolicyStagesForTesting("/repo", {
      base: "origin/main",
      hosted: true,
      plan: parallelPlan,
    });
    expect(A.flatten(labels(stages))).toContain("lint:jsdoc");
    const deprecated = stepLabelled(stages, "lint:deprecated-apis");
    expect(turboTaskNames(deprecated)).toEqual(["lint:deprecated-apis"]);
    expect(deprecated.args).toContain("--affected");
    expect(deprecated.env?.TURBO_SCM_BASE).toBe("origin/main");
    expect(labels(stages).at(-1)).toEqual(["lint:deprecated-apis"]);
  });

  it("keeps the full sweep's single graph and runs the three root sweeps abreast, reading the prepared docs config", () => {
    const stages = rootLintPolicyStagesForTesting("/repo", {
      hosted: true,
      docsConfig: PREBUILT_DOCS_OXLINT_CONFIG,
      plan: parallelPlan,
    });
    // The tail shares no inputs or outputs, so its three steps form one stage (perf plan P6).
    expect(labels(stages)).toEqual([
      ["lint:policy:cheap"],
      ["lint:policy:medium"],
      ["lint:jsdoc", "lint:deprecated-apis", "quality:test-tsgo"],
    ]);
    expect(stepLabelled(stages, "lint:policy:medium").args).toContain("--concurrency=4");
    expect(stepLabelled(stages, "lint:jsdoc").args).toEqual([
      "oxlint",
      ".",
      "--config",
      PREBUILT_DOCS_OXLINT_CONFIG,
      "--max-warnings=0",
      "--threads=4",
    ]);
    expect(stepLabelled(stages, "lint:deprecated-apis")).toMatchObject({
      command: "bun",
      args: ["run", "lint:deprecated-apis"],
    });
    expect(A.drop(stepLabelled(stages, "quality:test-tsgo").args, 3)).toEqual(["quality", "test-tsgo"]);
    expect(A.every(A.flatten(stages), (step) => !A.contains(step.args, "--affected"))).toBe(true);
    const local = rootLintPolicyStagesForTesting("/repo", { hosted: false });
    expect(labels(local)).toEqual([
      ["lint:policy:cheap"],
      ["lint:policy:medium"],
      ["lint:jsdoc", "lint:deprecated-apis", "quality:test-tsgo"],
    ]);
    expect(stepLabelled(local, "lint:policy:medium").args).toContain(`--concurrency=${width}`);
    expect(stepLabelled(local, "lint:jsdoc").args).toContain(
      `--threads=${localQualityConcurrencyPlan().oxlintThreads}`
    );
  });
});

layer(testLayer, { timeout: "60 seconds" })("documentation config prebuild", (it) => {
  it.effect("falls back to the source config when bun build rejects the plugin", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const source = "packages/tooling/policy-pack/lint-rules/src/rules/docs.index.ts";
      yield* fs.makeDirectory(path.join(root, path.dirname(source)), { recursive: true });
      yield* fs.writeFileString(path.join(root, source), "export default {{{ not typescript\n");
      yield* fs.writeFileString(path.join(root, DOCS_OXLINT_CONFIG), `{ "jsPlugins": ["./${source}"] }`);
      const prepareDocsOxlintConfig3 = yield* prepareDocsOxlintConfig(root);
      expect(prepareDocsOxlintConfig3).toBe(DOCS_OXLINT_CONFIG);
      const exists4 = yield* fs.exists(path.join(root, PREBUILT_DOCS_OXLINT_CONFIG));
      expect(exists4).toBe(false);
    })
  );

  it.effect("bundles the documentation plugin and derives a config that loads the bundle", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const source = "packages/tooling/policy-pack/lint-rules/src/rules/docs.index.ts";
      yield* fs.makeDirectory(path.join(root, path.dirname(source)), { recursive: true });
      yield* fs.writeFileString(path.join(root, source), 'export default { meta: { name: "beep" }, rules: {} };\n');
      yield* fs.writeFileString(
        path.join(root, DOCS_OXLINT_CONFIG),
        `{ // comments are JSONC\n "jsPlugins": ["./${source}"], "ignorePatterns": ["**/dist/**"] }\n`
      );
      const prepareDocsOxlintConfig5 = yield* prepareDocsOxlintConfig(root);
      expect(prepareDocsOxlintConfig5).toBe(PREBUILT_DOCS_OXLINT_CONFIG);
      const derived = yield* fs
        .readFileString(path.join(root, PREBUILT_DOCS_OXLINT_CONFIG))
        .pipe(Effect.flatMap(decodeJsonRecord));
      expect(derived).toEqual({
        jsPlugins: ["./packages/tooling/policy-pack/lint-rules/.prebuilt/rules/docs.index.js"],
        ignorePatterns: ["**/dist/**"],
      });
      const readFileString6 = yield* fs.readFileString(
        path.join(root, "packages/tooling/policy-pack/lint-rules/.prebuilt/rules/docs.index.js")
      );
      expect(readFileString6).toContain("beep");
      // Only the bundle and the config remain: the staging directory is gone.
      const readDirectory7 = yield* fs.readDirectory(
        path.join(root, "packages/tooling/policy-pack/lint-rules/.prebuilt/rules")
      );
      expect(readDirectory7).toEqual(["docs.index.js"]);
    })
  );

  it.effect("falls back to the source config when the plugin cannot be prebuilt", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const missing = yield* fs.makeTempDirectoryScoped();
      const prepareDocsOxlintConfig8 = yield* prepareDocsOxlintConfig(missing);
      expect(prepareDocsOxlintConfig8).toBe(DOCS_OXLINT_CONFIG);
      const other = yield* fs.makeTempDirectoryScoped();
      yield* fs.writeFileString(path.join(other, DOCS_OXLINT_CONFIG), '{ "jsPlugins": ["./elsewhere.ts"] }');
      const prepareDocsOxlintConfig9 = yield* prepareDocsOxlintConfig(other);
      expect(prepareDocsOxlintConfig9).toBe(DOCS_OXLINT_CONFIG);
      const exists10 = yield* fs.exists(path.join(other, PREBUILT_DOCS_OXLINT_CONFIG));
      expect(exists10).toBe(false);
      expect(A.drop(docsPluginBundleArgs("/out/docs.index.js"), 2)).toEqual([
        "--target=node",
        "--format=esm",
        "--outfile=/out/docs.index.js",
        "--external",
        "@microsoft/*",
        "--external",
        "comment-parser",
        "--external",
        "are-docs-informative",
      ]);
    })
  );
});
