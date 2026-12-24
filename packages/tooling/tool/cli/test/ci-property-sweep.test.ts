import {
  clearPropertySweepReceipts,
  judgePropertySweep,
  PROPERTY_SWEEP_NO_CACHE,
  PROPERTY_SWEEP_RECEIPTS,
  PropertySweepPackage,
  PropertySweepSlice,
  PropertySweepSliceRequest,
  planPropertySweepSlice,
  propertyScriptPackages,
  propertySweepIsComplete,
  propertySweepLines,
  propertySweepPackages,
  propertySweepReplay,
} from "@beep/repo-cli/commands/Ci";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, it } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import type { PropertySweepSlicePlan } from "@beep/repo-cli/commands/Ci";

const UNIT = "bunx --bun vitest run --exclude=test/integration/**";
const PROPERTY = 'it.effect.prop("law", [S.Int], check);\n';
const PLAIN = 'it("adds", check);\n';
const NAMES_A_PROPERTY = 'it("bans it.effect.prop and fast-check", check);\n';
const REGISTERS_THROUGH_SUPPORT = 'import { law } from "./nested/law.ts";\nlaw("adds");\n';
const SUPPORT = "export const law = (name: string) => it.effect.prop(name, [S.Int], check);\n";
const replay = { seed: "7", runs: "1000" };

const manifest = (name: string, scripts: Record<string, string>): string =>
  `{ "name": "${name}", "version": "0.0.0", "private": true, "scripts": { ${A.join(
    A.map(R.toEntries(scripts), ([key, value]) => `"${key}": "${value}"`),
    ", "
  )} } }`;

const fixture = Effect.fnUntraced(function* (files: Record<string, string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "property-sweep-" });
  yield* Effect.forEach(
    R.toEntries({ "package.json": '{ "name": "root", "private": true, "workspaces": ["packages/*"] }', ...files }),
    Effect.fnUntraced(function* ([file, content]) {
      const target = path.join(root, file);
      yield* fs.makeDirectory(path.dirname(target), { recursive: true });
      yield* fs.writeFileString(target, content);
    }),
    { concurrency: 1, discard: true }
  );
  return root;
});

const receipt = (files: ReadonlyArray<readonly [file: string, executed: number]>): string =>
  `{"schemaVersion":"property-sweep/v1","files":[${A.join(
    A.map(files, ([file, executed]) => `{"file":"${file}","executed":${executed}}`),
    ","
  )}]}`;

const swept = PropertySweepPackage.make({
  name: "@t/a",
  dir: "packages/a",
  files: ["test/a.test.ts", "test/b.test.ts"],
  integration: ["test/integration/c.test.ts"],
});

const packagesNamed = (names: ReadonlyArray<string>): ReadonlyArray<PropertySweepPackage> =>
  A.map(names, (name) =>
    PropertySweepPackage.make({ name, dir: `packages/${name}`, files: ["test/a.test.ts"], integration: [] })
  );

const SPLIT_SCRIPTED = ["@beep/repo-cli", "@beep/rdf"];
const SPLIT_TESTED = ["@beep/annotation", "@beep/markdown"];
const OTHER_SCRIPTED = A.makeBy(4, (index) => `@t/scripted-${index}`);
const OTHER_TESTED = A.makeBy(16, (index) => `@t/tested-${index}`);
const WHOLE_SWEEP = {
  scripted: packagesNamed([...SPLIT_SCRIPTED, ...OTHER_SCRIPTED]),
  tested: packagesNamed([...SPLIT_TESTED, ...OTHER_TESTED]),
  runs: 1000,
  seed: 7,
};

const testedNames = (plan: PropertySweepSlicePlan): ReadonlyArray<string> => A.map(plan.tested, (entry) => entry.name);
const sorted = A.sort(Order.String);

const plansOfKind = Effect.fnUntraced(function* (kind: string, sweep: typeof WHOLE_SWEEP) {
  return yield* Effect.forEach(
    A.filter(PropertySweepSlice.literals, Str.startsWith(kind)),
    (slice) => planPropertySweepSlice(PropertySweepSliceRequest.make({ ...sweep, slice })),
    { concurrency: 1 }
  );
});

describe("property sweep slices", () => {
  it.effect("put every package no other slice names in exactly one rest slice, at every run", () =>
    Effect.gen(function* () {
      const plans = yield* plansOfKind("rest-", WHOLE_SWEEP);
      const scripted = A.flatMap(plans, (plan) => plan.scripted);
      const tested = A.flatMap(plans, testedNames);
      strictEqual(A.length(plans), 12);
      deepStrictEqual(sorted(scripted), sorted(OTHER_SCRIPTED));
      deepStrictEqual(sorted(tested), sorted(OTHER_TESTED));
      assertTrue(A.every(plans, (plan) => plan.runs === 1000 && plan.seed === 7 && plan.shard === undefined));
    })
  );

  it.effect("run every Vitest shard of the CLI once, at every run", () =>
    Effect.gen(function* () {
      const plans = yield* plansOfKind("cli-", WHOLE_SWEEP);
      deepStrictEqual(
        A.map(plans, (plan) => `${A.join(plan.scripted, ",")} ${plan.shard?.index}/${plan.shard?.total}`),
        ["@beep/repo-cli 1/3", "@beep/repo-cli 2/3", "@beep/repo-cli 3/3"]
      );
      assertTrue(A.every(plans, (plan) => A.isReadonlyArrayEmpty(plan.tested) && plan.runs === 1000));
    })
  );

  it.effect("share the runs of the deep packages over four distinct seeds, rounding the runs up", () =>
    Effect.gen(function* () {
      const plans = yield* plansOfKind("deep-", { ...WHOLE_SWEEP, runs: 1001, seed: 2_147_483_646 });
      deepStrictEqual(
        A.map(plans, (plan) => `${plan.runs} runs from ${plan.seed}`),
        ["251 runs from 2147483646", "251 runs from -1073741826", "251 runs from -2", "251 runs from 1073741822"]
      );
      const packages = A.map(plans, (plan) => A.join([...plan.scripted, ...testedNames(plan)], " "));
      deepStrictEqual(packages, A.replicate("@beep/rdf @beep/annotation @beep/markdown", 4));
    })
  );

  it.effect("fail when a package they split by name has left the sweep", () =>
    Effect.gen(function* () {
      const request = PropertySweepSliceRequest.make({
        ...WHOLE_SWEEP,
        slice: "rest-1",
        scripted: packagesNamed(["@beep/rdf"]),
        tested: packagesNamed(["@beep/annotation"]),
      });
      const error = yield* Effect.flip(planPropertySweepSlice(request));
      strictEqual(
        error.message,
        "The property sweep splits @beep/repo-cli, @beep/markdown by name, but no sweep step runs it."
      );
    })
  );

  it.effect("fail when they would run no property file", () =>
    Effect.gen(function* () {
      const integrationOnly = PropertySweepPackage.make({
        name: "@t/i",
        dir: "packages/i",
        files: [],
        integration: ["test/integration/i.test.ts"],
      });
      const sweep = {
        ...WHOLE_SWEEP,
        scripted: packagesNamed(SPLIT_SCRIPTED),
        tested: [...packagesNamed(SPLIT_TESTED), integrationOnly],
      };
      const holdsIntegrationOnly = yield* Effect.flip(
        planPropertySweepSlice(PropertySweepSliceRequest.make({ ...sweep, slice: "rest-1" }))
      );
      const holdsNothing = yield* Effect.flip(
        planPropertySweepSlice(PropertySweepSliceRequest.make({ ...sweep, slice: "rest-2" }))
      );
      strictEqual(holdsIntegrationOnly.message, "Property sweep slice rest-1 has no package to run.");
      strictEqual(holdsNothing.message, "Property sweep slice rest-2 has no package to run.");
    })
  );
});

describe("property sweep", () => {
  it("names the replay command, uncached, with the run's seed and floor", () => {
    strictEqual(
      propertySweepReplay("@t/a", replay),
      `BEEP_FC_SEED=7 BEEP_FC_NUM_RUNS=1000 bunx turbo run test --filter=@t/a ${PROPERTY_SWEEP_NO_CACHE}`
    );
  });

  it.layer(Layer.merge(NodeFileSystem.layer, NodePath.layer), { timeout: "120 seconds" })("over a workspace", (it) => {
    it.effect("takes property files of packages with a test script and no test:property script", () =>
      Effect.gen(function* () {
        const root = yield* fixture({
          "packages/a/package.json": manifest("@t/a", { test: "bun run beep:test", "beep:test": UNIT }),
          "packages/a/test/a.test.ts": PROPERTY,
          "packages/a/test/nested/b.test.tsx": PROPERTY,
          "packages/a/test/plain.test.ts": PLAIN,
          "packages/a/test/names.test.ts": NAMES_A_PROPERTY,
          "packages/a/test/through.test.ts": REGISTERS_THROUGH_SUPPORT,
          "packages/a/test/nested/law.ts": SUPPORT,
          "packages/a/test/support.ts": PROPERTY,
          "packages/a/test/__screenshots__/a.test.ts/image.txt": PROPERTY,
          "packages/a/test/fixtures/f.test.ts": PROPERTY,
          "packages/a/test/integration/c.test.ts": PROPERTY,
          "packages/b/package.json": manifest("@t/b", { test: "bun run beep:test", "beep:test": "bunx vitest run" }),
          "packages/b/test/integration/d.test.ts": PROPERTY,
          "packages/c/package.json": manifest("@t/c", { test: "x", "test:property": "x" }),
          "packages/c/test/a.test.ts": PROPERTY,
          "packages/d/package.json": manifest("@t/d", { build: "x" }),
          "packages/d/test/a.test.ts": PROPERTY,
          "packages/e/package.json": manifest("@t/e", { test: "x" }),
          "packages/e/test/plain.test.ts": PLAIN,
          "packages/f/package.json": manifest("@t/f", { test: "x" }),
        });
        const packages = yield* propertySweepPackages(root);
        deepStrictEqual(packages, [
          PropertySweepPackage.make({
            name: "@t/a",
            dir: "packages/a",
            files: ["test/a.test.ts", "test/nested/b.test.tsx", "test/through.test.ts"],
            integration: ["test/integration/c.test.ts"],
          }),
          PropertySweepPackage.make({
            name: "@t/b",
            dir: "packages/b",
            files: ["test/integration/d.test.ts"],
            integration: [],
          }),
        ]);
      })
    );

    it.effect("lists every package with a test:property script, even one that holds no property file", () =>
      Effect.gen(function* () {
        const root = yield* fixture({
          "packages/a/package.json": manifest("@t/a", { test: "x", "test:property": "x" }),
          "packages/a/test/a.test.ts": PROPERTY,
          "packages/a/test/plain.test.ts": PLAIN,
          "packages/b/package.json": manifest("@t/b", { "test:property": "x" }),
          "packages/c/package.json": manifest("@t/c", { test: "x" }),
          "packages/c/test/a.test.ts": PROPERTY,
        });
        const packages = yield* propertyScriptPackages(root);
        deepStrictEqual(packages, [
          PropertySweepPackage.make({ name: "@t/a", dir: "packages/a", files: ["test/a.test.ts"], integration: [] }),
          PropertySweepPackage.make({ name: "@t/b", dir: "packages/b", files: [], integration: [] }),
        ]);
        const error = yield* Effect.flip(propertyScriptPackages("/home/alice/missing"));
        strictEqual(error.message, "Failed to read the packages with a property script.");
      })
    );

    it.effect("names the same directories for a checkout reached through a link", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fixture({
          "packages/a/package.json": manifest("@t/a", { test: "x" }),
          "packages/a/test/a.test.ts": PROPERTY,
        });
        const links = yield* fs.makeTempDirectoryScoped({ prefix: "property-sweep-link-" });
        const link = path.join(links, "checkout");
        yield* fs.symlink(root, link);
        const direct = yield* propertySweepPackages(root);
        const linked = yield* propertySweepPackages(link);
        deepStrictEqual(linked, direct);
        strictEqual(linked[0]?.dir, "packages/a");
      })
    );

    it.effect("fails, not narrows, when a package's test directory cannot be read", () =>
      Effect.gen(function* () {
        const root = yield* fixture({
          "packages/a/package.json": manifest("@t/a", { test: "x" }),
          "packages/a/test": "a file where the test directory should be",
        });
        const error = yield* Effect.flip(propertySweepPackages(root));
        strictEqual(error.message, "Failed to read the property sweep's packages.");
      })
    );

    it.effect("fails on a workspace it cannot read", () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(propertySweepPackages("/home/alice/missing"));
        strictEqual(error.message, "Failed to read the property sweep's packages.");
      })
    );

    it.effect("is complete only when every expected file executed a test, over all of a package's receipts", () =>
      Effect.gen(function* () {
        const root = yield* fixture({
          [`packages/a/${PROPERTY_SWEEP_RECEIPTS}/1.json`]: receipt([["test/a.test.ts", 3]]),
          [`packages/a/${PROPERTY_SWEEP_RECEIPTS}/2.json`]: receipt([
            ["test/b.test.ts", 1],
            ["test/more.test.ts", 5],
          ]),
        });
        const verdicts = yield* judgePropertySweep(root, [swept]);
        assertTrue(propertySweepIsComplete(verdicts));
        deepStrictEqual(propertySweepLines(verdicts, replay), [
          "[property-sweep] 1 package(s): 2 of 2 expected file(s) executed, 1 left to the integration lane",
          "[property-sweep] @t/a: 2 expected, 3 executed",
          "[property-sweep] left to the integration lane: packages/a/test/integration/c.test.ts",
        ]);
      })
    );

    it.effect("is red, with a replay command, when a file ran no test or a package left no receipt", () =>
      Effect.gen(function* () {
        const root = yield* fixture({
          [`packages/a/${PROPERTY_SWEEP_RECEIPTS}/1.json`]: receipt([
            ["test/a.test.ts", 3],
            ["test/b.test.ts", 0],
          ]),
        });
        const silent = PropertySweepPackage.make({
          name: "@t/s",
          dir: "packages/s",
          files: ["test/s.test.ts"],
          integration: [],
        });
        const verdicts = yield* judgePropertySweep(root, [swept, silent]);
        assertFalse(propertySweepIsComplete(verdicts));
        deepStrictEqual(A.drop(propertySweepLines(verdicts, replay), 4), [
          "[property-sweep] expected and not executed: packages/a/test/b.test.ts",
          "[property-sweep] expected and not executed: packages/s/test/s.test.ts",
          `[property-sweep] replay: ${propertySweepReplay("@t/a", replay)}`,
          `[property-sweep] replay: ${propertySweepReplay("@t/s", replay)}`,
        ]);
        strictEqual(
          propertySweepLines(verdicts, replay)[0],
          "[property-sweep] 2 package(s): 1 of 3 expected file(s) executed, 1 left to the integration lane"
        );
      })
    );

    it.effect("reads no receipt of an earlier run, and refuses one it cannot decode", () =>
      Effect.gen(function* () {
        const root = yield* fixture({
          [`packages/a/${PROPERTY_SWEEP_RECEIPTS}/1.json`]: receipt([["test/a.test.ts", 3]]),
          [`packages/b/${PROPERTY_SWEEP_RECEIPTS}/1.json`]: "{}",
        });
        yield* clearPropertySweepReceipts(root, [swept]);
        const cleared = yield* judgePropertySweep(root, [swept]);
        deepStrictEqual(cleared[0]?.missing, swept.files);
        const other = PropertySweepPackage.make({ name: "@t/b", dir: "packages/b", files: [], integration: [] });
        const error = yield* Effect.flip(judgePropertySweep(root, [other]));
        strictEqual(error.message, "Failed to read the property sweep's receipts.");
      })
    );
  });
});
