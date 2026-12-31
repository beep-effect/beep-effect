/**
 * Branching in executable code and documented examples.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array"
import * as Str from "effect/String"

import { defineRule } from "@oxlint/plugins"
import { fromMarkdown } from "mdast-util-from-markdown"
import { Visitor, parseSync } from "oxc-parser"

const message = "Use effect/Match for branching. Use Match.exhaustive for a closed set of cases."

type MarkdownNode = ReturnType<typeof fromMarkdown>["children"][number]

const descendants = function* (nodes: ReadonlyArray<MarkdownNode>) {
  const pending = A.reverse(nodes)
  while (pending.length > 0) {
    const node = pending.pop()!
    if ("children" in node) {
      for (const child of A.reverse(node.children)) pending.push(child)
    }
    yield node
  }
}

const exceedsContainerLimit = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))){257}/mu

const fences = function* (text: string) {
  if (exceedsContainerLimit.test(text)) return
  for (const node of descendants(fromMarkdown(text).children)) {
    if (node.type !== "code" || node.position?.start.offset === undefined) continue
    if (/^(`{3,}|~{3,})/u.test(Str.slice(text, node.position.start.offset))) yield node
  }
}

const lineEnds = (text: string) => A.map(A.fromIterable(Str.matchAll(text, /\r\n?|\n|$/gu)), (match) => match.index)

const exampleSwitches = function* (value: string) {
  if (!/(`{3,}|~{3,})/u.test(value)) return
  const text = Str.replace(value, /^[ \t]*\*[ \t]?/gmu, "")
  const ends = lineEnds(value)
  for (const { value: code, lang, meta, position } of fences(text)) {
    if (
      position === undefined ||
      !/^(?:[jt]sx?|javascript|typescript)?$/iu.test(lang ?? "") ||
      !Str.includes(code, "switch")
    )
      continue
    const offsets: Array<number> = []
    const codeEnds = lineEnds(code)
    let line = 0
    new Visitor({
      SwitchStatement(node) {
        while (codeEnds[line]! < node.start) line += 1
        const remaining = codeEnds[line]! - node.start
        offsets.push(ends[position.start.line + line]! - remaining)
      }
    }).visit(
      parseSync(/^(?:[jt]sx|typescript\s+jsx)\b/iu.test(`${lang} ${meta}`) ? "example.tsx" : "example.ts", code).program
    )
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
