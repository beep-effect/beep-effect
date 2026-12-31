import { transform as transformDoctest } from "@effect/doctest/Transform"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { dual, flow, pipe } from "effect/Function"
import * as Hash from "effect/Hash"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as MutableHashMap from "effect/MutableHashMap"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Result from "effect/Result"
import type * as SecureRandom from "effect/crypto/SecureRandom"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

import { Node, SyntaxKind } from "ts-morph"

import { Git } from "@beep/git/Git"
import { GitCommand } from "@beep/git/GitCommand"
import { workspaceDirectories } from "@beep/repo-cli-kit/RepoWorkspaces"
import { createInMemoryTsMorphProject } from "@beep/repo-cli-kit/tsmorph/index"
import { FsUtils, GlobOptions, findRepoRoot } from "@beep/repo-utils"
import { doctestSourceMarker, isDoctestSourcePath } from "@beep/repo-utils/JSDoc/DoctestSource"
import {
  ParseJSDocSectionsOptions,
  jsdocOwnersByStart,
  ownJSDocNodeName,
  parseJSDocSections
} from "@beep/repo-utils/JSDoc/JSDocSections"
import { A, O, Str } from "@beep/utils"

import type { GitCommandErrorAdapter } from "../../../internal/repo-run/GitExec.ts"
import { adaptGitKitError } from "../../../internal/repo-run/GitExec.ts"
import { DoctestAnalysisError, DoctestRewriteError } from "../Doctest.errors.ts"
import type { DoctestCliConfig, ImpurityReason, PurityVerdict } from "../Doctest.schemas.ts"
import {
  ConsoleRewrite,
  DoctestCounts,
  DoctestFinding,
  DoctestReport,
  FenceInfo,
  FenceLocation,
  ImpureFence,
  MarkPlan,
  PureFence,
  ScannedDoctestFence,
  TypeOnlyFence
} from "../Doctest.schemas.ts"
import type { DoctestFenceAnalyzerShape, DoctestFenceRewriterShape } from "../Doctest.service.ts"
import { DoctestFenceAnalyzer, DoctestFenceRewriter } from "../Doctest.service.ts"
import { jsDocFences } from "./JsDocFences.ts"

const normalizeSlashes = (value: string): string => Str.replace(/\\/g, "/")(value)

const sourceDigest = (source: string): string => `effect-hash:${Hash.string(source)}`

const ownersByJSDocStart = (file: string, source: string): MutableHashMap.MutableHashMap<number, Node> => {
  const project = createInMemoryTsMorphProject()
  const sourceFile = project.createSourceFile(file, source, { overwrite: true })
  return jsdocOwnersByStart(sourceFile)
}

const importSpecifierPattern =
  /(?:\b(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?|\bimport\s*\(|\brequire\s*\()\s*["']([^"']+)["']/g

const importSpecifiers: (code: string) => ReadonlyArray<string> = flow(
  Str.matchAll(importSpecifierPattern),
  A.fromIterable,
  A.flatMap((match) => O.match(O.fromUndefinedOr(match[1]), { onNone: A.empty<string>, onSome: A.of }))
)

const firstMatch = (code: string, pattern: RegExp): O.Option<string> => {
  const match = pattern.exec(code)
  return match === null ? O.none() : O.some(match[0])
}

const firstSpecifier = (
  specifiers: ReadonlyArray<string>,
  predicate: (specifier: string) => boolean
): O.Option<string> => A.findFirst(specifiers, predicate)

const specifierOrSource = (specifier: O.Option<string>, source: O.Option<string>): O.Option<string> =>
  pipe(
    specifier,
    O.orElse(() => source)
  )

const isAllowedPackageImport = (specifier: string): boolean =>
  specifier === "effect" ||
  Str.startsWith("effect/")(specifier) ||
  Str.startsWith("@effect/")(specifier) ||
  Str.startsWith("@beep/")(specifier)

const isExternalImport = (specifier: string): boolean =>
  specifier !== "react" &&
  !Str.startsWith("react/")(specifier) &&
  !Str.startsWith("./")(specifier) &&
  !Str.startsWith("../")(specifier) &&
  !Str.startsWith("node:")(specifier)

const jsxEvidence = (code: string): O.Option<string> => {
  if (!Str.includes("<")(code)) return O.none()
  const source = createInMemoryTsMorphProject().createSourceFile("example.tsx", code)
  return pipe(
    O.fromUndefinedOr(
      source.getFirstDescendant(
        (node) =>
          (Node.isJsxElement(node) && node.getClosingElement().getWidth() > 0) ||
          Node.isJsxSelfClosingElement(node) ||
          Node.isJsxFragment(node)
      )
    ),
    O.map((node) => node.getText())
  )
}

const impurity = (
  code: string,
  language: "ts" | "typescript" | "tsx",
  markedFile: O.Option<string>
): O.Option<ImpureFence> => {
  const specifiers = importSpecifiers(code)
  const allowInternalSibling = O.exists(markedFile, (file) => /(?:^|[/\\])internal[/\\]/.test(file))
  const selfAlias = O.flatMap(markedFile, (file) =>
    pipe(
      firstMatch(file, /(?:^|[/\\])src[/\\][\w$-]+(?:\.[\w$-]+)*\.ts$/),
      O.map(flow(Str.replace(/^(?:[/\\])?src[/\\]/, "@/"), Str.replace(/\.ts$/, "")))
    )
  )
  const reasonAndEvidence: ReadonlyArray<readonly [ImpurityReason, O.Option<string>]> = [
    ["process-env", firstMatch(code, /\bprocess\.env\b/)],
    [
      "node-import",
      firstSpecifier(
        specifiers,
        (specifier) =>
          Str.startsWith("node:")(specifier) ||
          (Str.startsWith("@effect/platform-")(specifier) && !Str.startsWith("@effect/platform-bun")(specifier))
      )
    ],
    [
      "file-system",
      specifierOrSource(
        firstSpecifier(specifiers, (specifier) => specifier === "effect/FileSystem"),
        firstMatch(code, /\bFileSystem\.|\bnode:fs(?:\/promises)?\b/)
      )
    ],
    [
      "network",
      specifierOrSource(
        firstSpecifier(
          specifiers,
          (specifier) =>
            specifier === "effect/http" || Str.startsWith("effect/http/")(specifier) || specifier === "effect/socket"
        ),
        firstMatch(code, /\bfetch\s*\(|\bHttpClient\b/)
      )
    ],
    [
      "child-process",
      specifierOrSource(
        firstSpecifier(
          specifiers,
          (specifier) => specifier === "effect/process" || Str.startsWith("effect/process/")(specifier)
        ),
        firstMatch(code, /\bChildProcess\b|\bCommand\.make\b|\bnode:child_process\b/)
      )
    ],
    [
      "bun-runtime",
      specifierOrSource(
        firstSpecifier(
          specifiers,
          (specifier) => specifier === "bun" || Str.startsWith("@effect/platform-bun")(specifier)
        ),
        firstMatch(code, /\bBun\./)
      )
    ],
    [
      "database",
      specifierOrSource(
        firstSpecifier(
          specifiers,
          (specifier) => Str.startsWith("effect/sql")(specifier) || Str.startsWith("@effect/sql")(specifier)
        ),
        firstMatch(code, /\b(?:Sql|Database|Pg|Sqlite|Drizzle)\b|(?:postgres|mysql|sqlite|drizzle|pg)(?:\/|$)/i)
      )
    ],
    [
      "external-package-import",
      firstSpecifier(
        specifiers,
        (value) => isExternalImport(value) && !isAllowedPackageImport(value) && !O.contains(selfAlias, value)
      )
    ],
    [
      "relative-import",
      firstSpecifier(
        specifiers,
        (value) =>
          (Str.startsWith("./")(value) || Str.startsWith("../")(value)) &&
          !(allowInternalSibling && /^\.\/[\w$-]+(?:\.[\w$-]+)*\.ts$/.test(value))
      )
    ],
    [
      "jsx-react",
      language === "tsx"
        ? O.some("tsx")
        : pipe(
            firstSpecifier(specifiers, (value) => value === "react" || Str.startsWith("react/")(value)),
            O.orElse(() => jsxEvidence(code))
          )
    ]
  ]
  return pipe(
    reasonAndEvidence,
    A.findFirst((entry) => O.isSome(entry[1])),
    O.flatMap(([reason, evidence]) => O.map(evidence, (value) => ImpureFence.make({ reason, evidence: value })))
  )
}

const isDeclaredStatement = (statement: Node): boolean =>
  (Node.isVariableStatement(statement) ||
    Node.isFunctionDeclaration(statement) ||
    Node.isClassDeclaration(statement) ||
    Node.isEnumDeclaration(statement)) &&
  statement.getFirstChildByKind(SyntaxKind.DeclareKeyword) !== undefined

const isDeclaredModule = (statement: Node): boolean => Node.isModuleDeclaration(statement) && statement.isAmbient()

function isTypeOnlyModule(statement: Node): boolean {
  if (!Node.isModuleDeclaration(statement)) return false
  if (isDeclaredModule(statement)) return true
  const body = statement.getBody()
  if (body === undefined) return true
  return Node.isModuleBlock(body) ? A.every(body.getStatements(), isTypeOnlyStatement) : isTypeOnlyModule(body)
}

function isTypeOnlyStatement(statement: Node): boolean {
  return (
    Node.isImportDeclaration(statement) ||
    Node.isTypeAliasDeclaration(statement) ||
    Node.isInterfaceDeclaration(statement) ||
    isTypeOnlyModule(statement) ||
    isDeclaredStatement(statement)
  )
}

const classifyCode = (code: string, language: FenceInfo["lang"], markedFile: O.Option<string>): PurityVerdict => {
  const rejected = impurity(code, language, markedFile)
  if (O.isSome(rejected)) return rejected.value

  const project = createInMemoryTsMorphProject()
  const sourceFile = project.createSourceFile(`doctest.${language === "tsx" ? "tsx" : "ts"}`, code, {
    overwrite: true
  })
  return A.every(sourceFile.getStatements(), isTypeOnlyStatement) ? TypeOnlyFence.make({}) : PureFence.make({})
}

const classifySourceFence = (fence: ScannedFence, info: FenceInfo): PurityVerdict =>
  classifyCode(fence.code, info.lang, info.markerPresent ? O.some(fence.location.file) : O.none())

/**
 * Classifies a TypeScript fence as runnable, impure, or runtime-vacuous.
 *
 * **Example** (Classify a pure expression)
 *
 * ```ts
 * import { classifyDoctestFence } from "@beep/repo-cli/test/Docgen"
 *
 * const verdict = classifyDoctestFence("1 + 1", "ts")
 * console.log(verdict._tag)
 * ```
 *
 * @category testing
 */
export const classifyDoctestFence: {
  (language: "ts" | "typescript" | "tsx"): (code: string) => PurityVerdict
  (code: string, language: "ts" | "typescript" | "tsx"): PurityVerdict
} = dual(2, (code: string, language: "ts" | "typescript" | "tsx"): PurityVerdict =>
  classifyCode(code, language, O.none())
)

const namespaceForOption = (code: string): O.Option<string> => {
  const match = /import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s+["']effect\/Option["']/.exec(code)
  return match === null ? O.none() : O.fromUndefinedOr(match[1])
}

const isIdentifierText = (node: Node, values: ReadonlyArray<string>): boolean =>
  Node.isIdentifier(node) && A.contains(values, node.getText())

type LiteralLikePredicate = (node: Node) => boolean

const literalKeywordKinds = [SyntaxKind.TrueKeyword, SyntaxKind.FalseKeyword, SyntaxKind.NullKeyword]
const literalIdentifiers = ["undefined", "NaN", "Infinity"]

const isPrimitiveLiteral: LiteralLikePredicate = (node) =>
  Node.isStringLiteral(node) ||
  Node.isNoSubstitutionTemplateLiteral(node) ||
  Node.isNumericLiteral(node) ||
  Node.isBigIntLiteral(node) ||
  A.contains(literalKeywordKinds, node.getKind()) ||
  isIdentifierText(node, literalIdentifiers)

const isParenthesizedLiteral: LiteralLikePredicate = (node) =>
  Node.isParenthesizedExpression(node) && isLiteralLikeExpression(node.getExpression())

const isUnaryLiteral: LiteralLikePredicate = (node) =>
  Node.isPrefixUnaryExpression(node) &&
  A.contains([SyntaxKind.PlusToken, SyntaxKind.MinusToken], node.getOperatorToken()) &&
  (Node.isNumericLiteral(node.getOperand()) || isIdentifierText(node.getOperand(), ["Infinity"]))

const isArrayLiteral: LiteralLikePredicate = (node) =>
  Node.isArrayLiteralExpression(node) &&
  A.every(node.getElements(), (element) => !Node.isSpreadElement(element) && isLiteralLikeExpression(element))

const isLiteralProperty = (property: Node): boolean => {
  if (!Node.isPropertyAssignment(property)) return false
  if (property.getNameNode().getKind() === SyntaxKind.ComputedPropertyName) return false
  return O.exists(O.fromUndefinedOr(property.getInitializer()), isLiteralLikeExpression)
}

const isObjectLiteral: LiteralLikePredicate = (node) =>
  Node.isObjectLiteralExpression(node) && A.every(node.getProperties(), isLiteralProperty)

const optionCallParts = (node: Node): O.Option<readonly [string, string, ReadonlyArray<Node>]> => {
  if (!Node.isCallExpression(node)) return O.none()
  const expression = node.getExpression()
  if (!Node.isPropertyAccessExpression(expression)) return O.none()
  return O.some([expression.getExpression().getText(), expression.getName(), node.getArguments()])
}

const isNoneLiteral = (method: string, args: ReadonlyArray<Node>): boolean =>
  method === "none" && A.isReadonlyArrayEmpty(args)

const isSomeLiteral = (method: string, args: ReadonlyArray<Node>): boolean =>
  method === "some" && args.length === 1 && O.exists(O.fromUndefinedOr(args[0]), isLiteralLikeExpression)

const isOptionLiteral: LiteralLikePredicate = (node) =>
  pipe(
    optionCallParts(node),
    O.exists(
      ([owner, method, args]) =>
        A.contains(["Option", "O"], owner) && (isNoneLiteral(method, args) || isSomeLiteral(method, args))
    )
  )

const literalLikePredicates: ReadonlyArray<LiteralLikePredicate> = [
  isPrimitiveLiteral,
  isParenthesizedLiteral,
  isUnaryLiteral,
  isArrayLiteral,
  isObjectLiteral,
  isOptionLiteral
]

const isLiteralLikeExpression = (node: Node): boolean => A.some(literalLikePredicates, (predicate) => predicate(node))

const parseExpectedExpression = (expected: string): O.Option<Node> => {
  const project = createInMemoryTsMorphProject({ compilerOptions: { noLib: true, types: [] } })
  const sourceFile = project.createSourceFile("expected.ts", `const expected = (${expected})`, { overwrite: true })
  if (sourceFile.getStatements().length !== 1 || project.getProgram().getSyntacticDiagnostics(sourceFile).length > 0)
    return O.none()
  const declaration = sourceFile.getVariableDeclaration("expected")
  return O.filter(O.fromUndefinedOr(declaration?.getInitializer()), (node) => node.getEnd() === sourceFile.getEnd())
}

const normalizeOptionExpected = (expected: string, namespace: O.Option<string>): O.Option<string> => {
  if (!/^(?:Option|O)\.(?:some|none)\(/.test(expected)) return O.some(expected)
  return O.map(namespace, (alias) => Str.replace(/^(?:Option|O)\./, `${alias}.`)(expected))
}

const parseConsoleObservation = (line: string): O.Option<readonly [string, string]> => {
  const match = /^\s*console\.log\((.*)\);?\s*\/\/\s*(\S[\s\S]*?)\s*$/.exec(line)
  return match === null || !P.isString(match[1]) || !P.isString(match[2]) ? O.none() : O.some([match[1], match[2]])
}

const unwrapObservation = (node: Node): Node =>
  Node.isParenthesizedExpression(node) ||
  Node.isAsExpression(node) ||
  Node.isTypeAssertion(node) ||
  Node.isNonNullExpression(node) ||
  Node.isSatisfiesExpression(node)
    ? unwrapObservation(node.getExpression())
    : node

const isSerializedObservation = (argument: Node): boolean => {
  const value = unwrapObservation(argument)
  if (!Node.isCallExpression(value)) return false
  const callee = unwrapObservation(value.getExpression())
  if (!Node.isPropertyAccessExpression(callee) && !Node.isElementAccessExpression(callee)) return false
  if (!isIdentifierText(unwrapObservation(callee.getExpression()), ["JSON"])) return false
  if (Node.isPropertyAccessExpression(callee)) return callee.getName() === "stringify"
  const property = callee.getArgumentExpression()
  if (P.isUndefined(property)) return true
  const key = unwrapObservation(property)
  return (
    !(Node.isStringLiteral(key) || Node.isNoSubstitutionTemplateLiteral(key)) || key.getLiteralText() === "stringify"
  )
}

const consoleCallArgument = (statement: Node): O.Option<Node> => {
  if (!Node.isExpressionStatement(statement)) return O.none()
  const call = statement.getExpression()
  if (!Node.isCallExpression(call) || call.getArguments().length !== 1) return O.none()
  const target = call.getExpression()
  if (!Node.isPropertyAccessExpression(target) || target.hasQuestionDotToken() || target.getText() !== "console.log") {
    return O.none()
  }
  return O.filter(
    O.fromUndefinedOr(call.getArguments()[0]),
    (argument) => !Node.isSpreadElement(argument) && !isSerializedObservation(argument)
  )
}

const parseConsoleCallArgument = (expressionText: string): O.Option<Node> => {
  const project = createInMemoryTsMorphProject()
  const sourceFile = project.createSourceFile("console.ts", `console.log(${expressionText})`, { overwrite: true })
  return O.flatMap(O.fromUndefinedOr(sourceFile.getStatements()[0]), consoleCallArgument)
}

const normalizedExpectedExpression = (expectedText: string, optionNamespace: O.Option<string>): O.Option<string> =>
  pipe(
    parseExpectedExpression(expectedText),
    O.filter(isLiteralLikeExpression),
    O.flatMap(() => normalizeOptionExpected(expectedText, optionNamespace))
  )

const makeConsoleRewrite = (
  lineNumber: number,
  expressionText: string,
  expectedText: string,
  optionNamespace: O.Option<string>
): O.Option<ConsoleRewrite> =>
  pipe(
    O.all({
      argument: parseConsoleCallArgument(expressionText),
      expectedExpression: normalizedExpectedExpression(expectedText, optionNamespace)
    }),
    O.map(({ argument, expectedExpression }) =>
      ConsoleRewrite.make({
        line: lineNumber,
        expression: Node.isObjectLiteralExpression(argument) ? `(${expressionText})` : expressionText,
        expectedExpression
      })
    )
  )

const consoleRewriteForLine = (
  line: string,
  lineNumber: number,
  optionNamespace: O.Option<string>
): O.Option<ConsoleRewrite> =>
  O.flatMap(parseConsoleObservation(line), ([expressionText, expectedText]) =>
    makeConsoleRewrite(lineNumber, expressionText, expectedText, optionNamespace)
  )

/**
 * Finds console observations whose literal expectations can become inline doctest assertions.
 *
 * **Example** (Plan a console rewrite)
 *
 * ```ts
 * import { planConsoleRewrites } from "@beep/repo-cli/test/Docgen"
 *
 * const rewrites = planConsoleRewrites("console.log(1 + 1) // 2", 8)
 * console.log(rewrites[0]?.line)
 * ```
 *
 * @category testing
 */
export const planConsoleRewrites: {
  (startLine: number): (code: string) => ReadonlyArray<ConsoleRewrite>
  (code: string, startLine: number): ReadonlyArray<ConsoleRewrite>
} = dual(2, (code: string, startLine: number): ReadonlyArray<ConsoleRewrite> => {
  const namespace = namespaceForOption(code)
  return pipe(
    Str.split(/\r?\n/)(code),
    A.flatMap((line, index) =>
      O.match(consoleRewriteForLine(line, startLine + index, namespace), {
        onNone: A.empty<ConsoleRewrite>,
        onSome: A.of
      })
    )
  )
})

/**
 * Uses the upstream doctest transform to report an invalid inline assertion.
 *
 * **Example** (Validate an assertion)
 *
 * ```ts
 * import { validateDoctestAssertions } from "@beep/repo-cli/test/Docgen"
 * import * as O from "effect/Option"
 *
 * const issue = validateDoctestAssertions("1 + 1 // => 2", "fixture.ts", 1)
 * console.log(O.isNone(issue))
 * ```
 *
 * @category testing
 */
export const validateDoctestAssertions: {
  (file: string, line: number): (code: string) => O.Option<string>
  (code: string, file: string, line: number): O.Option<string>
} = dual(3, (code: string, file: string, line: number): O.Option<string> =>
  Result.match(
    Result.try({
      try: () => transformDoctest(code, file, line),
      catch: (cause) =>
        P.hasProperty(cause, "message") && P.isString(cause.message) ? cause.message : "Invalid assertion"
    }),
    { onFailure: O.some, onSuccess: () => O.none() }
  )
)

/**
 * Quotes an Example title for doctest metadata when one delimiter remains safe.
 *
 * - `title` — Example title to encode in fence metadata.
 * - Result — Quoted metadata when either supported delimiter is safe.
 *
 * **Example** (Quote a doctest name)
 *
 * ```ts
 * import { quotedDoctestName } from "@beep/repo-cli/test/Docgen"
 * import * as O from "effect/Option"
 *
 * const name = quotedDoctestName("Add numbers")
 * console.log(O.getOrUndefined(name))
 * ```
 *
 * @category testing
 */
export const quotedDoctestName = (title: string): O.Option<string> =>
  !Str.includes('"')(title)
    ? O.some(`name="${title}"`)
    : !Str.includes("'")(title)
      ? O.some(`name='${title}'`)
      : O.none()

const parseFenceInfo = (raw: string): FenceInfo => {
  const normalized = Str.trim(raw)
  const language = Str.startsWith("typescript")(normalized)
    ? "typescript"
    : Str.startsWith("tsx")(normalized)
      ? "tsx"
      : "ts"
  const nameMatch = /\bname=(?:"([^"]*)"|'([^']*)'|([^\s]+))/.exec(normalized)
  const name = nameMatch === null ? O.none<string>() : O.fromUndefinedOr(nameMatch[1] ?? nameMatch[2] ?? nameMatch[3])
  return FenceInfo.make({
    lang: language,
    markerPresent: Str.includes(doctestSourceMarker)(normalized),
    ...O.getSomesStruct({ name })
  })
}

const canonicalInfoString = (title: string): O.Option<string> =>
  O.map(quotedDoctestName(title), (name) => `ts ${doctestSourceMarker} ${name}`)

type ScannedFence = ScannedDoctestFence

const scanSourceFences = (
  file: string,
  source: string
): Result.Result<ReadonlyArray<ScannedFence>, DoctestAnalysisError> => {
  const owners = ownersByJSDocStart(file, source)
  return Result.map(
    jsDocFences(file, source),
    A.flatMap(({ span, fences }) => {
      const exampleTitles = pipe(
        parseJSDocSections(ParseJSDocSectionsOptions.make({ commentText: span.text })).sections,
        A.filter((section) => section.name === "Example"),
        A.map((section) => section.title)
      )
      const owner = MutableHashMap.get(owners, span.start)
      return A.map(fences, ({ detail, codeStartLine, startLine, endLine }, index) =>
        ScannedDoctestFence.make({
          code: detail.code,
          codeStartLine,
          infoString: detail.infoString,
          location: FenceLocation.make({
            file,
            startLine,
            endLine,
            ...O.getSomesStruct({
              enclosingSymbol: O.flatMap(owner, ownJSDocNodeName),
              exampleTitle: O.fromUndefinedOr(exampleTitles[index])
            })
          })
        })
      )
    })
  )
}

const markedImpureFindings = (
  fence: ScannedFence,
  info: FenceInfo,
  verdict: ImpureFence
): ReadonlyArray<DoctestFinding> =>
  info.markerPresent
    ? A.of(
        DoctestFinding.make({
          kind: "marked-impure",
          location: fence.location,
          info,
          verdict,
          message: `Marked fence is impure: ${verdict.reason} (${verdict.evidence}).`
        })
      )
    : A.empty()

const missingTitleFinding = (
  fence: ScannedFence,
  info: FenceInfo,
  verdict: Exclude<PurityVerdict, ImpureFence>
): DoctestFinding =>
  DoctestFinding.make({
    kind: "missing-example-title",
    location: fence.location,
    info,
    verdict,
    message: "Runnable TypeScript fence has no enclosing titled Example section."
  })

const unnameableTitleFinding = (
  fence: ScannedFence,
  info: FenceInfo,
  verdict: Exclude<PurityVerdict, ImpureFence>
): DoctestFinding =>
  DoctestFinding.make({
    kind: "unnameable-example-title",
    location: fence.location,
    info,
    verdict,
    message: "Example title contains both quote delimiters and cannot be represented by upstream metadata."
  })

const markerFindings = (
  fence: ScannedFence,
  info: FenceInfo,
  verdict: Exclude<PurityVerdict, ImpureFence>,
  canonicalInfo: string,
  plan: O.Option<MarkPlan>
): ReadonlyArray<DoctestFinding> => {
  if (!info.markerPresent) {
    return A.of(
      DoctestFinding.make({
        kind: "pure-unmarked",
        location: fence.location,
        info,
        verdict,
        message: "Pure fence is not marked for runtime documentation testing.",
        ...O.getSomesStruct({ plan })
      })
    )
  }
  if (fence.infoString !== canonicalInfo) {
    return A.of(
      DoctestFinding.make({
        kind: "marker-metadata-drift",
        location: fence.location,
        info,
        verdict,
        message: `Marked fence metadata must be '${canonicalInfo}'.`,
        ...O.getSomesStruct({ plan })
      })
    )
  }
  return O.exists(plan, (value) => A.isReadonlyArrayNonEmpty(value.consoleRewrites))
    ? A.of(
        DoctestFinding.make({
          kind: "console-rewrite",
          location: fence.location,
          info,
          verdict,
          message: "Marked fence contains console observations that can become inline doctest assertions.",
          ...O.getSomesStruct({ plan })
        })
      )
    : A.empty()
}

const typeOnlyFindings = (
  fence: ScannedFence,
  info: FenceInfo,
  verdict: Exclude<PurityVerdict, ImpureFence>,
  plan: O.Option<MarkPlan>
): ReadonlyArray<DoctestFinding> =>
  verdict._tag === "typeOnly"
    ? A.of(
        DoctestFinding.make({
          kind: "type-only",
          location: fence.location,
          info,
          verdict,
          message: "Fence is runtime-vacuous after TypeScript syntax is stripped.",
          ...O.getSomesStruct({ plan })
        })
      )
    : A.empty()

const invalidAssertionFindings = (
  fence: ScannedFence,
  info: FenceInfo,
  verdict: Exclude<PurityVerdict, ImpureFence>
): ReadonlyArray<DoctestFinding> =>
  info.markerPresent
    ? pipe(
        validateDoctestAssertions(fence.code, fence.location.file, fence.location.startLine),
        O.map((message) =>
          DoctestFinding.make({ kind: "invalid-assertion", location: fence.location, info, verdict, message })
        ),
        O.match({ onNone: A.empty<DoctestFinding>, onSome: A.of })
      )
    : A.empty()

const findingForFence = (source: string, fence: ScannedFence): ReadonlyArray<DoctestFinding> => {
  const info = parseFenceInfo(fence.infoString)
  const verdict = classifySourceFence(fence, info)
  if (verdict._tag === "impure") return markedImpureFindings(fence, info, verdict)

  const title = O.fromUndefinedOr(fence.location.exampleTitle)
  if (O.isNone(title)) return A.of(missingTitleFinding(fence, info, verdict))

  const canonical = canonicalInfoString(title.value)
  if (O.isNone(canonical)) return A.of(unnameableTitleFinding(fence, info, verdict))

  const consoleRewrites = planConsoleRewrites(fence.code, fence.codeStartLine)
  const plan = MarkPlan.makeOption({
    location: fence.location,
    sourceDigest: sourceDigest(source),
    expectedInfoString: canonical.value,
    addMarker: !info.markerPresent,
    ...O.getSomesStruct({
      addName: O.isNone(O.fromUndefinedOr(info.name))
        ? O.some(Str.slice(`ts ${doctestSourceMarker} `.length)(canonical.value))
        : O.none<string>()
    }),
    consoleRewrites
  })
  return A.flatten([
    markerFindings(fence, info, verdict, canonical.value, plan),
    typeOnlyFindings(fence, info, verdict, plan),
    invalidAssertionFindings(fence, info, verdict)
  ])
}

type DoctestSourceInspection = {
  readonly fences: number
  readonly findings: ReadonlyArray<DoctestFinding>
}

const inspectSource = (
  file: string,
  source: string
): Result.Result<
  { readonly fences: ReadonlyArray<ScannedFence>; readonly findings: ReadonlyArray<DoctestFinding> },
  DoctestAnalysisError
> =>
  Result.map(scanSourceFences(file, source), (fences) => ({
    fences,
    findings: A.flatMap(fences, (fence) => findingForFence(source, fence))
  }))

/**
 * Analyzes an in-memory source file without filesystem or Git dependencies.
 *
 * **Details**
 *
 * The result fails with a {@link DoctestAnalysisError} when a JSDoc comment's
 * Markdown cannot be read, as `doctest verify` does, instead of reporting the
 * file without that comment's fences.
 *
 * **Example** (Inspect empty source)
 *
 * ```ts import.meta.vitest name="Inspect empty source"
 * import { analyzeDoctestSourceForTesting } from "@beep/repo-cli/test/Docgen"
 * import * as Result from "effect/Result"
 *
 * const inspection = analyzeDoctestSourceForTesting("packages/example/src/index.ts", "")
 * Result.getOrUndefined(inspection)?.fences // => 0
 * ```
 *
 * @category testing
 */
export const analyzeDoctestSourceForTesting: {
  (source: string): (file: string) => Result.Result<DoctestSourceInspection, DoctestAnalysisError>
  (file: string, source: string): Result.Result<DoctestSourceInspection, DoctestAnalysisError>
} = dual(2, (file: string, source: string): Result.Result<DoctestSourceInspection, DoctestAnalysisError> =>
  Result.map(inspectSource(file, source), ({ fences, findings }) => ({ fences: fences.length, findings }))
)

/**
 * Scans an in-memory source file for the JSDoc TypeScript fences the analyzer reads.
 *
 * **Details**
 *
 * A JSDoc comment that holds an unterminated fence fails the scan with a
 * {@link DoctestAnalysisError} at the comment's first line, so its fences are
 * never silently left unchecked.
 *
 * **Example** (Scan one example fence)
 *
 * ```ts import.meta.vitest name="Scan one example fence"
 * import { scanDoctestFencesForTesting } from "@beep/repo-cli/test/Docgen"
 * import * as Result from "effect/Result"
 *
 * const fence = "`".repeat(3)
 * const source = ["/**", " * **Example** (One)", " *", ` * ${fence}ts`, " * 1 + 1", ` * ${fence}`, " *" + "/"].join("\n")
 * const scanned = scanDoctestFencesForTesting("packages/example/src/index.ts", source)
 * Result.getOrUndefined(scanned)?.[0]?.codeStartLine // => 5
 * ```
 *
 * **Example** (Refuse an unterminated fence)
 *
 * ```ts import.meta.vitest name="Refuse an unterminated fence"
 * import { scanDoctestFencesForTesting } from "@beep/repo-cli/test/Docgen"
 * import * as Result from "effect/Result"
 *
 * const fence = "~".repeat(3)
 * const source = ["/**", ` * ${fence}ts`, " * 1 + 1", " *" + "/"].join("\n")
 * Result.isFailure(scanDoctestFencesForTesting("packages/example/src/index.ts", source)) // => true
 * ```
 *
 * @category testing
 */
export const scanDoctestFencesForTesting: {
  (source: string): (file: string) => Result.Result<ReadonlyArray<ScannedDoctestFence>, DoctestAnalysisError>
  (file: string, source: string): Result.Result<ReadonlyArray<ScannedDoctestFence>, DoctestAnalysisError>
} = dual(2, scanSourceFences)

/**
 * Computes the analyzer findings for one scanned fence of a source file.
 *
 * **Example** (Find an unmarked pure fence)
 *
 * ```ts import.meta.vitest name="Find an unmarked pure fence"
 * import { FenceLocation, ScannedDoctestFence } from "@beep/repo-cli/commands/Docgen"
 * import { doctestFenceFindingsForTesting } from "@beep/repo-cli/test/Docgen"
 *
 * const fence = ScannedDoctestFence.make({
 *   code: "1 + 1",
 *   codeStartLine: 5,
 *   infoString: "ts",
 *   location: FenceLocation.make({ file: "packages/example/src/index.ts", startLine: 4, endLine: 6, exampleTitle: "One" }),
 * })
 * doctestFenceFindingsForTesting("", fence)[0]?.kind // => "pure-unmarked"
 * ```
 *
 * @category testing
 */
export const doctestFenceFindingsForTesting: {
  (fence: ScannedDoctestFence): (source: string) => ReadonlyArray<DoctestFinding>
  (source: string, fence: ScannedDoctestFence): ReadonlyArray<DoctestFinding>
} = dual(2, findingForFence)

const gitErrorAdapter: GitCommandErrorAdapter<DoctestAnalysisError> = {
  onSpawnFailure: (commandLine) => () => DoctestAnalysisError.make({ message: `Failed to spawn ${commandLine}.` }),
  onNonZeroExit: ({ commandLine, exitCode }) =>
    DoctestAnalysisError.make({ message: `${commandLine} failed with exit code ${exitCode}.` }),
  onTruncated: O.none()
}

const DOCTEST_PATHSPEC = ["packages", "apps"]

/**
 * Resolves the existing changed Doctest host files for a test-controlled repository root.
 *
 * - `repoRoot` — Repository root used for Git and filesystem resolution.
 * - Result — Existing changed TypeScript and TSX host paths.
 *
 * **Example** (Build changed-file discovery)
 *
 * ```ts
 * import { discoverChangedDoctestFilesForTesting } from "@beep/repo-cli/test/Docgen"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(discoverChangedDoctestFilesForTesting("/repo")))
 * ```
 *
 * @category testing
 */
export const discoverChangedDoctestFilesForTesting = Effect.fn("Doctest.discoverChangedFiles")(function* (
  repoRoot: string
) {
  const git = yield* Git
  const pathspec = DOCTEST_PATHSPEC
  const [committed, dirty, untracked] = yield* Effect.all(
    [
      git
        .changedFiles(repoRoot, { base: "origin/main", head: "HEAD", pathspec })
        .pipe(
          Effect.mapError(
            adaptGitKitError(GitCommand.changedFiles("origin/main", "HEAD", false, { pathspec }), gitErrorAdapter)
          )
        ),
      git
        .unstagedChanges(repoRoot, { head: "HEAD", pathspec })
        .pipe(
          Effect.mapError(
            adaptGitKitError(GitCommand.unstagedChanges(false, { head: "HEAD", pathspec }), gitErrorAdapter)
          )
        ),
      git
        .untrackedFiles(repoRoot, { pathspec })
        .pipe(Effect.mapError(adaptGitKitError(GitCommand.untrackedFiles(false, pathspec), gitErrorAdapter)))
    ],
    { concurrency: 1 }
  )
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const candidates = pipe(
    [...committed, ...dirty, ...untracked],
    A.filter(isDoctestSourcePath),
    A.dedupe,
    A.sort(Order.String)
  )
  return yield* Effect.filter(candidates, (file) => fs.exists(path.join(repoRoot, file))).pipe(
    Effect.mapError(() => DoctestAnalysisError.make({ message: "Failed to inspect changed Doctest source files." }))
  )
})

const discoverFiles = Effect.fn("Doctest.discoverFiles")(function* (config: DoctestCliConfig) {
  const repoRoot = yield* findRepoRoot().pipe(
    Effect.mapError(() => DoctestAnalysisError.make({ message: "Failed to locate repository root." }))
  )
  const path = yield* Path.Path
  const fsUtils = yield* FsUtils
  const packagePrefix = yield* O.match(O.fromUndefinedOr(config.filter), {
    onNone: () => Effect.succeed(O.none<string>()),
    onSome: Effect.fnUntraced(function* (filter) {
      const workspaces = yield* workspaceDirectories(repoRoot).pipe(
        Effect.mapError(() => DoctestAnalysisError.make({ message: "Failed to resolve workspaces." }))
      )
      const workspace = HashMap.get(workspaces, filter)
      if (O.isNone(workspace)) {
        return yield* DoctestAnalysisError.make({ message: `Unknown workspace filter '${filter}'.` })
      }
      return O.some(`${normalizeSlashes(path.relative(repoRoot, workspace.value))}/`)
    })
  })
  const includePatterns = A.flatMap(config.include, (pattern) => {
    if (O.isNone(packagePrefix) || Str.startsWith("packages/")(pattern) || Str.startsWith("apps/")(pattern)) {
      return A.of(pattern)
    }
    return Str.startsWith("src/")(pattern)
      ? A.of(`${packagePrefix.value}${pattern}`)
      : [`${packagePrefix.value}${pattern}`, `${packagePrefix.value}src/${pattern}`]
  })
  const selected = A.isReadonlyArrayNonEmpty(includePatterns)
    ? yield* fsUtils
        .globFiles(includePatterns, GlobOptions.make({ cwd: repoRoot }))
        .pipe(Effect.mapError(() => DoctestAnalysisError.make({ message: "Failed to expand doctest include globs." })))
    : O.isSome(packagePrefix)
      ? yield* fsUtils
          .globFiles([
            path.join(repoRoot, packagePrefix.value, "src", "**", "*.ts"),
            path.join(repoRoot, packagePrefix.value, "src", "**", "*.tsx")
          ])
          .pipe(
            Effect.mapError(() => DoctestAnalysisError.make({ message: "Failed to discover package source files." }))
          )
      : yield* discoverChangedDoctestFilesForTesting(repoRoot)
  const relative = A.map(selected, (file) =>
    path.isAbsolute(file) ? normalizeSlashes(path.relative(repoRoot, file)) : normalizeSlashes(file)
  )
  return {
    repoRoot,
    files: pipe(
      relative,
      A.filter(isDoctestSourcePath),
      A.filter((file) => O.isNone(packagePrefix) || Str.startsWith(packagePrefix.value)(file)),
      A.dedupe,
      A.sort(Order.String)
    )
  }
})

const analyzeWithServices = Effect.fn("Doctest.analyze")(function* (config: DoctestCliConfig) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { files, repoRoot } = yield* discoverFiles(config)
  const perFile = yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (file) {
      const source = yield* fs
        .readFileString(path.join(repoRoot, file))
        .pipe(Effect.mapError(() => DoctestAnalysisError.make({ message: "Failed to read source file.", file })))
      return yield* Effect.fromResult(inspectSource(file, source))
    }),
    { concurrency: 8 }
  )
  const fences = A.flatMap(perFile, (entry) => entry.fences)
  const findings = A.flatMap(perFile, (entry) => entry.findings)
  const verdicts = A.map(fences, (fence) => classifySourceFence(fence, parseFenceInfo(fence.infoString)))
  const infos = A.map(fences, (fence) => parseFenceInfo(fence.infoString))
  const plans = pipe(
    findings,
    A.flatMap((finding) => O.match(O.fromUndefinedOr(finding.plan), { onNone: A.empty<MarkPlan>, onSome: A.of })),
    A.dedupeWith(
      (left, right) =>
        left.location.file === right.location.file && left.location.startLine === right.location.startLine
    )
  )
  return DoctestReport.make({
    schemaVersion: "doctest-report/v1",
    config,
    counts: DoctestCounts.make({
      files: files.length,
      fences: fences.length,
      pure: A.filter(verdicts, (verdict) => verdict._tag === "pure").length,
      impure: A.filter(verdicts, (verdict) => verdict._tag === "impure").length,
      typeOnly: A.filter(verdicts, (verdict) => verdict._tag === "typeOnly").length,
      marked: A.filter(infos, (info) => info.markerPresent).length,
      unmarked: A.filter(infos, (info) => !info.markerPresent).length,
      plannedMarkers: A.filter(plans, (plan) => plan.addMarker).length,
      plannedConsoleRewrites: A.reduce(plans, 0, (count, plan) => count + plan.consoleRewrites.length),
      findings: findings.length
    }),
    findings,
    changedFiles: []
  })
})

const validateReport = (report: DoctestReport): Effect.Effect<void, DoctestAnalysisError> => {
  const blocking = A.filter(
    report.findings,
    (finding) => finding.kind !== "pure-unmarked" && finding.kind !== "type-only"
  )
  return A.isReadonlyArrayEmpty(blocking)
    ? Effect.void
    : DoctestAnalysisError.make({ message: `Doctest verification found ${blocking.length} blocking finding(s).` })
}

const plansByFile = (plans: ReadonlyArray<MarkPlan>): HashMap.HashMap<string, ReadonlyArray<MarkPlan>> =>
  A.reduce(plans, HashMap.empty<string, ReadonlyArray<MarkPlan>>(), (grouped, plan) =>
    HashMap.modifyAt(grouped, plan.location.file, (current) =>
      O.some(O.match(current, { onNone: () => [plan], onSome: (values) => A.append(values, plan) }))
    )
  )

const replaceSourceLine = (
  lines: ReadonlyArray<string>,
  index: number,
  replacement: string,
  error: DoctestRewriteError
): Effect.Effect<ReadonlyArray<string>, DoctestRewriteError> =>
  Effect.fromOption(A.replace(lines, index, replacement), () => error)

const WHOLE_FENCE_MARKER_RUN = /(`{3,}|~{3,}).*$/

const applyMarkerEdit = (
  file: string,
  lines: ReadonlyArray<string>,
  plan: MarkPlan
): Effect.Effect<ReadonlyArray<string>, DoctestRewriteError> => {
  const openingIndex = plan.location.startLine - 1
  const opening = lines[openingIndex]
  if (opening === undefined || !/`{3,}|~{3,}/.test(opening)) {
    return DoctestRewriteError.make({
      message: "Opening fence no longer matches the analyzed location.",
      file,
      line: plan.location.startLine
    })
  }
  return replaceSourceLine(
    lines,
    openingIndex,
    Str.replace(WHOLE_FENCE_MARKER_RUN, `$1${plan.expectedInfoString}`)(opening),
    DoctestRewriteError.make({
      message: "Opening fence no longer matches the analyzed location.",
      file,
      line: plan.location.startLine
    })
  )
}

const applyConsoleEdit = (
  file: string,
  lines: ReadonlyArray<string>,
  rewrite: ConsoleRewrite
): Effect.Effect<ReadonlyArray<string>, DoctestRewriteError> => {
  const lineIndex = rewrite.line - 1
  const current = lines[lineIndex]
  if (current === undefined) {
    return DoctestRewriteError.make({ message: "Console rewrite line is missing.", file, line: rewrite.line })
  }
  const indentation = /^\s*(?:\*\s*)?/.exec(current)?.[0] ?? ""
  return replaceSourceLine(
    lines,
    lineIndex,
    `${indentation}${rewrite.expression} // => ${rewrite.expectedExpression}`,
    DoctestRewriteError.make({ message: "Console rewrite line is missing.", file, line: rewrite.line })
  )
}

const initialRewrite = (lines: ReadonlyArray<string>): Effect.Effect<ReadonlyArray<string>, DoctestRewriteError> =>
  Effect.succeed(lines)

const applyConsoleEdits = (
  file: string,
  lines: ReadonlyArray<string>,
  rewrites: ReadonlyArray<ConsoleRewrite>
): Effect.Effect<ReadonlyArray<string>, DoctestRewriteError> =>
  A.reduce(rewrites, initialRewrite(lines), (updated, rewrite) =>
    Effect.flatMap(updated, (current) => applyConsoleEdit(file, current, rewrite))
  )

const applyPlanEdits = (
  file: string,
  lines: ReadonlyArray<string>,
  plan: MarkPlan
): Effect.Effect<ReadonlyArray<string>, DoctestRewriteError> =>
  Effect.flatMap(applyMarkerEdit(file, lines, plan), (marked) => applyConsoleEdits(file, marked, plan.consoleRewrites))

const applyRewritePlans = (
  file: string,
  lines: ReadonlyArray<string>,
  plans: ReadonlyArray<MarkPlan>
): Effect.Effect<ReadonlyArray<string>, DoctestRewriteError> =>
  pipe(
    plans,
    A.sort(Order.mapInput(Order.Number, (value: MarkPlan) => -value.location.startLine)),
    A.reduce(initialRewrite(lines), (updated, plan) =>
      Effect.flatMap(updated, (current) => applyPlanEdits(file, current, plan))
    )
  )

const invalidRewrittenPlan = (file: string, rewritten: string, plans: ReadonlyArray<MarkPlan>): O.Option<MarkPlan> => {
  const fences = Result.getOrElse(scanSourceFences(file, rewritten), A.empty<ScannedFence>)
  return A.findFirst(plans, (plan) => {
    const rescanned = A.findFirst(fences, (fence) => fence.location.startLine === plan.location.startLine)
    return (
      O.isNone(rescanned) || O.isSome(validateDoctestAssertions(rescanned.value.code, file, plan.location.startLine))
    )
  })
}

const validateRewrittenSource = (
  file: string,
  rewritten: string,
  plans: ReadonlyArray<MarkPlan>
): Effect.Effect<string, DoctestRewriteError> =>
  O.match(invalidRewrittenPlan(file, rewritten, plans), {
    onNone: () => Effect.succeed(rewritten),
    onSome: (plan) =>
      DoctestRewriteError.make({
        message: "Rewritten fence failed upstream doctest transform validation.",
        file,
        line: plan.location.startLine
      })
  })

const rewriteSource = (
  file: string,
  source: string,
  plans: ReadonlyArray<MarkPlan>
): Effect.Effect<string, DoctestRewriteError, SecureRandom.SecureRandom> => {
  if (A.some(plans, (plan) => plan.sourceDigest !== sourceDigest(source))) {
    return DoctestRewriteError.make({ message: "Source changed after analysis; refusing stale plan.", file })
  }
  const lines = A.fromIterable(Str.split(/\r?\n/)(source))
  return Effect.flatMap(applyRewritePlans(file, lines, plans), (rewrittenLines) =>
    validateRewrittenSource(file, A.join(rewrittenLines, Str.includes("\r\n")(source) ? "\r\n" : "\n"), plans)
  )
}

/**
 * Applies verified rewrite plans to an in-memory source string for focused tests.
 *
 * **Example** (Rewrite unchanged source)
 *
 * ```ts
 * import { rewriteDoctestSourceForTesting } from "@beep/repo-cli/test/Docgen"
 * import * as Effect from "effect/Effect";
 * const rewritten = Effect.runSync(
 *   rewriteDoctestSourceForTesting("packages/example/src/index.ts", "export const value = 1", [])
 * )
 * console.log(rewritten)
 * ```
 *
 * @category testing
 */
export const rewriteDoctestSourceForTesting: {
  (source: string, plans: ReadonlyArray<MarkPlan>): (file: string) => Effect.Effect<string, DoctestRewriteError>
  (file: string, source: string, plans: ReadonlyArray<MarkPlan>): Effect.Effect<string, DoctestRewriteError>
} = dual(3, rewriteSource)

const rewriteWithServices = Effect.fn("Doctest.rewrite")(function* (plans: ReadonlyArray<MarkPlan>, write: boolean) {
  const repoRoot = yield* findRepoRoot().pipe(
    Effect.mapError(() => DoctestRewriteError.make({ message: "Failed to locate repository root.", file: "." }))
  )
  const fs = yield* FileSystem.FileSystem
  const fsUtils = yield* FsUtils
  const path = yield* Path.Path
  const transformed = yield* Effect.forEach(
    HashMap.toEntries(plansByFile(plans)),
    Effect.fnUntraced(function* ([file, filePlans]) {
      const absolute = path.join(repoRoot, file)
      const source = yield* fs
        .readFileString(absolute)
        .pipe(Effect.mapError(() => DoctestRewriteError.make({ message: "Failed to read planned source file.", file })))
      return [file, absolute, yield* rewriteSource(file, source, filePlans)] as const
    }),
    { concurrency: 1 }
  )
  if (write) {
    yield* Effect.forEach(
      transformed,
      Effect.fnUntraced(function* ([file, absolute, content]) {
        yield* fsUtils
          .modifyFile(absolute, () => content)
          .pipe(
            Effect.mapError(() => DoctestRewriteError.make({ message: "Failed to write rewritten source file.", file }))
          )
      }),
      { concurrency: 1 }
    )
  }
  return A.map(transformed, ([file]) => file)
})

/**
 * Supplies the filesystem-backed doctest analyzer used by CLI commands.
 *
 * **Gotchas**
 *
 * A JSDoc comment that holds an unterminated fence fails the
 * scan with a `DoctestAnalysisError`: its fences cannot be read reliably, and passing it would
 * let `doctest verify` skip its marked examples.
 *
 * **Example** (Inspect the live analyzer layer)
 *
 * ```ts
 * import { DoctestFenceAnalyzerLive } from "@beep/repo-cli/test/Docgen"
 * import * as Layer from "effect/Layer";
 * console.log(Layer.isLayer(DoctestFenceAnalyzerLive))
 * ```
 *
 * @category layers
 */
export const DoctestFenceAnalyzerLive = Layer.effect(
  DoctestFenceAnalyzer,
  Effect.gen(function* () {
    const context = yield* Effect.context<
      | SecureRandom.SecureRandom
      | FileSystem.FileSystem
      | Path.Path
      | FsUtils
      | ChildProcessSpawner.ChildProcessSpawner
      | Git
    >()
    return {
      analyze: Effect.fn("DoctestFenceAnalyzer.analyze")((config) =>
        analyzeWithServices(config).pipe(Effect.provide(context))
      ),
      validateMarkedAssertions: validateReport
    }
  })
)

/**
 * Supplies the filesystem-backed doctest rewriter used by CLI commands.
 *
 * **Example** (Inspect the live rewriter layer)
 *
 * ```ts
 * import { DoctestFenceRewriterLive } from "@beep/repo-cli/test/Docgen"
 * import * as Layer from "effect/Layer";
 * console.log(Layer.isLayer(DoctestFenceRewriterLive))
 * ```
 *
 * @category layers
 */
export const DoctestFenceRewriterLive = Layer.effect(
  DoctestFenceRewriter,
  Effect.gen(function* () {
    const context = yield* Effect.context<SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | FsUtils>()
    return {
      preview: Effect.fn("DoctestFenceRewriter.preview")((plans) =>
        rewriteWithServices(plans, false).pipe(Effect.provide(context))
      ),
      write: Effect.fn("DoctestFenceRewriter.write")((plans) =>
        rewriteWithServices(plans, true).pipe(Effect.provide(context))
      )
    }
  })
)

/**
 * Builds an analyzer layer from a test-controlled service implementation.
 *
 * - `service` — Analyzer implementation supplied by the test.
 * - Result — A layer that provides the supplied analyzer.
 *
 * **Example** (Provide an analyzer that reports a parsing failure)
 *
 * ```ts
 * import { DoctestAnalysisError, DoctestCliConfig, DoctestFenceAnalyzer } from "@beep/repo-cli/commands/Docgen"
 * import { makeDoctestAnalyzerLayer } from "@beep/repo-cli/test/Docgen"
 * import * as Effect from "effect/Effect"
 *
 * const layer = makeDoctestAnalyzerLayer({
 *   analyze: () => Effect.fail(DoctestAnalysisError.make({ message: "Invalid example", line: 4 })),
 *   validateMarkedAssertions: () => Effect.void
 * })
 * const config = DoctestCliConfig.make({ write: false, include: ["src/index.ts"], json: true })
 * const report = DoctestFenceAnalyzer.use((service) => service.analyze(config)).pipe(Effect.provide(layer))
 * console.log(Effect.runSync(Effect.flip(report)).line) // 4
 * ```
 *
 * @category testing
 */
export const makeDoctestAnalyzerLayer = (service: DoctestFenceAnalyzerShape) =>
  Layer.succeed(DoctestFenceAnalyzer)(service)

/**
 * Builds a rewriter layer from a test-controlled service implementation.
 *
 * - `service` — Rewriter implementation supplied by the test.
 * - Result — A layer that provides the supplied rewriter.
 *
 * **Example** (Provide a test rewriter)
 *
 * ```ts
 * import { makeDoctestRewriterLayer } from "@beep/repo-cli/test/Docgen"
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 * const layer = makeDoctestRewriterLayer({
 *   preview: () => Effect.succeed([]),
 *   write: () => Effect.succeed([])
 * })
 * console.log(Layer.isLayer(layer))
 * ```
 *
 * @category testing
 */
export const makeDoctestRewriterLayer = (service: DoctestFenceRewriterShape) =>
  Layer.succeed(DoctestFenceRewriter)(service)
