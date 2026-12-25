import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { PackageManifest } from "@beep/package-json/PackageManifest";
import {
  decodePackageJsonEffect,
  encodePackageJsonCanonicalPrettyEffect,
  encodePackageJsonEffect,
  NoSuchFileError,
  normalizePackageJsonEffect,
  PackageJson,
  readPackageJsonFile,
} from "@beep/repo-utils";
import { PublishConfig } from "@beep/repo-utils/schemas/PackageJson";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertSome, assertTrue, assertUndefined } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as Struct from "effect/Struct";

const UnknownJson = S.fromJsonString(S.Unknown);

const decodePackageJson2 = S.decodeEffect(PackageJson);
const DependenciesHolder = S.Struct({ dependencies: PackageJson.fields.dependencies });
const decodePackageJsonFieldsDependencies = S.decodeEffect(DependenciesHolder);
const decodePackageJsonFieldsPublishConfig = S.decodeEffect(PublishConfig);
const decodeUnknownPackageJson = S.decodeUnknownEffect(PackageJson);
const encodePackageJsonFieldsDependencies = S.encodeEffect(DependenciesHolder);
const encodePackageJsonFieldsPublishConfig = S.encodeEffect(PublishConfig);
const isPackageJson = S.is(PackageJson);
const isNoSuchFileError = S.is(NoSuchFileError);
const decodeUnknownJsonString = S.decodeUnknownEffect(UnknownJson);

const formatSchemaIssue = SchemaIssue.makeFormatterStandardSchemaV1();
const schemaIssuesOf = (error: S.SchemaError) => formatSchemaIssue(error.issue).issues;

const objectKeys = (value: unknown): ReadonlyArray<string> => (P.isObject(value) ? Struct.keys(value) : A.empty());

const childAt = (value: unknown, ...path: ReadonlyArray<string | number>): unknown =>
  A.reduce(path, value, (current, step) => (P.hasProperty(current, step) ? current[step] : undefined));
const PackageJsonNameArbitrary = Arbitrary.schema(PackageJson.fields.name);
const PackageJsonDependenciesArbitrary = Arbitrary.schema(PackageJson.fields.dependencies);
const entriesOf = (map: HashMap.HashMap<string, string>): ReadonlyArray<readonly [string, string]> =>
  A.sort(
    A.fromIterable(map),
    Order.mapInput(Order.String, ([key]: readonly [string, string]) => key)
  );
const PublishConfigCoreArbitrary = Arbitrary.schema(
  S.Struct({
    access: S.optionalKey(S.Literals(["public", "restricted"] as const)),
    tag: S.optionalKey(S.String),
    registry: S.optionalKey(S.String),
    provenance: S.optionalKey(S.Boolean),
  })
);

const PublishConfigArbitrary = Arbitrary.schema(PublishConfig);

describe("PackageJson schema", () => {
  describe("valid structures", () => {
    it.effect.prop(
      "derives repo package names from the production field schema arbitrary",
      [PackageJsonNameArbitrary],
      ([name]) =>
        Effect.gen(function* () {
          const decoded = yield* decodePackageJsonEffect({ name });

          expect(isPackageJson(decoded)).toBe(true);
          expect(decoded.name).toBe(name);

          return true;
        }),
      { arbitrary: fcRuns(20) }
    );

    it.effect.prop(
      "round-trips schema-derived package.json dependency maps through the encoded wire shape",
      [PackageJsonDependenciesArbitrary],
      ([value]) =>
        Effect.gen(function* () {
          const encoded = yield* encodePackageJsonFieldsDependencies({ dependencies: value });
          const decoded = yield* decodePackageJsonFieldsDependencies(encoded);

          expect(entriesOf(decoded.dependencies)).toEqual(entriesOf(value));

          return true;
        }),
      { arbitrary: fcRuns(20) }
    );

    it.effect.prop(
      "round-trips schema-derived package.json publishConfig through the encoded wire shape",
      [PublishConfigCoreArbitrary],
      ([core]) =>
        Effect.gen(function* () {
          const value = core;
          const encoded = yield* encodePackageJsonFieldsPublishConfig(value);
          const decoded = yield* decodePackageJsonFieldsPublishConfig(encoded);

          expect(decoded).toEqual(value);

          return true;
        }),
      { arbitrary: fcRuns(20) }
    );

    it.effect.prop(
      "round-trips the full production PublishConfig domain through the encoded wire shape",
      [PublishConfigArbitrary],
      ([config]) =>
        Effect.gen(function* () {
          const value = config;
          const encoded = yield* encodePackageJsonFieldsPublishConfig(value);
          const decoded = yield* decodePackageJsonFieldsPublishConfig(encoded);

          expect(decoded).toEqual(value);

          return true;
        }),
      { arbitrary: fcRuns(20) }
    );

    it.effect(
      "decodes minimal package.json (name only)",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({ name: "my-package" });
        expect(result.name).toBe("my-package");
      })
    );

    it.effect(
      "decodes a full npm-oriented package.json with typed fields",
      Effect.fn(function* () {
        const input = {
          name: "@beep/repo-utils",
          version: "1.0.0",
          description: "Monorepo utilities",
          keywords: ["monorepo", "effect"],
          license: "MIT",
          private: true,
          type: "module",
          main: "./dist/index.js",
          module: "./dist/index.mjs",
          types: "./dist/index.d.ts",
          browser: {
            "./src/server.ts": "./src/browser.ts",
            fs: false,
          },
          scripts: {
            build: "tsc -b",
            test: "vitest",
          },
          dependencies: {
            effect: "^4.0.0",
          },
          devDependencies: {
            "@types/node": "^20.0.0",
          },
          peerDependencies: {
            typescript: "^5.0.0",
          },
          peerDependenciesMeta: {
            typescript: {
              optional: true,
            },
          },
          optionalDependencies: {
            fsevents: "^2.3.0",
          },
          files: ["dist", "src"],
          engines: { node: ">=20" },
          os: ["darwin", "linux"],
          cpu: ["x64"],
          funding: [
            "https://github.com/sponsors/beep",
            { type: "github", url: "https://github.com/sponsors/beep-effect" },
          ],
          homepage: "https://github.com/example/repo",
          author: {
            name: "Beep Maintainer",
            email: "MAINTAINER@EXAMPLE.COM",
          },
          bugs: {
            email: "bugs@example.com",
          },
        };

        const result = yield* decodePackageJsonEffect(input);
        expect(result.name).toBe("@beep/repo-utils");
        expect(`${result.version}`).toBe("1.0.0");
        expect(result.license).toBe("MIT");
        expect(result.author?.name).toBe("Beep Maintainer");
        expect(result.author?.email, "the kit Person keeps the email as written, never lowercased").toBe(
          "MAINTAINER@EXAMPLE.COM"
        );
        expect(result.bugs?.email).toBe("bugs@example.com");
        expect(result.browser).toEqual({
          "./src/server.ts": "./src/browser.ts",
          fs: false,
        });
        expect(result.peerDependenciesMeta?.typescript?.optional).toBe(true);
        expect(entriesOf(result.scripts)).toEqual([
          ["build", "tsc -b"],
          ["test", "vitest"],
        ]);
        expect(entriesOf(result.dependencies)).toEqual([["effect", "^4.0.0"]]);
        expect(entriesOf(result.engines ?? HashMap.empty())).toEqual([["node", ">=20"]]);
        expect(A.map(result.funding ?? [], (entry) => entry.url)).toEqual([
          "https://github.com/sponsors/beep",
          "https://github.com/sponsors/beep-effect",
        ]);
      })
    );

    it.effect(
      "decodes package exports and publishConfig exports as structured data",
      Effect.fn(function* () {
        const input = {
          name: "pkg",
          exports: {
            "./package.json": "./package.json",
            ".": {
              types: "./dist/index.d.ts",
              import: "./dist/index.js",
              require: "./dist/index.cjs",
            },
            "./internal/*": null,
            "./*": ["./dist/*.js", "./dist/*.cjs"],
          },
          publishConfig: {
            access: "public",
            provenance: true,
            bin: {
              "pkg-cli": "./dist/bin.js",
            },
            exports: {
              "./package.json": "./package.json",
              ".": "./dist/index.js",
              "./internal/*": null,
            },
          },
        };

        const result = yield* decodePackageJsonEffect(input);
        expect(result.exports).toEqual({
          "./package.json": "./package.json",
          ".": {
            types: "./dist/index.d.ts",
            import: "./dist/index.js",
            require: "./dist/index.cjs",
          },
          "./internal/*": null,
          "./*": ["./dist/*.js", "./dist/*.cjs"],
        });
        expect(result.publishConfig).toEqual({
          access: "public",
          provenance: true,
          bin: {
            "pkg-cli": "./dist/bin.js",
          },
          exports: {
            "./package.json": "./package.json",
            ".": "./dist/index.js",
            "./internal/*": null,
          },
        });
      })
    );

    it.effect(
      "decodes imports mappings",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "pkg",
          imports: {
            "#internal": "./src/internal.ts",
            "#runtime/*": {
              types: "./src/runtime/*.d.ts",
              default: "./src/runtime/*.ts",
            },
          },
        });

        expect(result.imports).toEqual({
          "#internal": "./src/internal.ts",
          "#runtime/*": {
            types: "./src/runtime/*.d.ts",
            default: "./src/runtime/*.ts",
          },
        });
      })
    );

    it.effect(
      "decodes workspaces as an array",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "pkg",
          workspaces: ["packages/*", "packages/tooling/*/*"],
        });

        expect(result.workspaces).toEqual(["packages/*", "packages/tooling/*/*"]);
      })
    );

    it.effect(
      "decodes workspaces as an object",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "pkg",
          workspaces: {
            packages: ["packages/*"],
            nohoist: ["react"],
          },
        });

        expect(result.workspaces).toEqual({
          packages: ["packages/*"],
          nohoist: ["react"],
        });
      })
    );

    it.effect(
      "decodes sideEffects as a boolean or array",
      Effect.fn(function* () {
        const booleanResult = yield* decodePackageJsonEffect({
          name: "pkg",
          sideEffects: false,
        });
        const arrayResult = yield* decodePackageJsonEffect({
          name: "pkg",
          sideEffects: ["**/*.css"],
        });

        expect(booleanResult.sideEffects).toBe(false);
        expect(arrayResult.sideEffects).toEqual(["**/*.css"]);
      })
    );

    it.effect(
      "decodes repo-local top-level fields",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "@beep/root",
          private: true,
          packageManager: "bun@1.3.10",
          repository: {
            type: "git",
            url: "git@github.com:beep-effect/beep-effect.git",
            directory: ".",
          },
          workspaces: ["packages/foundation/*/*", "packages/tooling/library/repo-utils"],
          catalog: {
            effect: "^4.0.0-beta.27",
            typescript: "^5.9.3",
          },
          "resolutions#": {
            "@beep/*": "Needed to force PNPM to install local packages",
          },
        });

        expect(result.packageManager?.name).toBe("bun");
        expect(result.packageManager?.range).toBe("1.3.10");
        expect(result.catalog).toEqual({
          effect: "^4.0.0-beta.27",
          typescript: "^5.9.3",
        });
        expect(result["resolutions#"]).toEqual({
          "@beep/*": "Needed to force PNPM to install local packages",
        });
      })
    );

    it.effect(
      "keeps mixed-case dependency keys while the package name follows the kit's npm rules",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "@beep/mixed-case",
          dependencies: {
            "@beep/MixedCaseHelper": "workspace:^",
          },
        });

        expect(result.name).toBe("@beep/mixed-case");
        assertSome(HashMap.get(result.dependencies, "@beep/MixedCaseHelper"), "workspace:^");
        const newMixedCaseNameExit = yield* Effect.exit(decodePackageJsonEffect({ name: "@beep/MixedCase" }));
        newMixedCaseNameExit.pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "decodes Bun trusted dependencies",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "@beep/example",
          trustedDependencies: ["@biomejs/biome"],
        });

        expect(result.trustedDependencies).toEqual(["@biomejs/biome"]);
      })
    );

    it.effect(
      "decodes repo-local beep package metadata",
      Effect.fn(function* () {
        const driverResult = yield* decodePackageJsonEffect({
          name: "@beep/drizzle",
          beep: {
            family: "drivers",
          },
        });

        const foundationResult = yield* decodePackageJsonEffect({
          name: "@beep/schema",
          beep: {
            family: "foundation",
            kind: "modeling",
          },
        });

        const toolingResult = yield* decodePackageJsonEffect({
          name: "@beep/repo-utils",
          beep: {
            family: "tooling",
            kind: "library",
          },
        });

        const ecosystemResult = yield* decodePackageJsonEffect({
          name: "@beep/effect-drizzle",
          beep: {
            family: "ecosystem",
          },
        });

        expect(driverResult.beep).toEqual({ family: "drivers" });
        expect(foundationResult.beep).toEqual({ family: "foundation", kind: "modeling" });
        expect(toolingResult.beep).toEqual({ family: "tooling", kind: "library" });
        expect(ecosystemResult.beep).toEqual({ family: "ecosystem" });
      })
    );

    it.effect(
      "defaults absent dependency maps and scripts to empty HashMaps and leaves other fields absent",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({ name: "pkg" });

        result.dependencies.pipe(HashMap.isEmpty, assertTrue);
        result.devDependencies.pipe(HashMap.isEmpty, assertTrue);
        result.peerDependencies.pipe(HashMap.isEmpty, assertTrue);
        result.optionalDependencies.pipe(HashMap.isEmpty, assertTrue);
        result.scripts.pipe(HashMap.isEmpty, assertTrue);
        assertUndefined(result.engines);
        assertUndefined(result.beep);
        assertUndefined(result.version);
        assertUndefined(result.workspaces);
      })
    );

    it.effect(
      "encodes an empty dependency map back to an absent key",
      Effect.fn(function* () {
        const encoded = yield* encodePackageJsonEffect({ name: "pkg", dependencies: {}, scripts: {} });

        expect(encoded).toEqual({ name: "pkg" });
      })
    );

    it.effect(
      "rejects an explicit undefined for the repo-only optional keys (EF-40)",
      Effect.fn(function* () {
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", beep: undefined }))).pipe(
          Exit.isFailure,
          assertTrue
        );
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", "resolutions#": undefined }))).pipe(
          Exit.isFailure,
          assertTrue
        );
      })
    );

    it.effect(
      "rejects a literal rest key, because the repo model has a closed rest",
      Effect.fn(function* () {
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", rest: { smuggled: true } }))).pipe(
          Exit.isFailure,
          assertTrue
        );
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", rest: {} }))).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "accepts a repository object without a type (kit Repository)",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "pkg",
          repository: { url: "git@github.com:user/repo.git" },
        });

        expect(result.repository?.url).toBe("git@github.com:user/repo.git");
        assertUndefined(result.repository?.type);
      })
    );

    it.effect(
      "applies the kit's strict generic fields",
      Effect.fn(function* () {
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", version: "1.0" }))).pipe(Exit.isFailure, assertTrue);
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", license: "Not A License" }))).pipe(
          Exit.isFailure,
          assertTrue
        );
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", packageManager: "bun" }))).pipe(
          Exit.isFailure,
          assertTrue
        );
        (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", packageManager: "bun@^1.3.0" }))).pipe(
          Exit.isSuccess,
          assertTrue
        );
      })
    );

    it.effect(
      "accepts unknown keys inside the object form of workspaces (kit WorkspacesField)",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "pkg",
          workspaces: { packages: ["packages/*"], catalog: {} },
        });

        expect(result.workspaces).toEqual({ packages: ["packages/*"], catalog: {} });
      })
    );

    it.effect(
      "accepts unknown keys nested in the kit's person, bugs, funding, repository and directories objects",
      Effect.fn(function* () {
        const nested = [
          { author: { name: "a", twitter: "@a" } },
          { bugs: { url: "https://bugs.example.test", extra: 1 } },
          { funding: { url: "https://fund.example.test", extra: 1 } },
          { repository: { type: "git", url: "https://git.example.test", extra: 1 } },
          { directories: { assets: "./assets" } },
        ];
        for (const fields of nested) {
          (yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", ...fields }))).pipe(Exit.isSuccess, assertTrue);
        }
        const unknownTopLevelKeyExit = yield* Effect.exit(decodePackageJsonEffect({ name: "pkg", twitter: "@a" }));
        unknownTopLevelKeyExit.pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects an unknown key in a peerDependenciesMeta entry (kit closed entry)",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({ name: "pkg", peerDependenciesMeta: { effect: { optional: true } } })
        )).pipe(Exit.isSuccess, assertTrue);
        (yield* Effect.exit(
          decodePackageJsonEffect({ name: "pkg", peerDependenciesMeta: { effect: { optional: true, extra: 1 } } })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );
  });

  describe("inherited PackageManifest members", () => {
    it.effect(
      "PackageJson.decode runs the strict repo model, not the inherited open wire",
      Effect.fn(function* () {
        const manifest = yield* PackageJson.decode({ name: "pkg", beep: { family: "ecosystem" } });

        assertTrue(S.is(PackageJson)(manifest));
        expect(manifest.beep).toEqual({ family: "ecosystem" });

        const failure = yield* PackageJson.decode({ name: "pkg", unexpected: true }).pipe(Effect.flip);
        expect(failure._tag).toBe("PackageDecodeError");
      })
    );

    it.effect(
      "toJsonString keeps beep and resolutions#",
      Effect.fn(function* () {
        const manifest = yield* decodePackageJsonEffect({
          name: "pkg",
          beep: { family: "ecosystem" },
          "resolutions#": { effect: "pinned for the kit" },
        });
        const text = manifest.toJsonString();

        expect(text).toContain('"beep"');
        expect(text).toContain('"resolutions#"');
        const reparsed = yield* decodeUnknownJsonString(text);
        const redecoded = yield* decodePackageJsonEffect(reparsed);
        expect(redecoded.beep).toEqual({ family: "ecosystem" });
      })
    );

    it.effect(
      "the schema static is the strict repo wire and decodes to a PackageJson instance",
      Effect.fn(function* () {
        expect(PackageJson.schema).not.toBe(PackageManifest.schema);
        const decoded = yield* S.decodeEffect(PackageJson.schema)({
          name: "pkg",
          beep: { family: "ecosystem" },
          dependencies: { effect: "catalog:" },
        });

        assertTrue(S.is(PackageJson)(decoded));
        expect(decoded.beep).toEqual({ family: "ecosystem" });
        assertSome(HashMap.get(decoded.dependencies, "effect"), "catalog:");
        const value1 = yield* S.encodeEffect(PackageJson.schema)(decoded);
        expect(value1).toEqual({
          name: "pkg",
          beep: { family: "ecosystem" },
          dependencies: { effect: "catalog:" },
        });
      })
    );

    it.effect(
      "the schema static rejects an unknown top-level key without parse options",
      Effect.fn(function* () {
        const issues = yield* S.decodeEffect(PackageJson.schema)({ name: "pkg", unexpected: true }).pipe(
          Effect.flip,
          Effect.map(schemaIssuesOf)
        );

        expect(A.map(issues, (issue) => issue.path)).toEqual([["rest"]]);
        expect(A.map(issues, (issue) => issue.message)).toEqual(["Unexpected package.json key"]);
      })
    );
  });

  describe("malformed structures", () => {
    it.effect(
      "rejects missing name field",
      Effect.fn(function* () {
        (yield* Effect.exit(decodePackageJsonEffect({ version: "1.0.0" }))).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects empty string names",
      Effect.fn(function* () {
        (yield* Effect.exit(decodePackageJsonEffect({ name: "" }))).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects invalid package names",
      Effect.fn(function* () {
        (yield* Effect.exit(decodePackageJsonEffect({ name: "Invalid Name" }))).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects invalid package type values",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            type: "esm",
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects repository objects without a url",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            repository: {
              type: "git",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects funding objects without a url",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            funding: {
              type: "github",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects exports objects with invalid keys",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            exports: {
              "1invalid": "./dist/index.js",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects imports objects with invalid keys",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            imports: {
              internal: "./src/internal.ts",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects workspaces as a string",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            workspaces: "packages/*",
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects unexpected top-level keys",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            unexpected: true,
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects private as a string",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            private: "true",
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects dependency records with invalid keys or empty values",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            dependencies: {
              "Invalid Name": "catalog:",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);

        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            beep: {
              family: "ecosystem",
              kind: "modeling",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);

        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            dependencies: {
              effect: "",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects invalid repo-local beep package metadata",
      Effect.fn(function* () {
        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            beep: {
              family: "shared",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);

        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            beep: {
              family: "drivers",
              kind: "modeling",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);

        (yield* Effect.exit(
          decodePackageJsonEffect({
            name: "pkg",
            beep: {
              family: "foundation",
            },
          })
        )).pipe(Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects non-object input",
      Effect.fn(function* () {
        (yield* Effect.exit(decodePackageJsonEffect("not-an-object"))).pipe(Exit.isFailure, assertTrue);
        (yield* Effect.exit(decodePackageJsonEffect(42))).pipe(Exit.isFailure, assertTrue);
        (yield* Effect.exit(decodePackageJsonEffect(null))).pipe(Exit.isFailure, assertTrue);
        (yield* Effect.exit(decodePackageJsonEffect(undefined))).pipe(Exit.isFailure, assertTrue);
        (yield* Effect.exit(decodePackageJsonEffect([]))).pipe(Exit.isFailure, assertTrue);
      })
    );
  });

  describe("edge cases", () => {
    it.effect(
      "handles empty arrays for list fields",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "pkg",
          keywords: [],
          files: [],
          workspaces: [],
        });

        expect(result.keywords).toEqual([]);
        expect(result.files).toEqual([]);
        expect(result.workspaces).toEqual([]);
      })
    );

    it.effect(
      "handles scoped package names",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({ name: "@scope/package-name" });
        expect(result.name).toBe("@scope/package-name");
      })
    );

    it.effect(
      "decodes a real-world workspace package shape from this repo",
      Effect.fn(function* () {
        const result = yield* decodePackageJsonEffect({
          name: "@beep/repo-utils",
          version: "0.0.0",
          type: "module",
          private: true,
          license: "MIT",
          description: "Effect-based monorepo utilities",
          homepage: "https://github.com/beep-effect/beep-effect/tree/main/packages/tooling/library/repo-utils",
          repository: {
            type: "git",
            url: "git@github.com:beep-effect/beep-effect.git",
            directory: "packages/tooling/library/repo-utils",
          },
          sideEffects: [],
          exports: {
            "./package.json": "./package.json",
            ".": "./src/index.ts",
            "./*": "./src/*.ts",
            "./internal/*": null,
          },
          publishConfig: {
            access: "public",
            provenance: true,
            exports: {
              "./package.json": "./package.json",
              ".": "./dist/index.js",
              "./*": "./dist/*.js",
              "./internal/*": null,
            },
          },
          files: ["src/**/*.ts", "dist/**/*.js"],
          scripts: {
            build: "tsc -b tsconfig.json",
            test: "vitest",
          },
          dependencies: {
            effect: "catalog:",
            "@effect/platform-node": "catalog:",
            glob: "catalog:",
          },
          devDependencies: {
            "@types/node": "catalog:",
            "@effect/vitest": "catalog:",
          },
        });

        expect(result.repository?.type).toBe("git");
        expect(result.repository?.url).toBe("git@github.com:beep-effect/beep-effect.git");
        expect(result.repository?.directory).toBe("packages/tooling/library/repo-utils");
      })
    );
  });

  describe("type inference", () => {
    it.effect(
      "schema Type is correctly shaped",
      Effect.fn(function* () {
        const encoded: PackageJson.Encoded = {
          name: "test",
          version: "1.0.0",
          dependencies: { effect: "^4.0.0" },
        };
        const check: PackageJson.Type = yield* decodePackageJsonEffect(encoded);

        expect(check.name).toBe("test");
      })
    );
  });

  describe("canonical helpers", () => {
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
        expect(Struct.keys(normalized.scripts ?? {})).toEqual(["build", "test"]);
        expect(objectKeys(normalized.exports)).toEqual([".", "./a", "./z"]);
        expect(Struct.keys(normalized.dependencies ?? {})).toEqual(["effect", "zod"]);
        expect(Struct.keys(normalized.catalog ?? {})).toEqual(["effect", "zod"]);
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

  describe("diagnostics", () => {
    it.effect(
      "reports every invalid field at its path",
      Effect.fn(function* () {
        const issues = yield* decodeUnknownPackageJson(
          {
            name: "",
            private: "true",
            unexpected: true,
          },
          { onExcessProperty: "error", errors: "all" }
        ).pipe(Effect.flip, Effect.map(schemaIssuesOf));

        const paths = A.map(issues, (issue) => issue.path);
        const invalidFields = [["name"], ["private"], ["unexpected"]];
        expect(paths).toEqual(expect.arrayContaining(invalidFields));
        expect(invalidFields).toEqual(expect.arrayContaining(paths));
      })
    );

    it.effect(
      "reports invalid package map keys at their field path",
      Effect.fn(function* () {
        const cases = [
          {
            input: {
              name: "pkg",
              dependencies: {
                "Invalid Name": "catalog:",
              },
            },
            path: ["dependencies", "Invalid Name"],
            message: "Dependency names must be valid repo package names",
          },
          {
            input: {
              name: "pkg",
              exports: {
                "1invalid": "./dist/index.js",
              },
            },
            path: ["exports", "1invalid"],
            message: "Package exports subpath keys must be . or start with ./",
          },
          {
            input: {
              name: "pkg",
              imports: {
                internal: "./src/internal.ts",
              },
            },
            path: ["imports", "internal"],
            message: "Package imports keys must start with #",
          },
        ] as const;

        for (const testCase of cases) {
          const issues = yield* decodePackageJson2(testCase.input, {
            onExcessProperty: "error",
            errors: "all",
          }).pipe(Effect.flip, Effect.map(schemaIssuesOf));

          expect(issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: testCase.path,
                message: expect.stringContaining(testCase.message),
              }),
            ])
          );
        }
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
          '{ "name": "@mock/pkg-a", "dependencies": { "@mock/pkg-b": "workspace:*", "effect": "^3.0.0" } }'
        );
        const manifest = yield* readPackageJsonFile(`${dir}/package.json`);
        expect(manifest.name).toBe("@mock/pkg-a");
        const dependencies = manifest.dependencies ?? HashMap.empty<string, string>();
        assertSome(HashMap.get(dependencies, "@mock/pkg-b"), "workspace:*");
        assertSome(HashMap.get(dependencies, "effect"), "^3.0.0");
        expect(HashMap.size(dependencies)).toBe(2);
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
