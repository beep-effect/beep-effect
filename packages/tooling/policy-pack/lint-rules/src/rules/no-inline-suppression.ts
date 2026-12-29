import * as A from "effect/Array"
import * as O from "effect/Option"

import { defineRule } from "@oxlint/plugins"

const silences = /^\s*(?:[*/]+\s*)?(?:(?:oxlint|eslint)-disable\b|@ts-(?:ignore|nocheck|expect-error)\b)/imu

/**
 * Refuse inline lint and TypeScript suppressions in owned code.
 *
 * **Example** (Locate the suppression rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["no-inline-suppression"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Fix lint and TypeScript violations at their source." } },
  create(context) {
    const { sourceCode } = context
    return {
      Program() {
        const comments = sourceCode.getAllComments()
        // hazard: A first-line disable-line can cover offset zero, while a blanket disable can cover later lines.
        const firstLineDisable = A.findLast(
          comments,
          (comment) =>
            /^\s*(?:oxlint|eslint)-disable-line\b/u.test(comment.value) &&
            sourceCode.getLocFromIndex(comment.start).line === 1
        )
        const start = sourceCode.getLocFromIndex(
          O.match(firstLineDisable, {
            onNone: () => 0,
            onSome: (comment) => comment.end
          })
        )
        for (const comment of comments) {
          if (!silences.test(comment.value)) continue
          const line = sourceCode.getLocFromIndex(comment.start).line
          context.report({
            loc: { start, end: start },
            message: `Remove the suppression on line ${line}. Fix the finding or test a narrow exception in the rule.`
          })
        }
      }
    }
  }
})
