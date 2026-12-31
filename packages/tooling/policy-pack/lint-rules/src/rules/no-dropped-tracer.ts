/**
 * Preserve span events across Effect logger replacements.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as O from "effect/Option"

import type { ESTree, Scope } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import type { MaybeNode } from "./utils.ts"
import {
  getPropertyName,
  importedCallTarget,
  isIdentifier,
  toRepoPath,
  unwrapExpression,
  unwrapMemberExpression
} from "./utils.ts"

const peel = (node: MaybeNode) => O.getOrUndefined(unwrapExpression(node))

const loggerImport = (node: MaybeNode) => {
  const value = peel(node)
  return value?.type === "ImportExpression" && value.source.type === "Literal" && value.source.value === "effect/Logger"
}

const promiseImports = (value: ESTree.CallExpression) => {
  const callee = O.getOrUndefined(unwrapMemberExpression(value.callee))
  const imports = peel(value.arguments[0])
  if (
    callee === undefined ||
    !isIdentifier(callee.object, "Promise") ||
    !O.contains(getPropertyName(callee.property), "all") ||
    imports?.type !== "ArrayExpression"
  )
    return undefined
  return imports
}

const loggerAt = (bindings: ESTree.ArrayPattern, imports: ESTree.ArrayExpression, name: string) => {
  for (const [index, binding] of bindings.elements.entries()) {
    const item = imports.elements[index]
    if (item?.type === "SpreadElement") return false
    if (binding?.type === "Identifier" && binding.name === name) return loggerImport(item)
  }
  return false
}

const lazyLogger = (node: ESTree.Node, name: string) => {
  if (node.type !== "VariableDeclarator") return false
  const init = peel(node.init)
  if (init?.type !== "AwaitExpression") return false
  const value = peel(init.argument)
  if (node.id.type === "Identifier") return loggerImport(value)
  if (node.id.type !== "ArrayPattern" || value?.type !== "CallExpression") return false
  const imports = promiseImports(value)
  if (imports === undefined) return false
  return loggerAt(node.id, imports, name)
}

const boundLogger = (scope: Scope | null, name: string): boolean => {
  if (scope === null) return false
  const binding = scope.set.get(name)
  return binding === undefined
    ? boundLogger(scope.upper, name)
    : A.some(binding.defs, ({ node }) => lazyLogger(node, name))
}

const literalTrue = (node: MaybeNode) => {
  const value = peel(node)
  return value?.type === "Literal" && value.value === true
}

const inherits = (node: MaybeNode) => {
  const options = peel(node)
  if (options?.type !== "ObjectExpression") return false
  let merged = false
  for (const entry of options.properties) {
    if (entry.type === "SpreadElement" || (entry.computed && entry.key.type !== "Literal")) {
      merged = false
    } else if (O.contains(getPropertyName(entry.key), "mergeWithExisting")) {
      merged = literalTrue(entry.value)
    }
  }
  return merged
}

const privateSink = (file: string, elements: ESTree.ArrayExpression["elements"]) => {
  const [first, second] = elements
  if (file === "apps/practice-kg-mcp/src/runtime/Stderr.ts")
    return isIdentifier(O.fromNullishOr(first), "shapeOnlyStderrLogger") && elements.length === 1
  return (
    file === "packages/foundation/capability/cli-kit/src/internal/cliLoggerLayer.ts" &&
    isIdentifier(O.fromNullishOr(first), "spanLogger") &&
    elements.length === 2 &&
    second?.type === "SpreadElement" &&
    isIdentifier(O.some(second.argument), "sinks")
  )
}

/**
 * Require logger layers to preserve trace events outside isolated test programs.
 *
 * **Example** (Check registration)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * strictEqual(plugin.rules["no-dropped-tracer"]?.meta?.type, "problem")
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Keep Effect log events on their spans" } },
  create(context) {
    const target = importedCallTarget((node) => context.sourceCode.getScope(node))
    const loggerMember = (name: string) => {
      const direct = target("effect/Logger", name, "static")
      return (node: ESTree.Node) => {
        if (direct(node)) return true
        if (node.type !== "MemberExpression") return false
        const access = O.getOrUndefined(unwrapMemberExpression(node))
        return (
          access !== undefined &&
          O.contains(getPropertyName(access.property), name) &&
          O.exists(
            access.object,
            (receiver) =>
              receiver.type === "Identifier" && boundLogger(context.sourceCode.getScope(receiver), receiver.name)
          )
        )
      }
    }
    const layer = loggerMember("layer")
    const tracer = loggerMember("tracerLogger")
    const file = toRepoPath(context.filename, context.cwd)
    return {
      CallExpression(node) {
        if (!O.exists(unwrapExpression(node.callee), layer) || inherits(node.arguments[1])) return
        const sinks = peel(node.arguments[0])
        if (
          sinks?.type === "ArrayExpression" &&
          (A.some(sinks.elements, (sink) => O.exists(unwrapExpression(sink), tracer)) ||
            privateSink(file, sinks.elements))
        )
          return
        context.report({
          node,
          message:
            "Preserve span events with Logger.tracerLogger or { mergeWithExisting: true }. Use the dedicated CLI or MCP layer for private records."
        })
      }
    }
  }
})
