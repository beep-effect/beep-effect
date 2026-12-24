import { ciBinaryClosureOf } from "@beep/repo-cli/commands/Ci/CiBinaryClosure";
import { livePolicySourceTree, readPolicyWorkspaces } from "@beep/repo-cli/commands/Lint";
import { moduleSyntax } from "@beep/repo-cli/test/Lint";
import { FsUtilsLive, findRepoRoot } from "@beep/repo-utils";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";
import type { CiBinaryClosure } from "@beep/repo-cli/commands/Ci/CiBinaryClosure";

// PERIH-11 slice 1 (goals/heavy-pool-diet): the CI binary release gate compares closure digests.
// These fixtures overlay single files on the live checkout and prove which edits move the digest.

type ClosureSource = Required<Parameters<typeof ciBinaryClosureOf>[0]>;
type SourceTree = ClosureSource["tree"];
type ParseModule = ClosureSource["parseModule"];

const platform = Layer.mergeAll(FsUtilsLive.pipe(Layer.provideMerge(NodeTestLayer)), Digest.layerWebCrypto);

const CI_BINARY = "packages/tooling/tool/cli/src/commands/Ci/CiBinary.ts";
// bun.lock names a patch by path only, so the patch content is a closure input of its own.
const PATCH_FILE = "patches/@alchemy.run%2Faws@2.0.0-beta.88.patch";
const PATTERNS_JSON = "packages/tooling/tool/cli/src/commands/Ci/CiOperational.patterns.json";

// The live tree with some files' content replaced (an edit) or created (a new file).
const overlay = (tree: SourceTree, edits: HashMap.HashMap<string, (text: O.Option<string>) => string>): SourceTree => ({
  files: tree.files,
  read: (file) =>
    O.match(HashMap.get(edits, file), {
      onNone: () => tree.read(file),
      onSome: (edit) => Effect.map(tree.read(file), (text) => O.some(edit(text))),
    }),
});

const append =
  (suffix: string) =>
  (text: O.Option<string>): string =>
    `${O.getOrElse(text, () => "")}${suffix}`;

const live = Effect.fnUntraced(function* (root: string) {
  const tree = yield* livePolicySourceTree(root);
  const workspaces = yield* readPolicyWorkspaces(root);
  return { tree, workspaces } as const;
});

const readEachFileOnce = (tree: SourceTree): SourceTree => {
  const texts = MutableHashMap.empty<string, O.Option<string>>();
  return {
    files: tree.files,
    read: (file) =>
      O.match(MutableHashMap.get(texts, file), {
        onSome: Effect.succeed,
        onNone: () => Effect.tap(tree.read(file), (text) => Effect.sync(() => MutableHashMap.set(texts, file, text))),
      }),
  };
};

const parseUnchangedModulesOnce = (): ParseModule => {
  const parsed = MutableHashMap.empty<string, { readonly text: string; readonly syntax: ReturnType<ParseModule> }>();
  return (file, text) => {
    const known = MutableHashMap.get(parsed, file);
    if (O.isSome(known) && known.value.text === text) return known.value.syntax;
    const syntax = moduleSyntax(file, text);
    if (O.isNone(known)) MutableHashMap.set(parsed, file, { text, syntax });
    return syntax;
  };
};

class LiveCheckout extends Context.Service<
  LiveCheckout,
  ClosureSource & { readonly base: CiBinaryClosure; readonly root: string }
>()("@beep/repo-cli/test/ci-binary-closure.test/LiveCheckout") {}

// decision: cli-tests-share-immutable-fixtures
const LiveCheckoutLive = Layer.effect(
  LiveCheckout,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const found = yield* findRepoRoot();
    const root = yield* fs.realPath(found);
    const checkout = yield* live(root);
    const source: ClosureSource = {
      parseModule: parseUnchangedModulesOnce(),
      tree: readEachFileOnce(checkout.tree),
      workspaces: checkout.workspaces,
    };
    const base = yield* ciBinaryClosureOf(source);
    return { ...source, base, root };
  })
);

const closureWith = Effect.fnUntraced(function* (edits: ReadonlyArray<readonly [string, string]>) {
  const { parseModule, tree, workspaces } = yield* LiveCheckout;
  return yield* ciBinaryClosureOf({
    parseModule,
    tree: overlay(tree, HashMap.fromIterable(A.map(edits, ([file, suffix]) => [file, append(suffix)] as const))),
    workspaces,
  });
});

describe("ci binary closure", () => {
  it.layer(Layer.provideMerge(LiveCheckoutLive, platform), { timeout: "60 seconds" })((it) => {
    it.effect(
      "is deterministic across runs and workspace order",
      Effect.fnUntraced(function* () {
        const { base: first, root } = yield* LiveCheckout;
        const { tree, workspaces } = yield* live(root);
        const second = yield* ciBinaryClosureOf({ tree, workspaces: A.reverse(workspaces) });
        expect(second.digest).toBe(first.digest);
        expect(A.map(second.files, (file) => file.path)).toStrictEqual(A.map(first.files, (file) => file.path));
        expect(first.digest).toMatch(/^[0-9a-f]{64}$/u);
      })
    );

    it.effect(
      "covers the entry, reached workspace modules and the build inputs, never the patterns projection",
      Effect.fnUntraced(function* () {
        const { base } = yield* LiveCheckout;
        const paths = A.map(base.files, (file) => file.path);
        expect(paths).toContain("packages/tooling/tool/cli/src/bin-ci.ts");
        expect(paths).toContain(CI_BINARY);
        expect(paths).toContain("packages/tooling/tool/cli/src/commands/Ci/CiOperational.schemas.ts");
        expect(paths).toContain("packages/foundation/modeling/utils/package.json");
        expect(paths).toContain("bun.lock");
        expect(paths).toContain(".bun-version");
        expect(paths).toContain(".github/workflows/beep-ci-binary.yml");
        expect(paths).toContain(PATCH_FILE);
        expect(paths).toContain("tsconfig.json");
        expect(paths).toContain("tsconfig.base.json");
        expect(paths).toContain("packages/tooling/tool/cli/tsconfig.json");
        expect(paths).not.toContain(PATTERNS_JSON);
        expect(A.some(paths, Str.startsWith("goals/"))).toBe(false);
      })
    );

    it.effect(
      "moves when a file inside the closure changes",
      Effect.fnUntraced(function* () {
        const { base } = yield* LiveCheckout;
        for (const file of [
          CI_BINARY,
          "packages/foundation/modeling/utils/src/Str.ts",
          "packages/drivers/git/src/Git.ts",
          "bun.lock",
          ".bun-version",
          ".github/workflows/beep-ci-binary.yml",
          PATCH_FILE,
          // Bun reads `compilerOptions.paths` and emit options when it bundles.
          "tsconfig.base.json",
          "tsconfig.json",
        ]) {
          const edited = yield* closureWith([[file, "\n// closure mutation fixture\n"]]);
          expect(edited.digest, file).not.toBe(base.digest);
        }
      })
    );

    it.effect(
      "moves when a new import edge pulls a module into the closure",
      Effect.fnUntraced(function* () {
        const { base } = yield* LiveCheckout;
        const edited = yield* closureWith([[CI_BINARY, '\nimport "./CiLane.ts";\n']]);
        const paths = A.map(edited.files, (file) => file.path);
        expect(A.map(base.files, (file) => file.path)).not.toContain(
          "packages/tooling/tool/cli/src/commands/Ci/CiLane.ts"
        );
        expect(paths).toContain("packages/tooling/tool/cli/src/commands/Ci/CiLane.ts");
        expect(edited.digest).not.toBe(base.digest);
      })
    );

    it.effect(
      "holds when a file outside the closure changes",
      Effect.fnUntraced(function* () {
        const { base } = yield* LiveCheckout;
        for (const file of [
          "goals/heavy-pool-diet/PLAN.md",
          "packages/drivers/github/src/CheckRun.ts",
          "packages/tooling/tool/cli/src/commands/Yeet/Yeet.command.ts",
          PATTERNS_JSON,
        ]) {
          const edited = yield* closureWith([[file, "\n// outside the closure\n"]]);
          expect(edited.digest, file).toBe(base.digest);
        }
      })
    );
  });
});
