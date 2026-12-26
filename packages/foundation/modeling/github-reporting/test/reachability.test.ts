import * as ImportGraph from "@beep/test-utils/ImportGraph";
import { assert, describe, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Str from "effect/String";

interface RawGlobOptions {
  readonly eager: true;
  readonly import: "default";
  readonly query: "?raw";
}

declare global {
  interface ImportMeta {
    glob<T>(pattern: string, options: RawGlobOptions): Record<string, T>;
  }
}

const SOURCES = ImportGraph.fromGlob(
  import.meta.glob<string>("../src/**/*.ts", { query: "?raw", import: "default", eager: true }),
  { prefix: "../src/" }
);

const sourceModules: ReadonlyArray<string> = SOURCES.pipe(HashMap.keys, A.fromIterable, A.sort(Str.Order));

const reachablePackages = (entry: string) =>
  Effect.map(ImportGraph.closure({ sources: SOURCES, entry }), (closure) => closure.packages);

const ALLOWED_WORKSPACE_ROOTS = ["@beep/identity", "@beep/markdown", "@beep/schema", "@beep/utils"];

const workspaceRoot = (specifier: string): string => A.join(A.take(Str.split(specifier, "/"), 2), "/");

describe("bundle reachability", () => {
  it.effect("no src module reaches a driver or any workspace package outside its dependencies", () =>
    Effect.gen(function* () {
      for (const module of sourceModules) {
        const reachable = yield* reachablePackages(module);
        for (const specifier of A.filter(reachable, Str.startsWith("@beep/"))) {
          assert.include(ALLOWED_WORKSPACE_ROOTS, workspaceRoot(specifier), `${module} reaches ${specifier}`);
        }
      }
    })
  );

  it.effect("the writer reaches exactly its pinned edge set", () =>
    Effect.gen(function* () {
      const reachable = yield* reachablePackages("GitHubMarkdown.ts");
      assert.deepStrictEqual(reachable, [
        "@beep/identity/packages",
        "@beep/markdown/Markdown",
        "@beep/markdown/MarkdownNode",
        "@beep/schema/LiteralKit",
        "@beep/utils/thunk",
        "effect/Array",
        "effect/Function",
        "effect/Option",
        "effect/Predicate",
        "effect/Record",
        "effect/Result",
        "effect/Schema",
        "effect/SchemaAST",
        "effect/String",
      ]);
    })
  );

  it("the comment stripper removes prose imports and keeps code", () => {
    const source = A.join(
      [
        '// import { Markdown } from "@beep/markdown";',
        "/**",
        " * Prose naming @beep/* and an example:",
        ' * import { Markdown } from "@beep/markdown/Markdown";',
        " */",
        'import * as Str from "effect/String";',
        'import type { Root } from "@beep/markdown/MarkdownNode";',
        'export { x } from "./x.ts";',
        'import "./side-effect.ts";',
        'const lazy = () => import("./lazy.ts");',
      ],
      "\n"
    );
    assert.notInclude(
      ImportGraph.stripComments(source),
      '@beep/markdown"',
      "a blinded scan is a silent false green, so the stripper gets its own discriminating test"
    );
    assert.deepStrictEqual(ImportGraph.runtimeImportsOf(source), [
      "effect/String",
      "./x.ts",
      "./side-effect.ts",
      "./lazy.ts",
    ]);
  });
});
