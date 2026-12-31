import * as A from "effect/Array"
import * as Match from "effect/Match"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Str from "effect/String"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { getPropertyName, toRepoPath } from "./utils.ts"

const utility = (token: string) => {
  let depth = 0
  let start = 0
  for (let index = 0; index < token.length; index++) {
    if (token[index] === "[") depth++
    if (token[index] === "]") depth--
    if (token[index] === ":" && depth === 0) start = index + 1
  }
  return Str.replace(Str.replace(Str.slice(start)(token), /^!?-?/u, ""), /!$/u, "")
}

const physical = (value: string) =>
  /^(?:(?:scroll-)?[mp][lr]|left|right)-(?:\d+(?:\.\d+)?(?:\/\d+)?|px|auto|full|\[.+\]|\(.+\))$/u.test(value) ||
  /^(?:scroll-)?[mp][lr]-[a-z][a-z0-9-]*$/u.test(value) ||
  /^(?:text|float|clear)-(?:left|right)$/u.test(value) ||
  /^(?:border|rounded)-(?:l|r|tl|tr|bl|br)(?:-.+)?$/u.test(value) ||
  /^\[(?:(?:scroll-)?(?:margin|padding)-(?:left|right)|left|right|border-(?:left|right)(?:-(?:width|color|style))?|border-(?:top|bottom)-(?:left|right)-radius):.+\]$/u.test(
    value
  )

const classKey = (key: string) => /(?:class(?:names?|es)?|styles?|variants?)$/iu.test(key)

const classContainer = (node: ESTree.Node) =>
  Match.value(node).pipe(
    Match.discriminator("type")(
      "JSXAttribute",
      (node) => node.name.type === "JSXIdentifier" && classKey(node.name.name)
    ),
    Match.discriminator("type")(
      "VariableDeclarator",
      (node) => node.id.type === "Identifier" && classKey(node.id.name)
    ),
    Match.discriminator("type")("Property", (node) => O.exists(getPropertyName(node.key), classKey)),
    Match.discriminator("type")("CallExpression", (node) =>
      O.exists(getPropertyName(node.callee), (name) => /^(?:cn|clsx|classNames|cva|twMerge|cx)$/u.test(name))
    ),
    Match.orElse(() => false)
  )

/**
 * Require logical inline directions so controls follow the document's writing direction.
 *
 * **Example** (Locate the direction rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["direction-classes"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Use logical Tailwind utilities in UI class lists" } },
  create(context) {
    const file = toRepoPath(context.filename, context.cwd)
    if (
      !/(?:^|\/)(?:apps\/[^/]+|packages\/(?:foundation\/ui-system\/[^/]+|[^/]+\/web))\/src\/.+\.tsx?$/u.test(file) ||
      /\.(?:test|spec)\.tsx?$/u.test(file)
    )
      return {}
    const hasAncestor = (node: ESTree.Node, matches: (parent: ESTree.Node) => boolean) => {
      for (let parent = node.parent; parent !== null; parent = parent.parent) {
        if (parent.type === "BinaryExpression" && parent.operator !== "+") return false
        if (matches(parent)) return true
      }
      return false
    }
    const containsClasses = (node: ESTree.Node) =>
      classContainer(node) ||
      (node.type === "VariableDeclarator" &&
        A.some(context.sourceCode.getDeclaredVariables(node), (variable) =>
          A.some(variable.references, (ref) => ref.isRead() && hasAncestor(ref.identifier, classContainer))
        ))
    const check = (node: ESTree.Node, value: string) => {
      const tokens = A.filter(Str.split(value, /\s+/u), (token) => physical(utility(token)))
      if (A.isReadonlyArrayEmpty(tokens) || !hasAncestor(node, containsClasses)) return
      for (const token of tokens)
        context.report({
          node,
          message: `Replace ${token} with a logical start or end utility for right-to-left layouts.`
        })
    }
    return {
      Literal(node) {
        if (P.isString(node.value)) check(node, node.value)
      },
      TemplateElement(node) {
        check(node, node.value.raw)
      }
    }
  }
})
