/**
 * Branching in executable code and documented examples.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { defineRule } from "@oxlint/plugins"
import { Visitor } from "oxc-parser"

import { exampleOffsets } from "./example-offsets.ts"

const message = "Use effect/Match for branching. Use Match.exhaustive for a closed set of cases."

/**
 * Refuse switch statements in maintained code and JSDoc examples.
 *
 * **Example** (Check the registered rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["no-switch"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: message } },
  create(context) {
    return {
      SwitchStatement(node) {
        context.report({ node, message })
      },
      Program() {
        for (const offset of exampleOffsets({
          keyword: "switch",
          inspect: (program) => {
            const starts: Array<number> = []
            new Visitor({
              SwitchStatement(node) {
                starts.push(node.start)
              }
            }).visit(program)
            return starts
          }
        })(context.sourceCode)) {
          const start = context.sourceCode.getLocFromIndex(offset)
          context.report({ loc: { start, end: start }, message })
        }
      }
    }
  }
})
