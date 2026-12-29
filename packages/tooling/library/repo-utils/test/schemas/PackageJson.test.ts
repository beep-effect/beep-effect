import {
  decodePackageJsonEffect,
  encodePackageJsonCanonicalPrettyEffect,
  NoSuchFileError,
  readPackageJsonFile,
  toSortedRecord,
} from "@beep/repo-utils";
import { PackageJson } from "@beep/repo-utils/schemas/PackageJson";
import { it } from "@beep/test-runner";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertSome, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";

const encodeManifest = S.encodeEffect(PackageJson);
const isNoSuchFileError = S.is(NoSuchFileError);
const normalizePackageJsonEffect = flow(
  encodePackageJsonCanonicalPrettyEffect,
  Effect.flatMap(S.decodeEffect(S.fromJsonString(S.Record(S.String, S.Json))))
);

const objectKeys = (value: unknown): ReadonlyArray<string> => (P.isObject(value) ? Struct.keys(value) : A.empty());

const childAt = (value: unknown, ...path: ReadonlyArray<string | number>): unknown =>
  A.reduce(path, value, (current, step) => (P.hasProperty(current, step) ? current[step] : undefined));

describe("PackageJson schema", () => {
  it.effect("reads only names and scripts, defaulting scripts to an empty map", () =>
    Effect.gen(function* () {
      const manifest = yield* decodePackageJsonEffect({ name: "@mock/pkg-a", dependencies: 42, private: "yes" });
      expect(manifest.name).toBe("@mock/pkg-a");
      expect(HashMap.isEmpty(manifest.scripts)).toBe(true);
      const absent = yield* encodeManifest(manifest);
      expect(absent).toEqual({ name: "@mock/pkg-a" });
      const scripts = yield* decodePackageJsonEffect({ name: "pkg", scripts: { test: "vitest", build: "tsc" } });
      const encoded = yield* encodeManifest(scripts);
      expect(encoded.scripts).toEqual({ build: "tsc", test: "vitest" });
      expect(Struct.keys(toSortedRecord(scripts.scripts))).toEqual(["build", "test"]);
    })
  );
  it.effect("rejects malformed names and script maps", () =>
    Effect.gen(function* () {
      for (const input of [
        null,
        undefined,
        42,
        "not-an-object",
        [],
        {},
        { name: "" },
        { name: "Invalid Name" },
        { name: "@mock/Mixed" },
        { name: 42 },
        { name: "pkg", scripts: [] },
        { name: "pkg", scripts: { "": "test" } },
        { name: "pkg", scripts: { test: "" } },
      ]) {
        const result = yield* Effect.exit(decodePackageJsonEffect(input));
        assertTrue(Exit.isFailure(result));
      }
    })
  );
  describe("canonical helpers", () => {
    it.effect("orders publish binaries and preserves additional fields", () =>
      Effect.gen(function* () {
        const normalized = yield* normalizePackageJsonEffect({
          name: "pkg",
          custom: [{ b: 2, a: 1 }],
          publishConfig: { bin: { z: "z", a: "a" }, custom: { d: 1, c: 2 } },
        });
        expect(objectKeys(childAt(normalized.publishConfig, "bin"))).toEqual(["a", "z"]);
        expect(objectKeys(childAt(normalized.publishConfig, "custom"))).toEqual(["c", "d"]);
        expect(objectKeys(childAt(normalized.custom, 0))).toEqual(["a", "b"]);
      })
    );
    it.effect(
      "normalizes top-level ordering and nested map ordering",
      Effect.fn(function* () {
        const normalized = yield* normalizePackageJsonEffect({
          private: true,
          name: "pkg",
          scripts: {
            test: "vitest",
            build: "tsc -b",
          },
          exports: {
            "./z": "./z.js",
            ".": "./index.js",
            "./a": "./a.js",
          },
          dependencies: {
            zod: "catalog:",
            effect: "catalog:",
          },
          catalog: {
            zod: "^4.3.6",
            effect: "^4.0.0-beta.28",
          },
        });

        expect(Struct.keys(normalized)).toEqual(["name", "private", "scripts", "exports", "dependencies", "catalog"]);
        expect(objectKeys(normalized.scripts)).toEqual(["build", "test"]);
        expect(objectKeys(normalized.exports)).toEqual([".", "./a", "./z"]);
        expect(objectKeys(normalized.dependencies)).toEqual(["effect", "zod"]);
        expect(objectKeys(normalized.catalog)).toEqual(["effect", "zod"]);
      })
    );

    it.effect(
      "keeps export and import condition order while sorting only subpath and specifier keys",
      Effect.fn(function* () {
        const normalized = yield* normalizePackageJsonEffect({
          name: "pkg",
          exports: {
            "./z": { types: "./dist/z.d.ts", default: "./dist/z.js" },
            ".": {
              import: { types: "./dist/index.d.mts", default: "./dist/index.mjs" },
              require: ["./dist/index.cjs", { node: "./dist/node.cjs", default: "./dist/fallback.cjs" }],
              default: "./dist/index.js",
            },
            "./a": "./dist/a.js",
          },
          imports: {
            "#z": { node: "./src/z-node.ts", default: "./src/z.ts" },
            "#a": "./src/a.ts",
          },
        });

        expect(objectKeys(normalized.exports)).toEqual([".", "./a", "./z"]);
        expect(objectKeys(childAt(normalized.exports, "."))).toEqual(["import", "require", "default"]);
        expect(objectKeys(childAt(normalized.exports, ".", "import"))).toEqual(["types", "default"]);
        expect(childAt(normalized.exports, ".", "require", 0)).toBe("./dist/index.cjs");
        expect(objectKeys(childAt(normalized.exports, ".", "require", 1))).toEqual(["node", "default"]);
        expect(objectKeys(childAt(normalized.exports, "./z"))).toEqual(["types", "default"]);
        expect(objectKeys(normalized.imports)).toEqual(["#a", "#z"]);
        expect(objectKeys(childAt(normalized.imports, "#z"))).toEqual(["node", "default"]);
      })
    );

    it.effect(
      "keeps a top-level condition-map export (exports sugar) in condition order",
      Effect.fn(function* () {
        const normalized = yield* normalizePackageJsonEffect({
          name: "pkg",
          exports: { types: "./dist/index.d.ts", import: "./dist/index.mjs", default: "./dist/index.js" },
        });

        expect(objectKeys(normalized.exports)).toEqual(["types", "import", "default"]);
      })
    );

    it.effect(
      "keeps publishConfig.exports condition order (types before default)",
      Effect.fn(function* () {
        const normalized = yield* normalizePackageJsonEffect({
          name: "pkg",
          publishConfig: {
            access: "public",
            exports: {
              "./package.json": "./package.json",
              ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
              "./internal/*": null,
            },
          },
        });

        const publishExports = childAt(normalized.publishConfig, "exports");
        expect(objectKeys(publishExports)).toEqual([".", "./internal/*", "./package.json"]);
        expect(objectKeys(childAt(publishExports, "."))).toEqual(["types", "default"]);
      })
    );

    it.effect(
      "keeps publishConfig imports and typesVersions order while keeping the rest-key layout",
      Effect.fn(function* () {
        const normalized = yield* normalizePackageJsonEffect({
          name: "pkg",
          publishConfig: {
            typesVersions: {
              ">=4.2": { "z/*": ["ts4.2/z/*"], "*": ["ts4.2/*", "ts4.2-fallback/*"] },
              "*": { "*": ["ts-old/*"] },
            },
            imports: {
              "#z": { node: "./dist/z-node.js", default: "./dist/z.js" },
              "#a": "./dist/a.js",
            },
            access: "public",
          },
        });

        const publishConfig = normalized.publishConfig;
        expect(objectKeys(publishConfig)).toEqual(["access", "imports", "typesVersions"]);
        expect(objectKeys(childAt(publishConfig, "imports"))).toEqual(["#a", "#z"]);
        expect(objectKeys(childAt(publishConfig, "imports", "#z"))).toEqual(["node", "default"]);
        expect(objectKeys(childAt(publishConfig, "typesVersions"))).toEqual([">=4.2", "*"]);
        expect(objectKeys(childAt(publishConfig, "typesVersions", ">=4.2"))).toEqual(["z/*", "*"]);
        expect(childAt(publishConfig, "typesVersions", ">=4.2", "*")).toEqual(["ts4.2/*", "ts4.2-fallback/*"]);
      })
    );

    it.effect(
      "keeps typesVersions range priority, inner pattern order and fallback order",
      Effect.fn(function* () {
        const normalized = yield* normalizePackageJsonEffect({
          name: "pkg",
          typesVersions: {
            ">=4.2": { "z/*": ["ts4.2/z/*"], "*": ["ts4.2/*", "ts4.2-fallback/*"] },
            "*": { "*": ["ts-old/*"] },
          },
        });

        expect(objectKeys(normalized.typesVersions)).toEqual([">=4.2", "*"]);
        expect(objectKeys(childAt(normalized.typesVersions, ">=4.2"))).toEqual(["z/*", "*"]);
        expect(childAt(normalized.typesVersions, ">=4.2", "*")).toEqual(["ts4.2/*", "ts4.2-fallback/*"]);
      })
    );

    it.effect(
      "is idempotent for order-sensitive manifests",
      Effect.fn(function* () {
        const manifest = {
          name: "pkg",
          exports: {
            "./b": { types: "./dist/b.d.ts", default: "./dist/b.js" },
            ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
          },
          typesVersions: { ">=5.0": { "*": ["ts5/*"] }, "*": { "*": ["old/*"] } },
        };
        const normalized = yield* normalizePackageJsonEffect(manifest);
        const renormalized = yield* normalizePackageJsonEffect(normalized);
        const once = yield* encodePackageJsonCanonicalPrettyEffect(manifest);
        const twice = yield* encodePackageJsonCanonicalPrettyEffect(normalized);

        expect(twice).toBe(once);
        expect(objectKeys(renormalized.exports)).toEqual([".", "./b"]);
        expect(objectKeys(childAt(renormalized.exports, "./b"))).toEqual(["types", "default"]);
        expect(objectKeys(renormalized.typesVersions)).toEqual([">=5.0", "*"]);
      })
    );

    it.effect(
      "encodes canonical pretty JSON",
      Effect.fn(function* () {
        const json = yield* encodePackageJsonCanonicalPrettyEffect({
          private: true,
          name: "pkg",
          scripts: {
            test: "vitest",
            build: "tsc -b",
          },
          exports: {
            "./z": "./z.js",
            ".": "./index.js",
            "./a": "./a.js",
          },
          dependencies: {
            zod: "catalog:",
            effect: "catalog:",
          },
          catalog: {
            zod: "^4.3.6",
            effect: "^4.0.0-beta.28",
          },
        });

        expect(json).toBe(`{
  "name": "pkg",
  "private": true,
  "scripts": {
    "build": "tsc -b",
    "test": "vitest"
  },
  "exports": {
    ".": "./index.js",
    "./a": "./a.js",
    "./z": "./z.js"
  },
  "dependencies": {
    "effect": "catalog:",
    "zod": "catalog:"
  },
  "catalog": {
    "effect": "^4.0.0-beta.28",
    "zod": "^4.3.6"
  }
}`);
      })
    );

    it.effect(
      "preserves repo-local beep metadata in canonical output",
      Effect.fn(function* () {
        const json = yield* encodePackageJsonCanonicalPrettyEffect({
          name: "@beep/schema",
          repository: {
            type: "git",
            url: "git@github.com:beep-effect/beep-effect.git",
            directory: "packages/foundation/modeling/schema",
          },
          beep: {
            family: "foundation",
            kind: "modeling",
          },
        });

        expect(json).toBe(`{
  "name": "@beep/schema",
  "repository": {
    "type": "git",
    "url": "git@github.com:beep-effect/beep-effect.git",
    "directory": "packages/foundation/modeling/schema"
  },
  "beep": {
    "family": "foundation",
    "kind": "modeling"
  }
}`);
      })
    );

    it.effect(
      "sorts a bin map and orders repository keys in canonical output",
      Effect.fn(function* () {
        const json = yield* encodePackageJsonCanonicalPrettyEffect({
          name: "pkg",
          repository: {
            directory: ".",
            url: "git@github.com:beep-effect/beep-effect.git",
            type: "git",
          },
          bin: {
            "pkg-verify": "./src/verify.ts",
            "pkg-build": "./src/build.ts",
          },
        });

        expect(json).toBe(`{
  "name": "pkg",
  "repository": {
    "type": "git",
    "url": "git@github.com:beep-effect/beep-effect.git",
    "directory": "."
  },
  "bin": {
    "pkg-build": "./src/build.ts",
    "pkg-verify": "./src/verify.ts"
  }
}`);
      })
    );
  });

  it.layer(MemoryFileSystem.layer, { timeout: "10 seconds" })("readPackageJsonFile", (it) => {
    it.effect(
      "reads a manifest file and decodes it strictly",
      Effect.fn(function* () {
        const fs = yield* FileSystem.FileSystem;
        const dir = yield* fs.makeTempDirectoryScoped();
        yield* fs.writeFileString(
          `${dir}/package.json`,
          '{ "name": "@mock/pkg-a", "scripts": { "test": "vitest", "build": "tsc" } }'
        );
        const manifest = yield* readPackageJsonFile(`${dir}/package.json`);
        expect(manifest.name).toBe("@mock/pkg-a");
        const scripts = manifest.scripts;
        assertSome(HashMap.get(scripts, "test"), "vitest");
        assertSome(HashMap.get(scripts, "build"), "tsc");
        expect(HashMap.size(scripts)).toBe(2);
      })
    );

    it.effect(
      "reports a missing manifest as NoSuchFileError",
      Effect.fn(function* () {
        const fs = yield* FileSystem.FileSystem;
        const dir = yield* fs.makeTempDirectoryScoped();
        const error = yield* readPackageJsonFile(`${dir}/package.json`).pipe(Effect.flip);
        error.pipe(isNoSuchFileError, assertTrue);
      })
    );
  });
});
