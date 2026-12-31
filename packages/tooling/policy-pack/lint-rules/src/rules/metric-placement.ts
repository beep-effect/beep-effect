/**
 * Keep metric declarations in dedicated catalogs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import type { AstNode } from "./utils.ts"
import {
  getPropertyName,
  identifierName,
  importedCallTarget,
  literalStringValue,
  restrictedModuleMembers,
  toRepoPath,
  unwrapExpression,
  unwrapMemberExpression
} from "./utils.ts"

const maker = S.is(S.Literals(["counter", "gauge", "frequency", "histogram", "summary", "summaryWithTimestamp"]))

const unchecked = S.is(S.Literals(["timer", "CurrentMetricAttributes", "CurrentMetricAttributesKey"]))

const receiverOf = (name: string) => (node: AstNode) =>
  O.flatMap(unwrapMemberExpression(node), (member) =>
    O.contains(getPropertyName(member.property), name) ? member.object : O.none()
  )

const instrumentCase = (node: AstNode) => O.flatMap(receiverOf("MetricInstrument")(node), receiverOf("cases"))

const bareOptions = (args: ESTree.CallExpression["arguments"]) => {
  if (args[0]?.type === "SpreadElement") return false
  if (args.length < 2) return true
  const options = O.getOrUndefined(unwrapExpression(args[1]))
  return (
    options?.type === "ObjectExpression" &&
    A.every(
      options.properties,
      (field) =>
        field.type === "Property" &&
        (!field.computed || field.key.type === "Literal") &&
        !O.contains(getPropertyName(field.key), "attributes") &&
        !O.contains(getPropertyName(field.key), "__proto__")
    )
  )
}

/**
 * Require metric constructors to live in metric catalogs.
 *
 * **Example** (Verify the rule is registered)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * strictEqual(plugin.rules["metric-placement"]?.meta?.type, "problem")
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Declare metrics in .metrics.ts modules" } },
  create(context) {
    const file = toRepoPath(context.filename, context.cwd)
    const catalog = Str.endsWith(".metrics.ts")(file)
    const boundary = file === "packages/foundation/capability/observability/src/catalog/MetricLabels.ts"
    let checked: ESTree.Node | undefined
    const restricted = (name: string) => maker(name) || unchecked(name) || (name === "withAttributes" && !boundary)
    const scope = (node: ESTree.Node) => context.sourceCode.getScope(node)
    const target = importedCallTarget(scope)
    const sources = [
      "@beep/observability/catalog",
      "./catalog/Catalog.models.ts",
      "../catalog/Catalog.models.ts",
      "./Catalog.models.ts",
      "./catalog/index.ts",
      "../catalog/index.ts"
    ]
    const direct = A.map(sources, (source) => target(source, "MetricInstrument", "static"))
    const unions = A.map(sources, (source) => target(source, "Instrument", "static"))
    const declaresMetric = (node: AstNode) =>
      A.some(direct, (matches) => matches(node)) ||
      O.exists(instrumentCase(node), (owner) => A.some(unions, (matches) => matches(owner)))
    const reportLoad = (node: ESTree.Node) =>
      context.report({
        node,
        message: "Use a static effect/Metric import so metric constructors and labels can be checked."
      })
    const report = (node: ESTree.Node) =>
      context.report({
        node,
        message:
          "Call Metric constructors directly in .metrics.ts without attributes. Use withMetricLabels from @beep/observability/catalog for labels and a histogram instead of timer, which adds time_unit."
      })
    return {
      ...restrictedModuleMembers(scope)("effect/Metric", restricted, (node) => {
        if (checked !== node) report(node)
      }),
      ImportExpression(node) {
        if (O.contains(literalStringValue(node.source), "effect/Metric")) reportLoad(node)
      },
      CallExpression(node) {
        if (
          O.contains(identifierName(node.callee), "require") &&
          O.contains(literalStringValue(node.arguments[0]), "effect/Metric")
        )
          return reportLoad(node)
        if (catalog) {
          const member = O.getOrUndefined(unwrapExpression(node.callee))
          if (
            member?.type === "MemberExpression" &&
            O.exists(getPropertyName(member.property), maker) &&
            bareOptions(node.arguments)
          )
            checked = member
          return
        }
        if (O.exists(receiverOf("make")(node.callee), declaresMetric))
          context.report({ node, message: "Declare the metric instrument in a .metrics.ts module." })
      }
    }
  }
})
