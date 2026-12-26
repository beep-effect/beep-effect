import * as MdRoot from "@beep/md";
import * as MdNamespace from "@beep/md/Md";
import * as MdBehavior from "@beep/md/Md.behavior";
import * as MdConformance from "@beep/md/Md.conformance";
import * as MdEscape from "@beep/md/Md.escape";
import * as MdHtml from "@beep/md/Md.html";
import * as MdModel from "@beep/md/Md.model";
import * as MdRender from "@beep/md/Md.render";
import * as MdSafe from "@beep/md/Md.safe";
import { it } from "@beep/test-runner";
import * as ImportGraph from "@beep/test-utils/ImportGraph";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as Str from "effect/String";
import manifest from "../package.json" with { type: "json" };

declare global {
  interface ImportMeta {
    glob<T>(
      pattern: string,
      options: { readonly query: "?raw"; readonly import: "default"; readonly eager: true }
    ): Readonly<Record<string, T>>;
  }
}

const SOURCES_INLINED_BY_VITE_RAW_GLOB_WITHOUT_FILESYSTEM = ImportGraph.fromGlob(
  import.meta.glob<string>("../src/**/*.ts", { query: "?raw", import: "default", eager: true }),
  { prefix: "../src/" }
);

const runtimeClosure = (entry: string) =>
  ImportGraph.closure({ sources: SOURCES_INLINED_BY_VITE_RAW_GLOB_WITHOUT_FILESYSTEM, entry });

const ROOT_MODULES = [
  "./Md.behavior.ts",
  "./Md.conformance.ts",
  "./Md.escape.ts",
  "./Md.html.ts",
  "./Md.model.ts",
  "./Md.render.ts",
  "./Md.safe.ts",
  "./Md.ts",
];

const PUBLIC_ENTRIES = [
  "index.ts",
  "Md.ts",
  "Md.behavior.ts",
  "Md.conformance.ts",
  "Md.escape.ts",
  "Md.html.ts",
  "Md.model.ts",
  "Md.render.ts",
  "Md.safe.ts",
];

const PARSER_PACKAGES = ["@beep/markdown", "@beep/yaml", "@beep/toml", "@beep/jsonc"];

const CANONICAL_JSON_FACADE_LOADING_NO_PARSER = "@beep/jsonc/JsoncFingerprint";

const isParserSpecifier = (specifier: string): boolean =>
  specifier !== CANONICAL_JSON_FACADE_LOADING_NO_PARSER &&
  A.some(PARSER_PACKAGES, (name) => specifier === name || Str.startsWith(`${name}/`)(specifier));

const sorted = (values: Iterable<string>): ReadonlyArray<string> => A.sort(A.fromIterable(values), Order.String);

describe("@beep/md import boundary: builders and renderers load no parser package, and no other gate checks barrel drift", () => {
  it.effect(
    "keeps every parser package out of the public entries' runtime closures, exempting only JsoncFingerprint, the RFC 8785 canonical-JSON facade JSON frontmatter renders through",
    () =>
      Effect.gen(function* () {
        for (const entry of PUBLIC_ENTRIES) {
          const closure = yield* runtimeClosure(entry);
          expect([entry, A.filter(closure.packages, isParserSpecifier)]).toStrictEqual([entry, []]);
        }
      })
  );

  it.effect("re-exports exactly the eight public modules from the package root", () =>
    Effect.gen(function* () {
      const moduleImportsOf1 = yield* ImportGraph.moduleImportsOf(
        SOURCES_INLINED_BY_VITE_RAW_GLOB_WITHOUT_FILESYSTEM,
        "index.ts"
      );
      expect(sorted(moduleImportsOf1)).toStrictEqual(ROOT_MODULES);
      const modules: ReadonlyArray<Readonly<Record<string, unknown>>> = [
        MdBehavior,
        MdConformance,
        MdEscape,
        MdHtml,
        MdModel,
        MdRender,
        MdSafe,
        MdNamespace,
      ];
      const moduleExports = HashSet.fromIterable(A.flatMap(modules, (module) => R.keys(module)));
      expect(sorted(R.keys(MdRoot))).toStrictEqual(sorted(moduleExports));
    })
  );

  it("publishes its internal modules as a subpath and declares no side effects", () => {
    expect(manifest.exports["./internal/*"]).toBe("./src/internal/*.ts");
    expect(manifest.publishConfig.exports["./internal/*"]).toBe("./dist/internal/*.js");
    expect(manifest.sideEffects).toStrictEqual([]);
  });
});
