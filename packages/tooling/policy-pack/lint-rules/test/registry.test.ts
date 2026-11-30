import * as NodeURL from "node:url";
import { Jsonc } from "@beep/jsonc/Jsonc";
import { RULE_NAMES, RULES, RuleRegistrySchema, rulePath, rulesDir } from "@beep/lint-rules";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const BiomePluginSection = S.Struct({ plugins: S.Array(S.String).pipe(S.optionalKey) });
const BiomePluginConfig = S.Struct({
  ...BiomePluginSection.fields,
  overrides: S.Array(BiomePluginSection).pipe(S.optionalKey),
});
const decodeBiomePluginConfig = Jsonc.bind(BiomePluginConfig).decode;

const sortedRuleNames = [...RULE_NAMES].sort();
const RuleRegistryArbitrary = Arbitrary.schema(RuleRegistrySchema);
const decodeRuleRegistry = S.decodeUnknownEffect(RuleRegistrySchema);
const encodeRuleRegistry = S.encodeEffect(RuleRegistrySchema);

const repoRoot = NodeURL.fileURLToPath(new URL("../../../../../", import.meta.url));

describe("rule registry", () => {
  it.layer(NodeServices.layer, { timeout: "10 seconds" })((it) =>
    it.effect("resolves rule paths from a checkout containing spaces, Unicode and percent escapes", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* Effect.acquireUseRelease(
          fs.makeTempDirectory({ prefix: "beep file URL 雪 %20 " }),
          (root) =>
            Effect.gen(function* () {
              const sourceDir = path.join(root, "src");
              yield* fs.makeDirectory(sourceDir);
              yield* fs.copyFile(
                path.join(repoRoot, "packages/tooling/policy-pack/lint-rules/src/index.ts"),
                path.join(sourceDir, "index.ts")
              );
              yield* fs.symlink(path.join(repoRoot, "node_modules"), path.join(root, "node_modules"));
              const result = yield* Effect.sync(() =>
                Bun.spawnSync(
                  [
                    "bun",
                    "-e",
                    'const { rulePath, rulesDir } = await import(process.argv[1]); process.stdout.write(rulePath("no-file-url-pathname") + "\\n" + rulesDir());',
                    path.join(sourceDir, "index.ts"),
                  ],
                  { cwd: repoRoot, stdout: "pipe", stderr: "pipe" }
                )
              );
              expect(result.exitCode, result.stderr.toString()).toBe(0);
              expect(result.stdout.toString()).toBe(
                `${path.join(root, "rules/no-file-url-pathname.grit")}\n${path.join(root, "rules")}${path.sep}`
              );
            }),
          (root) => fs.remove(root, { recursive: true, force: true }).pipe(Effect.orDie)
        );
      })
    )
  );

  it("RULES keys match RULE_NAMES exactly", () => {
    expect(R.keys(RULES).sort()).toEqual(sortedRuleNames);
  });

  it.layer(NodeServices.layer, { timeout: "10 seconds" })((it) =>
    it.effect("every registered rule has a non-empty .grit file declaring `language js`", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        for (const name of RULE_NAMES) {
          const file = rulePath(name);
          const exists = yield* fs.exists(file);
          expect(exists, `${name}.grit must exist`).toBe(true);
          const content = yield* fs.readFileString(file);
          expect(Str.includes("language js")(content), `${name}.grit must declare language js`).toBe(true);
          expect(Str.includes("register_diagnostic")(content), `${name}.grit must register a diagnostic`).toBe(true);
        }
      })
    )
  );

  it.layer(NodeServices.layer, { timeout: "10 seconds" })((it) =>
    it.effect("has no orphan .grit files missing from the registry", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const entries = yield* fs.readDirectory(rulesDir());
        const gritFiles = A.map(
          A.filter(entries, (f) => Str.endsWith(".grit")(f)),
          (f) => path.basename(f, ".grit")
        ).sort();
        expect(gritFiles).toEqual(sortedRuleNames);
      })
    )
  );

  it("every rule metadata entry is self-consistent", () => {
    for (const name of RULE_NAMES) {
      expect(RULES[name].name).toBe(name);
      expect(["warn", "error"]).toContain(RULES[name].severity);
      expect(RULES[name].summary.length).toBeGreaterThan(0);
    }
    RULES["no-native-error"].replaces.pipe(O.isSome, assertTrue);
    assertNone(RULES["no-bigint-literals"].replaces);
  });

  it.effect(
    "preserves the encoded rule registry wire shape",
    Effect.fnUntraced(function* () {
      const encodedRuleRegistry = yield* encodeRuleRegistry(RuleRegistrySchema.make(RULES));
      expect(encodedRuleRegistry).toEqual({
        "no-citation-optional-invocation": {
          name: "no-citation-optional-invocation",
          severity: "error",
          replaces: null,
          summary:
            "Require explicit citation authority; reject optional serviceOption/getOption/getOrUndefined and captured-context get/getUnsafe/getOrElse lookups of CitationTextBudget, CitationOperationAdmission and CitationInvocation. Not caught (syntactic rule): local aliases and aliased named imports, raw context map access, a picked or omitted Context passed along, and any Scope.Scope capture.",
          scope: "packages/law-practice/server/src/internal/Citation/**",
        },
        "no-file-url-pathname": {
          name: "no-file-url-pathname",
          severity: "error",
          replaces: null,
          summary: "Use fileURLToPath instead of pathname when converting module-relative file URLs to paths.",
          scope: null,
        },
        "no-native-error": {
          name: "no-native-error",
          severity: "error",
          replaces: "lint tooling-tagged-errors",
          summary: "Disallow native Error construction in tooling source; use S.TaggedError from effect/Schema.",
          scope: "packages/tooling/**/src/**",
        },
        "no-bigint-literals": {
          name: "no-bigint-literals",
          severity: "warn",
          replaces: null,
          summary: "Disallow bigint literals (1n, 0xFFn, ...); use BigInt(value).",
          scope: "**/src/**",
        },
        "no-empty-named-blocks": {
          name: "no-empty-named-blocks",
          severity: "error",
          replaces: null,
          summary: 'Disallow empty named import blocks: `import {} from "..."`.',
          scope: null,
        },
        "prefer-array-flat-map": {
          name: "prefer-array-flat-map",
          severity: "error",
          replaces: null,
          summary: "Prefer `.flatMap(f)` over `.map(f).flat()`.",
          scope: null,
        },
        "prefer-identity-annote-pipe": {
          name: "prefer-identity-annote-pipe",
          severity: "error",
          replaces: null,
          summary:
            "Pipe identity annotations onto non-class schemas: `X.pipe($I.annoteSchema(...))` and `X.pipe($I.annoteKey(...))`, not `.annotate($I.annote(...))` or `.annotateKey($I.annote(...))`.",
          scope: null,
        },
        "no-hand-built-identity-annotation": {
          name: "no-hand-built-identity-annotation",
          severity: "error",
          replaces: null,
          summary:
            "Disallow hand-built `{ identifier: $I`Name` }` annotation objects; use `$I.annote(...)` or `X.pipe($I.annoteSchema(...))`.",
          scope: null,
        },
        "prefer-exact-optional-key": {
          name: "prefer-exact-optional-key",
          severity: "error",
          replaces: null,
          summary:
            "Schema fields use exact optional keys (EF-40): `S.optionalKey`, `S.withDecodingDefaultKey` and `S.OptionFromOptionalKey`, never `S.optional`, `S.withDecodingDefault` or `S.OptionFromOptional`.",
          scope: null,
        },
        "no-hand-rolled-canonical-json": {
          name: "no-hand-rolled-canonical-json",
          severity: "error",
          replaces: null,
          summary:
            "Disallow hand-rolled JSON object text (braces around a join of members) outside `@beep/jsonc`; canonical bytes come from `JsoncFingerprint.canonicalizeResult`.",
          scope: "**/src/** except packages/foundation/modeling/jsonc/**",
        },
        "no-hand-rolled-git-gh-spawn": {
          name: "no-hand-rolled-git-gh-spawn",
          severity: "error",
          replaces: null,
          summary:
            "Disallow hand-rolled git and gh spawns in repo-cli and ai-metrics source; use `@beep/git`, `@beep/github` or `@beep/commands`, or keep the spawn with a recorded `KEEP (D-nn)` biome-ignore.",
          scope: "packages/tooling/tool/cli/src/**, packages/tooling/library/ai-metrics/src/**",
        },
        "no-unrecorded-spawner-double": {
          name: "no-unrecorded-spawner-double",
          severity: "error",
          replaces: null,
          summary:
            "Disallow hand-rolled `ChildProcessSpawner.make(...)` test doubles in repo-cli and ai-metrics tests; use `ScriptedSpawner`, or keep the double with a recorded `Own double` biome-ignore. Never-spawn `Effect.die` guards are exempt.",
          scope: "packages/tooling/tool/cli/test/**, packages/tooling/library/ai-metrics/test/**",
        },
        "prefer-schema-make-option": {
          name: "prefer-schema-make-option",
          severity: "error",
          replaces: null,
          summary:
            "Build an `Option` of a schema value with the schema's own `makeOption` (EF-35b), never `O.some(X.make(...))`; non-schema receivers rooted at an `effect/<Module>` import are allowed, others take a recorded biome-ignore.",
          scope: "packages/**, apps/**",
        },
        "no-annotation-after-decoding-default": {
          name: "no-annotation-after-decoding-default",
          severity: "error",
          replaces: null,
          summary:
            "Annotate a schema field before `withDecodingDefault*`, never after it: an `annotate`, `annotateKey` or `$I.annoteKey` applied after the default lands on its decoded-side transformation node, and `toJsonSchemaDocument` drops its description and title.",
          scope: null,
        },
        "no-replaced-archive-xml-imports": {
          name: "no-replaced-archive-xml-imports",
          severity: "error",
          replaces: null,
          summary:
            "Disallow `fflate`, `saxes` and `fast-xml-validator` imports in production source; read and write Zip and XML with `effect/encoding/Zip` and `effect/encoding/Xml`, and keep those libraries as test fixture builders and oracles.",
          scope:
            "packages/**/src/**, apps/**/src/**, apps/**/server/** except tests and the two repo-cli files that keep fast-xml-validator",
        },
      });
    })
  );

  it.effect.prop(
    "round-trips schema-derived rule registries",
    [RuleRegistryArbitrary],
    Effect.fnUntraced(function* ([registry]) {
      const encodedRuleRegistry1 = yield* encodeRuleRegistry(registry);
      const decodedRuleRegistry = yield* decodeRuleRegistry(encodedRuleRegistry1);
      expect(decodedRuleRegistry).toEqual(registry);
    }),
    { arbitrary: fcRuns(50) }
  );

  it.layer(NodeServices.layer, { timeout: "10 seconds" })((it) =>
    it.effect("every rule is wired into the repo-root biome.jsonc lint pass", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const biomeConfig = yield* fs.readFileString(path.join(repoRoot, "biome.jsonc"));
        const config = yield* decodeBiomePluginConfig(biomeConfig);
        const plugins = A.map(
          [...(config.plugins ?? []), ...A.flatMap(config.overrides ?? [], (override) => override.plugins ?? [])],
          (plugin) => path.resolve(repoRoot, plugin)
        );
        for (const name of RULE_NAMES) {
          expect(plugins, `${name} must be registered in biome.jsonc`).toContain(rulePath(name));
        }
      })
    )
  );
});
