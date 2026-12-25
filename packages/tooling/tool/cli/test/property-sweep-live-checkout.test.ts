import { isPropertyTestSource } from "@beep/fc-runs/PropertySelection";
import {
  PropertySweepSlice,
  PropertySweepSliceRequest,
  planPropertySweepSlice,
  propertyScriptPackages,
  propertySweepPackages,
} from "@beep/repo-cli/commands/Ci";
import { workspaceManifests } from "@beep/repo-cli-kit/RepoWorkspaces";
import { findRepoRoot } from "@beep/repo-utils";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, it } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";

const CAPPED_RUNS = /\barbitrary: fcRunsCapped\((\d+)\)/gu;
const CAPPED_SITES_WITH_MS_PER_RUN: ReadonlyArray<readonly [site: string, costAndReason: string]> = [];
const FAST_CHECK_IMPORT = /^import [^;]*from "fast-check";$/mu;
const PIN_OVER_LANE_SEED = /\.\.\.fcRuns(?:Capped)?\([^()]*\),[^{}]*\bseed:/u;
const SEED_LITERAL = /\bseed: (\d+)/gu;

const testFilesInGit = (root: string): ReadonlyArray<string> => {
  const listed = Bun.spawnSync({ cmd: ["git", "-C", root, "ls-files", "*.test.ts", "*.test.tsx"], stdout: "pipe" });
  assertTrue(listed.success, "git lists the tree");
  return A.filter(Str.split(listed.stdout.toString(), "\n"), Str.isNonEmpty);
};

describe("property sweep over the live checkout", () => {
  it.layer(Layer.merge(NodeFileSystem.layer, NodePath.layer), { timeout: "120 seconds" })(
    "tracked test files",
    (it) => {
      it.effect("covers, with the first step, every package of the live workspace that has a property file", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* findRepoRoot();
          const workspaces = yield* Effect.map(workspaceManifests(root), flow(HashMap.entries, A.fromIterable));
          const listed = testFilesInGit(root);
          const packages = yield* propertySweepPackages(root);
          const second = A.map(packages, (entry) => entry.name);
          const first = pipe(
            workspaces,
            A.filter(([, workspace]) => HashMap.has(workspace.manifest.scripts, "test:property")),
            A.map(([name]) => name)
          );
          assertTrue(A.isReadonlyArrayNonEmpty(second), "the census is empty");
          deepStrictEqual(
            A.filter(second, (name) => A.contains(first, name)),
            []
          );
          const testsOutsideBothSteps = pipe(
            workspaces,
            A.filter(([name]) => !A.contains(first, name) && !A.contains(second, name)),
            A.map(([name, workspace]) => {
              const tests = `${path.relative(root, workspace.dir)}/test/`;
              return [
                name,
                A.filter(listed, (file) => Str.startsWith(tests)(file) && !Str.includes("/fixtures/")(file)),
              ] as const;
            })
          );
          const holding = yield* Effect.filter(
            testsOutsideBothSteps,
            ([, files]) =>
              Effect.map(
                Effect.forEach(files, (file) => fs.readFileString(path.join(root, file)), { concurrency: 16 }),
                A.some(isPropertyTestSource)
              ),
            { concurrency: 1 }
          );
          deepStrictEqual(
            A.map(holding, ([name]) => name),
            [],
            "all packages with property files belong to a hosted step"
          );
        })
      );

      it.effect(
        "names every test file that draws from fast-check, which no shared seed reaches, with its own seeds",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* findRepoRoot();
            const tracked = testFilesInGit(root);
            const drawing = yield* Effect.filter(
              tracked,
              (file) =>
                Effect.map(fs.readFileString(path.join(root, file)), (source) => FAST_CHECK_IMPORT.test(source)),
              { concurrency: 16 }
            );
            const seeds = yield* Effect.forEach(
              drawing,
              (file) =>
                Effect.map(
                  fs.readFileString(path.join(root, file)),
                  (source) =>
                    [
                      file,
                      A.map(A.fromIterable(Str.matchAll(SEED_LITERAL)(source)), (match) => match[1] ?? ""),
                    ] as const
                ),
              { concurrency: 1 }
            );
            deepStrictEqual(
              R.fromEntries(seeds),
              {
                "apps/professional-desktop/test/intake-model.test.ts": ["11", "5"],
                "packages/drivers/xstate/test/ModelTesting.test.ts": ["7", "7", "7", "1", "3"],
              },
              "a new entry passes a literal seed to every draw, so the nightly explores neither it nor these"
            );
          })
      );

      it.effect("names every property the nightly floor does not raise, with its count and why", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* findRepoRoot();
          const tracked = testFilesInGit(root);
          const capped = yield* Effect.forEach(
            tracked,
            (file) =>
              Effect.map(fs.readFileString(path.join(root, file)), (source) =>
                A.map(A.fromIterable(Str.matchAll(CAPPED_RUNS)(source)), (match) => `${file} ${match[1] ?? ""}`)
              ),
            { concurrency: 16 }
          );
          deepStrictEqual(
            A.sort(A.flatten(capped), Order.String),
            A.map(CAPPED_SITES_WITH_MS_PER_RUN, ([site]) => site),
            "a new capped site fails until CAPPED_SITES_WITH_MS_PER_RUN lists it with its measured cost and reason"
          );
        })
      );

      it.effect("gives every nightly slice a package to run and every package a slice", () =>
        Effect.gen(function* () {
          const root = yield* findRepoRoot();
          const scripted = yield* propertyScriptPackages(root);
          const tested = yield* propertySweepPackages(root);
          const plans = yield* Effect.forEach(
            PropertySweepSlice.literals,
            (slice) =>
              planPropertySweepSlice(PropertySweepSliceRequest.make({ slice, scripted, tested, runs: 1000, seed: 7 })),
            { concurrency: 1 }
          );
          const planned = A.flatMap(plans, (plan) => [...plan.scripted, ...A.map(plan.tested, (entry) => entry.name)]);
          const swept = A.map([...scripted, ...tested], (entry) => entry.name);
          deepStrictEqual(A.sort(A.dedupe(planned), Order.String), A.sort(swept, Order.String));
        })
      );

      it.effect("lets the seed of a deep slice win over a pinned one, so the four slices draw different runs", () =>
        Effect.gen(function* () {
          assertTrue(PIN_OVER_LANE_SEED.test("{ ...fcRuns(2000), seed: 7, size: 3 }"));
          assertTrue(!PIN_OVER_LANE_SEED.test("{ seed: 7, ...fcRuns(2000), size: 3 }"));
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* findRepoRoot();
          const scripted = yield* propertyScriptPackages(root);
          const tested = yield* propertySweepPackages(root);
          const deep = yield* planPropertySweepSlice(
            PropertySweepSliceRequest.make({ slice: "deep-1", scripted, tested, runs: 1000, seed: 7 })
          );
          const names = [...deep.scripted, ...A.map(deep.tested, (entry) => entry.name)];
          const files = pipe(
            [...scripted, ...tested],
            A.filter((entry) => A.contains(names, entry.name)),
            A.flatMap((entry) => A.map(entry.files, (file) => `${entry.dir}/${file}`))
          );
          assertTrue(A.isReadonlyArrayNonEmpty(files), "the deep slices hold no property file");
          const pinned = yield* Effect.filter(
            files,
            (file) => Effect.map(fs.readFileString(path.join(root, file)), (source) => PIN_OVER_LANE_SEED.test(source)),
            { concurrency: 16 }
          );
          deepStrictEqual(
            pinned,
            [],
            "write { seed, ...fcRuns(n) }: a seed after the spread repeats one quarter four times"
          );
        })
      );

      it.effect("runs one nightly job per slice, and one verdict over all of them that alone files the issue", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* findRepoRoot();
          const text = yield* fs.readFileString(path.join(root, ".github/workflows/property-laws-nightly.yml"));
          const jobs = yamlAt(parseWorkflowYaml(text), ["jobs"]);
          const slices = yamlAt(jobs, ["property-sweep"]);
          const verdict = yamlAt(jobs, ["property-sweep-verdict"]);
          deepStrictEqual(yamlAt(slices, ["strategy"]), {
            "fail-fast": false,
            matrix: { slice: [...PropertySweepSlice.literals] },
          });
          deepStrictEqual(yamlAt(slices, ["steps", 0, "with", "filter"]), "blob:none");
          deepStrictEqual(yamlAt(slices, ["permissions"]), { contents: "read" });
          deepStrictEqual(yamlAt(slices, ["continue-on-error"]), undefined);
          deepStrictEqual(yamlAt(verdict, ["needs"]), ["property-sweep"]);
          deepStrictEqual(yamlAt(verdict, ["if"]), "${{ !cancelled() }}");
          deepStrictEqual(yamlAt(verdict, ["permissions"]), { contents: "read", issues: "write" });
          deepStrictEqual(yamlAt(verdict, ["steps", 0, "env"]), {
            BEEP_PROPERTY_SWEEP_RESULT: "${{ needs.property-sweep.result }}",
          });
          deepStrictEqual(yamlAt(verdict, ["steps", 1, "if"]), "failure()");
        })
      );

      it.effect("names every property file of the live workspace it leaves to the integration lane", () =>
        Effect.gen(function* () {
          const root = yield* findRepoRoot();
          const packages = yield* propertySweepPackages(root);
          const left = A.flatMap(packages, (entry) => A.map(entry.integration, (file) => `${entry.dir}/${file}`));
          deepStrictEqual(
            left,
            ["packages/tooling/infra/turbo-cache/test/integration/Runtime.test.ts"],
            "a new entry is a property file no nightly explores: name it only if the integration lane runs it"
          );
          assertTrue(A.some(packages, (entry) => entry.name === "@beep/xlsx"));
          assertTrue(A.every(packages, (entry) => A.every(entry.files, Str.startsWith("test/"))));
        })
      );
    }
  );
});
