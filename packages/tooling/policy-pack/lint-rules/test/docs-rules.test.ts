import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import * as NodePath from "@effect/platform-node/NodePath"
import { describe, expect } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { DocsRuleId, DocsRuleSet } from "@beep/lint-rules/oxlint-docs"
import { it } from "@beep/test-runner"

import { lintOxlintFixtures, lintWithRootConfig } from "./oxlint-harness.ts"

const example = " * **Example** (Read size)\n * ```ts\n * console.log(size)\n * ```\n"
const valid =
  "/** Build a normalized result.\n * @param value - Input value to normalize.\n * @returns Normalized value.\n * @category utilities\n */\nexport function normalize(value: string): string { return value; }"
const cases: ReadonlyArray<{ readonly args: readonly [DocsRuleId, string, string?]; readonly count: number }> = [
  {
    args: [
      "examples-last",
      `/** Size.\n${example} * - **Result** — Width.\n * @category models\n */\nexport const size = 1`
    ],
    count: 1
  },
  {
    args: ["examples-last", `/** Size.\n${example} * **Details**\n * Width.\n${example} */\nexport const size = 1`],
    count: 1
  },
  { args: ["examples-last", `/** Size.\n${example} * A width.\n */\nexport const size = 1`], count: 1 },
  {
    args: [
      "examples-last",
      `/** Size.\n * - **Result** — Width.\n${
        example
      } * **Example** (Print twice)\n * \`\`\`ts\n * console.log(size, size)\n * \`\`\`\n * @deprecated Prefer width\n * in pixels.\n */\nexport const size = 1`
    ],
    count: 0
  },
  {
    args: [
      "examples-last",
      "/** Size.\n * ```ts\n * **Example** (Inside code)\n * ```\n * Width.\n */\nexport const size = 1"
    ],
    count: 0
  },
  { args: ["examples-last", `/** Size.\n${example}${example} * Trailing body.\n */\nexport const size = 1`], count: 1 },
  {
    args: [
      "examples-last",
      `/** Size.\n${example} * **Example** (Read again)\n * A caption.\n * \`\`\`ts\n * console.log(size)\n * \`\`\`\n * @category models\n */\nexport const size = 1`
    ],
    count: 0
  },
  {
    args: [
      "examples-last",
      "/** Size.\n * **Example** (Read)\n * ````ts\n * size\n * ````\n * Width.\n */\nexport const size = 1"
    ],
    count: 1
  },
  {
    args: [
      "examples-last",
      "/** Size.\n * **Example** (Read)\n * ~~~ts\n * size\n * ~~~~\n * Width.\n */\nexport const size = 1"
    ],
    count: 1
  },
  {
    args: [
      "examples-last",
      "/** Size.\n * **Example** (Read)\n * ````md\n * ```\n * ~~~~\n * ````ts\n * Still code.\n * ````\n */\nexport const size = 1"
    ],
    count: 0
  },
  { args: ["declaration-tags", "export interface Entry {\n/** @internal */\nread(): void\n}"], count: 1 },
  { args: ["declaration-tags", "export class Entry {\n/** @since 1.0.0 */\nvalue = 1\n}"], count: 1 },
  {
    args: [
      "declaration-tags",
      "/** @param input - Value. */\nexport function read(input: number): number\nexport function read(input: number) { return input }"
    ],
    count: 1
  },
  { args: ["declaration-tags", valid], count: 2 },
  { args: ["declaration-tags", "/** @internal */\nexport const secret = 1"], count: 1 },
  { args: ["declaration-tags", "/** @since 0.0.0 */\nexport type Size = number"], count: 1 },
  { args: ["declaration-tags", "/** @defaultValue 42 */\nexport const size = 42"], count: 1 },
  {
    args: [
      "declaration-tags",
      "/** @packageDocumentation\n * @since 1.2.0\n */\n/** @category models */\nexport type Name = string"
    ],
    count: 0
  },
  {
    args: [
      "declaration-tags",
      "import './setup'\n/** @packageDocumentation\n * @since 0.0.0\n */\nexport const value = 1"
    ],
    count: 2
  },
  {
    args: [
      "declaration-tags",
      "/** Read {@link size}.\n * @category models\n * @default 42\n * @deprecated Use size.\n * @see size for details\n */\nexport const legacy = 42"
    ],
    count: 0
  },
  { args: ["tsdoc-syntax", "/** Default size.\n * @default 42\n */\nexport const size = 42"], count: 0 },
  { args: ["require-jsdoc", "export class Store { constructor() {} private hide() {} read() {} }"], count: 2 },
  { args: ["require-jsdoc", "function internal() {} export { internal };"], count: 1 },
  { args: ["require-jsdoc", "function hidden() {}"], count: 0 },
  { args: ["require-jsdoc", valid], count: 0 },
  { args: ["require-jsdoc", "export type Value = string; export interface Row {} export const id = 1;"], count: 3 },
  { args: ["informative-docs", "/** The user id. */\nexport const userId = 1;"], count: 1 },
  {
    args: [
      "informative-docs",
      "/** Computes user identity.\n * @param userId User id.\n */\nfunction identity(userId: string) {}"
    ],
    count: 1
  },
  { args: ["informative-docs", valid], count: 0 },
  {
    args: [
      "no-blank-block-descriptions",
      "/**\n *\n * Computes a value.\n * @category utilities\n */\nexport const compute = 1;"
    ],
    count: 1
  },
  { args: ["no-blank-block-descriptions", valid], count: 0 },
  {
    args: [
      "check-tag-names",
      "/** Compute a value.\n * @invented nonsense\n * @return Result\n */\nexport const value = 1;"
    ],
    count: 2
  },
  {
    args: [
      "check-tag-names",
      "/** Compute a value.\n * @effects cache\n * @domain values\n * @since 0.1.0\n */\nexport const value = 1;"
    ],
    count: 0
  },
  {
    args: [
      "check-param-names",
      "/** Normalize input.\n * @param wrong - Input value.\n */\nexport function normalize(value: string) {}"
    ],
    count: 1
  },
  {
    args: [
      "check-param-names",
      "/** Normalize input.\n * @param value - Input value.\n * @param value - Duplicate.\n */\nexport function normalize(value: string) {}"
    ],
    count: 1
  },
  {
    args: [
      "check-param-names",
      "/** Normalize input.\n * @param bag - Input object.\n */\nexport function normalize({ value }: { value: string }) {}"
    ],
    count: 0
  },
  { args: ["check-param-names", valid], count: 0 },
  { args: ["require-category-tag", "/** Build a value. */\nexport const build = 1;"], count: 1 },
  { args: ["require-category-tag", "/** Build a value. */\nexport default function build() {}"], count: 1 },
  { args: ["require-category-tag", valid], count: 0 },
  { args: ["tsdoc-syntax", "/** Build a value.\n * @unknownTag nonsense\n */\nexport const value = 1;"], count: 1 },
  { args: ["tsdoc-syntax", valid], count: 0 },
  {
    args: ["tsdoc-syntax", "/** Build a value.\n * @domain values\n * @provides value\n */\nexport const value = 1;"],
    count: 0
  },
  { args: ["require-param", "/** Normalize input. */\nfunction normalize(value: string) {}"], count: 1 },
  {
    args: [
      "require-param-description",
      "/** Normalize input.\n * @param value\n */\nfunction normalize(value: string) {}"
    ],
    count: 1
  },
  {
    args: ["require-returns", "/** Normalize input. */\nfunction normalize(value: string): string { return value; }"],
    count: 1
  },
  {
    args: [
      "check-tag-names",
      "/** Compute a value.\n * @defaultValue 1\n * @since 0.1.0\n */\nexport const value = 1;"
    ],
    count: 0
  },
  {
    args: ["require-returns", "/** Normalize input. */\nfunction normalize(value) { return(value); }"],
    count: 1
  },
  {
    args: [
      "require-returns",
      "/** Normalize input. */\nfunction normalize(value) { if (value) return;\n  log(value); }"
    ],
    count: 0
  },
  {
    args: [
      "require-returns-description",
      "/** Normalize input.\n * @returns\n */\nfunction normalize(): string { return ''; }"
    ],
    count: 1
  },
  { args: ["require-description", "/** @category utilities */\nexport function value() {}"], count: 1 },
  {
    args: [
      "require-description",
      '/** @category models */\nexport const Port = S.Number.pipe($I.annoteSchema("Port", { description: "A TCP port." }));\n/** @category models */\nexport type Port = typeof Port.Type;\nexport declare namespace Port {\n  /** @category models */\n  export type Encoded = number;\n}'
    ],
    count: 0
  },
  {
    args: [
      "require-description",
      '/** @category models */\nexport class Job extends S.Class<Job>($I`Job`)({}, $I.annote("models/Job", { description: "A queued job." })) {}'
    ],
    count: 0
  },
  {
    args: [
      "require-description",
      '/** @category models */\nexport const Port = S.Number.pipe($I.annoteSchema("Host", { description: "A host." }));\n/** @category models */\nexport type Port = typeof Port.Type;'
    ],
    count: 1
  },
  {
    args: [
      "require-description",
      '/** @category models */\nexport const Port = S.Number.pipe($I.annoteSchema("Port", { title: "Port" }));\n/** @category models */\nexport type Port = typeof Port.Type;'
    ],
    count: 1
  },
  { args: ["match-description", "/** Value. */\nfunction value() {}"], count: 1 },
  { args: ["require-file-overview", "export const value = 1;", "src/index.ts"], count: 1 },
  {
    args: [
      "check-param-names",
      "/** Normalize input.\n * @param bag.value - Nested field.\n * @param bag - Input bag.\n */\nfunction normalize(bag: object) {}"
    ],
    count: 1
  },
  {
    args: [
      "check-param-names",
      "/** Service contract. */\ninterface Store {\n/** Load a value.\n * @param wrong - Input key.\n */\nload(key: string): string;\n}"
    ],
    count: 1
  },
  { args: ["require-jsdoc", "/**bad*/\nexport function bad() {}"], count: 1 },
  { args: ["require-jsdoc", "/** Build a result. */\n\nexport function bad() {}"], count: 1 },
  {
    args: [
      "require-jsdoc",
      "/** Build a result. */\nexport function build(value: string): string;\nexport function build(value: string) { return value; }"
    ],
    count: 0
  },
  { args: ["require-jsdoc", "function hidden() {} export { hidden } from './other';"], count: 0 },
  { args: ["require-jsdoc", "/** Build a result. */ /* ordinary comment */\nexport function bad() {}"], count: 1 },
  {
    args: [
      "require-jsdoc",
      "/** Build a result. */\nfunction value() {} export { value }; function hiddenOwner() { function value() {} }"
    ],
    count: 0
  },
  { args: ["require-jsdoc", "/** Build a result container. */\nexport const Store = class { read() {} };"], count: 1 }
]
const fixtureId = (index: number): string => `fixture ${index}`

class DocsFindings extends Context.Service<DocsFindings, Effect.Success<ReturnType<typeof lintOxlintFixtures>>>()(
  "@beep/lint-rules/test/docs-rules.test/DocsFindings"
) {
  static readonly layer = Layer.effect(
    DocsFindings,
    lintOxlintFixtures(
      A.map(cases, ({ args: [rule, source, filename] }, index) => ({ id: fixtureId(index), rule, source, filename }))
    )
  ).pipe(Layer.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)))
}

describe("documentation rules through oxlint", { concurrent: false }, () => {
  it.layer(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer), { timeout: "60 seconds" })((it) =>
    it.effect("enforces declaration tags in new workspaces through the documentation config", () =>
      Effect.gen(function* () {
        const invalid = "/** @internal */\nexport const value = 1"
        const rows = yield* lintWithRootConfig(
          [
            ["apps/new/test/view.test.tsx", invalid],
            ["packages/new/domain/src/docs/internal/test/Probe.test-kit.ts", invalid],
            ["packages/new/domain/src/public.d.ts", "/** @internal */\nexport declare const value: number"],
            ["packages/new/domain/src/valid.ts", "/** @category models */\nexport const value = 1"],
            ["packages/tooling/library/new/scripts/probe.ts", invalid],
            ["root.config.ts", invalid],
            ["tools/new/entry.mjs", invalid]
          ],
          "docs"
        )
        expect(rows).toEqual([
          "apps/new/test/view.test.tsx:1 beep(declaration-tags) error",
          "packages/new/domain/src/docs/internal/test/Probe.test-kit.ts:1 beep(declaration-tags) error",
          "packages/new/domain/src/public.d.ts:1 beep(declaration-tags) error",
          "packages/tooling/library/new/scripts/probe.ts:1 beep(declaration-tags) error",
          "root.config.ts:1 beep(declaration-tags) error",
          "tools/new/entry.mjs:1 beep(declaration-tags) error"
        ])
      })
    )
  )
  it("accepts existing rule sets and validates an explicit example severity", () => {
    const rules = Record.map(DocsRuleId.omit(["examples-last"]).Enum, () => "error")
    const decode = S.decodeUnknownResult(DocsRuleSet)
    assertTrue(Result.isSuccess(decode({ rules })))
    assertTrue(Result.isSuccess(decode({ rules: { ...rules, "examples-last": "warn" } })))
    assertTrue(Result.isFailure(decode({ rules: { ...rules, "examples-last": "invalid" } })))
  })
  it("models finite identifiers and rejects invalid rule-set input", () => {
    expect(S.is(DocsRuleId)("check-param-names")).toBe(true)
    expect(S.is(DocsRuleId)("unknown-rule")).toBe(false)
    S.decodeUnknownResult(DocsRuleSet)({ rules: { "require-jsdoc": "invalid" } }).pipe(Result.isFailure, assertTrue)
  })
  it.layer(DocsFindings.layer, { timeout: "60 seconds" })((it) => {
    for (const [index, fixture] of A.map(cases, (fixture, index): readonly [number, (typeof cases)[number]] => [
      index,
      fixture
    ])) {
      it.effect(`${fixture.args[0]} fixture ${index}: ${fixture.count} findings`, () =>
        Effect.gen(function* () {
          const docsFindings = yield* DocsFindings
          const findings = yield* Effect.fromOption(HashMap.get(docsFindings, fixtureId(index)))
          expect(findings).toHaveLength(fixture.count)
        })
      )
    }
  })
})
