import * as A from "effect/Array"
import * as Str from "effect/String"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { toRepoPath } from "./utils.ts"

type Statement = ESTree.Program["body"][number]

const declaration = (statement: Statement) =>
  statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
    ? statement.declaration
    : statement

const renderFunctions = (statement: Statement) => {
  const item = declaration(statement)
  if (item?.type === "FunctionDeclaration" && item.id !== null) return [{ name: item.id.name, node: item }]
  if (item?.type !== "VariableDeclaration") return []
  return A.flatMap(item.declarations, ({ id, init }) =>
    id.type === "Identifier" && (init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression")
      ? [{ name: id.name, node: init }]
      : []
  )
}

const localProps = (body: ESTree.Program["body"], name: string) =>
  A.some(body, (statement) => {
    const item = declaration(statement)
    return (
      (item?.type === "TSTypeAliasDeclaration" ||
        item?.type === "TSInterfaceDeclaration" ||
        item?.type === "ClassDeclaration") &&
      item.id?.name === name
    )
  })

const familyMember = (stem: string, name: string) =>
  Str.startsWith(stem)(name) && /^[A-Z]/u.test(Str.slice(stem.length)(name))

/**
 * Enforce component family names, single screens and local props in owned UI source.
 *
 * **Example** (Locate the UI naming rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["component-names"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Match React component families and props to their file names" } },
  create(context) {
    const file = toRepoPath(context.filename, context.cwd)
    if (!/(?:^|\/)src\/.+\.tsx$/u.test(file)) return {}
    const base = A.lastNonEmpty(Str.split(file, "/"))
    const match = /^([A-Z][a-zA-Z0-9]*)\.(component|screen)\.tsx$/u.exec(base)
    if (
      match === null &&
      !/(?:^|\/)src\/(?:.*\/)?components\//u.test(file) &&
      !/\.(component|screen)\.tsx$/u.test(base)
    )
      return {}
    const checkProps = (
      body: ESTree.Program["body"],
      name: string,
      node: ESTree.Function | ESTree.ArrowFunctionExpression
    ) => {
      const first = node.params[0]
      if (first === undefined) return
      const param = first.type === "AssignmentPattern" ? first.left : first
      const annotation = "typeAnnotation" in param && param.typeAnnotation?.typeAnnotation
      const props = `${name}Props`
      const text = annotation && Str.replace(/\s+/gu, "")(context.sourceCode.getText(annotation))
      if (!localProps(body, props) || (text !== props && text !== `S.Struct.Type<typeof${props}.fields>`)) {
        context.report({
          node: first,
          message: `Declare ${props} beside ${name} and annotate its props with that type.`
        })
      }
    }
    let topLevel: ReadonlyArray<ESTree.Node> = []
    const checkNested = (name: string, node: ESTree.Node) => {
      if (match?.[2] === "screen" && /^[A-Z]/u.test(name) && !A.some(topLevel, (item) => item === node)) {
        context.report({ node, message: `Move nested component ${name} out of the screen into ${name}.component.tsx.` })
      }
    }
    return {
      FunctionDeclaration(node) {
        if (node.id !== null) checkNested(node.id.name, node)
      },
      VariableDeclarator({ id, init }) {
        if (
          id.type === "Identifier" &&
          (init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression")
        )
          checkNested(id.name, init)
      },
      Program(program) {
        const stem = match?.[1]
        if (stem === undefined) {
          context.report({ node: program, message: "Name the module Name.component.tsx or Name.screen.tsx." })
          return
        }
        const components = A.filter(A.flatMap(program.body, renderFunctions), ({ name }) => /^[A-Z]/u.test(name))
        topLevel = A.map(components, ({ node }) => node)
        if (!A.some(components, ({ name }) => name === stem)) {
          context.report({ node: program, message: `Declare the ${stem} component in ${base}.` })
          return
        }
        for (const { name, node } of components) {
          if (name !== stem && (match?.[2] === "screen" || !familyMember(stem, name))) {
            context.report({ node, message: `Move ${name} to ${name}.component.tsx or its own screen.` })
            continue
          }
          checkProps(program.body, name, node)
        }
      }
    }
  }
})
