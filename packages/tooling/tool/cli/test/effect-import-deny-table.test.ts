import { Jsonc } from "@beep/jsonc/Jsonc";
import { BEEP_MODULE_OVERLAY, EFFECT_MODULE_NEEDS } from "@beep/repo-cli/commands/EffectIdioms";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";

const RestrictedImports = S.Struct({
  level: S.String,
  options: S.Struct({
    paths: S.Record(S.String, S.String),
    patterns: S.Array(S.Struct({ group: S.NonEmptyArray(S.String), message: S.String })),
  }),
});

const LinterRules = S.Struct({
  rules: S.optionalKey(
    S.Struct({ style: S.optionalKey(S.Struct({ noRestrictedImports: S.optionalKey(RestrictedImports) })) })
  ),
});

const BiomeConfig = S.Struct({
  linter: S.optionalKey(LinterRules),
  overrides: S.Struct({ includes: S.Array(S.String), linter: S.optionalKey(LinterRules) }).pipe(S.Array, S.optionalKey),
});

type RestrictedImports = typeof RestrictedImports.Type;

type LinterRules = typeof LinterRules.Type;

const tableOf = (linter: LinterRules | undefined): O.Option<RestrictedImports> =>
  O.fromUndefinedOr(linter?.rules?.style?.noRestrictedImports);

const decodeConfig = S.decodeUnknownEffect(BiomeConfig);

const NESTED_CONFIGS = ["packages/foundation/modeling/toml/biome.jsonc"];

const OWNED_FORMAT_MODULES = ["effect/encoding/Csv"] as const;

const OPEN_PARSER_MODULES = [
  "effect/encoding/Jsonc",
  "effect/encoding/Toml",
  "effect/encoding/Yaml",
  "jsonc-parser",
  "yaml",
] as const;

const EXPECTED_ALLOWLISTS: ReadonlyArray<{
  readonly config: string;
  readonly includes: ReadonlyArray<string>;
  readonly allowed: ReadonlyArray<string>;
}> = [
  {
    config: "biome.jsonc",
    includes: [
      "**/test/**",
      "**/dtslint/**",
      "goals/**",
      "packages/foundation/modeling/csv/**",
      "packages/foundation/modeling/jsonc/**",
      "packages/foundation/modeling/toml/**",
      "packages/foundation/modeling/yaml/**",
    ],
    allowed: OWNED_FORMAT_MODULES,
  },
  { config: "biome.jsonc", includes: ["packages/foundation/modeling/toml/test/**"], allowed: ["smol-toml"] },
  { config: "biome.jsonc", includes: ["packages/foundation/modeling/glob/test/**"], allowed: ["minimatch"] },
  {
    config: "biome.jsonc",
    includes: ["packages/foundation/capability/config-file/test/conformance/**"],
    allowed: ["smol-toml"],
  },
  { config: "biome.jsonc", includes: ["packages/foundation/modeling/managed-section/test/**"], allowed: ["immer"] },
  { config: "packages/foundation/modeling/toml/biome.jsonc", includes: ["test/**"], allowed: ["smol-toml"] },
];

const readConfig = Effect.fn("EffectImportDenyTableTest.readConfig")(function* (relative: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* findRepoRoot();
  const text = yield* fs.readFileString(path.join(root, relative));
  return yield* Jsonc.parse(text).pipe(Effect.flatMap(decodeConfig));
});

const overrideTables = (
  config: string,
  decoded: typeof BiomeConfig.Type
): ReadonlyArray<{
  readonly config: string;
  readonly includes: ReadonlyArray<string>;
  readonly table: RestrictedImports;
}> =>
  A.getSomes(
    A.map(decoded.overrides ?? [], (override) =>
      O.map(tableOf(override.linter), (table) => ({ config, includes: override.includes, table }))
    )
  );

const namedModules = (message: string): ReadonlyArray<string> =>
  A.filter(
    Str.split(message, "`"),
    (part, index) => index % 2 === 1 && (Str.startsWith("effect/")(part) || Str.startsWith("@beep/")(part))
  );

const messages = (table: RestrictedImports): ReadonlyArray<string> => [
  ...R.values(table.options.paths),
  ...A.map(table.options.patterns, (pattern) => pattern.message),
];

const overlayHomes = A.dedupe(R.values(BEEP_MODULE_OVERLAY));

it.layer(NodeTestLayer, { timeout: "30 seconds" })((it) => {
  describe("the Effect import deny table", () => {
    it.effect("names an installed Effect module, and only real @beep homes, in every message", () =>
      Effect.gen(function* () {
        const config = yield* readConfig("biome.jsonc");
        const table = yield* Effect.fromOption(tableOf(config.linter));
        for (const message of messages(table)) {
          const named = namedModules(message);
          expect(A.some(named, Str.startsWith("effect/")), message).toBe(true);
          for (const module of named) {
            const known = Str.startsWith("@beep/")(module)
              ? A.contains(overlayHomes, module)
              : R.has(EFFECT_MODULE_NEEDS, module);
            expect(known, `${module} in: ${message}`).toBe(true);
          }
        }
      })
    );

    it.effect("allowlists exactly the declared packages per scope by dropping whole rows from the root table", () =>
      Effect.gen(function* () {
        const root = yield* readConfig("biome.jsonc");
        const table = yield* Effect.fromOption(tableOf(root.linter));
        expect(table.level).toBe("error");
        expect(R.has(table.options.paths, "uuid")).toBe(true);
        expect(A.some(table.options.patterns, (pattern) => A.contains(pattern.group, "uuid/**"))).toBe(true);
        const nested = yield* Effect.forEach(NESTED_CONFIGS, readConfig, { concurrency: "unbounded" });
        const overrides = A.flatMap(A.zip(["biome.jsonc", ...NESTED_CONFIGS], [root, ...nested]), ([config, decoded]) =>
          overrideTables(config, decoded)
        );
        expect(A.map(overrides, ({ config, includes }) => ({ config, includes }))).toEqual(
          A.map(EXPECTED_ALLOWLISTS, ({ config, includes }) => ({ config, includes }))
        );
        for (const [override, expected] of A.zip(overrides, EXPECTED_ALLOWLISTS)) {
          expect(override.table).toEqual({
            level: table.level,
            options: {
              paths: R.filter(table.options.paths, (_, name) => !A.contains(expected.allowed, name)),
              patterns: A.filter(
                table.options.patterns,
                (pattern) => !A.some(expected.allowed, (name) => A.contains(pattern.group, `${name}/**`))
              ),
            },
          });
          for (const name of expected.allowed) expect(R.has(table.options.paths, name), name).toBe(true);
        }
      })
    );

    it.effect(
      "bans every owned-format Effect module in the root table and points it at the format's one @beep owner",
      () =>
        Effect.gen(function* () {
          const root = yield* readConfig("biome.jsonc");
          const table = yield* Effect.fromOption(tableOf(root.linter));
          for (const module of OWNED_FORMAT_MODULES) {
            const home = BEEP_MODULE_OVERLAY[module];
            expect(home, module).toBeDefined();
            expect(namedModules(table.options.paths[module] ?? ""), module).toEqual([home, module]);
          }
        })
    );

    it.effect("leaves the parsers that replace the in-house formats free to import", () =>
      Effect.gen(function* () {
        const root = yield* readConfig("biome.jsonc");
        const table = yield* Effect.fromOption(tableOf(root.linter));
        for (const module of OPEN_PARSER_MODULES) {
          expect(R.has(table.options.paths, module), module).toBe(false);
          expect(
            A.some(table.options.patterns, (pattern) => A.contains(pattern.group, `${module}/**`)),
            module
          ).toBe(false);
        }
      })
    );
  });
});
