/**
 * Literal string defects in executable code and documented examples.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array"
import * as MutableHashMap from "effect/MutableHashMap"
import * as MutableHashSet from "effect/MutableHashSet"
import * as O from "effect/Option"
import * as P from "effect/Predicate"

import { defineRule } from "@oxlint/plugins"
import type {
  CallExpression,
  Expression,
  ImportDeclaration,
  MemberExpression,
  Node,
  ParamPattern,
  Program
} from "oxc-parser"
import { Visitor } from "oxc-parser"

import { reportExamples } from "./example-offsets.ts"
import { importedCallTarget, makeIdentifierShadowTracker, unwrapExpression } from "./utils.ts"

const message = "Pass a named tagged defect to Effect.die. Use fixtureDefect for unexpected test operations."

const literal = (node: { readonly type: string; readonly value?: unknown }) =>
  node.type === "TemplateLiteral" || (node.type === "Literal" && P.isString(node.value))

const exampleExpression = (node: Expression): Expression => {
  if (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSTypeAssertion" ||
    node.type === "ChainExpression" ||
    node.type === "ParenthesizedExpression"
  )
    return exampleExpression(node.expression)
  return node
}

const stringArgument = (arg: CallExpression["arguments"][number] | undefined) =>
  arg !== undefined && arg.type !== "SpreadElement" && literal(exampleExpression(arg))

const importsDie = (specifier: ImportDeclaration["specifiers"][number]) =>
  specifier.type === "ImportSpecifier" &&
  specifier.importKind !== "type" &&
  specifier.imported.type === "Identifier" &&
  specifier.imported.name === "die"

const bindings = (program: Program) => {
  const namespaces = MutableHashSet.empty<string>()
  const functions = MutableHashSet.empty<string>()
  let explicit = false
  const collect = (statement: ImportDeclaration) => {
    const fromEffect = statement.importKind !== "type" && statement.source.value === "effect/Effect"
    if (A.some(statement.specifiers, (specifier) => specifier.local.name === "Effect")) explicit = true
    if (!fromEffect) return
    for (const specifier of statement.specifiers) {
      const name = specifier.local.name
      if (specifier.type === "ImportNamespaceSpecifier") MutableHashSet.add(namespaces, name)
      if (importsDie(specifier)) MutableHashSet.add(functions, name)
    }
  }
  for (const statement of program.body) {
    if (statement.type === "ImportDeclaration") collect(statement)
  }
  if (!explicit) MutableHashSet.add(namespaces, "Effect")

  return { namespaces, functions }
}

const scopeKey = (node: Node) => `${node.type}:${node.start}`

const scopeVariables = (program: Program) => {
  const declarations = MutableHashMap.empty<string, Array<ParamPattern>>()
  const scopes: A.NonEmptyArray<Array<ParamPattern>> = [[]]
  const blocks: A.NonEmptyArray<Array<ParamPattern>> = [scopes[0]]
  MutableHashMap.set(declarations, scopeKey(program), scopes[0])
  const enter = (body: Node) => {
    const locals: Array<ParamPattern> = []
    MutableHashMap.set(declarations, scopeKey(body), locals)
    scopes.push(locals)
  }
  const enterBlock = (node: Node) => {
    const locals = O.getOrElse(MutableHashMap.get(declarations, scopeKey(node)), A.empty<ParamPattern>)
    MutableHashMap.set(declarations, scopeKey(node), locals)
    blocks.push(locals)
  }
  const leaveBlock = () => {
    blocks.pop()
  }
  const enterFunction = (node: Node & { readonly body: Node | null }) => enter(node.body ?? node)
  const leave = () => {
    scopes.pop()
  }
  const enterIsolatedBlock = (node: Node) => {
    enter(node)
    enterBlock(node)
  }
  const leaveIsolatedBlock = () => {
    leaveBlock()
    leave()
  }
  new Visitor({
    TSDeclareFunction: enterFunction,
    "TSDeclareFunction:exit": leave,
    FunctionDeclaration(node) {
      A.lastNonEmpty(blocks).push(...A.fromNullishOr(node.id))
      enterFunction(node)
    },
    ClassDeclaration(node) {
      A.lastNonEmpty(blocks).push(...A.fromNullishOr(node.id))
    },
    "FunctionDeclaration:exit": leave,
    FunctionExpression: enterFunction,
    "FunctionExpression:exit": leave,
    ArrowFunctionExpression: enterFunction,
    "ArrowFunctionExpression:exit": leave,
    StaticBlock: enterIsolatedBlock,
    "StaticBlock:exit": leaveIsolatedBlock,
    TSModuleBlock: enterIsolatedBlock,
    "TSModuleBlock:exit": leaveIsolatedBlock,
    BlockStatement: enterBlock,
    "BlockStatement:exit": leaveBlock,
    SwitchStatement(node) {
      enterBlock(node)
      for (const branch of node.cases) MutableHashMap.set(declarations, scopeKey(branch), A.lastNonEmpty(blocks))
    },
    "SwitchStatement:exit": leaveBlock,
    ForStatement: enterBlock,
    "ForStatement:exit": leaveBlock,
    ForInStatement: enterBlock,
    "ForInStatement:exit": leaveBlock,
    ForOfStatement: enterBlock,
    "ForOfStatement:exit": leaveBlock,
    VariableDeclaration(node) {
      A.lastNonEmpty(node.kind === "var" ? scopes : blocks).push(
        ...A.map(node.declarations, (declaration) => declaration.id)
      )
    }
  }).visit(program)
  return declarations
}

const dieMember = (call: MemberExpression) =>
  call.computed
    ? call.property.type === "Literal" && call.property.value === "die"
    : call.property.type === "Identifier" && call.property.name === "die"

/**
 * Reject literal strings and templates passed to Effect.die.
 *
 * **Example** (Check the registered rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["no-string-defect"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: message } },
  create(context) {
    const die = importedCallTarget((node) => context.sourceCode.getScope(node))("effect/Effect", "die", "static")
    return {
      CallExpression(node) {
        const arg = O.getOrUndefined(unwrapExpression(node.arguments[0]))
        if (arg === undefined || !literal(arg)) return
        const callee = O.getOrUndefined(unwrapExpression(node.callee))
        if (callee !== undefined && die(callee)) context.report({ node, message })
      },
      Program() {
        reportExamples({
          context,
          message,
          keyword: "die",
          inspect: (program) => {
            const { namespaces, functions } = bindings(program)
            const shadow = makeIdentifierShadowTracker([...namespaces, ...functions])
            const matches = (names: MutableHashSet.MutableHashSet<string>, name: string) =>
              !shadow.isShadowed(name) && MutableHashSet.has(names, name)
            const starts: Array<number> = []
            const variables = scopeVariables(program)
            const enterBody = (node: Node) =>
              shadow.pushScope(O.getOrThrow(MutableHashMap.get(variables, scopeKey(node))))
            new Visitor({
              Program: enterBody,
              "Program:exit": shadow.popScope,
              TSModuleBlock: enterBody,
              "TSModuleBlock:exit": shadow.popScope,
              StaticBlock: enterBody,
              "StaticBlock:exit": shadow.popScope,
              FunctionDeclaration: (node) => shadow.pushScope(node.params),
              "FunctionDeclaration:exit": shadow.popScope,
              FunctionExpression: (node) =>
                shadow.pushScope(node.id !== null ? [node.id, ...node.params] : node.params),
              "FunctionExpression:exit": shadow.popScope,
              ArrowFunctionExpression: (node) => shadow.pushScope(node.params),
              "ArrowFunctionExpression:exit": shadow.popScope,
              ClassExpression: (node) => shadow.pushScope(node.id !== null ? [node.id] : []),
              "ClassExpression:exit": shadow.popScope,
              ForStatement: enterBody,
              "ForStatement:exit": shadow.popScope,
              ForInStatement: enterBody,
              "ForInStatement:exit": shadow.popScope,
              ForOfStatement: enterBody,
              "ForOfStatement:exit": shadow.popScope,
              CatchClause: (node) => shadow.pushScope(node.param === null ? [] : [node.param]),
              "CatchClause:exit": shadow.popScope,
              SwitchCase: enterBody,
              "SwitchCase:exit": shadow.popScope,
              BlockStatement: enterBody,
              "BlockStatement:exit": shadow.popScope,
              CallExpression(node) {
                const arg = node.arguments[0]
                if (!stringArgument(arg)) return
                const call = exampleExpression(node.callee)
                if (call.type === "Identifier") {
                  if (matches(functions, call.name)) starts.push(node.start)
                  return
                }
                if (call.type !== "MemberExpression" || !dieMember(call)) return
                const receiver = exampleExpression(call.object)
                if (receiver.type === "Identifier" && matches(namespaces, receiver.name)) starts.push(node.start)
              }
            }).visit(program)
            return starts
          }
        })
      }
    }
  }
})
