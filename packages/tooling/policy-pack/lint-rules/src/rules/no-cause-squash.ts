/**
 * Preserve failure information at production boundaries.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as O from "effect/Option"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { getPropertyName, importedCallTarget, unwrapExpression } from "./utils.ts"

const source = "effect/Cause"

const patternValue = (parent: ESTree.Node) => {
  if (parent.type === "VariableDeclarator") return parent.init
  return parent.type === "AssignmentExpression" || parent.type === "AssignmentPattern" ? parent.right : null
}

/**
 * Reject imports and references that flatten a cause into one opaque value.
 *
 * **Example** (Verify the rule is registered)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * strictEqual(plugin.rules["no-cause-squash"]?.meta?.type, "problem")
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Preserve Effect causes outside tests" } },
  create(context) {
    const target = importedCallTarget((node) => context.sourceCode.getScope(node))
    const squash = target(source, "squash", "static")
    const namespace = target(source)
    const report = (node: ESTree.Node) =>
      context.report({
        node,
        message:
          "Use Cause.pretty for full details or firstFailureOrDefect or renderCauseMessage from @beep/utils/Errors for a summary."
      })
    return {
      ImportDeclaration(node) {
        if (node.source.value !== source || node.importKind === "type") return
        for (const specifier of node.specifiers) {
          if (
            specifier.type === "ImportSpecifier" &&
            specifier.importKind !== "type" &&
            O.contains(getPropertyName(specifier.imported), "squash")
          )
            report(specifier)
        }
      },
      ExportAllDeclaration(node) {
        if (node.source.value === source && node.exportKind !== "type") report(node)
      },
      ExportNamedDeclaration(node) {
        if (node.source?.value !== source || node.exportKind === "type") return
        for (const specifier of node.specifiers) {
          if (specifier.exportKind !== "type" && O.contains(getPropertyName(specifier.local), "squash"))
            report(specifier)
        }
      },
      MemberExpression(node) {
        if (squash(node)) report(node)
      },
      ObjectPattern(node) {
        if (!O.exists(unwrapExpression(patternValue(node.parent)), namespace)) return
        for (const property of node.properties) {
          if (
            property.type === "Property" &&
            (!property.computed || property.key.type === "Literal") &&
            O.contains(getPropertyName(property.key), "squash")
          )
            report(property)
        }
      }
    }
  }
})
