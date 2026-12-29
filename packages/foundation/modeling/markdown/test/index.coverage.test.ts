import * as MarkdownExports from "@beep/markdown";
import * as FrontmatterExports from "@beep/markdown/Frontmatter";
import * as YamlExports from "@beep/markdown/YamlFrontmatter";
import * as ImportGraph from "@beep/test-runner/ImportGraph";
import { assert, describe, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as Str from "effect/String";

const VITE_INLINED_SOURCES = ImportGraph.fromGlob(
  import.meta.glob<string>("../src/**/*.ts", { query: "?raw", import: "default", eager: true }),
  { prefix: "../src/" }
);

const importClosure = (entry: string) => ImportGraph.closure({ sources: VITE_INLINED_SOURCES, entry });

const CODEC_PACKAGES = ["@beep/yaml"] as const;

const exportNames = (module: Readonly<Record<string, unknown>>): ReadonlyArray<string> => R.keys(module);

describe("root barrel", () => {
  it.effect("is core-only: the typed-frontmatter codec is a subpath import", () =>
    Effect.sync(() => {
      const names = exportNames(MarkdownExports);
      const subpathOnly = A.flatMap([FrontmatterExports, YamlExports], exportNames);
      assert.isAtLeast(
        subpathOnly.length,
        7,
        "read from the subpath-only modules themselves, so a newly added export cannot slip past the list"
      );
      for (const name of subpathOnly) {
        assert.notInclude(names, name);
      }
    })
  );

  it.effect("never reaches @beep/yaml through its runtime import closure", () =>
    Effect.gen(function* () {
      const closure = yield* importClosure("index.ts");
      assert.include(
        closure.modules,
        "internal/blockParser.ts",
        "the walk really ran: the barrel reaches the parser and the node schemas"
      );
      assert.include(closure.modules, "internal/nodes.ts");
      assert.notInclude(closure.modules, "YamlFrontmatter.ts");
      assert.notInclude(closure.modules, "Frontmatter.ts");
      const reached = A.filter(closure.packages, (specifier) =>
        A.some(CODEC_PACKAGES, (codec) => specifier === codec || Str.startsWith(`${codec}/`)(specifier))
      );
      assert.deepStrictEqual(reached, []);
    })
  );

  it.effect("keeps FrontmatterSource string-level: its runtime closure never reaches the parsers", () =>
    Effect.gen(function* () {
      const closure = yield* importClosure("FrontmatterSource.ts");
      assert.include(
        closure.modules,
        "internal/blocks/frontmatter.ts",
        "the walk really ran: the splitter reaches the raw offset-0 scanner"
      );
      assert.notInclude(closure.modules, "internal/blockParser.ts");
      assert.notInclude(closure.modules, "internal/inlineParser.ts");
      assert.notInclude(closure.modules, "index.ts");
    })
  );

  it.effect("keeps the yaml codec reachable from its own subpath", () =>
    Effect.gen(function* () {
      assert.include((yield* importClosure("YamlFrontmatter.ts")).packages, "@beep/yaml/Yaml");
    })
  );
});
