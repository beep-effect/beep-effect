/**
 * Branching in executable code and documented examples.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as O from "effect/Option"
import * as Str from "effect/String"

import { defineRule } from "@oxlint/plugins"
import { Visitor, parseSync } from "oxc-parser"

const message = "Use effect/Match for branching. Use Match.exhaustive for a closed set of cases."

const exampleSwitches = function* (value: string) {
  const text = Str.replace(value, /^([ \t]*)\*/gmu, "$1 ")
  for (const fence of Str.matchAll(
    text,
    /^[ \t>]*((`|~)\2{2,})[ \t]*([^\r\n]*)\r?\n([\s\S]*?)^[ \t>]*\1\2*[ \t]*\r?$/gmu
  )) {
    const info = O.getOrThrow(O.fromUndefinedOr(fence[3]))
    const body = O.getOrThrow(O.fromUndefinedOr(fence[4]))
    const code = /^[ \t]*>/u.test(fence[0]) ? Str.replace(body, /(?<=^[ \t>]*)>/gmu, " ") : body
    if (!/^(?:(?:[jt]sx?|javascript|typescript)(?:\s|$)|$)/iu.test(info) || !Str.includes(code, "switch")) continue
    const offsets: Array<number> = []
    const start = O.getOrThrow(O.fromUndefinedOr(fence.index)) + Str.indexOf(fence[0], "\n").pipe(O.getOrThrow) + 1
    new Visitor({
      SwitchStatement(node) {
        offsets.push(start + node.start)
      }
    }).visit(parseSync(/^(?:[jt]sx|typescript\s+jsx)\b/iu.test(info) ? "example.tsx" : "example.ts", code).program)
    yield* offsets
  }
}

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
        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.type !== "Block" || !Str.startsWith(comment.value, "*") || !Str.includes(comment.value, "switch"))
            continue
          for (const offset of exampleSwitches(comment.value)) {
            const start = context.sourceCode.getLocFromIndex(comment.range[0] + 2 + offset)
            context.report({ loc: { start, end: start }, message })
          }
        }
      }
    }
  }
})
