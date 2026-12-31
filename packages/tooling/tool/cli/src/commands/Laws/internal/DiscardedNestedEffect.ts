/**
 * Detect lazy work erased by an immediate success replacement.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { Project, ts } from "ts-morph"

import { findRepoRoot } from "@beep/repo-utils"

import { DiscardedNestedEffectError } from "../Laws.errors.ts"
import { messageGitErrorAdapter, scanTrackedTextFiles } from "./TrackedTextFiles.ts"

const Finding = S.Struct({ file: S.String, line: S.Int, column: S.Int, endLine: S.Int, endColumn: S.Int })
type Matches = (expr: ts.Expression, name: string) => boolean

const bare = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isTypeAssertionExpression(node)
    ? bare(node.expression)
    : node

const member = (expr: ts.Expression) => ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr)
const location = (expr: ts.Expression) => (ts.isElementAccessExpression(expr) ? expr.argumentExpression : expr)

const stage = (expr: ts.Expression | undefined, matches: Matches) => {
  if (expr === undefined) return false
  const node = bare(expr)
  return ts.isCallExpression(node)
    ? node.arguments.length === 1 && !A.some(node.arguments, ts.isSpreadElement) && matches(bare(node.expression), "as")
    : matches(node, "asVoid")
}

const syncCall = (value: ts.Expression, matches: Matches) => {
  const node = bare(value)
  return ts.isCallExpression(node) && node.arguments.length === 1 && matches(bare(node.expression), "sync")
    ? node
    : undefined
}

const replacesSuccess = (call: ts.CallExpression, op: ts.Expression, matches: Matches) =>
  (call.arguments.length === 1 && stage(op, matches)) ||
  (call.arguments.length === 2 && !A.some(call.arguments, ts.isSpreadElement) && matches(op, "as"))

const discarded = (call: ts.CallExpression, matches: Matches) => {
  const op = bare(call.expression)
  const [first, second] = call.arguments
  if (member(op) && matches(op, "pipe") && stage(first, matches)) return syncCall(op.expression, matches)
  if (first === undefined) return undefined
  if (matches(op, "pipeFunction") && stage(second, matches)) return syncCall(first, matches)
  return replacesSuccess(call, op, matches) ? syncCall(first, matches) : undefined
}

const syntaxFor = (source: ts.SourceFile): Matches => {
  const imports = A.flatMap(source.statements, (statement) => {
    const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined
    return bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : []
  })
  return (expr, name) => {
    const key = ts.isPropertyAccessExpression(expr) ? expr.name : location(expr)
    const expected = name === "pipeFunction" ? "pipe" : name
    if (
      ts.isIdentifier(expr) &&
      A.some(imports, (spec) => spec.name.text === expr.text && spec.propertyName?.text === expected)
    )
      return true
    return (ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === expected
  }
}

const possible = (source: ts.SourceFile) => {
  const syntactic = syntaxFor(source)
  const visit = (node: ts.Node): boolean | undefined => {
    if (ts.isCallExpression(node) && discarded(node, syntactic) !== undefined) return true
    return ts.forEachChild(node, visit)
  }
  return visit(source) === true
}

const scan = (file: string, content: string) => {
  if (!/^(?:packages|apps)\/.*\.[cm]?[jt]sx?$/u.test(file) || /\/generated\/|\.d\.[cm]?ts$/u.test(file)) return []
  if (!/\bsync\b/u.test(content) || !/\basVoid\b|\bas\b/u.test(content)) return []
  return possible(ts.createSourceFile(file, content, ts.ScriptTarget.Latest)) ? [file] : []
}

const declared = (symbol: ts.Symbol, module: string) =>
  A.some(symbol.getDeclarations() ?? [], (decl) => {
    const file = decl.getSourceFile().fileName
    return (
      Str.endsWith(file, `/node_modules/effect/dist/${module}.d.ts`) ||
      Str.endsWith(file, `/node_modules/effect/src/${module}.ts`)
    )
  })

const matchFor =
  (checker: ts.TypeChecker): Matches =>
  (expr, name) => {
    const ref = checker.getSymbolAtLocation(location(expr))
    if (ref === undefined) return false
    const symbol = (ref.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(ref) : ref
    if (name === "pipeFunction") return symbol.name === "pipe" && declared(symbol, "Function")
    return symbol.name === name && declared(symbol, name === "pipe" ? "Pipeable" : "Effect")
  }

const returnsEffect = (checker: ts.TypeChecker, thunk: ts.Expression) => {
  const signatures = checker.getTypeAtLocation(thunk).getCallSignatures()
  return (
    A.isReadonlyArrayNonEmpty(signatures) &&
    A.every(signatures, (signature) => {
      const marker = signature.getReturnType().getProperty(Effect.TypeId)
      return marker !== undefined && (marker.flags & ts.SymbolFlags.Optional) === 0 && declared(marker, "Effect")
    })
  )
}

const inspect = (file: string, absolute: string, config: string) => {
  const project = new Project({ tsConfigFilePath: config, skipAddingFilesFromTsConfig: true })
  const source = project.addSourceFileAtPath(absolute).compilerNode
  const checker = project.getTypeChecker().compilerObject
  const matches = matchFor(checker)
  const findings: Array<typeof Finding.Type> = []
  const visit = (node: ts.Node): void => {
    const call = ts.isCallExpression(node) ? discarded(node, matches) : undefined
    const thunk = call?.arguments[0]
    if (call !== undefined && thunk !== undefined && returnsEffect(checker, thunk)) {
      const start = source.getLineAndCharacterOfPosition(call.getStart(source))
      const end = source.getLineAndCharacterOfPosition(call.end)
      findings.push(
        Finding.make({
          file,
          line: start.line + 1,
          column: start.character + 1,
          endLine: end.line + 1,
          endColumn: end.character + 1
        })
      )
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return findings
}

/**
 * Check tracked application and package files for immediately discarded nested Effects.
 *
 * **Example** (Prepare a checkout scan)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { discardedNestedEffects } from "@beep/repo-cli/test/Laws"
 *
 * console.log(Effect.isEffect(discardedNestedEffects(".")))
 * ```
 *
 * @category utilities
 */
export const discardedNestedEffects = Effect.fn("Laws.discardedNestedEffects")(function* (cwd: string) {
  const path = yield* Path.Path
  const root = yield* findRepoRoot(cwd).pipe(DiscardedNestedEffectError.mapError("Cannot locate repository"))
  const result = yield* scanTrackedTextFiles({
    cwd: root,
    gitErrors: messageGitErrorAdapter(DiscardedNestedEffectError.new),
    mapError: DiscardedNestedEffectError.mapError,
    scan
  })
  const groups = yield* Effect.forEach(
    result.findings,
    (file) =>
      Effect.try({
        try: () => {
          const absolute = path.join(root, file)
          const dir = path.dirname(absolute)
          const config =
            (/\/test\//u.test(file) ? ts.findConfigFile(dir, ts.sys.fileExists, "tsconfig.test.json") : undefined) ??
            ts.findConfigFile(dir, ts.sys.fileExists)
          if (config === undefined) throw DiscardedNestedEffectError.new(`Missing project for ${file}`)
          return inspect(file, absolute, config)
        },
        catch: (cause) =>
          DiscardedNestedEffectError.fromCause(cause, `Could not check ${file} in its TypeScript project`)
      }),
    { concurrency: 1 }
  )
  return { scannedFiles: result.scannedFiles, typedFiles: groups.length, findings: A.flatten(groups) }
})
