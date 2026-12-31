/**
 * Preserve failure information at production boundaries.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { defineRule } from "@oxlint/plugins"

import { restrictedModuleMembers } from "./utils.ts"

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
    return restrictedModuleMembers((node) => context.sourceCode.getScope(node))(
      "effect/Cause",
      (name) => name === "squash",
      (node) =>
        context.report({
          node,
          message:
            "Use Cause.pretty for full details or firstFailureOrDefect or renderCauseMessage from @beep/utils/Errors for a summary."
        })
    )
  }
})
