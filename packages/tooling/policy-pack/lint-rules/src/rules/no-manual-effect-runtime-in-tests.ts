/**
 * Reject manual Effect runners in tests.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as MutableHashMap from "effect/MutableHashMap"
import * as MutableHashSet from "effect/MutableHashSet"
import * as O from "effect/Option"

import type { ESTree, Scope } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import type { AstNode, MaybeNode } from "./utils.ts"
import {
  ImportBinding,
  classifyImportSpecifier,
  getPropertyName,
  identifierName,
  toRepoPath,
  unwrapExpression,
  unwrapMemberExpression
} from "./utils.ts"

const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/u
const TEST_FOLDER_PATTERN = /(?:^|\/)test\//u
const TEST_REGISTRAR_NAMES = ["it", "test"]
const SUITE_REGISTRAR_MEMBER = "layer"
const EFFECT_RUNTIME_METHODS = HashSet.fromIterable([
  "runCallback",
  "runCallbackWith",
  "runFork",
  "runForkWith",
  "runPromise",
  "runPromiseExit",
  "runPromiseExitWith",
  "runPromiseWith",
  "runSync",
  "runSyncExit",
  "runSyncExitWith",
  "runSyncWith"
])
const EFFECT_NAMED_SOURCES = HashSet.fromIterable(["effect"])
const EFFECT_MODULE_SOURCES = HashSet.fromIterable(["effect/Effect"])
const MANAGED_RUNTIME_NAMED_SOURCES = HashSet.fromIterable(["effect", "effect/ManagedRuntime"])
const MANAGED_RUNTIME_MODULE_SOURCES = HashSet.fromIterable(["effect/ManagedRuntime"])
const EFFECT_ROOT_SOURCE = "effect"
const PIPE_SOURCES = HashSet.make("effect/Function", EFFECT_ROOT_SOURCE)

/**
 * Compatibility export for callers that inspected manual runtime allowances.
 *
 * The rule rejects every occurrence without consulting this empty map.
 *
 * **Example** (Check that no allowances remain)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import { MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE } from "@beep/lint-rules/oxlint"
 * import * as HashMap from "effect/HashMap"
 *
 * ok(HashMap.isEmpty(MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE))
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE = HashMap.empty<string, number>()

const registrarRoot = (callee: MaybeNode): O.Option<string> =>
  O.flatMap(unwrapExpression(callee), (node) => {
    if (node.type === "Identifier") return O.some(node.name)
    if (node.type === "CallExpression") return registrarRoot(node.callee)
    if (node.type === "TaggedTemplateExpression") return registrarRoot(node.tag)
    if (node.type !== "MemberExpression") return O.none()
    return O.contains(getPropertyName(node.property), SUITE_REGISTRAR_MEMBER) ? O.none() : registrarRoot(node.object)
  })

const isTestRegistration = (
  parent: ESTree.Node,
  callback: ESTree.Node,
  registrars: MutableHashSet.MutableHashSet<string>
): boolean =>
  parent.type === "CallExpression" &&
  parent.callee !== callback &&
  !(parent.parent.type === "CallExpression" && parent.parent.callee === parent) &&
  O.exists(registrarRoot(parent.callee), (name) => MutableHashSet.has(registrars, name))

const isInsideTestCallback = (
  node: ESTree.CallExpression,
  registrars: MutableHashSet.MutableHashSet<string>
): boolean => {
  let child: ESTree.Node = node
  let parent: ESTree.Node | null = node.parent
  let crossedFunction = false
  while (parent !== null) {
    crossedFunction ||= child.type === "ArrowFunctionExpression" || child.type === "FunctionExpression"
    if (crossedFunction && isTestRegistration(parent, child, registrars)) return true
    child = parent
    parent = parent.parent
  }
  return false
}

const rootIdentifierName = (callee: MaybeNode): O.Option<string> =>
  O.flatMap(unwrapExpression(callee), (node) =>
    node.type === "MemberExpression" ? rootIdentifierName(node.object) : identifierName(node)
  )

const isImportedName = (scope: Scope | null, name: string): boolean => {
  if (scope === null) return false
  const variable = scope.set.get(name)
  return variable === undefined
    ? isImportedName(scope.upper, name)
    : A.some(variable.defs, ({ type }) => type === "ImportBinding")
}

/**
 * Reject manual `Effect.run*` and `ManagedRuntime.make` calls in tests.
 *
 * **Details**
 *
 * The rule follows `Effect` as a named import from `effect` or the
 * `effect/Effect` module itself, `ManagedRuntime` as a named import from
 * `effect` or `effect/ManagedRuntime` or that module itself, and the `effect`
 * root namespace reached as `<root>.Effect.run*` or
 * `<root>.ManagedRuntime.make`. It also follows a runner imported by name from
 * `effect/Effect` or `effect/ManagedRuntime`, renamed or not. Same-named imports
 * from other modules are ignored, and so is a parameter or variable that hides
 * the import. The same checks apply to runners passed as pipeline steps.
 *
 * A `*.test.*` or `*.spec.*` file may hold no manual runner at all. Any other
 * file below a `test` folder may hold one, except inside the callback of `it` or
 * `test` (also `it.each`, `it.only` and so on).
 *
 * **Example** (Manual runtime rule description)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * const description = plugin.rules["no-manual-effect-runtime-in-tests"]?.meta?.docs?.description
 *
 * strictEqual(description?.includes("@effect/vitest"), true)
 * ```
 *
 * @category tools
 * @since 0.0.0
 */
export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow manually creating or running Effect runtimes in tests; use @effect/vitest."
    }
  },
  create(context) {
    const repoPath = toRepoPath(context.filename, context.cwd)
    const isTestFile = TEST_FILE_PATTERN.test(repoPath)
    if (!isTestFile && !TEST_FOLDER_PATTERN.test(repoPath)) return {}

    const effectIdentifiers = MutableHashSet.empty<string>()
    const managedRuntimeIdentifiers = MutableHashSet.empty<string>()
    const effectRootNamespaces = MutableHashSet.empty<string>()
    const namespaces = MutableHashMap.empty<string, string>()
    const pipes = MutableHashSet.empty<string>()
    const namedRunners = MutableHashMap.empty<string, string>()
    const testRegistrars = MutableHashSet.fromIterable(TEST_REGISTRAR_NAMES)

    const isTracked = (node: O.Option<AstNode>, tracked: MutableHashSet.MutableHashSet<string>): boolean =>
      O.exists(node, (expression) => expression.type === "Identifier" && MutableHashSet.has(tracked, expression.name))
    const isRootMember = (object: O.Option<AstNode>, name: string): boolean =>
      O.exists(
        O.flatMap(object, unwrapMemberExpression),
        (access) =>
          O.exists(getPropertyName(access.property), (member) => member === name) &&
          isTracked(access.object, effectRootNamespaces)
      )
    const isEffectReceiver = (object: O.Option<AstNode>): boolean =>
      isTracked(object, effectIdentifiers) || isRootMember(object, "Effect")

    const isManagedRuntimeReceiver = (object: O.Option<AstNode>): boolean =>
      isTracked(object, managedRuntimeIdentifiers) || isRootMember(object, "ManagedRuntime")

    const effectRunner = (object: O.Option<AstNode>, property: string): O.Option<string> =>
      isEffectReceiver(object) && HashSet.has(EFFECT_RUNTIME_METHODS, property)
        ? O.some(`Effect.${property}`)
        : O.none()

    const managedRuntimeRunner = (object: O.Option<AstNode>, property: string): O.Option<string> =>
      isManagedRuntimeReceiver(object) && property === "make" ? O.some("ManagedRuntime.make") : O.none()

    const runnerLabel = (object: O.Option<AstNode>, property: string): O.Option<string> =>
      O.orElse(effectRunner(object, property), () => managedRuntimeRunner(object, property))

    const manualRunnerName = (callee: MaybeNode): O.Option<string> =>
      unwrapMemberExpression(callee).pipe(
        O.flatMap((access) =>
          O.flatMap(getPropertyName(access.property), (property) => runnerLabel(access.object, property))
        ),
        O.orElse(() =>
          O.flatMap(O.flatMap(unwrapExpression(callee), identifierName), (name) =>
            MutableHashMap.get(namedRunners, name)
          )
        )
      )

    const isNamed = (imported: string, expected: string, sources: HashSet.HashSet<string>, source: string): boolean =>
      imported === expected && HashSet.has(sources, source)
    const recordNamed = (imported: string, local: string, source: string) => {
      if (isNamed(imported, "pipe", PIPE_SOURCES, source)) MutableHashSet.add(pipes, local)
      else if (isNamed(imported, "Effect", EFFECT_NAMED_SOURCES, source)) MutableHashSet.add(effectIdentifiers, local)
      else if (isNamed(imported, "ManagedRuntime", MANAGED_RUNTIME_NAMED_SOURCES, source)) {
        MutableHashSet.add(managedRuntimeIdentifiers, local)
      } else if (HashSet.has(EFFECT_MODULE_SOURCES, source) && HashSet.has(EFFECT_RUNTIME_METHODS, imported)) {
        MutableHashMap.set(namedRunners, local, `Effect.${imported}`)
      } else if (isNamed(imported, "make", MANAGED_RUNTIME_MODULE_SOURCES, source)) {
        MutableHashMap.set(namedRunners, local, "ManagedRuntime.make")
      } else if (A.contains(TEST_REGISTRAR_NAMES, imported)) MutableHashSet.add(testRegistrars, local)
    }
    const recordModule = (local: string, source: string) => {
      if (HashSet.has(EFFECT_MODULE_SOURCES, source)) MutableHashSet.add(effectIdentifiers, local)
      else if (HashSet.has(MANAGED_RUNTIME_MODULE_SOURCES, source)) MutableHashSet.add(managedRuntimeIdentifiers, local)
      else if (source === EFFECT_ROOT_SOURCE) MutableHashSet.add(effectRootNamespaces, local)
    }

    const pipelineOffset = (callee: AstNode, imported: (name: string) => boolean): O.Option<number> => {
      const member = unwrapMemberExpression(callee)
      if (O.isNone(member)) {
        const name = O.flatMap(unwrapExpression(callee), identifierName)
        return O.exists(name, (id) => MutableHashSet.has(pipes, id) && imported(id)) ? O.some(1) : O.none()
      }
      if (!O.contains(getPropertyName(member.value.property), "pipe")) return O.none()
      const namespace = O.flatMap(member.value.object, identifierName).pipe(
        O.filter(imported),
        O.flatMap((name) => MutableHashMap.get(namespaces, name))
      )
      if (O.isNone(namespace)) return O.some(0)
      return HashSet.has(PIPE_SOURCES, namespace.value) ? O.some(1) : O.none()
    }

    const recordBinding = (source: string, binding: ImportBinding) =>
      ImportBinding.match(binding, {
        named: ({ imported, local }) => recordNamed(imported, local, source),
        namespace: ({ local }) => {
          MutableHashMap.set(namespaces, local, source)
          recordModule(local, source)
        },
        default: ({ local }) => recordModule(local, source)
      })

    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") return
        const source = node.source.value
        for (const specifier of node.specifiers) {
          O.match(classifyImportSpecifier(specifier), { onNone: () => {}, onSome: (b) => recordBinding(source, b) })
        }
      },
      CallExpression(node) {
        if (!isTestFile && !isInsideTestCallback(node, testRegistrars)) return
        const imported = (name: string) => isImportedName(context.sourceCode.getScope(node), name)
        const reportRunner = (step: AstNode) => {
          const runner = manualRunnerName(step)
          if (O.isNone(runner) || !O.exists(rootIdentifierName(step), imported)) return
          context.report({
            node: step,
            message: `Do not use ${runner.value} in tests. Use @effect/vitest with it.effect(...) and test layers instead.`
          })
        }
        reportRunner(node.callee)
        const offset = pipelineOffset(node.callee, imported)
        if (O.isSome(offset)) A.forEach(A.drop(node.arguments, offset.value), reportRunner)
      }
    }
  }
})
