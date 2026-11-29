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

const NESTED_CONFIGS = [
  "packages/foundation/modeling/yaml/biome.jsonc",
  "packages/foundation/modeling/toml/biome.jsonc",
];

const readConfig = Effect.fn("EffectImportDenyTableTest.readConfig")(function* (relative: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* findRepoRoot();
  const text = yield* fs.readFileString(path.join(root, relative));
  return yield* Jsonc.parse(text).pipe(Effect.flatMap(decodeConfig));
});

const overrideTables = (config: typeof BiomeConfig.Type): ReadonlyArray<RestrictedImports> =>
  A.getSomes(A.map(config.overrides ?? [], (override) => tableOf(override.linter)));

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

    it.effect("allowlists by dropping rows from the root table, never by changing a message", () =>
      Effect.gen(function* () {
        const root = yield* readConfig("biome.jsonc");
        const table = yield* Effect.fromOption(tableOf(root.linter));
        const nested = yield* Effect.forEach(NESTED_CONFIGS, readConfig, { concurrency: "unbounded" });
        const overrides = A.flatMap([root, ...nested], overrideTables);
        expect(A.length(overrides)).toBe(4);
        for (const override of overrides) {
          const allowed = A.filter(R.keys(table.options.paths), (name) => !R.has(override.options.paths, name));
          expect(A.isReadonlyArrayNonEmpty(allowed)).toBe(true);
          expect(override.options.paths).toEqual(
            R.filter(table.options.paths, (_, name) => !A.contains(allowed, name))
          );
          expect(override.options.patterns).toEqual(
            A.filter(
              table.options.patterns,
              (pattern) => !A.some(allowed, (name) => A.contains(pattern.group, `${name}/**`))
            )
          );
        }
      })
    );
  });
});
