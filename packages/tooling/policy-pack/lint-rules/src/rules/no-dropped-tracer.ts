/**
 * Preserve span events across Effect logger replacements.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as O from "effect/Option"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import type { MaybeNode } from "./utils.ts"
import { getPropertyName, importedCallTarget, isIdentifier, toRepoPath, unwrapExpression } from "./utils.ts"

const peel = (node: MaybeNode) => O.getOrUndefined(unwrapExpression(node))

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
    const layer = target("effect/Logger", "layer", "static")
    const tracer = target("effect/Logger", "tracerLogger", "static")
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
