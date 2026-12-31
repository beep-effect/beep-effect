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
    const closes = (id: ESTree.Node, finalizer: ESTree.CallExpression) => {
      const [arg] = finalizer.arguments
      return arg?.type === "Identifier" && declaration(context.sourceCode.getScope(arg), arg.name) === id
    }
    const pipe = api("effect/Function", "pipe")
    const decorators = A.map(["tap", "tapError", "tapCause", "withSpan", "annotateLogs"], (name) =>
      api("effect/Effect", name)
    )
    const preserving = (step: ESTree.Node) =>
      step.type === "CallExpression" && A.some(decorators, (matches) => matches(step.callee))
    const piped = (parent: ESTree.Node, node: ESTree.CallExpression): parent is ESTree.CallExpression =>
      parent.type === "CallExpression" &&
      pipe(parent.callee) &&
      parent.arguments[0] === node &&
      A.every(A.drop(parent.arguments, 1), preserving)
    const acquisition = (node: ESTree.CallExpression): ESTree.CallExpression => {
      const parent = node.parent
      if (piped(parent, node)) return acquisition(parent)
      if (parent.type !== "MemberExpression" || parent.computed || parent.property.name !== "pipe") return node
      const call = parent.parent
      return call.type === "CallExpression" && call.callee === parent && A.every(call.arguments, preserving)
        ? acquisition(call)
        : node
    }
    const fn = api("effect/Effect", "fn")
    const untraced = api("effect/Effect", "fnUntraced")
    const callback = (node: ESTree.Node | undefined) => {
      if (node?.type !== "CallExpression") return node
      const { callee } = node
      return fn(callee) || untraced(callee) || (callee.type === "CallExpression" && fn(callee.callee))
        ? node.arguments[0]
        : node
    }
    const releases = (argument: ESTree.Node | undefined) => {
      const release = callback(argument)
      if (release === undefined) return false
      if (close(release)) return true
      if (release.type !== "ArrowFunctionExpression" && release.type !== "FunctionExpression") return false
      const [param] = release.params
      return param !== undefined && A.some(closed, (finalizer) => closes(param, finalizer))
    }
    const protectedScope = (allocation: ESTree.CallExpression) => {
      const owner = allocation.parent
      if (owner.type === "YieldExpression") {
        const binding = owner.parent
        return (
          binding.type === "VariableDeclarator" &&
          A.some(closed, (finalizer) => closes(binding.id, finalizer) && guarded(finalizer))
        )
      }
      if (owner.type !== "CallExpression" || owner.arguments[0] !== allocation) return false
      if (acquire(owner.callee)) return releases(owner.arguments[1])
      return use(owner.callee) && releases(owner.arguments[2])
    }
    return {
      CallExpression(node) {
        if (make(node.callee)) opened.push(node)
        if (close(node.callee)) closed.push(node)
      },
      "Program:exit"() {
        for (const node of opened)
          if (!protectedScope(acquisition(node)))
            context.report({
              node,
              message: "Prefer Effect.scoped. For a manual scope, guard Scope.close with a finalizer or acquireRelease."
            })
      }
    }
  }
})
