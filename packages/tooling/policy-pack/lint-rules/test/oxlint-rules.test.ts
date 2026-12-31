import { NodeServices } from "@effect/platform-node"
import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as P from "effect/Predicate"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import plugin, { MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE } from "@beep/lint-rules/oxlint"
import { it } from "@beep/test-runner"

import type { OxlintRule } from "./oxlint-harness.ts"
import {
  OXLINT_RULES,
  fixOxlintFixtures,
  lintOxlintFixtures,
  lintWithRootConfig,
  rootConfigPath
} from "./oxlint-harness.ts"
import { OXLINT_SOURCES } from "./oxlint-sources.ts"

const RuleSeverities = S.Struct({
  "beep/no-comments": S.Unknown.pipe(S.optionalKey),
  "no-var": S.Unknown.pipe(S.optionalKey),
  "import/no-empty-named-blocks": S.Unknown.pipe(S.optionalKey)
})
const RootOxlintConfig = S.Struct({
  rules: RuleSeverities,
  overrides: S.Array(S.Struct({ files: S.Array(S.String), rules: RuleSeverities.pipe(S.optionalKey) }))
})
const COMMENT_EXEMPT_PATHS = ["**/.claude/**", "**/generated/**", "**/*.gen.*"]

const ReportedNode = S.Struct({ node: S.Unknown })
const decodeReportedNode = S.decodeUnknownResult(ReportedNode)

const fixtureId = (rule: OxlintRule, kind: "invalid" | "valid", index: number): string => `${rule}/${kind}/${index}`

const fixturesOf = (rule: (typeof OXLINT_RULES)[number], kind: "invalid" | "valid") =>
  A.map(OXLINT_SOURCES[rule][kind], (testCase, index) => ({ ...testCase, id: fixtureId(rule, kind, index), rule }))

class OxlintRuns extends Context.Service<
  OxlintRuns,
  {
    readonly findings: Effect.Success<ReturnType<typeof lintOxlintFixtures>>
    readonly fixedSources: Effect.Success<ReturnType<typeof fixOxlintFixtures>>
  }
>()("@beep/lint-rules/test/oxlint-rules.test/OxlintRuns") {
  static readonly layer = Layer.effect(
    OxlintRuns,
    Effect.gen(function* () {
      const invalid = A.flatMap(OXLINT_RULES, (rule) => fixturesOf(rule, "invalid"))
      const valid = A.flatMap(OXLINT_RULES, (rule) => fixturesOf(rule, "valid"))
      return {
        findings: yield* lintOxlintFixtures([...invalid, ...valid]),
        fixedSources: yield* fixOxlintFixtures(A.filter(invalid, ({ fixedSource }) => fixedSource !== undefined))
      }
    })
  ).pipe(Layer.provide(NodeServices.layer))
}

describe("oxlint rules", () => {
  it("runs the global process rule in-process", () => {
    const reports: Array<unknown> = []
    const rule = plugin.rules["no-global-process-runtime"]
    if (P.isUndefined(rule) || !("createOnce" in rule)) {
      throw new Error("Expected the global process rule to use createOnce")
    }
    const visitors = rule.createOnce({
      cwd: process.cwd(),
      filename: "fixture.ts",
      report: (finding: unknown) => reports.push(finding)
    } as never)

    visitors.before?.()
    visitors.MemberExpression?.({
      computed: false,
      object: {
        computed: false,
        object: { name: "globalThis", type: "Identifier" },
        optional: false,
        property: { name: "process", type: "Identifier" },
        type: "MemberExpression"
      },
      optional: false,
      property: { name: "platform", type: "Identifier" },
      type: "MemberExpression"
    } as never)

    expect(reports).toHaveLength(1)
  })

  it("classifies static and runtime schema compiler inputs in-process", () => {
    const reports: Array<unknown> = []
    const rule = plugin.rules["no-inline-schema-compile"]
    if (P.isUndefined(rule) || !("createOnce" in rule)) {
      throw new Error("Expected the inline schema compile rule to use createOnce")
    }
    const visitors = rule.createOnce({
      cwd: process.cwd(),
      filename: "fixture.ts",
      report: (finding: unknown) => reports.push(finding)
    } as never)
    const identifier = (name: string) => ({ name, type: "Identifier" })
    const member = (object: unknown, property: string) => ({
      computed: false,
      object,
      optional: false,
      property: identifier(property),
      type: "MemberExpression"
    })
    const call = (callee: unknown, args: ReadonlyArray<unknown>) => ({
      arguments: args,
      callee,
      optional: false,
      type: "CallExpression"
    })
    const schemaCall = (method: string, args: ReadonlyArray<unknown>) => call(member(identifier("S"), method), args)

    visitors.before!()
    visitors.ImportDeclaration!({
      importKind: "value",
      source: { type: "Literal", value: "effect/Schema" },
      specifiers: [{ local: identifier("S"), type: "ImportNamespaceSpecifier" }],
      type: "ImportDeclaration"
    } as never)
    visitors.Program!({
      body: [
        {
          declarations: [{ id: identifier("Model"), init: null, type: "VariableDeclarator" }],
          kind: "const",
          type: "VariableDeclaration"
        },
        {
          importKind: "value",
          source: { type: "Literal", value: "./models" },
          specifiers: [{ local: identifier("Models"), type: "ImportNamespaceSpecifier" }],
          type: "ImportDeclaration"
        }
      ],
      sourceType: "module",
      type: "Program"
    } as never)
    visitors.FunctionDeclaration!({} as never)
    const staticArray = schemaCall("decodeSync", [schemaCall("Array", [identifier("Model")])])
    const staticMember = schemaCall("decodeSync", [member(identifier("Models"), "User")])
    const runtimeArray = schemaCall("decodeSync", [schemaCall("Array", [identifier("rowSchema")])])
    const runtimeMember = schemaCall("decodeSync", [member(identifier("input"), "schema")])
    visitors.CallExpression!(staticArray as never)
    visitors.CallExpression!(staticMember as never)
    visitors.CallExpression!(runtimeArray as never)
    visitors.CallExpression!(runtimeMember as never)
    visitors["FunctionDeclaration:exit"]!({} as never)

    expect(reports).toHaveLength(1)
    expect(Result.getOrThrow(decodeReportedNode(reports[0])).node).toBe(staticArray.callee)
  })

  it("follows a returned Effect.gen to its owner in-process", () => {
    const reports: Array<unknown> = []
    const rule = plugin.rules["no-direct-effect-gen-return"]
    if (P.isUndefined(rule) || !("create" in rule)) throw new Error("Expected the Effect.gen rule to use create")
    const visitors = rule.create({ report: (finding: unknown) => reports.push(finding) } as never)
    const effectCall = (name: string, args: ReadonlyArray<unknown> = []) => ({
      arguments: args,
      callee: {
        computed: false,
        object: { name: "Effect", type: "Identifier" },
        property: { name, type: "Identifier" },
        type: "MemberExpression"
      },
      type: "CallExpression"
    })
    const program = { parent: null, type: "Program" }
    const owner = (parent: unknown, generator = false) => ({
      body: { type: "BlockStatement" },
      generator,
      parent,
      type: "FunctionExpression"
    })
    const returned = (parent: unknown) => ({ argument: effectCall("gen"), parent, type: "ReturnStatement" })
    const method = owner({ kind: "method", parent: program, type: "MethodDefinition" })
    const arrow = { body: effectCall("gen"), generator: false, parent: program, type: "ArrowFunctionExpression" }

    visitors.ReturnStatement!(returned({ parent: method, type: "BlockStatement" }) as never)
    visitors.ArrowFunctionExpression!(arrow as never)
    visitors.ArrowFunctionExpression!({ ...arrow, body: { type: "BlockStatement" } } as never)
    visitors.ReturnStatement!(returned(program) as never)
    visitors.ReturnStatement!(returned(owner(program, true)) as never)
    visitors.ReturnStatement!(returned(owner({ kind: "get", type: "Property" })) as never)
    visitors.ReturnStatement!(returned(owner({ kind: "set", type: "MethodDefinition" })) as never)
    visitors.ReturnStatement!(returned(owner(effectCall("fnUntraced"))) as never)
    visitors.ReturnStatement!(returned(owner({ callee: effectCall("fn"), type: "CallExpression" })) as never)

    expect(A.map(reports, (report) => Result.getOrThrow(decodeReportedNode(report)).node)).toEqual([method, arrow])
  })

  it("reads import types and require calls in-process", () => {
    const reports: Array<unknown> = []
    const rule = plugin.rules["no-effect-barrel-reference"]
    if (P.isUndefined(rule) || !("create" in rule)) throw new Error("Expected the barrel rule to use create")
    const visitors = rule.create({ report: (finding: unknown) => reports.push(finding) } as never)
    const literal = (value: string) => ({ type: "Literal", value })
    const call = (name: string, value: string) => ({
      arguments: [literal(value)],
      callee: { name, type: "Identifier" },
      type: "CallExpression"
    })

    visitors.TSImportType!({ source: literal("effect"), type: "TSImportType" } as never)
    visitors.TSImportType!({ source: literal("effect/Effect"), type: "TSImportType" } as never)
    visitors.CallExpression!(call("require", "effect/http") as never)
    visitors.CallExpression!(call("require", "effect/http/HttpClient") as never)
    visitors.CallExpression!(call("load", "effect") as never)

    expect(reports).toHaveLength(2)
  })

  it.layer(OxlintRuns.layer, { timeout: "60 seconds" })((it) => {
    for (const rule of OXLINT_RULES) {
      const { invalid, valid } = OXLINT_SOURCES[rule]

      describe(rule, () => {
        A.forEach(invalid, (testCase, index) => {
          it.effect(`flags invalid case #${index} (${testCase.count} finding(s))`, () =>
            Effect.gen(function* () {
              const { findings, fixedSources } = yield* OxlintRuns
              const id = fixtureId(rule, "invalid", index)
              const found = yield* Effect.fromOption(HashMap.get(findings, id))
              expect(found.length, testCase.scenario).toBe(testCase.count)
              expect(A.every(found, (finding) => finding.ruleId === rule)).toBe(true)

              if (testCase.fixedSource !== undefined) {
                const fixedSource = yield* Effect.fromOption(HashMap.get(fixedSources, id))
                expect(fixedSource).toBe(`${testCase.fixedSource}\n`)
              }
            })
          )
        })

        A.forEach(valid, (testCase, index) => {
          it.effect(`ignores valid case #${index}`, () =>
            Effect.gen(function* () {
              const { findings } = yield* OxlintRuns
              const found = yield* Effect.fromOption(HashMap.get(findings, fixtureId(rule, "valid", index)))
              expect(found.length, testCase.scenario).toBe(0)
            })
          )
        })
      })
    }
  })
})

describe("manual Effect runtimes in tests", () => {
  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("rejects the first runner even in the formerly exempt OIP suite", () =>
      Effect.gen(function* () {
        expect(HashMap.size(MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE)).toBe(0)
        const rows = yield* lintWithRootConfig([
          [
            "apps/oip-web/test/oip-web.test.tsx",
            'import * as Effect from "effect/Effect"\nexport const value = Effect.runSync(Effect.succeed(1))'
          ]
        ])
        expect(rows).toEqual(["apps/oip-web/test/oip-web.test.tsx:2 beep(no-manual-effect-runtime-in-tests) error"])
      })
    )
  )
})

describe("root oxlint config", () => {
  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("requires checked constructors outside test fixtures", () =>
      Effect.gen(function* () {
        const source = "export const opts = { disableChecks: true }"
        const rows = yield* lintWithRootConfig([
          ["packages/x/src/seed.ts", source],
          ["apps/x/src/seed.tsx", source],
          ["packages/x/test/seed.ts", source],
          ["apps/x/src/seed.spec.ts", source]
        ])
        expect(rows).toEqual([
          "apps/x/src/seed.tsx:1 beep(no-unchecked-construction) error",
          "packages/x/src/seed.ts:1 beep(no-unchecked-construction) error"
        ])
      })
    )
  )
  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("limits ambient process and MUI augmentation exceptions to their owning files", () =>
      Effect.gen(function* () {
        const source = yield* Effect.promise(() => import(rootConfigPath))
        const config = yield* S.decodeUnknownEffect(RootOxlintConfig)(source.default)
        const overridesFor = (rule: "no-var" | "import/no-empty-named-blocks") =>
          A.filter(config.overrides, ({ rules }) => P.isNotUndefined(rules?.[rule]))
        expect(config.rules["no-var"]).toBe("error")
        expect(config.rules["import/no-empty-named-blocks"]).toBe("error")
        expect(overridesFor("no-var")).toEqual([
          {
            files: ["packages/foundation/capability/observability/test/fixtures/browser/optional-node.d.ts"],
            rules: { "no-var": "off" }
          }
        ])
        expect(overridesFor("import/no-empty-named-blocks")).toEqual([
          {
            files: ["packages/foundation/ui-system/ui/src/themes/theme.ts"],
            rules: { "import/no-empty-named-blocks": "off" }
          }
        ])
        const rows = yield* lintWithRootConfig([
          ["other/ui/src/themes/theme.ts", 'import type {} from "@mui/material/themeCssVarsAugmentation"'],
          ["other/test/fixtures/browser/optional-node.d.ts", "declare var process: { readonly arch?: string }"]
        ])
        expect(rows).toEqual([
          "other/test/fixtures/browser/optional-node.d.ts:1 eslint(no-var) error",
          "other/ui/src/themes/theme.ts:1 import(no-empty-named-blocks) error"
        ])
      })
    )
  )

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("reports first-line disables with and without a byte order mark, including later suppressions", () =>
      Effect.gen(function* () {
        const rows = yield* lintWithRootConfig([
          ["pkg/src/plain.ts", "// oxlint-disable-line\nexport const x = 1"],
          ["pkg/src/bom.ts", "\uFEFF// oxlint-disable-line\n// @ts-ignore\nexport const x = 1"],
          ["pkg/src/only.ts", "\uFEFF// eslint-disable-line"],
          ["pkg/src/blanket.ts", "/* oxlint-disable */\nexport const x = 1"]
        ])
        expect(A.filter(rows, Str.includes("beep(no-inline-suppression)"))).toEqual([
          "pkg/src/blanket.ts:1 beep(no-inline-suppression) error",
          "pkg/src/bom.ts:1 beep(no-inline-suppression) error",
          "pkg/src/bom.ts:1 beep(no-inline-suppression) error",
          "pkg/src/only.ts:1 beep(no-inline-suppression) error",
          "pkg/src/plain.ts:1 beep(no-inline-suppression) error"
        ])
      })
    )
  )

  it.layer(NodeServices.layer, { timeout: "10 seconds" })((it) =>
    it.effect("enforces the comment rule outside generated files and agent configuration", () =>
      Effect.gen(function* () {
        const source = yield* Effect.promise(() => import(rootConfigPath))
        const config = yield* S.decodeUnknownEffect(RootOxlintConfig)(source.default)
        const relaxed = A.flatMap(config.overrides, ({ files, rules }) => {
          const severity = rules?.["beep/no-comments"]
          return P.isUndefined(severity) ? [] : [{ files, severity }]
        })
        expect(config.rules["beep/no-comments"]).toBe("error")
        expect(relaxed).toEqual([{ files: COMMENT_EXEMPT_PATHS, severity: "off" }])
      })
    )
  )

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("requires canonical Node imports and confines host reads to the runtime and compiler shim", () =>
      Effect.gen(function* () {
        const host = "export const platform = process.platform;"
        const rows = yield* lintWithRootConfig([
          ["pkg/src/platform.ts", host],
          ["pkg/test/arch.test.ts", "export const arch = globalThis.process.arch;"],
          ["tools/other.js", host],
          ["tools/tsgo-shim/tsgo.js", host],
          ["packages/foundation/modeling/utils/src/HostProcess.ts", host],
          ["pkg/src/os.ts", 'import * as NodeOS from "node:os";\nexport const arch = NodeOS.arch();'],
          ["pkg/test/fs.test.ts", 'import { readFile } from "node:fs/promises";\nexport { readFile };'],
          ["pkg/src/fs.ts", 'import * as NodeFSP from "node:fs/promises";\nexport { NodeFSP };']
        ])
        expect(rows).toEqual([
          "pkg/src/os.ts:2 beep(no-global-process-runtime) error",
          "pkg/src/platform.ts:1 beep(no-global-process-runtime) error",
          "pkg/test/arch.test.ts:1 beep(no-global-process-runtime) error",
          "pkg/test/fs.test.ts:1 beep(namespace-node-imports) error",
          "tools/other.js:1 beep(no-global-process-runtime) error"
        ])
      })
    )
  )

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("keeps examples last in test kits and internal tooling", () =>
      Effect.gen(function* () {
        const misplaced =
          "/** Size.\n * **Example** (Read size)\n * ```ts\n * console.log(size)\n * ```\n * Width.\n */\nexport const size = 1;"
        const rows = yield* lintWithRootConfig([
          ["packages/foundation/capability/mcp-kit/src/test/Size.test-kit.ts", misplaced],
          ["packages/tooling/tool/cli/src/internal/Size.ts", misplaced]
        ])
        expect(rows).toEqual([
          "packages/foundation/capability/mcp-kit/src/test/Size.test-kit.ts:1 beep(examples-last) error",
          "packages/tooling/tool/cli/src/internal/Size.ts:1 beep(examples-last) error"
        ])
      })
    )
  )

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("refuses a prose comment and a blanket disable in source, tests, scripts and tools", () =>
      Effect.gen(function* () {
        const prose = "// explains the constant\nexport const x = 1;"
        const rows = yield* lintWithRootConfig([
          ["pkg/src/planted.ts", prose],
          ["pkg/src/planted.tsx", "export const X = () => <div>{/* a note */}</div>;"],
          ["pkg/src/silenced.ts", `export const first = 0;\n/* oxlint-disable */\n${prose}`],
          ["pkg/scripts/planted.ts", prose],
          ["pkg/test/planted.test.ts", prose],
          ["tools/planted.mjs", prose],
          ["pkg/src/allowed.ts", "/** Documents an export. */\nexport const x = 1;"]
        ])
        expect(rows).toEqual([
          "pkg/scripts/planted.ts:1 beep(no-comments) error",
          "pkg/src/planted.ts:1 beep(no-comments) error",
          "pkg/src/planted.tsx:1 beep(no-comments) error",
          "pkg/src/silenced.ts:1 beep(no-comments) error",
          "pkg/src/silenced.ts:1 beep(no-inline-suppression) error",
          "pkg/test/planted.test.ts:1 beep(no-comments) error",
          "tools/planted.mjs:1 beep(no-comments) error"
        ])
      })
    )
  )

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) => {
    it.effect("refuses plain vitest, fast-check and manual runtimes in tests and nowhere else", () =>
      Effect.gen(function* () {
        const imports =
          'import { describe, vi } from "vitest";\nexport {describe, vi}; import fc from "fast-check"; export {fc};'
        const runtime = 'import * as Effect from "effect/Effect";\nEffect.runSync(Effect.void);'
        const rows = yield* lintWithRootConfig([
          ["pkg/test/planted.test.ts", `${imports}\n${runtime}`],
          ["pkg/test/support/planted.ts", imports],
          ["pkg/src/planted.test.tsx", imports],
          ["pkg/src/planted.ts", imports],
          ["pkg/src/planted.spec.mjs", imports],
          [
            "pkg/test/allowed.test.ts",
            'import { it } from "@effect/vitest";\nimport * as fc from "effect/testing/FastCheck";\nimport { vi } from "vitest"; export {it, fc, vi};'
          ]
        ])
        expect(rows).toEqual([
          "pkg/src/planted.spec.mjs:1 eslint(no-restricted-imports) error",
          "pkg/src/planted.spec.mjs:2 eslint(no-restricted-imports) error",
          "pkg/src/planted.test.tsx:1 eslint(no-restricted-imports) error",
          "pkg/src/planted.test.tsx:2 eslint(no-restricted-imports) error",
          "pkg/test/planted.test.ts:1 eslint(no-restricted-imports) error",
          "pkg/test/planted.test.ts:2 eslint(no-restricted-imports) error",
          "pkg/test/planted.test.ts:4 beep(no-manual-effect-runtime-in-tests) error",
          "pkg/test/support/planted.ts:1 eslint(no-restricted-imports) error",
          "pkg/test/support/planted.ts:2 eslint(no-restricted-imports) error"
        ])
      })
    )

    it.effect("refuses every spelling of an effect barrel and accepts the modules behind them", () =>
      Effect.gen(function* () {
        const barrels = A.join(
          [
            'import { Effect } from "effect"; export {Effect};',
            'import * as Http from "effect/http"; export {Http};',
            'import type { Rpc } from "effect/rpc"; export type {Rpc};',
            'export * from "effect/schema";',
            'import Root = require("effect"); export {Root};',
            'export const load = () => import("effect");',
            'export type Program = import("effect").Effect.Effect<void>;',
            'export const legacy = require("effect");',
            'import * as Testing from "effect/ui/html/testing"; export {Testing};',
            'export type Html = import("effect/ui/html").Html;'
          ],
          "\n"
        )
        const modules =
          'import * as Effect from "effect/Effect";\nimport * as Client from "effect/http/HttpClient"; export {Effect, Client};'
        const rows = yield* lintWithRootConfig([
          ["packages/x/src/planted.ts", barrels],
          ["packages/x/src/allowed.ts", modules],
          ["packages/x/test/planted.test.ts", 'import { Effect } from "effect"; export {Effect};'],
          ["apps/x/test/planted.test.ts", 'import { Effect } from "effect"; export {Effect};']
        ])
        expect(rows).toEqual([
          "apps/x/test/planted.test.ts:1 eslint(no-restricted-imports) error",
          "packages/x/src/planted.ts:1 eslint(no-restricted-imports) error",
          "packages/x/src/planted.ts:10 beep(no-effect-barrel-reference) error",
          "packages/x/src/planted.ts:2 eslint(no-restricted-imports) error",
          "packages/x/src/planted.ts:3 eslint(no-restricted-imports) error",
          "packages/x/src/planted.ts:4 eslint(no-restricted-imports) error",
          "packages/x/src/planted.ts:5 eslint(no-restricted-imports) error",
          "packages/x/src/planted.ts:6 eslint(no-restricted-imports) error",
          "packages/x/src/planted.ts:7 beep(no-effect-barrel-reference) error",
          "packages/x/src/planted.ts:8 beep(no-effect-barrel-reference) error",
          "packages/x/src/planted.ts:9 eslint(no-restricted-imports) error",
          "packages/x/test/planted.test.ts:1 eslint(no-restricted-imports) error"
        ])
      })
    )

    it.effect("refuses relative imports of package source in package tests", () =>
      Effect.gen(function* () {
        const rows = yield* lintWithRootConfig([
          [
            "packages/x/test/planted.test.ts",
            'import { a } from "../src/a.ts";\nimport { b } from "../../y/src/b.ts";\nimport { c } from "../src/fixtures/c.ts";\nimport { d } from "./support/../../src/d.ts";\nimport { e } from "./fixtures/../../src"; export {a,b,c,d,e};'
          ],
          ["packages/x/test/support/planted.ts", 'export { a } from "../../src";'],
          [
            "packages/x/test/allowed.test.ts",
            'import { a } from "@beep/x";\nimport { b } from "./support/planted.ts";\nimport { c } from "./fixtures/app/src/main.ts";\nimport { d } from "./src/fixture.ts"; export {a,b,c,d};'
          ],
          [
            "packages/x/test/support/allowed.ts",
            'export { a } from "../fixtures/src/example.ts";\nexport { b } from "../../fixtures/app/src/main.ts";\nexport { c } from "./../fixtures/src/example.ts";'
          ],
          ["packages/x/src/a.ts", 'import { b } from "../src/b.ts"; export {b};']
        ])
        expect(rows).toEqual([
          "packages/x/test/planted.test.ts:1 eslint(no-restricted-imports) error",
          "packages/x/test/planted.test.ts:2 eslint(no-restricted-imports) error",
          "packages/x/test/planted.test.ts:3 eslint(no-restricted-imports) error",
          "packages/x/test/planted.test.ts:4 eslint(no-restricted-imports) error",
          "packages/x/test/planted.test.ts:5 eslint(no-restricted-imports) error",
          "packages/x/test/support/planted.ts:1 eslint(no-restricted-imports) error"
        ])
      })
    )

    it.effect("allows TanStack's generated cast only in the site route tree", () =>
      Effect.gen(function* () {
        const cast = "export const route = {} as any"
        const rows = yield* lintWithRootConfig([
          ["apps/beep-effect-web/generated/routeTree.gen.ts", cast],
          ["apps/beep-effect-web/generated/other.gen.ts", cast],
          ["apps/other/generated/routeTree.gen.ts", cast]
        ])
        expect(rows).toEqual([
          "apps/beep-effect-web/generated/other.gen.ts:1 typescript(no-explicit-any) error",
          "apps/other/generated/routeTree.gen.ts:1 typescript(no-explicit-any) error"
        ])
      })
    )

    it.effect("rejects inline suppressions in agent scripts and generated output", () =>
      Effect.gen(function* () {
        const rows = yield* lintWithRootConfig([
          [".claude/skills/x/scripts/planted.ts", "// @ts-nocheck\nexport const value = 1"],
          [
            "apps/beep-effect-web/generated/routeTree.gen.ts",
            "/* eslint-disable */\n// @ts-nocheck\nexport const routeTree = {}"
          ],
          ["packages/x/src/generated/planted.ts", "// @ts-nocheck\nexport const value = 1"],
          ["packages/x/src/planted.gen.ts", "// @ts-nocheck\nexport const value = 1"],
          ["packages/x/src/clean.gen.ts", "// Generated file\nexport const value = 1"]
        ])
        expect(rows).toEqual([
          ".claude/skills/x/scripts/planted.ts:1 beep(no-inline-suppression) error",
          "apps/beep-effect-web/generated/routeTree.gen.ts:1 beep(no-inline-suppression) error",
          "apps/beep-effect-web/generated/routeTree.gen.ts:1 beep(no-inline-suppression) error",
          "packages/x/src/generated/planted.ts:1 beep(no-inline-suppression) error",
          "packages/x/src/planted.gen.ts:1 beep(no-inline-suppression) error"
        ])
      })
    )

    it.effect("requires scope guards in maintained source outside tests", () =>
      Effect.gen(function* () {
        const source = 'import * as Scope from "effect/Scope";\nexport const task = Scope.make()'
        const rows = yield* lintWithRootConfig([
          ["packages/x/src/open.ts", source],
          ["apps/x/src/open.ts", source],
          ["packages/x/test/open.ts", source]
        ])
        expect(rows).toEqual([
          "apps/x/src/open.ts:2 beep(no-unguarded-scope) error",
          "packages/x/src/open.ts:2 beep(no-unguarded-scope) error"
        ])
      })
    )
    it.effect("requires Record.size for key counts in maintained source and tests", () =>
      Effect.gen(function* () {
        const planted = 'import * as R from "effect/Record";\nexport const count = R.keys({ slot: 1 }).length'
        const rows = yield* lintWithRootConfig([
          ["packages/x/src/count.ts", planted],
          ["packages/x/test/count.test.ts", planted],
          ["packages/x/src/generated/count.ts", planted],
          ["apps/x/src/count.ts", 'import * as R from "effect/Record";\nexport const count = R.size({ slot: 1 })']
        ])
        expect(rows).toEqual([
          "packages/x/src/count.ts:2 beep(no-record-key-count) error",
          "packages/x/test/count.test.ts:2 beep(no-record-key-count) error"
        ])
      })
    )
    it.effect("requires tracing in application and library logger layers while leaving isolated tests alone", () =>
      Effect.gen(function* () {
        const replacement = 'import * as L from "effect/Logger"\nexport const logs = L.layer([])'
        const rows = yield* lintWithRootConfig([
          ["apps/x/src/start.ts", replacement],
          ["packages/x/src/worker.ts", replacement],
          ["packages/x/test/helpers.ts", replacement],
          ["apps/x/src/start.spec.ts", replacement],
          ["apps/x/src/retain.ts", 'import * as L from "effect/Logger"\nexport const logs = L.layer([L.tracerLogger])'],
          [
            "packages/x/src/merge.ts",
            'import { layer } from "effect/Logger"\nexport const logs = layer([], { mergeWithExisting: true })'
          ]
        ])
        expect(rows).toEqual([
          "apps/x/src/start.ts:2 beep(no-dropped-tracer) error",
          "packages/x/src/worker.ts:2 beep(no-dropped-tracer) error"
        ])
      })
    )

    it.effect("rejects cause squashing in application and test-kit source but allows test helpers", () =>
      Effect.gen(function* () {
        const planted = 'import * as C from "effect/Cause"\nexport const flatten = C.squash'
        const rows = yield* lintWithRootConfig([
          ["apps/x/src/main.ts", planted],
          ["packages/tooling/test-kit/test-runner/src/internal/ports.ts", planted],
          ["packages/x/test/helpers.ts", planted],
          ["apps/x/src/main.test.ts", planted],
          ["apps/x/src/main.spec.ts", planted],
          ["apps/x/__tests__/helpers.ts", planted],
          ["apps/x/tests/helpers.ts", planted]
        ])
        expect(rows).toEqual([
          "apps/x/src/main.ts:2 beep(no-cause-squash) error",
          "packages/tooling/test-kit/test-runner/src/internal/ports.ts:2 beep(no-cause-squash) error"
        ])
      })
    )

    it.effect("keeps metric declarations in production catalogs", () =>
      Effect.gen(function* () {
        const planted = 'import * as M from "effect/Metric"\nexport const rows = M.counter("rows")'
        const rows = yield* lintWithRootConfig([
          ["apps/x/src/Rows.service.ts", planted],
          ["packages/x/src/Rows.metrics.ts", planted],
          ["packages/x/src/Rows.metrics.tsx", planted],
          ["packages/x/test/Rows.ts", planted],
          ["packages/x/src/Rows.generated.ts", planted],
          ["packages/x/src/_generated/Rows.ts", planted],
          ["packages/x/generated/Rows.ts", planted]
        ])
        expect(rows).toEqual([
          "apps/x/src/Rows.service.ts:2 beep(metric-placement) error",
          "packages/x/src/Rows.metrics.tsx:2 beep(metric-placement) error"
        ])
      })
    )

    it.effect("checks cause coercion in application and package production sources", () =>
      Effect.gen(function* () {
        const planted = "export const render = (cause: unknown) => String(cause)"
        const rows = yield* lintWithRootConfig([
          ["apps/x/src/render.ts", planted],
          ["apps/x/src/global.ts", "export const render = (cause: unknown) => globalThis.String(cause)"],
          ["apps/x/src/local.ts", "export function render(local, cause) { return local.String(cause) }"],
          ["packages/x/src/render.ts", planted],
          ["packages/x/test/render.ts", planted],
          ["apps/x/src/render.spec.ts", planted],
          ["packages/x/generated/render.ts", planted]
        ])
        expect(rows).toEqual([
          "apps/x/src/global.ts:1 beep(no-cause-coercion) error",
          "apps/x/src/render.ts:1 beep(no-cause-coercion) error",
          "packages/x/src/render.ts:1 beep(no-cause-coercion) error"
        ])
      })
    )

    it.effect("rejects string defects in source, tests and JSDoc at the call site", () =>
      Effect.gen(function* () {
        const planted = 'import * as Effect from "effect/Effect"\nexport const fail = Effect.die("lost")'
        const rows = yield* lintWithRootConfig([
          ["packages/x/src/a.ts", planted],
          ["apps/x/test/b.test.ts", planted],
          ["packages/x/src/generated/c.ts", planted],
          [
            "packages/x/src/d.ts",
            '/**\n * > ~~~ts\n * > import { die as stop } from "effect/Effect"\n * > stop(`bad`)\n * > ~~~\n */\nexport const x = 1'
          ]
        ])
        expect(rows).toEqual([
          "apps/x/test/b.test.ts:2 beep(no-string-defect) error",
          "packages/x/src/a.ts:2 beep(no-string-defect) error",
          "packages/x/src/d.ts:4 beep(no-string-defect) error"
        ])
      })
    )
    it.effect("rejects switches in source, tests and examples at their actual line", () =>
      Effect.gen(function* () {
        const rows = yield* lintWithRootConfig([
          [
            "packages/x/src/a.ts",
            "/**\n * > > ```typescript jsx\n * > > const view = <A/>\n * > > switch (x) { case 1: break }\n * > > ```\n */\nexport const x = 1"
          ],
          ["packages/x/test/b.test.ts", "switch (x) { case 1: break; default: break }"],
          ["packages/x/src/generated/c.ts", "switch (x) { case 1: break; default: break }"]
        ])
        expect(rows).toEqual([
          "packages/x/src/a.ts:4 beep(no-switch) error",
          "packages/x/test/b.test.ts:1 beep(no-switch) error"
        ])
      })
    )
    it.effect("keeps import rules on agent scripts and generated output", () =>
      Effect.gen(function* () {
        const planted =
          'import { Effect } from "effect";\nexport const map = new Map<string, number>();\nexport const run = (n: number) => Effect.gen(function* () { return n; });\nexport const legacy = require("effect");'
        const rows = yield* lintWithRootConfig([
          [".claude/skills/x/scripts/planted.ts", planted],
          ["packages/x/src/generated/planted.ts", planted],
          ["packages/x/src/planted.gen.ts", planted],
          ["packages/x/test/generated/planted.ts", 'export { a } from "../../src";'],
          ["packages/x/scripts/planted.ts", planted]
        ])
        expect(rows).toEqual([
          ".claude/skills/x/scripts/planted.ts:1 eslint(no-restricted-imports) error",
          ".claude/skills/x/scripts/planted.ts:4 beep(no-effect-barrel-reference) error",
          "packages/x/scripts/planted.ts:1 eslint(no-restricted-imports) error",
          "packages/x/scripts/planted.ts:2 eslint(no-restricted-globals) error",
          "packages/x/scripts/planted.ts:3 beep(no-direct-effect-gen-return) error",
          "packages/x/scripts/planted.ts:4 beep(no-effect-barrel-reference) error",
          "packages/x/src/generated/planted.ts:1 eslint(no-restricted-imports) error",
          "packages/x/src/generated/planted.ts:4 beep(no-effect-barrel-reference) error",
          "packages/x/src/planted.gen.ts:1 eslint(no-restricted-imports) error",
          "packages/x/src/planted.gen.ts:4 beep(no-effect-barrel-reference) error",
          "packages/x/test/generated/planted.ts:1 eslint(no-restricted-imports) error"
        ])
      })
    )

    it.effect("refuses native collections, errors, helpers and direct Effect.gen in production source only", () =>
      Effect.gen(function* () {
        const planted = A.join(
          [
            "export const map = new Map<string, number>();",
            "export const seen = new globalThis.Set<string>();",
            'export const failure = () => new Error("x");',
            'export const range = RangeError("x");',
            "export const names = Object.keys({});",
            "export const list = Array.from([]);",
            'export const time = Date.parse("");',
            'import * as Effect from "effect/Effect";',
            "export const run = (n: number) => Effect.gen(function* () { return n; });",
            'export const quoted = (n: number) => Effect["gen"](function* () { return n; });',
            'const gen = "succeed";',
            "export const chosen = (n: number) => Effect[gen](n);"
          ],
          "\n"
        )
        const rows = yield* lintWithRootConfig([
          ["packages/x/src/planted.ts", planted],
          ["packages/x/test/helper.ts", planted],
          ["packages/x/src/planted.test.ts", planted],
          [
            "apps/x/src/types.ts",
            "export type Index = Map<string, Set<string>>;\nexport interface Failure extends Error { readonly cause: Error }"
          ]
        ])
        expect(rows).toEqual([
          "packages/x/src/planted.ts:1 eslint(no-restricted-globals) error",
          "packages/x/src/planted.ts:10 beep(no-direct-effect-gen-return) error",
          "packages/x/src/planted.ts:2 eslint(no-restricted-globals) error",
          "packages/x/src/planted.ts:3 eslint(no-restricted-globals) error",
          "packages/x/src/planted.ts:4 eslint(no-restricted-globals) error",
          "packages/x/src/planted.ts:5 eslint(no-restricted-properties) error",
          "packages/x/src/planted.ts:6 eslint(no-restricted-properties) error",
          "packages/x/src/planted.ts:7 eslint(no-restricted-properties) error",
          "packages/x/src/planted.ts:9 beep(no-direct-effect-gen-return) error"
        ])
      })
    )
  })
})
