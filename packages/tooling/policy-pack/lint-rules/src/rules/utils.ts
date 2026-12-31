/**
 * Shared AST-node helpers (unwrapping, name resolution, import-binding
 * classification, path matching) reused by every `@beep/lint-rules` rule.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { dual } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as MutableHashSet from "effect/MutableHashSet"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import type { ESTree, Scope } from "@oxlint/plugins"
import type { ParamPattern } from "oxc-parser"

import { $LintRulesId } from "../internal/LintRulesId.ts"

const $I = $LintRulesId.create("rules/utils")

type ShadowBinding = ESTree.ParamPattern | ParamPattern

/**
 * Track function-local identifier bindings for rules that inspect globals.
 *
 * - `names` — Global identifiers whose local bindings the rule must ignore.
 * - Result — A fresh scope tracker and its Oxlint visitors.
 *
 * **Example** (Ignore a locally bound process)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { makeIdentifierShadowTracker } from "../../src/rules/utils"
 *
 * const tracker = makeIdentifierShadowTracker(["process"])
 * tracker.pushScope([])
 * strictEqual(tracker.isShadowed("process"), false)
 * tracker.popScope()
 * ```
 *
 * @category utilities
 */
export const makeIdentifierShadowTracker = (names: ReadonlyArray<string>) => {
  const tracked = HashSet.fromIterable(names)
  const ancestorsOutermostFirst: Array<MutableHashSet.MutableHashSet<string>> = []
  let innermost = MutableHashSet.empty<string>()
  const reset = () => {
    ancestorsOutermostFirst.length = 0
    innermost = MutableHashSet.empty<string>()
  }
  const recordName = (name: string) => {
    if (HashSet.has(tracked, name)) MutableHashSet.add(innermost, name)
  }
  const recordBinding = (binding: ShadowBinding): void => {
    if (binding.type === "Identifier") return recordName(binding.name)
    if (binding.type === "AssignmentPattern") return recordBinding(binding.left)
    if (binding.type === "RestElement") return recordBinding(binding.argument)
    if (binding.type === "TSParameterProperty") return recordBinding(binding.parameter)
    if (binding.type === "ArrayPattern") return A.forEach(A.filter([...binding.elements], P.isNotNull), recordBinding)
    for (const property of binding.properties) {
      recordBinding(property.type === "RestElement" ? property.argument : property.value)
    }
  }
  const pushScope = (params: ReadonlyArray<ShadowBinding>) => {
    ancestorsOutermostFirst.push(innermost)
    innermost = MutableHashSet.empty<string>()
    for (const param of params) recordBinding(param)
  }
  const popScope = () => {
    const parent = ancestorsOutermostFirst.pop()
    if (parent !== undefined) innermost = parent
  }
  const isShadowed = (name: string): boolean =>
    MutableHashSet.has(innermost, name) || A.some(ancestorsOutermostFirst, (scope) => MutableHashSet.has(scope, name))
  const visitors = {
    FunctionDeclaration: (node: ESTree.Function) => pushScope(node.params),
    "FunctionDeclaration:exit": popScope,
    FunctionExpression: (node: ESTree.Function) => pushScope(node.params),
    "FunctionExpression:exit": popScope,
    ArrowFunctionExpression: (node: ESTree.ArrowFunctionExpression) => pushScope(node.params),
    "ArrowFunctionExpression:exit": popScope,
    VariableDeclarator: (node: ESTree.VariableDeclarator) => {
      if (node.id.type === "Identifier") recordName(node.id.name)
    }
  }
  return { reset, pushScope, popScope, isShadowed, visitors }
}

/**
 * Node families the rule visitors hand to these helpers: expressions, call
 * arguments, identifier slots, binding targets, and import-export names. All
 * carry a `type` discriminant, so they narrow without `unknown` or `as`.
 *
 * **Example** (Discriminant type narrowing)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import type { AstNode } from "../../src/rules/utils"
 *
 * type CarriesDiscriminant = AstNode extends { readonly type: string } ? true : false
 * const carriesDiscriminant: CarriesDiscriminant = true
 *
 * strictEqual(carriesDiscriminant, true)
 * ```
 *
 * @category models
 */
export type AstNode =
  | ESTree.Expression
  | ESTree.Argument
  | ESTree.IdentifierName
  | ESTree.PrivateIdentifier
  | ESTree.BindingIdentifier
  | ESTree.ModuleExportName

/**
 * A slot that may also be empty (the typed AST exposes nullable child positions).
 *
 * **Example** (Nullable empty slot)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import type { MaybeNode } from "../../src/rules/utils"
 *
 * const emptySlot: MaybeNode = null
 *
 * strictEqual(emptySlot, null)
 * ```
 *
 * @category models
 */
export type MaybeNode = AstNode | null | undefined

type ExpressionWrapper =
  | ESTree.ChainExpression
  | ESTree.ParenthesizedExpression
  | ESTree.TSNonNullExpression
  | ESTree.TSAsExpression
  | ESTree.TSSatisfiesExpression
  | ESTree.TSTypeAssertion

const asAstNode = (node: MaybeNode): O.Option<AstNode> => (P.isNotNullish(node) ? O.some(node) : O.none())

const EXPRESSION_WRAPPER_TYPES = HashSet.fromIterable([
  "ChainExpression",
  "ParenthesizedExpression",
  "TSNonNullExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion"
])

const isExpressionWrapper = (node: AstNode): node is ExpressionWrapper =>
  HashSet.has(EXPRESSION_WRAPPER_TYPES, node.type)

/**
 * Peel expression wrappers (chains, parens, TS assertions) to the inner node.
 *
 * - `node` — The node (or empty slot) to unwrap.
 * - Result — The innermost non-wrapper node, or `None` for an empty slot.
 *
 * **Example** (Unwrap null to None)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import * as O from "effect/Option"
 * import { unwrapExpression } from "../../src/rules/utils"
 *
 * strictEqual(O.isNone(unwrapExpression(null)), true)
 * ```
 *
 * @category utilities
 */
export const unwrapExpression = (node: MaybeNode): O.Option<AstNode> => {
  let current = asAstNode(node)

  while (O.isSome(current) && isExpressionWrapper(current.value)) {
    current = asAstNode(current.value.expression)
  }

  return current
}

/**
 * A peeled member access: the unwrapped receiver (`object`) and the raw property
 * slot, ready to feed to `getPropertyName` / `isIdentifier`.
 *
 * **Example** (Empty member access shape)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import * as O from "effect/Option"
 * import type { MemberAccess } from "../../src/rules/utils"
 *
 * const access: MemberAccess = { object: O.none(), property: null }
 *
 * strictEqual(O.isNone(access.object), true)
 * ```
 *
 * @category models
 */
export type MemberAccess = {
  readonly object: O.Option<AstNode>
  readonly property: MaybeNode
}

const staticProperty = ({ computed, property }: ESTree.MemberExpression): MaybeNode =>
  computed && property.type !== "Literal" ? null : property

/**
 * Peel wrappers off `node`, confirm it is a `MemberExpression`, and expose its
 * unwrapped `object` plus raw `property`. Shared prologue for every rule that
 * inspects `<receiver>.<member>` access. The slot is empty for a computed key that
 * is not a literal: `Effect[gen]` does not name the member `gen`.
 *
 * - `node` — The candidate member-access node (or empty slot).
 * - Result — The unwrapped receiver and raw property, or `None` when not a member access.
 *
 * **Example** (Null yields None)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import * as O from "effect/Option"
 * import { unwrapMemberExpression } from "../../src/rules/utils"
 *
 * strictEqual(O.isNone(unwrapMemberExpression(null)), true)
 * ```
 *
 * @category utilities
 */
export const unwrapMemberExpression = (node: MaybeNode): O.Option<MemberAccess> =>
  O.flatMap(unwrapExpression(node), (expression) =>
    expression.type === "MemberExpression"
      ? O.some({ object: unwrapExpression(expression.object), property: staticProperty(expression) })
      : O.none()
  )

const NAME_BEARING_TYPES = HashSet.fromIterable(["Identifier", "PrivateIdentifier"])

const carriedSlot = (expression: AstNode): unknown =>
  HashSet.has(NAME_BEARING_TYPES, expression.type) && "name" in expression
    ? expression.name
    : expression.type === "Literal"
      ? expression.value
      : undefined

/**
 * Resolve the textual name of an identifier / private identifier / string literal node.
 *
 * - `node` — The node (or empty slot) to read a name from.
 * - Result — The string name/value, or `None` when absent or non-string.
 *
 * **Example** (Null yields None)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import * as O from "effect/Option"
 * import { getPropertyName } from "../../src/rules/utils"
 *
 * strictEqual(O.isNone(getPropertyName(null)), true)
 * ```
 *
 * @category utilities
 */
export const getPropertyName = (node: MaybeNode): O.Option<string> =>
  asAstNode(node).pipe(O.map(carriedSlot), O.filter(P.isString))

/**
 * Test whether an already-unwrapped node is an identifier (optionally with a given name).
 *
 * - `node` — The already-unwrapped candidate node.
 * - `name` — When provided, also require the identifier to carry this exact name.
 * - Result — `true` when `node` is a matching identifier.
 *
 * **Example** (None is not identifier)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import * as O from "effect/Option"
 * import { isIdentifier } from "../../src/rules/utils"
 *
 * strictEqual(isIdentifier(O.none(), "Effect"), false)
 * ```
 *
 * @category utilities
 */
export const isIdentifier: {
  (name?: string): (node: O.Option<AstNode>) => boolean
  (node: O.Option<AstNode>, name?: string): boolean
} = dual(
  (args) => O.isOption(args[0]),
  (node: O.Option<AstNode>, name?: string): boolean =>
    O.exists(
      node,
      (expression) =>
        expression.type === "Identifier" &&
        P.isString(expression.name) &&
        (name === undefined || expression.name === name)
    )
)

/**
 * Resolve the string value of a string-literal node.
 *
 * - `node` — The node (or empty slot) to read a literal value from.
 * - Result — The string literal value, or `None` when not a string literal.
 *
 * **Example** (Undefined yields None)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import * as O from "effect/Option"
 * import { literalStringValue } from "../../src/rules/utils"
 *
 * strictEqual(O.isNone(literalStringValue(undefined)), true)
 * ```
 *
 * @category utilities
 */
export const literalStringValue = (node: MaybeNode): O.Option<string> =>
  O.flatMap(asAstNode(node), (expression) =>
    expression.type === "Literal" && P.isString(expression.value) ? O.some(expression.value) : O.none()
  )

/**
 * Resolve the local name of an identifier node.
 *
 * - `node` — The node (or empty slot) to read an identifier name from.
 * - Result — The identifier name, or `None` when not an identifier.
 *
 * **Example** (Null yields None)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import * as O from "effect/Option"
 * import { identifierName } from "../../src/rules/utils"
 *
 * strictEqual(O.isNone(identifierName(null)), true)
 * ```
 *
 * @category utilities
 */
export const identifierName = (node: MaybeNode): O.Option<string> =>
  O.flatMap(asAstNode(node), (expression) =>
    expression.type === "Identifier" && P.isString(expression.name) ? O.some(expression.name) : O.none()
  )

class NamedImportBinding extends S.Opaque<NamedImportBinding, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("named"),
    imported: S.String,
    local: S.String
  }).pipe($I.annoteSchema("NamedImportBinding"))
) {}

class NamespaceImportBinding extends S.Opaque<NamespaceImportBinding, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("namespace"),
    local: S.String
  }).pipe($I.annoteSchema("NamespaceImportBinding"))
) {}

class DefaultImportBinding extends S.Opaque<DefaultImportBinding, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("default"),
    local: S.String
  }).pipe($I.annoteSchema("DefaultImportBinding"))
) {}

/**
 * Schema-backed import binding classified by how a value import binds a local name.
 * `named` carries the original exported name; `namespace`/`default` bind the module itself.
 *
 * **Example** (Decode named binding)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict"
 * import { ImportBinding } from "@beep/lint-rules/oxlint"
 * import * as S from "effect/Schema"
 *
 * const binding = S.decodeUnknownSync(ImportBinding)({
 *   kind: "named",
 *   imported: "Effect",
 *   local: "Effect"
 * })
 *
 * deepStrictEqual(binding, { kind: "named", imported: "Effect", local: "Effect" })
 * ```
 *
 * @category models
 */
export const ImportBinding = S.Union([NamedImportBinding, NamespaceImportBinding, DefaultImportBinding]).pipe(
  $I.annoteSchema("ImportBinding", {
    description: "Value (non-type) import specifier classified by how it binds a local name."
  }),
  S.toTaggedUnion("kind")
)

/**
 * **Example** (Named binding shape)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict"
 * import { ImportBinding } from "@beep/lint-rules/oxlint"
 *
 * const binding: ImportBinding = ImportBinding.cases.named.make({ imported: "Effect", local: "Effect" })
 *
 * deepStrictEqual(binding, { kind: "named", imported: "Effect", local: "Effect" })
 * ```
 *
 * @category models
 */
export type ImportBinding = typeof ImportBinding.Type

const makeModuleBinding = (kind: "namespace" | "default", local: string): ImportBinding =>
  kind === "namespace" ? NamespaceImportBinding.make({ local }) : DefaultImportBinding.make({ local })

const MODULE_BINDING_KINDS = HashMap.fromIterable<string, "namespace" | "default">([
  ["ImportNamespaceSpecifier", "namespace"],
  ["ImportDefaultSpecifier", "default"]
])

/**
 * Classify an import specifier into a normalized {@link ImportBinding} (named / namespace /
 * default), dropping type-only named imports. The single source of import-specifier
 * classification shared by the binding-based rules.
 *
 * - `specifier` — The import specifier AST node to classify.
 * - Result — The binding (kind + local name, plus `imported` for named), or `None` for type-only.
 *
 * **Example** (Function name identity)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { classifyImportSpecifier } from "../../src/rules/utils"
 *
 * strictEqual(classifyImportSpecifier.name, "classifyImportSpecifier")
 * ```
 *
 * @category utilities
 */
export const classifyImportSpecifier = (
  specifier: ESTree.ImportDeclaration["specifiers"][number]
): O.Option<ImportBinding> =>
  O.match(HashMap.get(MODULE_BINDING_KINDS, specifier.type), {
    onSome: (kind) => O.some(makeModuleBinding(kind, specifier.local.name)),
    onNone: () =>
      specifier.type === "ImportSpecifier" && specifier.importKind !== "type"
        ? O.map(getPropertyName(specifier.imported), (imported) =>
            NamedImportBinding.make({
              imported,
              local: specifier.local.name
            })
          )
        : O.none()
  })

const normalizePath = (path: string): string => Str.replaceAll("\\", "/")(path)

/**
 * Convert an absolute `filename` to a repo-relative path by stripping the `${cwd}/` prefix.
 * Falls back to the normalized absolute path when `filename` is not under `cwd`.
 *
 * - `filename` — The absolute (or already-relative) file path from the lint context.
 * - `cwd` — The lint working directory (repo root).
 * - Result — The repo-relative path, forward-slash normalized.
 *
 * **Example** (Strip cwd prefix)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { toRepoPath } from "../../src/rules/utils"
 *
 * const relative = toRepoPath("/repo/packages/example/src/index.ts", "/repo")
 *
 * strictEqual(relative, "packages/example/src/index.ts")
 * ```
 *
 * @category utilities
 */
export const toRepoPath: {
  (cwd: string): (filename: string) => string
  (filename: string, cwd: string): string
} = dual(2, (filename: string, cwd: string): string => {
  const normalizedFilename = normalizePath(filename)
  const normalizedCwd = Str.replace(/\/+$/u, "")(normalizePath(cwd))
  const prefix = `${normalizedCwd}/`
  return Str.startsWith(prefix)(normalizedFilename) ? Str.slice(prefix.length)(normalizedFilename) : normalizedFilename
})

/**
 * Test whether a repo-relative `path` equals `suffix` or ends at a path boundary (`/suffix`).
 * Avoids the false positives of a bare `endsWith` (e.g. `.../notParcels.test.ts`).
 *
 * - `path` — The repo-relative path to test.
 * - `suffix` — The repo-relative suffix to match on a path boundary.
 * - Result — `true` when `path` is exactly `suffix` or ends with `/suffix`.
 *
 * **Example** (Boundary-aware suffix match)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { pathMatchesSuffix } from "../../src/rules/utils"
 *
 * strictEqual(pathMatchesSuffix("packages/demo/src/File.ts", "src/File.ts"), true)
 * strictEqual(pathMatchesSuffix("packages/demo/src/NotFile.ts", "src/File.ts"), false)
 * ```
 *
 * @category utilities
 */
export const pathMatchesSuffix: {
  (suffix: string): (path: string) => boolean
  (path: string, suffix: string): boolean
} = dual(2, (path: string, suffix: string): boolean => path === suffix || Str.endsWith(`/${suffix}`)(path))

const imported = (scope: Scope | null, name: string, source: string, member: O.Option<string>): boolean => {
  if (scope === null) return false
  const binding = scope.set.get(name)
  if (binding === undefined) return imported(scope.upper, name, source, member)
  return A.some(binding.defs, ({ node, parent }) => {
    if (parent?.type !== "ImportDeclaration" || parent.importKind === "type" || parent.source.value !== source)
      return false
    if (O.isNone(member)) return node.type === "ImportNamespaceSpecifier"
    return (
      node.type === "ImportSpecifier" &&
      node.importKind !== "type" &&
      O.contains(getPropertyName(node.imported), member.value)
    )
  })
}

const directMember = (node: ESTree.MemberExpression) => !node.optional && !node.computed

const memberReceiver = (node: ESTree.MemberExpression, access: "direct" | "static") =>
  access === "direct" ? node.object : O.getOrUndefined(unwrapExpression(node.object))

/**
 * Match named and namespace imports using the binding visible at each call.
 *
 * **Example** (Prepare a matcher for a single module export)
 *
 * ```ts
 * import { importedCallTarget } from "../../src/rules/utils"
 * import type { ESTree, Scope } from "@oxlint/plugins"
 *
 * const scopeMaker = (lookup: (node: ESTree.Node) => Scope) =>
 *   importedCallTarget(lookup)("effect/Scope", "make")
 * ```
 *
 * @category utilities
 */
export const importedCallTarget =
  (getScope: (node: ESTree.Node) => Scope) =>
  (source: string, member?: string, access: "direct" | "static" = "direct") =>
  (node: ESTree.Node): boolean => {
    if (node.type === "Identifier") return imported(getScope(node), node.name, source, O.fromNullishOr(member))
    if (member === undefined) return false
    if (node.type !== "MemberExpression" || (access === "direct" && !directMember(node))) return false
    if (!O.contains(getPropertyName(staticProperty(node)), member)) return false
    const receiver = memberReceiver(node, access)
    return receiver?.type === "Identifier" && imported(getScope(receiver), receiver.name, source, O.none())
  }

const patternValue = (parent: ESTree.Node) => {
  if (parent.type === "VariableDeclarator") return parent.init
  return parent.type === "AssignmentExpression" || parent.type === "AssignmentPattern" ? parent.right : null
}

/**
 * Visit direct imports, re-exports, namespace reads and destructuring of restricted module members.
 *
 * **Example** (Build a rule visitor)
 *
 * ```ts
 * import { defineRule } from "@oxlint/plugins"
 * import { restrictedModuleMembers } from "../../src/rules/utils"
 *
 * const rule = defineRule({
 *   create(context) {
 *     return restrictedModuleMembers(
 *       (node) => context.sourceCode.getScope(node))(
 *       "effect/Cause",
 *       (name) => name === "squash",
 *       (node) => context.report({ node, message: "Preserve the cause." })
 *     )
 *   }
 * })
 * ```
 *
 * @category utilities
 */
export const restrictedModuleMembers =
  (getScope: (node: ESTree.Node) => Scope) =>
  (source: string, restricted: (member: string) => boolean, report: (node: ESTree.Node) => void) => {
    const namespace = importedCallTarget(getScope)(source)
    return {
      ImportDeclaration(node: ESTree.ImportDeclaration) {
        if (node.source.value !== source || node.importKind === "type") return
        for (const specifier of node.specifiers) {
          if (
            specifier.type === "ImportSpecifier" &&
            specifier.importKind !== "type" &&
            O.exists(getPropertyName(specifier.imported), restricted)
          )
            report(specifier)
        }
      },
      ExportAllDeclaration(node: ESTree.ExportAllDeclaration) {
        if (node.source.value === source && node.exportKind !== "type") report(node)
      },
      ExportNamedDeclaration(node: ESTree.ExportNamedDeclaration) {
        if (node.source?.value !== source || node.exportKind === "type") return
        for (const specifier of node.specifiers) {
          if (specifier.exportKind !== "type" && O.exists(getPropertyName(specifier.local), restricted))
            report(specifier)
        }
      },
      MemberExpression(node: ESTree.MemberExpression) {
        if (
          O.exists(getPropertyName(staticProperty(node)), restricted) &&
          O.exists(unwrapExpression(node.object), namespace)
        )
          report(node)
      },
      ObjectPattern(node: ESTree.ObjectPattern) {
        if (!O.exists(unwrapExpression(patternValue(node.parent)), namespace)) return
        for (const property of node.properties) {
          if (
            property.type === "Property" &&
            (!property.computed || property.key.type === "Literal") &&
            O.exists(getPropertyName(property.key), restricted)
          )
            report(property)
        }
      }
    }
  }
