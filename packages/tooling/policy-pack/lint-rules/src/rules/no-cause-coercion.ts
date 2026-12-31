/**
 * Require explicit rendering at failure boundaries.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as O from "effect/Option"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { getPropertyName, isIdentifier, unwrapExpression, unwrapMemberExpression } from "./utils.ts"

const isCause = (node: ESTree.Argument) =>
  isIdentifier(unwrapExpression(node), "cause") ||
  O.exists(unwrapMemberExpression(node), ({ property }) => O.contains(getPropertyName(property), "cause"))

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
        const member = O.getOrUndefined(unwrapMemberExpression(callee))
        if (member === undefined || !O.contains(getPropertyName(member.property), "String")) return
        const receiver = O.getOrUndefined(member.object)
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
