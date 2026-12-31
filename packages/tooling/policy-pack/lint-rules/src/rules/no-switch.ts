/**
 * Branching in executable code and documented examples.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Str from "effect/String"

import { defineRule } from "@oxlint/plugins"
import { Visitor, parseSync } from "oxc-parser"

const message = "Use effect/Match for branching. Use Match.exhaustive for a closed set of cases."

const openingFence = (raw: string, offset: number) => {
  const prefix = /^(?:[ \t>]|(?:[-*+]|\d{1,9}[.)])[ \t])*/u.exec(raw)![0]
  const line = Str.slice(raw, prefix.length)
  const marker = /^(`{3,}|~{3,})/u.exec(line)?.[0]
  return marker === undefined
    ? undefined
    : { marker, info: Str.trim(Str.slice(line, marker.length)), start: offset, quoted: Str.includes(prefix, ">") }
}

const fences = function* (value: string) {
  const text = Str.replace(value, /^([ \t]*)\*/gmu, "$1 ")
  let open: ReturnType<typeof openingFence>
  let offset = 0
  for (const raw of Str.split(text, "\n")) {
    const start = offset
    offset += raw.length + 1
    const line = Str.trim(Str.replace(raw, /^[ \t>]*/u, ""))
    if (open === undefined) {
      open = openingFence(raw, offset)
    } else if (Str.startsWith(line, open.marker) && /^(`+|~+)$/u.test(line)) {
      yield { ...open, body: Str.slice(text, open.start, start) }
      open = undefined
    }
  }
  if (open !== undefined) yield { ...open, body: Str.slice(text, open.start) }
}

const exampleSwitches = function* (value: string) {
  for (const { body, info, start, quoted } of fences(value)) {
    const code = quoted ? Str.replace(body, /(?<=^[ \t>]*)>/gmu, " ") : body
    if (!/^(?:(?:[jt]sx?|javascript|typescript)(?:\s|$)|$)/iu.test(info) || !Str.includes(code, "switch")) continue
    const offsets: Array<number> = []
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
