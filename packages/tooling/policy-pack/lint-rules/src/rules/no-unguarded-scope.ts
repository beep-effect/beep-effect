/**
 * Ownership of explicitly allocated Effect scopes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array"

import type { ESTree, Scope } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { importedCallTarget } from "./utils.ts"

const declaration = (scope: Scope | null, name: string): ESTree.Node | undefined => {
  if (scope === null) return undefined
  const variable = scope.set.get(name)
  return variable === undefined ? declaration(scope.upper, name) : variable.identifiers[0]
}

const acquired = (call: ESTree.CallExpression, position: number) => {
  const release = call.arguments[position]
  if (release?.type === "ArrowFunctionExpression" || release?.type === "FunctionExpression") return release.params[0]
  return undefined
}

/**
 * Require an explicit close guarded by an Effect finalizer for each manual scope.
 *
 * **Example** (Check the rule registration)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * strictEqual(plugin.rules["no-unguarded-scope"]?.meta?.type, "problem")
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Guard manually created Effect scopes with a finalizer" } },
  create(context) {
    if (
      !A.some(
        context.sourceCode.ast.body,
        (node) => node.type === "ImportDeclaration" && node.source.value === "effect/Scope"
      )
    )
      return {}
    const api = importedCallTarget((node) => context.sourceCode.getScope(node))
    const make = api("effect/Scope", "make")
    const close = api("effect/Scope", "close")
    const acquire = api("effect/Effect", "acquireRelease")
    const use = api("effect/Effect", "acquireUseRelease")
    const guards = A.map(["ensuring", "onError", "onExit"], (name) => api("effect/Effect", name))
    const opened: Array<ESTree.CallExpression> = []
    const closed: Array<ESTree.CallExpression> = []
    const guarded = (node: ESTree.Node): boolean => {
      if (node.type === "Program") return false
      const parent = node.parent
      if (
        parent.type === "CallExpression" &&
        node === parent.arguments[parent.arguments.length - 1] &&
        A.some(guards, (matches) => matches(parent.callee))
      )
        return true
      return guarded(parent)
    }
    const protectedBy = (allocation: ESTree.CallExpression, finalizer: ESTree.CallExpression) => {
      const [arg] = finalizer.arguments
      if (arg?.type !== "Identifier") return false
      const id = declaration(context.sourceCode.getScope(arg), arg.name)
      if (id === undefined) return false
      const owner = allocation.parent
      if (owner.type === "YieldExpression") {
        const binding = owner.parent
        return binding.type === "VariableDeclarator" && binding.id === id && guarded(finalizer)
      }
      if (owner.type !== "CallExpression" || owner.arguments[0] !== allocation) return false
      if (acquire(owner.callee)) return acquired(owner, 1) === id
      return use(owner.callee) && acquired(owner, 2) === id
    }
    return {
      CallExpression(node) {
        if (make(node.callee)) opened.push(node)
        if (close(node.callee)) closed.push(node)
      },
      "Program:exit"() {
        for (const node of opened)
          if (!A.some(closed, (finalizer) => protectedBy(node, finalizer)))
            context.report({
              node,
              message: "Prefer Effect.scoped. For a manual scope, guard Scope.close with a finalizer or acquireRelease."
            })
      }
    }
  }
})
