/**
 * Map parsed documentation examples to source positions.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array"
import * as Str from "effect/String"

import type { Context } from "@oxlint/plugins"
import { fromMarkdown } from "mdast-util-from-markdown"
import { parseSync } from "oxc-parser"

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

type Inspect = (program: ReturnType<typeof parseSync>["program"]) => ReadonlyArray<number>

const sourceOffsets = function* (
  ends: ReturnType<typeof lineEnds>,
  first: number,
  code: string,
  starts: ReadonlyArray<number>
) {
  const codeEnds = lineEnds(code)
  let line = 0
  for (const start of starts) {
    while (codeEnds[line]! < start) line += 1
    yield ends[first + line]! - (codeEnds[line]! - start)
  }
}

const offsets = function* (value: string, keyword: string, inspect: Inspect) {
  if (!/(`{3,}|~{3,})/u.test(value)) return
  const text = Str.replace(value, /^[ \t]*\*[ \t]?/gmu, "")
  const ends = lineEnds(value)
  for (const { value: code, lang, meta, position } of fences(text)) {
    if (
      position === undefined ||
      !/^(?:[jt]sx?|javascript|typescript)?$/iu.test(lang ?? "") ||
      !Str.includes(code, keyword)
    )
      continue
    yield* sourceOffsets(
      ends,
      position.start.line,
      code,
      inspect(
        parseSync(/^(?:[jt]sx|typescript\s+jsx)\b/iu.test(`${lang} ${meta}`) ? "example.tsx" : "example.ts", code)
          .program
      )
    )
  }
}

/**
 * Report ordered findings from fenced JSDoc examples at their original source positions.
 *
 * **Example** (Skip examples without findings)
 *
 * ```ts
 * import { reportExamples } from "../../src/rules/example-offsets"
 * import type { Context } from "@oxlint/plugins"
 *
 * const empty = (context: Context) => reportExamples({ context, message: "Unexpected switch", keyword: "switch", inspect: () => [] })
 * ```
 *
 * @category utilities
 */
export const reportExamples = ({
  context,
  message,
  keyword,
  inspect
}: {
  readonly context: Context
  readonly message: string
  readonly keyword: string
  readonly inspect: Inspect
}) => {
  const source = context.sourceCode
  for (const comment of source.getAllComments()) {
    if (comment.type !== "Block" || !Str.startsWith(comment.value, "*") || !Str.includes(comment.value, keyword))
      continue
    for (const offset of offsets(comment.value, keyword, inspect)) {
      const start = source.getLocFromIndex(comment.range[0] + 2 + offset)
      context.report({ loc: { start, end: start }, message })
    }
  }
}
