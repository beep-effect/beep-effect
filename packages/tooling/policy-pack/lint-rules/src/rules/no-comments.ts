/**
 * `beep/no-comments`: the comment law as an oxlint rule.
 *
 * **Details**
 *
 * The rule reports every comment {@link classifyComments} calls banned. It
 * visits export anchors, members and functions, so a `// hazard: ` line is
 * placed by the function bodies oxlint walks. One override in
 * `oxlint.config.ts` lists the packages that still hold old comments.
 * Oxlint drops a finding inside the range a disable directive covers, the
 * directive's own line included, so a directive that turns this rule off is
 * reported as an empty range at the start of the file, which no directive
 * covers, and the message names its line.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as R from "effect/Record"

import type { SourceCode, Visitor } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import type { AttachmentIndex, BannedCommentKind, ClassifiedComment, GrammarNode } from "./comment-grammar.ts"
import {
  CommentGrammarInput,
  DeclarationNodeType,
  ExportNodeType,
  FunctionNodeType,
  MemberNodeType,
  SourceComment,
  classifyComments,
  commentLawMessage,
  isBannedCommentKind,
  makeAttachmentIndex
} from "./comment-grammar.ts"

const indexedTypes = A.dedupe(
  A.flatten([ExportNodeType.literals, DeclarationNodeType.literals, MemberNodeType.literals, FunctionNodeType.literals])
)

const findingOf = (sourceCode: SourceCode, comment: ClassifiedComment, kind: BannedCommentKind) => {
  const start = sourceCode.getLocFromIndex(comment.start)
  const message = commentLawMessage(kind)
  if (kind === "law-disable") {
    const fileStart = sourceCode.getLocFromIndex(0)
    return { loc: { start: fileStart, end: fileStart }, message: `${message} It is on line ${start.line}.` }
  }
  return { loc: { start, end: sourceCode.getLocFromIndex(comment.end) }, message }
}

/**
 * Oxlint rule that bans free prose, misplaced warnings, local JSDoc and
 * law-disabling directives.
 *
 * **Example** (Inspect the rule)
 *
 * ```ts
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * console.log(plugin.rules["no-comments"]?.meta?.type) // "problem"
 * ```
 *
 * @category tools
 * @since 0.0.0
 */
export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Ban free prose comments, warnings outside the `// hazard: ` form in a function body, JSDoc on non-exported symbols and directives that disable the law."
    }
  },
  create(context) {
    let index: AttachmentIndex = makeAttachmentIndex({ type: "Program", start: 0, end: 0 })
    const enter = (node: GrammarNode): void => index.enter(node)
    const exit = (node: GrammarNode): void => index.exit(node)
    const tracked = R.fromEntries(
      A.flatMap(indexedTypes, (type) => [
        [type, enter],
        [`${type}:exit`, exit]
      ])
    )
    return {
      ...tracked,
      Program(program) {
        index = makeAttachmentIndex(program)
      },
      "Program:exit"(program) {
        const comments = A.map(context.sourceCode.getAllComments(), (comment) =>
          SourceComment.make({ type: comment.type, value: comment.value, start: comment.start, end: comment.end })
        )
        const attachment = index.result()
        const input = CommentGrammarInput.make({ source: context.sourceCode.text, program, comments, attachment })
        for (const comment of classifyComments(input)) {
          if (!isBannedCommentKind(comment.kind)) continue
          context.report(findingOf(context.sourceCode, comment, comment.kind))
        }
      }
    } as Visitor
  }
})
