import { Jsonc } from "@beep/jsonc/Jsonc";
import plugin, { MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE } from "@beep/lint-rules/oxlint";
import { it } from "@beep/test-runner";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import {
  fixOxlintFixtures,
  lintOxlintFixtures,
  lintWithRootConfig,
  OXLINT_RULES,
  rootConfigPath,
} from "./oxlint-harness.ts";
import { OXLINT_SOURCES } from "./oxlint-sources.ts";
import type { OxlintRule } from "./oxlint-harness.ts";

const CommentRuleSeverity = S.Struct({ "beep/no-comments": S.Unknown.pipe(S.optionalKey) });
const RootOxlintConfig = S.Struct({
  rules: CommentRuleSeverity,
  overrides: S.Array(S.Struct({ files: S.Array(S.String), rules: CommentRuleSeverity.pipe(S.optionalKey) })),
});
const decodeRootOxlintConfig = Jsonc.bind(RootOxlintConfig).decode;

const PATHS_WITH_OLD_COMMENTS = [
  "apps/oip-web/**",
  "apps/practice-kg-mcp/**",
  "packages/drivers/github/**",
  "packages/drivers/github-actions/**",
  "packages/drivers/occt/**",
  "packages/foundation/capability/chalk/**",
  "packages/foundation/capability/cli-kit/**",
  "packages/foundation/capability/colors/**",
  "packages/foundation/capability/mcp-kit/**",
  "packages/foundation/capability/observability/**",
  "packages/foundation/capability/runtime-env/**",
  "packages/foundation/capability/technical-drawing/**",
  "packages/foundation/capability/walker/**",
  "packages/foundation/modeling/github-commands/**",
  "packages/foundation/modeling/github-reporting/**",
  "packages/foundation/modeling/glob/**",
  "packages/foundation/modeling/html/**",
  "packages/foundation/modeling/identity/**",
  "packages/foundation/modeling/lockfiles/**",
  "packages/foundation/modeling/managed-section/**",
  "packages/foundation/modeling/markdown/**",
  "packages/foundation/modeling/md/**",
  "packages/foundation/modeling/package-json/**",
  "packages/foundation/modeling/rdf/**",
  "packages/foundation/modeling/sbom/**",
  "packages/foundation/modeling/schema/**",
  "packages/foundation/modeling/spdx/**",
  "packages/foundation/modeling/utils/**",
  "packages/foundation/modeling/yaml/**",
  "packages/foundation/primitive/data/**",
  "packages/foundation/ui-system/ui/**",
  "packages/law-practice/domain/**",
  "packages/tooling/infra/ci-runners/**",
  "packages/tooling/library/alchemy-aws-extras/**",
  "packages/tooling/library/alchemy-github-runners/**",
  "packages/tooling/library/mcpb-kit/**",
  "packages/tooling/library/repo-cli-kit/**",
  "packages/tooling/library/repo-utils/**",
  "packages/tooling/policy-pack/lint-rules/**",
  "packages/tooling/policy-pack/repo-configs/**",
  "packages/tooling/test-kit/memfs/**",
  "packages/tooling/test-kit/repo-gate-vitest/**",
  "packages/tooling/test-kit/test-runner/**",
  "packages/tooling/tool/cli/**",
  "packages/tooling/tool/docgen/**",
  "tools/tsgo-shim/**",
  "vitest.setup.ts",
  "vitest.shared.ts",
];

const ReportedNode = S.Struct({ node: S.Unknown });
const decodeReportedNode = S.decodeUnknownResult(ReportedNode);

const fixtureId = (rule: OxlintRule, kind: "invalid" | "valid", index: number): string => `${rule}/${kind}/${index}`;

const fixturesOf = (rule: (typeof OXLINT_RULES)[number], kind: "invalid" | "valid") =>
  A.map(OXLINT_SOURCES[rule][kind], (testCase, index) => ({ ...testCase, id: fixtureId(rule, kind, index), rule }));

class OxlintRuns extends Context.Service<
  OxlintRuns,
  {
    readonly findings: Effect.Success<ReturnType<typeof lintOxlintFixtures>>;
    readonly fixedSources: Effect.Success<ReturnType<typeof fixOxlintFixtures>>;
  }
>()("@beep/lint-rules/test/oxlint-rules.test/OxlintRuns") {
  static readonly layer = Layer.effect(
    OxlintRuns,
    Effect.gen(function* () {
      const invalid = A.flatMap(OXLINT_RULES, (rule) => fixturesOf(rule, "invalid"));
      const valid = A.flatMap(OXLINT_RULES, (rule) => fixturesOf(rule, "valid"));
      return {
        findings: yield* lintOxlintFixtures([...invalid, ...valid]),
        fixedSources: yield* fixOxlintFixtures(A.filter(invalid, ({ fixedSource }) => fixedSource !== undefined)),
      };
    })
  ).pipe(Layer.provide(NodeServices.layer));
}

describe("oxlint rules", () => {
  it("runs the global process rule in-process", () => {
    const reports: Array<unknown> = [];
    const rule = plugin.rules["no-global-process-runtime"];
    if (P.isUndefined(rule) || !("createOnce" in rule)) {
      throw new Error("Expected the global process rule to use createOnce");
    }
    const visitors = rule.createOnce({
      cwd: process.cwd(),
      filename: "fixture.ts",
      report: (finding: unknown) => reports.push(finding),
    } as never);

    visitors.before?.();
    visitors.MemberExpression?.({
      computed: false,
      object: {
        computed: false,
        object: { name: "globalThis", type: "Identifier" },
        optional: false,
        property: { name: "process", type: "Identifier" },
        type: "MemberExpression",
      },
      optional: false,
      property: { name: "platform", type: "Identifier" },
      type: "MemberExpression",
    } as never);

    expect(reports).toHaveLength(1);
  });

  it("classifies static and runtime schema compiler inputs in-process", () => {
    const reports: Array<unknown> = [];
    const rule = plugin.rules["no-inline-schema-compile"];
    if (P.isUndefined(rule) || !("createOnce" in rule)) {
      throw new Error("Expected the inline schema compile rule to use createOnce");
    }
    const visitors = rule.createOnce({
      cwd: process.cwd(),
      filename: "fixture.ts",
      report: (finding: unknown) => reports.push(finding),
    } as never);
    const identifier = (name: string) => ({ name, type: "Identifier" });
    const member = (object: unknown, property: string) => ({
      computed: false,
      object,
      optional: false,
      property: identifier(property),
      type: "MemberExpression",
    });
    const call = (callee: unknown, args: ReadonlyArray<unknown>) => ({
      arguments: args,
      callee,
      optional: false,
      type: "CallExpression",
    });
    const schemaCall = (method: string, args: ReadonlyArray<unknown>) => call(member(identifier("S"), method), args);

    visitors.before!();
    visitors.ImportDeclaration!({
      importKind: "value",
      source: { type: "Literal", value: "effect/Schema" },
      specifiers: [{ local: identifier("S"), type: "ImportNamespaceSpecifier" }],
      type: "ImportDeclaration",
    } as never);
    visitors.Program!({
      body: [
        {
          declarations: [{ id: identifier("Model"), init: null, type: "VariableDeclarator" }],
          kind: "const",
          type: "VariableDeclaration",
        },
        {
          importKind: "value",
          source: { type: "Literal", value: "./models" },
          specifiers: [{ local: identifier("Models"), type: "ImportNamespaceSpecifier" }],
          type: "ImportDeclaration",
        },
      ],
      sourceType: "module",
      type: "Program",
    } as never);
    visitors.FunctionDeclaration!({} as never);
    const staticArray = schemaCall("decodeSync", [schemaCall("Array", [identifier("Model")])]);
    const staticMember = schemaCall("decodeSync", [member(identifier("Models"), "User")]);
    const runtimeArray = schemaCall("decodeSync", [schemaCall("Array", [identifier("rowSchema")])]);
    const runtimeMember = schemaCall("decodeSync", [member(identifier("input"), "schema")]);
    visitors.CallExpression!(staticArray as never);
    visitors.CallExpression!(staticMember as never);
    visitors.CallExpression!(runtimeArray as never);
    visitors.CallExpression!(runtimeMember as never);
    visitors["FunctionDeclaration:exit"]!({} as never);

    expect(reports).toHaveLength(1);
    expect(Result.getOrThrow(decodeReportedNode(reports[0])).node).toBe(staticArray.callee);
  });

  it.layer(OxlintRuns.layer, { timeout: "60 seconds" })((it) => {
    for (const rule of OXLINT_RULES) {
      const { invalid, valid } = OXLINT_SOURCES[rule];

      describe(rule, () => {
        A.forEach(invalid, (testCase, index) => {
          it.effect(`flags invalid case #${index} (${testCase.count} finding(s))`, () =>
            Effect.gen(function* () {
              const { findings, fixedSources } = yield* OxlintRuns;
              const id = fixtureId(rule, "invalid", index);
              const found = yield* Effect.fromOption(HashMap.get(findings, id));
              expect(found.length, testCase.scenario).toBe(testCase.count);
              expect(A.every(found, (finding) => finding.ruleId === rule)).toBe(true);

              if (testCase.fixedSource !== undefined) {
                const fixedSource = yield* Effect.fromOption(HashMap.get(fixedSources, id));
                expect(fixedSource).toBe(`${testCase.fixedSource}\n`);
              }
            })
          );
        });

        A.forEach(valid, (testCase, index) => {
          it.effect(`ignores valid case #${index}`, () =>
            Effect.gen(function* () {
              const { findings } = yield* OxlintRuns;
              const found = yield* Effect.fromOption(HashMap.get(findings, fixtureId(rule, "valid", index)));
              expect(found.length, testCase.scenario).toBe(0);
            })
          );
        });
      });
    }
  });
});

describe("no-manual-effect-runtime-in-tests legacy baseline", () => {
  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("matches each listed file's live violation count", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repoRoot = yield* path.fromFileUrl(new URL("../../../../../", import.meta.url));
        for (const [repoPath, count] of MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE) {
          const absolutePath = path.join(repoRoot, repoPath);
          const exists = yield* fs.exists(absolutePath);
          expect(exists, `${repoPath} is listed but missing`).toBe(true);
          const source = yield* fs.readFileString(absolutePath);
          const linted = yield* lintOxlintFixtures([
            { id: repoPath, rule: "no-manual-effect-runtime-in-tests", source, filename: path.basename(repoPath) },
          ]);
          const findings = yield* Effect.fromOption(HashMap.get(linted, repoPath));
          expect(
            findings.length,
            `${repoPath} live count, linted under its bare basename where no row matches: a row above it admits new violations`
          ).toBe(count);
        }
      })
    )
  );
});

describe("root oxlint config", () => {
  it.layer(NodeServices.layer, { timeout: "10 seconds" })((it) =>
    it.effect("relaxes the comment rule for no path beyond those that still hold old comments", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const source = yield* fs.readFileString(rootConfigPath);
        const config = yield* decodeRootOxlintConfig(source);
        const relaxed = A.flatMap(config.overrides, (override) =>
          P.isUndefined(override.rules?.["beep/no-comments"]) ? [] : override.files
        );
        expect(config.rules["beep/no-comments"]).toBe("error");
        expect(A.difference(relaxed, PATHS_WITH_OLD_COMMENTS)).toEqual([]);
      })
    )
  );

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("refuses a prose comment and a blanket disable in source, tests, scripts and tools", () =>
      Effect.gen(function* () {
        const prose = "// explains the constant\nexport const x = 1;";
        const rows = yield* lintWithRootConfig([
          ["pkg/src/planted.ts", prose],
          ["pkg/src/planted.tsx", "export const X = () => <div>{/* a note */}</div>;"],
          ["pkg/src/silenced.ts", `export const first = 0;\n/* oxlint-disable */\n${prose}`],
          ["pkg/scripts/planted.ts", prose],
          ["pkg/test/planted.test.ts", prose],
          ["tools/planted.mjs", prose],
          ["pkg/src/allowed.ts", "/** Documents an export. */\nexport const x = 1;"],
        ]);
        expect(rows).toEqual([
          "pkg/scripts/planted.ts:1 beep(no-comments) error",
          "pkg/src/planted.ts:1 beep(no-comments) error",
          "pkg/src/planted.tsx:1 beep(no-comments) error",
          "pkg/src/silenced.ts:1 beep(no-comments) error",
          "pkg/test/planted.test.ts:1 beep(no-comments) error",
          "tools/planted.mjs:1 beep(no-comments) error",
        ]);
      })
    )
  );

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("refuses plain vitest, fast-check and manual runtimes in tests and nowhere else", () =>
      Effect.gen(function* () {
        const imports = 'import { describe, vi } from "vitest";\nimport fc from "fast-check";';
        const runtime = 'import * as Effect from "effect/Effect";\nEffect.runSync(Effect.void);';
        const rows = yield* lintWithRootConfig([
          ["pkg/test/planted.test.ts", `${imports}\n${runtime}`],
          ["pkg/test/support/planted.ts", imports],
          ["pkg/src/planted.test.tsx", imports],
          ["pkg/src/planted.ts", imports],
          ["pkg/src/planted.spec.mjs", imports],
          [
            "pkg/test/allowed.test.ts",
            'import { it } from "@effect/vitest";\nimport * as fc from "effect/testing/FastCheck";\nimport { vi } from "vitest";',
          ],
        ]);
        expect(rows).toEqual([
          "pkg/src/planted.spec.mjs:1 eslint(no-restricted-imports) error",
          "pkg/src/planted.spec.mjs:2 eslint(no-restricted-imports) error",
          "pkg/src/planted.test.tsx:1 eslint(no-restricted-imports) error",
          "pkg/src/planted.test.tsx:2 eslint(no-restricted-imports) error",
          "pkg/test/planted.test.ts:1 eslint(no-restricted-imports) error",
          "pkg/test/planted.test.ts:2 eslint(no-restricted-imports) error",
          "pkg/test/planted.test.ts:4 beep(no-manual-effect-runtime-in-tests) error",
          "pkg/test/support/planted.ts:1 eslint(no-restricted-imports) error",
          "pkg/test/support/planted.ts:2 eslint(no-restricted-imports) error",
        ]);
      })
    )
  );
});
