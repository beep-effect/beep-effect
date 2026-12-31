/**
 * Direct counts of Effect Record keys.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as O from "effect/Option"

import type { ESTree, Scope } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { getPropertyName } from "./utils.ts"

const imported = (scope: Scope | null, name: string, source: string, member: O.Option<string>): boolean => {
  if (scope === null) return false
  const binding = scope.set.get(name)
  if (binding === undefined) return imported(scope.upper, name, source, member)
  return A.some(binding.defs, ({ node, parent }) => {
    if (parent?.type !== "ImportDeclaration" || parent.importKind === "type" || parent.source.value !== source)
      return false
    if (O.isNone(member)) return node.type === "ImportNamespaceSpecifier"
    return (
      node.type === "ImportSpecifier" &&
      node.importKind !== "type" &&
      O.contains(getPropertyName(node.imported), member.value)
    )
  })
}

const isWrite = (node: ESTree.MemberExpression): boolean => {
  const parent = node.parent
  return (
    parent.type === "UpdateExpression" ||
    (parent.type === "UnaryExpression" && parent.operator === "delete") ||
    ((parent.type === "AssignmentExpression" || parent.type === "ForInStatement" || parent.type === "ForOfStatement") &&
      parent.left === node)
  )
}

const direct = (node: ESTree.CallExpression) =>
  !node.optional && node.typeArguments === null && !A.some(node.arguments, (arg) => arg.type === "SpreadElement")

/**
 * Report key arrays used only for their count, including short Effect pipelines.
 *
 * **Example** (Check the rule registration)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * strictEqual(plugin.rules["no-record-key-count"]?.meta?.type, "suggestion")
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "suggestion", docs: { description: "Use Record.size for Effect Record key counts" } },
  create(context) {
    if (
      !A.some(
        context.sourceCode.ast.body,
        (statement) => statement.type === "ImportDeclaration" && statement.source.value === "effect/Record"
      )
    )
      return {}
    const api =
      (source: string, member: string) =>
      (node: ESTree.Node): boolean => {
        if (node.type === "Identifier")
          return imported(context.sourceCode.getScope(node), node.name, source, O.some(member))
        return (
          node.type === "MemberExpression" &&
          !node.optional &&
          !node.computed &&
          node.object.type === "Identifier" &&
          O.contains(getPropertyName(node.property), member) &&
          imported(context.sourceCode.getScope(node.object), node.object.name, source, O.none())
        )
      }
    const keys = api("effect/Record", "keys")
    const length = api("effect/Array", "length")
    const pipe = api("effect/Function", "pipe")
    const keyList = (node: ESTree.Node): boolean => {
      if (node.type !== "CallExpression" || !direct(node)) return false
      const [, stage] = node.arguments
      return stage === undefined
        ? node.arguments.length === 1 && keys(node.callee)
        : node.arguments.length === 2 && keys(stage) && pipe(node.callee)
    }
    const countsKeys = (node: ESTree.CallExpression): boolean => {
      const [input, first, second] = node.arguments
      if (input === undefined || node.arguments.length > 3) return false
      if (first === undefined) return keyList(input) && length(node.callee)
      return (
        pipe(node.callee) && (second === undefined ? keyList(input) && length(first) : keys(first) && length(second))
      )
    }
    const report = (node: ESTree.Node) =>
      context.report({ node, message: "Use Record.size(record) to count the keys." })
    return {
      MemberExpression(node) {
        if (
          node.optional ||
          node.computed ||
          !O.contains(getPropertyName(node.property), "length") ||
          !keyList(node.object)
        )
          return
        if (isWrite(node)) return
        report(node)
      },
      CallExpression(node) {
        if (direct(node) && countsKeys(node)) report(node)
      }
    }
  }
})
