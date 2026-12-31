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

import {
  getPropertyName,
  importedCallTarget,
  restrictedModuleMembers,
  toRepoPath,
  unwrapExpression,
  unwrapMemberExpression
} from "./utils.ts"

const maker = S.is(S.Literals(["counter", "gauge", "frequency", "histogram", "summary", "summaryWithTimestamp"]))

const unchecked = S.is(S.Literals(["timer", "CurrentMetricAttributes", "CurrentMetricAttributesKey"]))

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
    const instruments = A.map(
      ["@beep/observability/catalog", "./catalog/Catalog.models.ts", "./Catalog.models.ts"],
      (source) => target(source, "MetricInstrument", "static")
    )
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
        if (node.source.type === "Literal" && node.source.value === "effect/Metric")
          context.report({
            node,
            message: "Use a static effect/Metric import so metric constructors and labels can be checked."
          })
      },
      CallExpression(node) {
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
        const callee = O.getOrUndefined(unwrapMemberExpression(node.callee))
        if (
          callee !== undefined &&
          O.contains(getPropertyName(callee.property), "make") &&
          A.some(instruments, (matches) => O.exists(callee.object, matches))
        )
          report(node)
      }
    }
  }
})
