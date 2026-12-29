import * as A from "effect/Array"
import * as O from "effect/Option"
import * as Str from "effect/String"

import { defineRule } from "@oxlint/plugins"

const effectDirective =
  /@effect-diagnostics(?:-next-line)?\s+[a-zA-Z*]+:(?:off|error|warning|message|suggestion|skip-file)\b/giu

const silences =
  /^\s*(?:[*/]+\s*)?(?:fallow-ignore\b|(?:oxlint|eslint)-disable\b|@ts-(?:ignore|nocheck|expect-error)\b)/imu

/**
 * Refuse inline lint, Fallow, coverage, Effect and TypeScript suppressions in owned code.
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
        // hazard: The Effect compiler also reads diagnostic settings inside quoted source text.
        for (const directive of Str.matchAll(effectDirective)(sourceCode.text)) {
          const line = sourceCode.getLocFromIndex(O.getOrThrow(O.fromUndefinedOr(directive.index))).line
          context.report({
            loc: { start, end: start },
            message: `Remove the Effect diagnostic directive on line ${line}. Quoted directives also change compiler checks.`
          })
        }
        const coverageComment =
          /^\s*\*?\s*(?:(?:istanbul|[cv]8|node:coverage)\s+ignore\s+(?:file|if|else|next(?![^\S\r\n]+\d+\b))|node:coverage\s+disable)\b/u
        const coverageRange = /(?:istanbul|[cv]8|node:coverage)[^\S\r\n]+ignore[^\S\r\n]+(?:start|next[^\S\r\n]+\d+)\b/u
        // hazard: The coverage provider reads range markers from raw source lines, including string literals.
        if (coverageRange.test(sourceCode.text)) {
          A.forEach(sourceCode.lines, (text, index) => {
            if (!coverageRange.test(text)) return
            context.report({
              loc: { start, end: start },
              message: `Remove the coverage range on line ${index + 1}. Even quoted markers can hide executable lines.`
            })
          })
        }
        for (const comment of comments) {
          if (!silences.test(comment.value) && !coverageComment.test(comment.value)) continue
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
