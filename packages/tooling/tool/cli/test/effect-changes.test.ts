import {
  EFFECT_CHANGES_FILE,
  effectChangesProblems,
  recentChangesFor,
  renderEffectChanges,
} from "@beep/repo-cli/commands/EffectIdioms";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { writeFixtureFile } from "./support/EffectReviewFixture.ts";

const EARLIER = {
  "unstable/gadget/Flag": "export declare const same: (self: string) => string;\n",
  Queue: `export declare const take: { (n: number): string; (self: string, n: number): string };
export declare const Catch: (self: string) => string;
`,
};

const INSTALLED = {
  "gadget/Flag": "export declare const same: (self: string) => string;\n",
  Queue: `/** Takes items. More detail. */
export declare const take: { (n: number, options?: { readonly strict?: boolean }): string; (self: string, n: number): string };
/**
 * Offers one item.
 *
 * @since 4.1.0
 */
export declare function offer(self: string, item: string, ...rest: Array<string>): string;
/**
 * Old.
 *
 * @deprecated use offer
 */
export declare const put: (self: string) => string;
declare const _catch: (self: string) => string;
export { _catch as catch };
export interface Shape {}
`,
  Brand: "export declare const whole: (self: string) => string;\n",
};

const writePackage = Effect.fn(function* (root: string, version: string, modules: Readonly<Record<string, string>>) {
  yield* writeFixtureFile(
    root,
    "package.json",
    `{"name":"effect","version":"${version}","exports":{"./*":"./dist/*.js"}}`
  );
  yield* Effect.forEach(
    R.toEntries(modules),
    ([leaf, types]) =>
      Effect.andThen(writeFixtureFile(root, `dist/${leaf}.js`, ""), writeFixtureFile(root, `dist/${leaf}.d.ts`, types)),
    { concurrency: 1, discard: true }
  );
});

it.layer(NodeTestLayer, { timeout: "120 seconds" })((it) => {
  it.effect("lists new functions and new optional arguments, but no move, new letter case or deprecated name", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const earlier = path.join(root, "earlier");
      yield* writePackage(earlier, "4.0.0-beta.1", EARLIER);
      yield* writePackage(path.join(root, "node_modules", "effect"), "4.1.0", INSTALLED);
      const list = yield* renderEffectChanges(root, earlier);
      const [, changes] = Str.split(list, "Do not edit by hand.\n\n");
      expect(changes).toBe(
        "## effect/Queue\n\n- `offer(self, item, ...rest)`: Offers one item.\n- `take(n, options?)`: new optional `options.strict`: Takes items.\n"
      );
      const problems = yield* effectChangesProblems(root, list);
      expect(problems).toEqual([]);
    })
  );

  it.effect("names the module whose types are not shipped", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      yield* writePackage(path.join(root, "node_modules", "effect"), "4.1.0", INSTALLED);
      yield* writeFixtureFile(root, "node_modules/effect/dist/Untyped.js", "");
      const error = yield* Effect.flip(effectChangesProblems(root, "## effect/Untyped\n\n- `one(self)`\n"));
      expect(error.message).toContain("could not read the types of effect/Untyped");
    })
  );

  it.effect("agrees with the installed effect and fails on a planted name, module or release", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const list = yield* fs.readFileString(path.join(repoRoot, EFFECT_CHANGES_FILE));
      const current = yield* effectChangesProblems(repoRoot, list);
      expect(current).toEqual([]);
      expect(list).not.toContain("- `catch(");
      const planted = yield* effectChangesProblems(
        repoRoot,
        "Compares effect `4.0.0-beta.73` with the installed effect `4.0.1` by\n\n## effect/Array\n\n- `head(self)`: Real.\n- `lengthOf(self)`: Planted.\n\n## effect/Nowhere\n\n- `one(self)`\n"
      );
      expect(planted).toEqual([
        expect.stringMatching(/^the list names 4\.0\.1, but effect \S+ is installed$/),
        "effect/Array does not export lengthOf",
        "effect/Nowhere is not installed",
      ]);
    })
  );
});

it("selects modules by import and by the namespace an added line uses", () => {
  const list =
    "# Recent\n\n## effect/Array\n\n- `one(self)`\n\n## effect/Option\n\n- `two(self)`\n\n## effect/cli/Flag\n\n- `three(self)`\n";
  expect(recentChangesFor(list, 'import { x } from "effect/cli/Flag"\nO.map(y, z)')).toBe(
    "## effect/Option\n\n- `two(self)`\n\n## effect/cli/Flag\n\n- `three(self)`"
  );
  expect(recentChangesFor(list, "const x = 1")).toBe("");
});
