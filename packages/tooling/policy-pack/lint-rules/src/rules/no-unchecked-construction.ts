/**
 * Constructor validation boundaries.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as O from "effect/Option"

import type { ESTree, Scope } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { getPropertyName } from "./utils.ts"

const namespace = (scope: Scope | null, name: string, source: string): boolean => {
  if (scope === null) return false
  const binding = scope.set.get(name)
  if (binding === undefined) return namespace(scope.upper, name, source)
  return A.some(
    binding.defs,
    ({ node, parent }) =>
      node.type === "ImportNamespaceSpecifier" &&
      parent?.type === "ImportDeclaration" &&
      parent.importKind === "value" &&
      parent.source.value === source
  )
}

const named = (node: Extract<ESTree.Node, { type: "Property" }>, name: string) =>
  node.key.type === "TemplateLiteral"
    ? node.key.expressions.length === 0 && node.key.quasis[0]?.value.cooked === name
    : (!node.computed || node.key.type === "Literal") && O.contains(getPropertyName(node.key), name)

const transformations = ["makeTransformation", "transform", "transformEffect", "transformOptional"]

const outerArgument = (node: ESTree.Node): ESTree.Node => {
  const parent = node.parent
  if (
    parent?.type === "TSAsExpression" ||
    parent?.type === "TSSatisfiesExpression" ||
    parent?.type === "TSTypeAssertion" ||
    parent?.type === "TSNonNullExpression" ||
    parent?.type === "ParenthesizedExpression"
  )
    return outerArgument(parent)
  return node
}

const decoding = (call: ESTree.CallExpression, options: ESTree.Node, scope: Scope) => {
  const { callee } = call
  if (callee.type !== "MemberExpression" || callee.computed || callee.object.type !== "Identifier") return false
  const member = getPropertyName(callee.property)
  if (O.contains(member, "decodeTo"))
    return call.arguments[1] === options && namespace(scope, callee.object.name, "effect/Schema")
  if (call.arguments[0] !== options) return false
  if (O.contains(member, "decode")) return namespace(scope, callee.object.name, "effect/Schema")
  return (
    O.exists(member, (name) => A.contains(transformations, name)) &&
    namespace(scope, callee.object.name, "effect/SchemaTransformation")
  )
}

/**
 * Require checked construction outside a schema transformation's decode path.
 *
 * **Example** (Check the validation rule)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * strictEqual(plugin.rules["no-unchecked-construction"]?.meta?.type, "problem")
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Keep constructor checks enabled outside schema decoding" } },
  create(context) {
    const inDecode = (node: ESTree.Node): boolean => {
      if (node.type === "Program") return false
      const parent = node.parent
      if (parent.type === "Property" && parent.value === node && named(parent, "decode")) {
        const options = outerArgument(parent.parent)
        const call = options.parent
        if (call?.type === "CallExpression" && decoding(call, options, context.sourceCode.getScope(call))) return true
      }
      return inDecode(parent)
    }
    return {
      Property(node) {
        if (node.parent.type !== "ObjectExpression" || !named(node, "disableChecks") || inDecode(node)) return
        context.report({
          node,
          message: "Keep constructor checks enabled. Decode untrusted values through the schema and handle failures."
        })
      }
    }
  }
})
