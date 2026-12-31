/**
 * Require explicit rendering at failure boundaries.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as O from "effect/Option"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { unwrapExpression } from "./utils.ts"

const namesMember = ({ computed, property }: ESTree.MemberExpression, name: string) => {
  if (!computed) return property.name === name
  const key = O.getOrUndefined(unwrapExpression(property))
  if (key?.type === "TemplateLiteral") return key.expressions.length === 0 && key.quasis[0]?.value.cooked === name
  return key?.type === "Literal" && key.value === name
}

const isCause = (node: ESTree.Argument) =>
  O.exists(unwrapExpression(node), (value) =>
    value.type === "Identifier"
      ? value.name === "cause"
      : value.type === "MemberExpression" && namesMember(value, "cause")
  )

/**
 * Reject direct string coercion of a cause identifier or static cause property.
 *
 * **Example** (Check the diagnostic category)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * strictEqual(plugin.rules["no-cause-coercion"]?.meta?.type, "problem")
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Render causes explicitly in production diagnostics" } },
  create(context) {
    const inspect = (node: ESTree.Argument) => {
      if (isCause(node))
        context.report({
          node,
          message: "Use Cause.pretty for an Effect cause or select a typed diagnostic message before rendering."
        })
    }
    return {
      CallExpression(node) {
        const first = node.arguments[0]
        if (first === undefined) return
        const callee = O.getOrUndefined(unwrapExpression(node.callee))
        if (callee?.type === "Identifier") {
          if (callee.name === "String" && context.sourceCode.isGlobalReference(callee)) inspect(first)
          return
        }
        if (callee?.type !== "MemberExpression" || !namesMember(callee, "String")) return
        const receiver = O.getOrUndefined(unwrapExpression(callee.object))
        if (
          receiver?.type === "Identifier" &&
          receiver.name === "globalThis" &&
          context.sourceCode.isGlobalReference(receiver)
        )
          inspect(first)
      },
      TemplateLiteral(node) {
        if (node.parent.type === "TaggedTemplateExpression" && node.parent.quasi === node) return
        for (const value of node.expressions) inspect(value)
      }
    }
  }
})
