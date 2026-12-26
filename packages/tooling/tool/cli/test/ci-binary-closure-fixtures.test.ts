import { ciBinaryClosureOf } from "@beep/repo-cli/commands/Ci/CiBinaryClosure";
import { PolicyFingerprintError, PolicyWorkspace } from "@beep/repo-cli/commands/Ci/PolicyFingerprintGraph.schemas";
import {
  decodeFailure,
  decodeManifest,
  livePolicySourceTree,
  parseJsonc,
  readPolicyWorkspaces,
  rootFileReader,
} from "@beep/repo-cli/commands/Ci/PolicySources";
import { moduleSyntax } from "@beep/repo-cli/test/Lint";
import { FsUtilsLive } from "@beep/repo-utils";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";

const writeFixtureFiles = Effect.fnUntraced(function* (root: string, files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const [file, content] of R.toEntries(files)) {
    const target = path.join(root, file);
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.writeFileString(target, content);
  }
});

type SourceTree = Parameters<typeof ciBinaryClosureOf>[0]["tree"];

const CLI = "packages/tooling/tool/cli";
const ENTRY = `${CLI}/src/bin-ci.ts`;
const BUILD_INPUTS = [
  ".bun-version",
  ".github/workflows/beep-ci-binary.yml",
  "bun.lock",
  "bunfig.toml",
  `${CLI}/src/commands/Ci/CiCompileBinary.ts`,
] as const;

const cliWorkspace = PolicyWorkspace.make({
  name: "@beep/repo-cli",
  directory: CLI,
  exports: { ".": "./src/index.ts" },
  imports: undefined,
});

const baseFiles: ReadonlyArray<readonly [string, string]> = [
  [`${CLI}/package.json`, '{ "name": "@beep/repo-cli" }'],
  [ENTRY, 'import { dep } from "./dep.ts";\nconsole.log(dep);\n'],
  [`${CLI}/src/dep.ts`, "export const dep = 1;\n"],
  [`${CLI}/src/unreached.ts`, "export const unreached = 2;\n"],
  ["patches/pkg@1.0.0.patch", "--- a\n+++ b\n"],
  // The root tsconfig extends the base by an extensionless path in an array; the base extends a
  // package (resolved in node_modules, pinned by bun.lock); the workspace extends the base again.
  ["tsconfig.json", '{\n  // aliases live here\n  "extends": ["./tsconfig.base"],\n  "compilerOptions": {}\n}\n'],
  [
    "tsconfig.base.json",
    '{ "extends": "@tsconfig/strictest/tsconfig.json", "compilerOptions": { "jsx": "react-jsx" } }',
  ],
  [`${CLI}/tsconfig.json`, '{ "extends": "../../../../tsconfig.base.json", "references": [] }'],
  ...A.map(BUILD_INPUTS, (file) => [file, `${file}\n`] as const),
];

const TSCONFIGS = ["tsconfig.base.json", "tsconfig.json", `${CLI}/tsconfig.json`] as const;

const memoryTree = (
  files: ReadonlyArray<readonly [string, string]>,
  failing: O.Option<string> = O.none()
): SourceTree => {
  const contents = HashMap.fromIterable(files);
  return {
    read: (file) =>
      O.contains(failing, file)
        ? Effect.fail(PolicyFingerprintError.make({ message: `synthetic read failure for ${file}`, cause: file }))
        : Effect.succeed(HashMap.get(contents, file)),
    files: (directory) =>
      O.contains(failing, directory)
        ? Effect.fail(
            PolicyFingerprintError.make({ message: `synthetic listing failure for ${directory}`, cause: directory })
          )
        : Effect.succeed(
            contents.pipe(HashMap.keys, A.fromIterable, A.filter(Str.startsWith(`${directory}/`)), A.sort(Order.String))
          ),
  };
};

const withFile = (path: string, text: string) =>
  A.append(
    A.filter(baseFiles, ([file]) => file !== path),
    [path, text] as const
  );

const closureOf = (tree: SourceTree) => ciBinaryClosureOf({ tree, workspaces: [cliWorkspace] });

describe("ci binary closure over a synthetic tree", () => {
  it.layer(Digest.layerWebCrypto)((it) => {
    it.effect(
      "lists reached modules, their manifest, patches and build inputs, never an unreached module",
      Effect.fnUntraced(function* () {
        const closure = yield* closureOf(memoryTree(baseFiles));
        expect(A.map(closure.files, (file) => file.path)).toStrictEqual(
          A.sort(
            [
              `${CLI}/package.json`,
              ENTRY,
              `${CLI}/src/dep.ts`,
              "patches/pkg@1.0.0.patch",
              ...TSCONFIGS,
              ...BUILD_INPUTS,
            ],
            Order.String
          )
        );
        expect(closure.entry).toBe(ENTRY);
        expect(closure.digest).toMatch(/^[0-9a-f]{64}$/u);
      })
    );

    it.effect(
      "takes every source file of a workspace whose reached module has a non-literal dynamic import",
      Effect.fnUntraced(function* () {
        const tree = memoryTree(
          withFile(`${CLI}/src/dep.ts`, 'const target = "./unreached.ts";\nexport const dep = await import(target);\n')
        );
        const closure = yield* closureOf(tree);
        expect(A.map(closure.files, (file) => file.path)).toContain(`${CLI}/src/unreached.ts`);
      })
    );

    it.effect(
      "walks the edges a supplied module parser returns, parsing each reached module once from the tree",
      Effect.fnUntraced(function* () {
        const parsed: Array<readonly [string, string]> = [];
        const closure = yield* ciBinaryClosureOf({
          parseModule: (file, text) => {
            parsed.push([file, text]);
            return moduleSyntax(file, file === ENTRY ? 'import "./unreached.ts";\n' : text);
          },
          tree: memoryTree(baseFiles),
          workspaces: [cliWorkspace],
        });
        const paths = A.map(closure.files, (file) => file.path);
        expect(paths).toContain(`${CLI}/src/unreached.ts`);
        expect(paths).not.toContain(`${CLI}/src/dep.ts`);
        expect(parsed).toEqual([
          [ENTRY, 'import { dep } from "./dep.ts";\nconsole.log(dep);\n'],
          [`${CLI}/src/unreached.ts`, "export const unreached = 2;\n"],
        ]);
      })
    );

    it.effect(
      "fails when a build input is missing",
      Effect.fnUntraced(function* () {
        const tree = memoryTree(A.filter(baseFiles, ([file]) => file !== "bun.lock"));
        const error = yield* Effect.flip(closureOf(tree));
        expect(error.message).toBe("CI binary closure file bun.lock does not exist.");
      })
    );

    it.effect(
      "fails when a closure file cannot be read",
      Effect.fnUntraced(function* () {
        const error = yield* Effect.flip(closureOf(memoryTree(baseFiles, O.some("bun.lock"))));
        expect(error.message).toBe("Cannot read bun.lock.");
      })
    );

    it.effect(
      "fails when the entry imports a module that does not exist",
      Effect.fnUntraced(function* () {
        const tree = memoryTree(withFile(ENTRY, 'import "./missing.ts";\n'));
        const error = yield* Effect.flip(closureOf(tree));
        expect(error.message).toBe("Failed to walk the CI binary import closure.");
      })
    );

    it.effect(
      "leaves out the tsconfig of a reached workspace that has none, keeping the root chain",
      Effect.fnUntraced(function* () {
        const tree = memoryTree(A.filter(baseFiles, ([file]) => file !== `${CLI}/tsconfig.json`));
        const closure = yield* closureOf(tree);
        const paths = A.map(closure.files, (file) => file.path);
        expect(paths).not.toContain(`${CLI}/tsconfig.json`);
        expect(paths).toContain("tsconfig.base.json");
      })
    );

    it.effect(
      "fails when a tsconfig on the chain is not valid configuration",
      Effect.fnUntraced(function* () {
        const tree = memoryTree(withFile("tsconfig.base.json", '{ "extends": 5 }'));
        const error = yield* Effect.flip(closureOf(tree));
        expect(error.message).toBe("Cannot read the TypeScript configurations of the CI binary closure.");
      })
    );

    it.effect(
      "fails when a closure directory cannot be listed",
      Effect.fnUntraced(function* () {
        const error = yield* Effect.flip(closureOf(memoryTree(baseFiles, O.some("patches"))));
        expect(error.message).toBe("Cannot list patches.");
      })
    );
  });
});

const temporaryCheckout = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "beep-policy-sources-" });
  const root = yield* fs.realPath(directory);
  yield* writeFixtureFiles(root, files);
  return root;
});

describe("policy sources over a checkout on disk", () => {
  it.layer(FsUtilsLive.pipe(Layer.provideMerge(NodeTestLayer)), { timeout: "30 seconds" })((it) => {
    it.effect(
      "reads a file as some and a missing file or a directory as none",
      Effect.fnUntraced(function* () {
        const root = yield* temporaryCheckout({ "package.json": "{}", "src/a.ts": "export {};\n" });
        const tree = yield* livePolicySourceTree(root);
        const file = yield* tree.read("src/a.ts");
        const missing = yield* tree.read("src/missing.ts");
        const directory = yield* tree.read("src");
        assertSome(file, "export {};\n");
        assertNone(missing);
        assertNone(directory);
        const error = yield* Effect.flip(tree.read("package.json/child"));
        expect(error.message).toBe("Cannot read package.json/child");
      })
    );

    it.effect(
      "lists a directory once and a missing directory as empty",
      Effect.fnUntraced(function* () {
        const root = yield* temporaryCheckout({
          "package.json": "{}",
          "src/b.ts": "",
          "src/a.ts": "",
          "src/node_modules/x/index.js": "",
        });
        const tree = yield* livePolicySourceTree(root);
        const missing = yield* tree.files("missing");
        const listed = yield* tree.files("src");
        yield* writeFixtureFiles(root, { "src/c.ts": "" });
        const listedAgain = yield* tree.files("src");
        expect(missing).toStrictEqual([]);
        expect(listed).toStrictEqual(["src/a.ts", "src/b.ts"]);
        expect(listedAgain).toStrictEqual(["src/a.ts", "src/b.ts"]);
        const error = yield* Effect.flip(tree.files("package.json/child"));
        expect(error.message).toBe("Cannot list package.json/child");
      })
    );

    it.effect(
      "reads every workspace sorted by package name, with or without scripts",
      Effect.fnUntraced(function* () {
        const root = yield* temporaryCheckout({
          "package.json": '{ "name": "root", "private": true, "workspaces": ["packages/*"] }',
          "packages/a/package.json": '{ "name": "@beep/z", "scripts": { "lint": "beep lint" } }',
          "packages/b/package.json": '{ "name": "@beep/y", "exports": { ".": "./src/index.ts" } }',
        });
        const workspaces = yield* readPolicyWorkspaces(root);
        expect(A.map(workspaces, ({ directory, exports, name }) => ({ directory, exports, name }))).toStrictEqual([
          { directory: "packages/b", exports: { ".": "./src/index.ts" }, name: "@beep/y" },
          { directory: "packages/a", exports: undefined, name: "@beep/z" },
        ]);
      })
    );

    it.effect(
      "names the file it could not read, parse or decode",
      Effect.fnUntraced(function* () {
        const root = yield* temporaryCheckout({});
        const read = yield* rootFileReader(root);
        const errors = yield* Effect.all(
          [
            Effect.flip(read("absent.json")),
            parseJsonc("package.json")("{").pipe(Effect.asVoid, Effect.flip),
            Effect.flip(decodeManifest({ name: 5 }).pipe(Effect.mapError(decodeFailure("package.json")))),
            Effect.flip(readPolicyWorkspaces(root)),
          ],
          { concurrency: 1 }
        );
        expect(A.map(errors, (error) => error.message)).toStrictEqual([
          "Cannot read absent.json",
          "Cannot parse package.json",
          "Cannot decode package.json",
          "Cannot resolve workspaces",
        ]);
      })
    );
  });
});
