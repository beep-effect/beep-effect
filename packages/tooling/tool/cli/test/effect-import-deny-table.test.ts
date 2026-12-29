import { BEEP_MODULE_OVERLAY, EFFECT_MODULE_NEEDS } from "@beep/repo-cli/commands/EffectIdioms";
import { decodeJsoncText } from "@beep/repo-cli-kit/schema/TextCodec";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";

const PathRule = S.Struct({ name: S.String, message: S.String });
const PatternRule = S.Struct({
  group: S.optionalKey(S.Array(S.String)),
  regex: S.optionalKey(S.String),
  message: S.String,
});
const ImportTable = S.Struct({ paths: S.Array(PathRule), patterns: S.NonEmptyArray(PatternRule) });
const Rule = S.Tuple([S.Literal("error"), ImportTable]);
const OxlintConfig = S.Struct({
  rules: S.Struct({ "no-restricted-imports": Rule }),
  overrides: S.Array(
    S.Struct({ files: S.Array(S.String), rules: S.Struct({ "no-restricted-imports": S.optionalKey(Rule) }) })
  ),
});

const EffectManifest = S.Struct({ exports: S.Record(S.String, S.Unknown) });

const decodeOxlintConfig = S.decodeUnknownEffect(OxlintConfig);

const decodeEffectManifest = S.decodeUnknownEffect(EffectManifest);

const EXPECTED_ALLOWLISTS = [
  { files: ["**/packages/foundation/modeling/glob/test/**/*.{ts,tsx}"], allowed: ["minimatch"] },
];

const OPEN_PARSER_MODULES = [
  "effect/encoding/Csv",
  "effect/encoding/Jsonc",
  "effect/encoding/Toml",
  "effect/encoding/Yaml",
  "jsonc-parser",
  "yaml",
] as const;

const readJsonc = Effect.fn("EffectImportDenyTableTest.readJsonc")(function* (relative: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* findRepoRoot();
  const text = yield* fs.readFileString(path.join(root, relative));
  return yield* decodeJsoncText(S.Unknown)(text);
});

const readConfig = Effect.gen(function* () {
  const path = yield* Path.Path;
  const root = yield* findRepoRoot();
  const file = path.join(root, "oxlint.config.ts");
  const config = yield* Effect.promise(() => import(file));
  return yield* decodeOxlintConfig(config.default);
});

const namedModules = (message: string): ReadonlyArray<string> =>
  A.filter(
    Str.split(message, "`"),
    (part, index) => index % 2 === 1 && (Str.startsWith("effect/")(part) || Str.startsWith("@beep/")(part))
  );

const messages = (table: typeof ImportTable.Type) =>
  A.map([...table.paths, ...A.filter(table.patterns, (p) => p.group !== undefined)], (row) => row.message);

const overlayHomes = A.dedupe(R.values(BEEP_MODULE_OVERLAY));

it.layer(NodeTestLayer, { timeout: "30 seconds" })((it) => {
  describe("the Effect import deny table", () => {
    it.effect("names an installed Effect module, and only real @beep homes, in every message", () =>
      Effect.gen(function* () {
        const config = yield* readConfig;
        const table = config.rules["no-restricted-imports"][1];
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
        const config = yield* readConfig;
        const table = config.rules["no-restricted-imports"][1];
        expect(A.map(table.paths, (p) => p.name)).toContain("uuid");
        expect(A.some(table.patterns, (p) => A.contains(p.group ?? [], "uuid/**"))).toBe(true);
        const overrides = A.filter(config.overrides, (o) => o.rules["no-restricted-imports"] !== undefined);
        expect(overrides).toHaveLength(4);
        const allowlists = A.flatMap(overrides, (override) => {
          const scoped = override.rules["no-restricted-imports"]?.[1];
          const shared = A.filter(scoped?.paths ?? [], (row) => A.some(table.paths, (root) => root.name === row.name));
          const allowed = A.map(
            A.filter(table.paths, (row) => !A.some(shared, (p) => p.name === row.name)),
            (p) => p.name
          );
          expect(shared).toEqual(A.filter(table.paths, (row) => !A.contains(allowed, row.name)));
          expect(scoped?.patterns).toEqual(expect.arrayContaining([...table.patterns]));
          return A.isReadonlyArrayNonEmpty(allowed) ? [{ files: override.files, allowed }] : [];
        });
        expect(allowlists).toEqual(EXPECTED_ALLOWLISTS);
      })
    );

    it.effect("bans the root and every folder barrel the installed effect package exports, and no module", () =>
      Effect.gen(function* () {
        const config = yield* readConfig;
        const manifest = yield* Effect.flatMap(readJsonc("node_modules/effect/package.json"), decodeEffectManifest);
        const refused = new RegExp(config.rules["no-restricted-imports"][1].patterns[0].regex ?? "", "u");
        const specifiers = A.map(R.keys(manifest.exports), (key) => `effect${Str.slice(1)(key)}`);
        const targetOf = (specifier: string) =>
          String(manifest.exports[specifier === "effect" ? "." : `.${Str.slice(6)(specifier)}`]);
        const barrels = A.filter(specifiers, (specifier) => Str.endsWith("/index.js")(targetOf(specifier)));

        expect(barrels).toContain("effect");
        expect(barrels).toContain("effect/http");
        expect(barrels).toContain("effect/ui/html/testing");
        expect(barrels.length).toBeGreaterThanOrEqual(27);
        for (const specifier of specifiers) {
          if (targetOf(specifier) === "null") continue;
          expect(refused.test(specifier), specifier).toBe(A.contains(barrels, specifier));
        }
        for (const module of ["effect/Effect", "effect/http/HttpClient", ...R.keys(EFFECT_MODULE_NEEDS)]) {
          expect(refused.test(module), module).toBe(false);
        }
      })
    );

    it.effect("leaves the parsers that replace the in-house formats free to import", () =>
      Effect.gen(function* () {
        const config = yield* readConfig;
        const table = config.rules["no-restricted-imports"][1];
        for (const module of OPEN_PARSER_MODULES) {
          expect(
            A.some(table.paths, (p) => p.name === module),
            module
          ).toBe(false);
          expect(
            A.some(table.patterns, (pattern) => A.contains(pattern.group ?? [], `${module}/**`)),
            module
          ).toBe(false);
        }
      })
    );
  });
});
