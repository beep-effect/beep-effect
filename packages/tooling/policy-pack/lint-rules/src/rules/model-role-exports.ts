import * as A from "effect/Array"
import * as Match from "effect/Match"
import * as O from "effect/Option"
import * as Str from "effect/String"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import {
  ImportBinding,
  classifyImportSpecifier,
  getPropertyName,
  identifierName,
  literalStringValue,
  toRepoPath,
  unwrapExpression,
  unwrapMemberExpression
} from "./utils.ts"

type Statement = ESTree.Program["body"][number]

const importsFrom = (body: ESTree.Program["body"], source: string) =>
  A.flatMap(body, (statement) =>
    statement.type === "ImportDeclaration" && statement.importKind !== "type" && statement.source.value === source
      ? A.getSomes(A.map(statement.specifiers, classifyImportSpecifier))
      : []
  )

const factoryName = (bindings: ReadonlyArray<ImportBinding>, callee: ESTree.Expression | ESTree.PrivateIdentifier) =>
  A.findFirst(bindings, (binding) => {
    if (binding.kind === "named")
      return O.contains(O.flatMap(unwrapExpression(callee), identifierName), binding.local)
        ? O.some(binding.imported)
        : O.none()
    return O.flatMap(unwrapMemberExpression(callee), (member) =>
      O.contains(O.flatMap(member.object, identifierName), binding.local) ? getPropertyName(member.property) : O.none()
    )
  })

const declarationOf = (statement: Statement) =>
  statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
    ? statement.declaration
    : statement

const namespacePattern = (pattern: ESTree.BindingPattern): ReadonlyArray<ImportBinding> => {
  if (pattern.type === "Identifier") return [ImportBinding.cases.namespace.make({ local: pattern.name })]
  if (pattern.type !== "ObjectPattern") return []
  return A.getSomes(
    A.map(pattern.properties, (property) => {
      if (property.type !== "Property" || property.value.type !== "Identifier") return O.none()
      const local = property.value.name
      const key = property.computed ? literalStringValue(property.key) : getPropertyName(property.key)
      return O.map(key, (imported) => ImportBinding.cases.named.make({ local, imported }))
    })
  )
}

const aliasBindings = (bindings: ReadonlyArray<ImportBinding>, { id, init }: ESTree.VariableDeclarator) => {
  if (init === null) return []
  const name = O.flatMap(unwrapExpression(init), identifierName)
  if (A.some(bindings, (binding) => binding.kind !== "named" && O.contains(name, binding.local)))
    return namespacePattern(id)
  if (id.type !== "Identifier") return []
  return O.toArray(
    O.map(factoryName(bindings, init), (imported) => ImportBinding.cases.named.make({ local: id.name, imported }))
  )
}

const bindingsFrom = (body: ESTree.Program["body"], source: string) => {
  const bindings = importsFrom(body, source)
  if (A.isReadonlyArrayEmpty(bindings)) return bindings
  for (const statement of body) {
    const node = declarationOf(statement)
    if (node?.type !== "VariableDeclaration" || node.kind !== "const") continue
    for (const declaration of node.declarations) bindings.push(...aliasBindings(bindings, declaration))
  }
  return bindings
}

const classFactory = (statement: Statement) => {
  const node = declarationOf(statement)
  if (node?.type !== "ClassDeclaration") return O.none()
  const base = unwrapExpression(node.superClass)
  if (O.isNone(base) || base.value.type !== "CallExpression") return O.none()
  const { callee, arguments: args } = base.value
  return O.some({ node, callee, args })
}

const exportsLocal = (body: ESTree.Program["body"], statement: Statement, local: string, name: string) =>
  (statement.type === "ExportNamedDeclaration" && local === name) ||
  A.some(
    body,
    (item) =>
      item.type === "ExportNamedDeclaration" &&
      item.source === null &&
      item.exportKind !== "type" &&
      A.some(
        item.specifiers,
        (specifier) =>
          specifier.exportKind !== "type" &&
          O.contains(getPropertyName(specifier.local), local) &&
          O.contains(getPropertyName(specifier.exported), name)
      )
  )

const bindsHandler = (pattern: ESTree.BindingPattern, exported: (local: string) => boolean): boolean =>
  Match.value(pattern).pipe(
    Match.discriminator("type")("Identifier", (pattern) => exported(pattern.name)),
    Match.discriminator("type")("AssignmentPattern", (pattern) => bindsHandler(pattern.left, exported)),
    Match.discriminator("type")("ObjectPattern", (pattern) =>
      A.some(pattern.properties, (property) =>
        bindsHandler(property.type === "RestElement" ? property.argument : property.value, exported)
      )
    ),
    Match.discriminator("type")("ArrayPattern", (pattern) =>
      A.some(
        pattern.elements,
        (element) =>
          element !== null && bindsHandler(element.type === "RestElement" ? element.argument : element, exported)
      )
    ),
    Match.exhaustive
  )

const hasHandler = (body: ESTree.Program["body"], name: string) =>
  A.some(body, (statement) => {
    const node = declarationOf(statement)
    if (node?.type === "FunctionDeclaration" && node.id !== null)
      return exportsLocal(body, statement, node.id.name, name)
    return (
      node?.type === "VariableDeclaration" &&
      A.some(
        node.declarations,
        ({ id, init }) => init !== null && bindsHandler(id, (local) => exportsLocal(body, statement, local, name))
      )
    )
  })

const isService = (services: ReturnType<typeof bindingsFrom>, callee: ESTree.CallExpression["callee"]) =>
  O.contains(factoryName(services, callee.type === "CallExpression" ? callee.callee : callee), "Service")

const domainFactory = (domain: ReturnType<typeof bindingsFrom>, callee: ESTree.CallExpression["callee"]) =>
  callee.type === "CallExpression"
    ? O.filter(factoryName(domain, callee.callee), (name) => name === "RequestContext")
    : factoryName(domain, callee)

const singleBlocks: ReadonlyArray<string> = [
  "Api",
  "RequestContext",
  "View",
  "Query",
  "Projection",
  "Stream",
  "Policy",
  "Saga",
  "Rewrite",
  "Compaction"
]

const domainBlocks = [...singleBlocks, "Aggregate", "Decision", "Model"]
const sliceBlocks = [...domainBlocks, "ExternalSystem", "Command", "Event", "Relation", "Rejection"]
const suffixFor = (maker: string) => (maker === "RequestContext" ? "context" : Str.toLowerCase(maker))

const moduleBlocks = (body: ESTree.Program["body"]) => {
  const domain = bindingsFrom(body, "@alchemy.run/domain")
  const services = bindingsFrom(body, "effect/Context")
  return A.getSomes(
    A.map(body, (statement) =>
      O.flatMap(classFactory(statement), ({ node, callee, args }) =>
        O.map(isService(services, callee) ? O.some("Context.Service") : domainFactory(domain, callee), (maker) => ({
          maker,
          node,
          tag: O.getOrElse(literalStringValue(args[0]), () => node.id?.name ?? "Block")
        }))
      )
    )
  )
}

type Block = ReturnType<typeof moduleBlocks>[number]

const singleBlockErrors = (kind: string, blocks: ReadonlyArray<Block>, program: ESTree.Program) => {
  const expected =
    kind === "external" ? O.some("ExternalSystem") : A.findFirst(singleBlocks, (maker) => suffixFor(maker) === kind)
  if (O.isNone(expected)) return []
  const owner = expected.value
  const declarations = A.filter(blocks, ({ maker }) => maker === owner)
  const message = `Declare exactly one Domain.${owner} in a .${kind} file.`
  const errors: Array<{ node: ESTree.Program | Block["node"]; message: string }> = A.matchLeft(declarations, {
    onEmpty: () => [{ node: program, message }],
    onNonEmpty: (_, duplicates) => A.map(duplicates, ({ node }) => ({ node, message }))
  })
  A.forEach(blocks, ({ node, maker }) => {
    if (maker === "Rejection" && owner === "Saga") return
    if (A.contains(["Context.Service", "Relation", "Rejection"], maker))
      errors.push({ node, message: `Move ${maker} out of the .${kind} file.` })
  })
  return errors
}

const deciderError = (owner: string | undefined, first: O.Option<Block>, block: Block) => {
  if (owner === undefined) return undefined
  const { maker } = block
  if (maker === owner && O.exists(first, (original) => original !== block)) return `Keep one ${owner} per file.`
  if (maker === "Rejection" && O.isNone(first))
    return "Move this rejection to a .rejection.ts file or beside its decider."
  if (maker === "Context.Service") return "Move the Context.Service port to its own .port.ts file."
  if (maker === "Relation") return `Move Domain.${maker} out of this ${owner} file.`
  return undefined
}

/**
 * Check the public roles and literal tags of Alchemy command and event classes.
 *
 * **Details**
 *
 * Checks placement of deciders, read models, workflows and external systems in slice source.
 * Reads direct named and namespace imports. Contract declarations leave decision
 * and evolution handlers to the domain. A command can carry its own events.
 *
 * **Example** (Find the role check)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["model-role-exports"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Check Alchemy block placement and command and event exports" } },
  create(context) {
    const file = toRepoPath(context.filename, context.cwd)
    const match = /(?:^|\/)packages\/[^/]+\/(domain|contract|host|web|local)\/src\/.+\.(?:[cm]?ts|tsx)$/u.exec(file)
    if (match === null) return {}
    const [, layer] = match
    const filename = A.lastNonEmpty(Str.split(file, "/"))
    const extension = A.lastNonEmpty(Str.split(filename, "."))
    const base = Str.slice(0, -(extension.length + 1))(filename)
    if (/\.(?:test|spec|d)$/u.test(base)) return {}
    if (A.contains(["host", "web", "local"], layer)) {
      return {
        Program(program) {
          for (const { maker, node } of moduleBlocks(program.body)) {
            if (A.contains(sliceBlocks, maker))
              context.report({
                node,
                message: `Move Domain.${maker} to its owning domain or contract module.`
              })
          }
        }
      }
    }
    const parts = Str.split(base, ".")
    const kind = parts.length > 1 ? A.lastNonEmpty(parts) : ""
    const domainPlacement = (maker: string) => {
      if (!A.contains(domainBlocks, maker)) return undefined
      const suffix = suffixFor(maker)
      if (kind === suffix && layer === "domain") return undefined
      return `Move the ${maker} to a domain .${suffix}.${extension} file.`
    }
    const misplacedBlock = (maker: string, tag: string, hostsEvents: boolean) =>
      Match.value(maker).pipe(
        Match.when("Command", () => `Move the command to commands/${tag}.command.${extension}.`),
        Match.when("Event", () => (hostsEvents ? undefined : `Move the event to events/${tag}.event.${extension}.`)),
        Match.when("ExternalSystem", () =>
          kind === "external" ? undefined : `Move the ExternalSystem to an .external.${extension} file.`
        ),
        Match.orElse(domainPlacement)
      )

    if (kind !== "command" && kind !== "event") {
      return {
        Program(program) {
          const blocks = moduleBlocks(program.body)
          A.forEach(singleBlockErrors(kind, blocks, program), (error) => context.report(error))
          const hostsEvents =
            layer === "domain" &&
            A.some(
              blocks,
              ({ maker }) => (kind === "view" && maker === "View") || (kind === "stream" && maker === "Stream")
            )
          const owner = kind === "aggregate" ? "Aggregate" : kind === "decision" ? "Decision" : undefined
          const first = A.findFirst(blocks, ({ maker }) => maker === owner)
          for (const block of blocks) {
            const message = misplacedBlock(block.maker, block.tag, hostsEvents) ?? deciderError(owner, first, block)
            if (message !== undefined) context.report({ node: block.node, message })
          }
        }
      }
    }
    const stem = Str.slice(0, -(kind.length + 1))(base)
    const role = kind === "command" ? "Command" : "Event"
    const handler = kind === "command" ? "decide" : "evolve"
    const checkTag = (node: ESTree.Declaration, argument: ESTree.Argument | undefined) => {
      const tag = literalStringValue(argument)
      if (O.isNone(tag)) context.report({ node, message: `Use the literal tag "${stem}" for this ${role}.` })
      else if (tag.value !== stem)
        context.report({
          node,
          message: `Rename this file to ${tag.value}.${kind}.${extension} to match its tag.`
        })
    }
    return {
      Program(program) {
        const { body } = program
        const domain = bindingsFrom(body, "@alchemy.run/domain")
        const services = bindingsFrom(body, "effect/Context")
        const roleClass = (statement: Statement) => {
          const factory = classFactory(statement)
          if (O.isNone(factory)) return O.none()
          const { node, callee, args } = factory.value
          if (isService(services, callee)) {
            context.report({ node, message: "Move the Context.Service port to its own .port.ts file." })
          }
          const maker = domainFactory(domain, callee)
          if (O.isNone(maker)) return O.none()
          if (maker.value !== role) {
            const message = misplacedBlock(
              maker.value,
              O.getOrElse(literalStringValue(args[0]), () => stem),
              role === "Command"
            )
            if (message !== undefined) context.report({ node, message })
            return O.none()
          }
          return O.some({ node, args, statement })
        }
        const declarations = A.getSomes(A.map(body, roleClass))
        A.forEach(declarations, ({ node, args, statement }, index) => {
          if (index > 0) context.report({ node, message: `Keep one ${role} per .${kind} file.` })
          if (node.id === null || !exportsLocal(body, statement, node.id.name, role))
            context.report({ node, message: `Export this class as ${role}.` })
          checkTag(node, args[0])
        })
        if (A.isReadonlyArrayEmpty(declarations))
          context.report({ node: program, message: `Declare and export an Alchemy ${role} in this module.` })
        if (layer === "domain" && !hasHandler(body, handler))
          context.report({ node: program, message: `Export ${handler} beside ${role}.` })
      }
    }
  }
})
