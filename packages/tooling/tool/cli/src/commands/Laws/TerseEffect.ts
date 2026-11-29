/**
 * Terse Effect style migration and check logic.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { toPosixPath } from "@beep/repo-utils/schemas/TypeScriptSourceExclusions";
import { ArrayKeyDefaultEmpty, BoolKeyDefaultFalse } from "@beep/schema/SchemaUtils/withKeyDefaults";
import { A, Str, thunkEmptyStr } from "@beep/utils";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Inspectable from "effect/Inspectable";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { Node, Project, SyntaxKind } from "ts-morph";
import {
  isEcosystemMemberSourcePath,
  isExcludedLawScanPath,
  LawScanProject,
  withReleasedSourceFile,
} from "./internal/LawScan.ts";
import { TerseEffectRulesPersistenceError } from "./Laws.errors.ts";
import type { ArrowFunction, CallExpression, FunctionDeclaration, ObjectLiteralExpression, SourceFile } from "ts-morph";

const $I = $RepoCliId.create("commands/Laws/TerseEffect");

/**
 * **Example** (Configure terse Effect scanning)
 * ```ts
 * console.log("TerseEffectRulesOptions")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TerseEffectRulesOptions extends S.Opaque<TerseEffectRulesOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    write: BoolKeyDefaultFalse,
    strictCheck: BoolKeyDefaultFalse,
    excludePaths: ArrayKeyDefaultEmpty(S.String),
    includePaths: S.Array(S.String).pipe(S.optionalKey),
  }).pipe(
    $I.annoteSchema("TerseEffectRulesOptions", {
      description: "Runtime options for terse Effect style migration checks.",
    })
  )
) {}

/**
 * **Example** (Reference the terse-effect rules summary)
 *
 * ```ts
 * console.log("TerseEffectRulesSummary")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TerseEffectRulesSummary extends S.Opaque<TerseEffectRulesSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    touchedFiles: S.Finite,
    helpersSimplified: S.Finite,
    thunkHelpersSimplified: S.Finite,
    flowCandidatesDetected: S.Finite,
    optionObjectCompactionCandidatesDetected: S.Finite,
    conditionalOptionalObjectSpreadCandidatesDetected: S.Finite,
    nestedOptionMatchCandidatesDetected: S.Finite,
    nestedBoolMatchCandidatesDetected: S.Finite,
    dualOverloadCandidatesDetected: S.Finite,
    strictFailure: S.Boolean,
    changedFiles: ArrayKeyDefaultEmpty(S.String),
    blockingFiles: ArrayKeyDefaultEmpty(S.String),
    informationalFiles: ArrayKeyDefaultEmpty(S.String),
    rewritableFiles: ArrayKeyDefaultEmpty(S.String),
    blockingFindings: ArrayKeyDefaultEmpty(S.String),
    informationalFindings: ArrayKeyDefaultEmpty(S.String),
    rewritableFindings: ArrayKeyDefaultEmpty(S.String),
  }).pipe(
    $I.annoteSchema("TerseEffectRulesSummary", {
      description: "Summary of terse Effect style migration results.",
    })
  )
) {}

const THUNK_HELPER_NAMES = [
  "thunkUndefined",
  "thunkEmptyStr",
  "thunkNull",
  "thunkTrue",
  "thunkFalse",
  "thunk0",
] as const;

type ThunkHelperName = (typeof THUNK_HELPER_NAMES)[number];

const LITERAL_THUNK_HELPER_MATCHERS: ReadonlyArray<
  readonly [predicate: P.Predicate<Node>, helperName: ThunkHelperName]
> = [
  [(expression) => Node.isIdentifier(expression) && expression.getText() === "undefined", "thunkUndefined"],
  [(expression) => Node.isStringLiteral(expression) && expression.getLiteralText() === "", "thunkEmptyStr"],
  [(expression) => expression.getKind() === SyntaxKind.NullKeyword, "thunkNull"],
  [(expression) => expression.getKind() === SyntaxKind.TrueKeyword, "thunkTrue"],
  [(expression) => expression.getKind() === SyntaxKind.FalseKeyword, "thunkFalse"],
  [(expression) => Node.isNumericLiteral(expression) && expression.getText() === "0", "thunk0"],
];

const OPTION_MATCH_HANDLER_NAMES = ["onNone", "onSome"] as const;

const BOOL_MATCH_HANDLER_NAMES = ["onFalse", "onTrue"] as const;

const INCLUDED_GLOBS = ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"] as const;
const SOURCE_FILE_GLOBS = [...INCLUDED_GLOBS, "!**/docs/**"] as const;

const findingText = (sourceFile: import("ts-morph").SourceFile, filePath: string, kind: string, node: Node): string => {
  const position = sourceFile.getLineAndColumnAtPos(node.getStart());
  return `${filePath}:${position.line}:${position.column} ${kind}`;
};

const getCallExpressionArgument = (callExpression: CallExpression, index: number): O.Option<import("ts-morph").Node> =>
  A.get(callExpression.getArguments(), index);

const getSimpleIdentifierParameterName = (arrowFunction: ArrowFunction): O.Option<string> => {
  const parameters = arrowFunction.getParameters();
  if (parameters.length !== 1) {
    return O.none();
  }

  const parameter = parameters[0];
  if (
    P.isUndefined(parameter) ||
    !Node.isIdentifier(parameter.getNameNode()) ||
    P.isNotUndefined(parameter.getInitializer()) ||
    parameter.hasQuestionToken() ||
    parameter.isRestParameter()
  ) {
    return O.none();
  }

  return O.some(parameter.getName());
};

const typeArgumentSuffix = (callExpression: CallExpression): string =>
  pipe(
    callExpression.getTypeArguments(),
    A.match({
      onEmpty: thunkEmptyStr,
      onNonEmpty: (typeArguments) =>
        `<${pipe(
          typeArguments,
          A.map((typeArgument) => typeArgument.getText()),
          A.join(", ")
        )}>`,
    })
  );

const getZeroArgHelperReference = (callExpression: CallExpression): O.Option<string> => {
  const expression = callExpression.getExpression();

  if (!Node.isPropertyAccessExpression(expression) || callExpression.getArguments().length !== 0) {
    return O.none();
  }

  const receiverText = expression.getExpression().getText();
  const propertyText = expression.getName();

  if ((receiverText === "A" && propertyText === "empty") || (receiverText === "O" && propertyText === "none")) {
    return O.some(`${receiverText}.${propertyText}${typeArgumentSuffix(callExpression)}`);
  }

  return O.none();
};

const getSingleArgHelperReference = (callExpression: CallExpression, parameterName: string): O.Option<string> => {
  const expression = callExpression.getExpression();
  const argumentsList = callExpression.getArguments();

  if (
    !Node.isPropertyAccessExpression(expression) ||
    argumentsList.length !== 1 ||
    !pipe(
      getCallExpressionArgument(callExpression, 0),
      O.exists((argument) => Node.isIdentifier(argument) && argument.getText() === parameterName)
    )
  ) {
    return O.none();
  }

  const receiverText = expression.getExpression().getText();
  const propertyText = expression.getName();
  const suffix = typeArgumentSuffix(callExpression);

  if (receiverText === "A" && propertyText === "make") {
    return O.some(`A.of${suffix}`);
  }

  if (receiverText === "O" && propertyText === "some") {
    return O.some(`O.some${suffix}`);
  }

  return O.none();
};

const getArrowReplacement = (arrowFunction: ArrowFunction): O.Option<string> => {
  const body = arrowFunction.getBody();
  if (!Node.isCallExpression(body)) {
    return O.none();
  }

  if (body.getTypeArguments().length === 0) {
    return O.none();
  }

  if (arrowFunction.getParameters().length === 0) {
    return getZeroArgHelperReference(body);
  }

  return pipe(
    getSimpleIdentifierParameterName(arrowFunction),
    O.flatMap((parameterName) => getSingleArgHelperReference(body, parameterName))
  );
};

const getImportedThunkHelperAliases = (sourceFile: import("ts-morph").SourceFile): HashMap.HashMap<string, string> => {
  let aliases = HashMap.empty<string, string>();

  for (const importDeclaration of sourceFile.getImportDeclarations()) {
    if (importDeclaration.getModuleSpecifierValue() !== "@beep/utils" || importDeclaration.isTypeOnly()) {
      continue;
    }

    for (const importSpecifier of importDeclaration.getNamedImports()) {
      if (importSpecifier.isTypeOnly()) {
        continue;
      }

      const importedName = importSpecifier.getName();
      if (!A.some(THUNK_HELPER_NAMES, (helperName) => helperName === importedName)) {
        continue;
      }

      aliases = HashMap.set(aliases, importedName, importSpecifier.getAliasNode()?.getText() ?? importedName);
    }
  }

  return aliases;
};

const getLiteralThunkHelperName = (expression: import("ts-morph").Node): O.Option<ThunkHelperName> =>
  pipe(
    LITERAL_THUNK_HELPER_MATCHERS,
    A.findFirst(([predicate]) => predicate(expression)),
    O.map(([, helperName]) => helperName)
  );

const getThunkHelperReplacement = (
  arrowFunction: ArrowFunction,
  thunkHelperAliases: HashMap.HashMap<string, string>
): O.Option<string> => {
  if (arrowFunction.getParameters().length !== 0) {
    return O.none();
  }

  return pipe(
    getLiteralThunkHelperName(arrowFunction.getBody()),
    O.flatMap((helperName) => HashMap.get(thunkHelperAliases, helperName))
  );
};

const nodeContainsIdentifier = (node: import("ts-morph").Node, identifierName: string): boolean =>
  (Node.isIdentifier(node) && node.getText() === identifierName) ||
  pipe(
    node.getDescendantsOfKind(SyntaxKind.Identifier),
    A.some((identifier) => identifier.getText() === identifierName)
  );

const isFlowCandidate = (arrowFunction: ArrowFunction): boolean =>
  pipe(
    getSimpleIdentifierParameterName(arrowFunction),
    O.flatMap((parameterName) => {
      const body = arrowFunction.getBody();
      if (!Node.isCallExpression(body)) {
        return O.none();
      }

      const expression = body.getExpression();
      if (!Node.isIdentifier(expression) || expression.getText() !== "pipe") {
        return O.none();
      }

      return pipe(
        getCallExpressionArgument(body, 0),
        O.filter(Node.isIdentifier),
        O.filter((firstArgument) => firstArgument.getText() === parameterName),
        O.filter(() =>
          pipe(
            body.getArguments(),
            A.drop(1),
            A.every((argument) => !nodeContainsIdentifier(argument, parameterName))
          )
        )
      );
    }),
    O.isSome
  );

const isKnownMatcherExpression = (
  callExpression: CallExpression,
  receiverNames: ReadonlyArray<string>,
  propertyName: string
): boolean => {
  const expression = callExpression.getExpression();

  if (!Node.isPropertyAccessExpression(expression) || expression.getName() !== propertyName) {
    return false;
  }

  const receiverText = expression.getExpression().getText();
  return A.some(receiverNames, (receiverName) => receiverName === receiverText);
};

const isOptionMatchExpression = (callExpression: CallExpression): boolean =>
  isKnownMatcherExpression(callExpression, ["O", "Option"], "match");

const isBoolMatchExpression = (callExpression: CallExpression): boolean =>
  isKnownMatcherExpression(callExpression, ["Bool", "Boolean"], "match");

const getMatcherHandlers = (
  callExpression: CallExpression,
  isMatcherExpression: (callExpression: CallExpression) => boolean
): O.Option<ObjectLiteralExpression> => {
  if (!isMatcherExpression(callExpression)) {
    return O.none();
  }

  return pipe(
    getCallExpressionArgument(callExpression, 1),
    O.orElse(() => getCallExpressionArgument(callExpression, 0)),
    O.filter(Node.isObjectLiteralExpression)
  );
};

const getOptionMatchHandlers = (callExpression: CallExpression): O.Option<ObjectLiteralExpression> =>
  getMatcherHandlers(callExpression, isOptionMatchExpression);

const getBoolMatchHandlers = (callExpression: CallExpression): O.Option<ObjectLiteralExpression> =>
  getMatcherHandlers(callExpression, isBoolMatchExpression);

const getPropertyInitializer = (
  objectLiteral: ObjectLiteralExpression,
  propertyName: string
): O.Option<import("ts-morph").Node> =>
  pipe(
    objectLiteral.getProperties(),
    A.findFirst((property) => Node.isPropertyAssignment(property) && property.getName() === propertyName),
    O.flatMap((property) =>
      Node.isPropertyAssignment(property) ? O.fromNullishOr(property.getInitializer()) : O.none()
    )
  );

const getHandlerInitializers = (
  objectLiteral: ObjectLiteralExpression,
  handlerNames: ReadonlyArray<string>
): ReadonlyArray<import("ts-morph").Node> =>
  pipe(
    handlerNames,
    A.flatMap((handlerName) =>
      pipe(
        getPropertyInitializer(objectLiteral, handlerName),
        O.match({
          onNone: A.empty<import("ts-morph").Node>,
          onSome: A.of,
        })
      )
    )
  );

const getObjectLiteralArrowBody = (node: import("ts-morph").Node): O.Option<ObjectLiteralExpression> => {
  if (!Node.isArrowFunction(node)) {
    return O.none();
  }

  const body = node.getBody();
  if (Node.isObjectLiteralExpression(body)) {
    return O.some(body);
  }

  if (Node.isParenthesizedExpression(body)) {
    const expression = body.getExpression();
    if (Node.isObjectLiteralExpression(expression)) {
      return O.some(expression);
    }
  }

  return O.none();
};

const isEmptyObjectThunk = (node: import("ts-morph").Node): boolean =>
  pipe(
    getObjectLiteralArrowBody(node),
    O.exists((body) => A.length(body.getProperties()) === 0)
  );

const isObjectLiteralThunk = (node: import("ts-morph").Node): boolean =>
  pipe(
    getObjectLiteralArrowBody(node),
    O.exists((body) => A.length(body.getProperties()) > 0)
  );

const isOptionObjectCompactionCandidate = (callExpression: CallExpression): boolean =>
  pipe(
    getOptionMatchHandlers(callExpression),
    O.flatMap((handlers) =>
      pipe(
        O.all({
          onNone: getPropertyInitializer(handlers, "onNone"),
          onSome: getPropertyInitializer(handlers, "onSome"),
        }),
        O.filter(({ onNone, onSome }) => isEmptyObjectThunk(onNone) && isObjectLiteralThunk(onSome))
      )
    ),
    O.isSome
  );

const unwrapParenthesizedExpression = (node: import("ts-morph").Node): import("ts-morph").Node =>
  Node.isParenthesizedExpression(node) ? unwrapParenthesizedExpression(node.getExpression()) : node;

const isUndefinedIdentifier = (node: import("ts-morph").Node): boolean =>
  Node.isIdentifier(node) && node.getText() === "undefined";

const isEmptyObjectLiteral = (node: import("ts-morph").Node): boolean => {
  const expression = unwrapParenthesizedExpression(node);
  return Node.isObjectLiteralExpression(expression) && A.length(expression.getProperties()) === 0;
};

const isSinglePropertyObjectLiteral = (node: import("ts-morph").Node): boolean => {
  const expression = unwrapParenthesizedExpression(node);
  return Node.isObjectLiteralExpression(expression) && A.length(expression.getProperties()) === 1;
};

const isConditionalOptionalObjectSpreadCandidate = (spreadAssignment: import("ts-morph").SpreadAssignment): boolean => {
  const parent = spreadAssignment.getParent();
  if (!Node.isObjectLiteralExpression(parent)) {
    return false;
  }

  const expression = unwrapParenthesizedExpression(spreadAssignment.getExpression());
  if (!Node.isConditionalExpression(expression)) {
    return false;
  }

  const condition = unwrapParenthesizedExpression(expression.getCondition());
  if (!Node.isBinaryExpression(condition)) {
    return false;
  }

  const operator = condition.getOperatorToken().getText();
  if (operator !== "===" && operator !== "!==") {
    return false;
  }

  const comparesWithUndefined =
    isUndefinedIdentifier(condition.getLeft()) || isUndefinedIdentifier(condition.getRight());
  if (!comparesWithUndefined) {
    return false;
  }

  const emptyBranch = operator === "===" ? expression.getWhenTrue() : expression.getWhenFalse();
  const objectBranch = operator === "===" ? expression.getWhenFalse() : expression.getWhenTrue();

  return isEmptyObjectLiteral(emptyBranch) && isSinglePropertyObjectLiteral(objectBranch);
};

const nodeContainsCallExpression = (
  node: import("ts-morph").Node,
  predicate: (callExpression: CallExpression) => boolean
): boolean =>
  (Node.isCallExpression(node) && predicate(node)) ||
  pipe(node.getDescendantsOfKind(SyntaxKind.CallExpression), A.some(predicate));

const isNestedMatcherCandidate = (
  callExpression: CallExpression,
  getHandlers: (callExpression: CallExpression) => O.Option<ObjectLiteralExpression>,
  isMatcherExpression: (callExpression: CallExpression) => boolean,
  handlerNames: ReadonlyArray<string>
): boolean =>
  pipe(
    getHandlers(callExpression),
    O.exists((handlers) =>
      pipe(
        getHandlerInitializers(handlers, handlerNames),
        A.some((handler) => nodeContainsCallExpression(handler, isMatcherExpression))
      )
    )
  );

const isNestedOptionMatchCandidate = (callExpression: CallExpression): boolean =>
  isNestedMatcherCandidate(callExpression, getOptionMatchHandlers, isOptionMatchExpression, OPTION_MATCH_HANDLER_NAMES);

const isNestedBoolMatchCandidate = (callExpression: CallExpression): boolean =>
  isNestedMatcherCandidate(callExpression, getBoolMatchHandlers, isBoolMatchExpression, BOOL_MATCH_HANDLER_NAMES);

const hasFunctionReturnType = (functionDeclaration: FunctionDeclaration): boolean =>
  pipe(O.fromNullishOr(functionDeclaration.getReturnTypeNode()), O.exists(Node.isFunctionTypeNode));

const isExplicitDualOverloadCandidate = (functionDeclaration: FunctionDeclaration): boolean => {
  if (!functionDeclaration.isExported() || P.isUndefined(functionDeclaration.getBody())) {
    return false;
  }

  const overloads = functionDeclaration.getOverloads();
  const dataFirstParameterCounts = pipe(
    overloads,
    A.filter((overload) => !hasFunctionReturnType(overload)),
    A.map((overload) => overload.getParameters().length)
  );
  const dataLastParameterCounts = pipe(
    overloads,
    A.filter(hasFunctionReturnType),
    A.filter((overload) => overload.getParameters().length > 0),
    A.map((overload) => overload.getParameters().length)
  );

  return pipe(
    dataLastParameterCounts,
    A.some((dataLastParameterCount) =>
      pipe(
        dataFirstParameterCounts,
        A.some((dataFirstParameterCount) => dataLastParameterCount < dataFirstParameterCount)
      )
    )
  );
};

type TerseFindingKind =
  | "helper-ref"
  | "thunk-helper"
  | "flow-candidate"
  | "option-object-compaction"
  | "conditional-optional-object-spread"
  | "nested-option-match"
  | "nested-bool-match"
  | "dual-overload";

type DetectedTerseFinding = {
  readonly kind: TerseFindingKind;
  readonly text: string;
  readonly rewritable: boolean;
};

type TerseFileScan = {
  readonly sourceFilePath: string;
  readonly findings: ReadonlyArray<DetectedTerseFinding>;
};

const detectedFinding = (
  sourceFile: SourceFile,
  sourceFilePath: string,
  kind: TerseFindingKind,
  node: Node,
  rewritable = false
): DetectedTerseFinding => ({ kind, text: findingText(sourceFile, sourceFilePath, kind, node), rewritable });

const scanArrowFunction = (
  arrowFunction: ArrowFunction,
  sourceFile: SourceFile,
  sourceFilePath: string,
  thunkHelperAliases: HashMap.HashMap<string, string>,
  write: boolean
): O.Option<DetectedTerseFinding> => {
  const helperReplacement = getArrowReplacement(arrowFunction);
  if (O.isSome(helperReplacement)) {
    const finding = detectedFinding(sourceFile, sourceFilePath, "helper-ref", arrowFunction, true);
    if (write) arrowFunction.replaceWithText(helperReplacement.value);
    return O.some(finding);
  }
  const thunkReplacement = getThunkHelperReplacement(arrowFunction, thunkHelperAliases);
  if (O.isSome(thunkReplacement)) {
    const finding = detectedFinding(sourceFile, sourceFilePath, "thunk-helper", arrowFunction, true);
    if (write) arrowFunction.replaceWithText(thunkReplacement.value);
    return O.some(finding);
  }
  return isFlowCandidate(arrowFunction)
    ? O.some(detectedFinding(sourceFile, sourceFilePath, "flow-candidate", arrowFunction))
    : O.none();
};

const scanCallExpression = (
  callExpression: CallExpression,
  sourceFile: SourceFile,
  sourceFilePath: string
): ReadonlyArray<DetectedTerseFinding> => {
  const findings = A.empty<DetectedTerseFinding>();
  if (isOptionObjectCompactionCandidate(callExpression)) {
    A.appendInPlace(findings, detectedFinding(sourceFile, sourceFilePath, "option-object-compaction", callExpression));
  }
  if (isNestedOptionMatchCandidate(callExpression)) {
    A.appendInPlace(findings, detectedFinding(sourceFile, sourceFilePath, "nested-option-match", callExpression));
  }
  if (isNestedBoolMatchCandidate(callExpression)) {
    A.appendInPlace(findings, detectedFinding(sourceFile, sourceFilePath, "nested-bool-match", callExpression));
  }
  return findings;
};

const scanTerseEffectSourceFile = (sourceFile: SourceFile, sourceFilePath: string, write: boolean): TerseFileScan => {
  const thunkHelperAliases = getImportedThunkHelperAliases(sourceFile);
  const arrows = A.sort(
    sourceFile.getDescendantsOfKind(SyntaxKind.ArrowFunction),
    Order.mapInput(Order.Number, (arrowFunction: ArrowFunction) => -arrowFunction.getStart())
  );
  const arrowFindings = pipe(
    arrows,
    A.map((arrow) => scanArrowFunction(arrow, sourceFile, sourceFilePath, thunkHelperAliases, write)),
    A.getSomes
  );
  const callFindings = pipe(
    sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression),
    A.flatMap((call) => scanCallExpression(call, sourceFile, sourceFilePath))
  );
  const spreadFindings = pipe(
    sourceFile.getDescendantsOfKind(SyntaxKind.SpreadAssignment),
    A.filter(isConditionalOptionalObjectSpreadCandidate),
    A.map((spread) => detectedFinding(sourceFile, sourceFilePath, "conditional-optional-object-spread", spread))
  );
  const dualFindings = pipe(
    sourceFile.getFunctions(),
    A.filter(isExplicitDualOverloadCandidate),
    A.map((declaration) => detectedFinding(sourceFile, sourceFilePath, "dual-overload", declaration))
  );
  if (write && A.some(arrowFindings, (finding) => finding.rewritable)) sourceFile.organizeImports();
  return { sourceFilePath, findings: [...arrowFindings, ...callFindings, ...spreadFindings, ...dualFindings] };
};

// decision: native-runtime-and-terse-effect-scan-one-file-at-a-time
const projectOrderedSourcePaths = (
  project: Project,
  globbedFilePaths: ReadonlyArray<string>,
  isScanned: (filePath: string) => boolean,
  directoryOf: (filePath: string) => string
): ReadonlyArray<string> => {
  for (const filePath of globbedFilePaths) project.addDirectoryAtPathIfExists(directoryOf(filePath));
  const placeholders = A.map(A.filter(globbedFilePaths, isScanned), (filePath) =>
    project.createSourceFile(filePath, Str.empty, { overwrite: true })
  );
  const orderedFilePaths = A.map(project.getSourceFiles(), (sourceFile) => sourceFile.getFilePath());
  for (const placeholder of placeholders) project.removeSourceFile(placeholder);
  return orderedFilePaths;
};

const countFindingKind = (findings: ReadonlyArray<DetectedTerseFinding>, kind: TerseFindingKind): number =>
  A.filter(findings, (finding) => finding.kind === kind).length;

/**
 * Run terse Effect style migration/check logic.
 *
 * **Gotchas**
 *
 * A lambda around a generic helper (`O.none`, `A.empty`, `O.some`, `A.make`)
 * collapses to a bare reference only when its call pins the type argument, as in
 * `() => O.none<string>()`. A bare generic reference relies on higher-order inference, which
 * fails in positions such as `Match.orElse(O.none)`: silently under the docgen compiler and
 * loudly under tsgo at the use site.
 *
 * **Example** (Reference the terse-effect rules runner)
 *
 * ```ts
 * console.log("runTerseEffectRules")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runTerseEffectRules = Effect.fn(function* (options: TerseEffectRulesOptions) {
  const path = yield* Path.Path;
  const shared = yield* Effect.serviceOption(LawScanProject);
  const repoRoot = O.isSome(shared) ? shared.value.repoRoot : process.cwd();

  const isExcludedFile = (filePath: string): boolean => {
    const relative = toPosixPath(path.relative(repoRoot, filePath));
    return isEcosystemMemberSourcePath(relative) || isExcludedLawScanPath(options.excludePaths, filePath);
  };

  const scanSourceFile = (sourceFile: SourceFile): TerseFileScan =>
    scanTerseEffectSourceFile(
      sourceFile,
      toPosixPath(path.relative(repoRoot, sourceFile.getFilePath())),
      options.write
    );

  const persist = (save: () => Promise<void>) =>
    Effect.tryPromise({
      try: save,
      catch: (cause) =>
        TerseEffectRulesPersistenceError.new(
          `Failed to persist terse Effect style updates: ${Inspectable.toStringUnknown(cause, 0)}`
        ),
    });

  const scans = yield* O.match(shared, {
    onSome: ({ project }) => {
      const sharedScans = A.map(
        A.filter(project.getSourceFiles(), (sourceFile) => !isExcludedFile(sourceFile.getFilePath())),
        scanSourceFile
      );
      return options.write
        ? Effect.as(
            persist(() => project.save()),
            sharedScans
          )
        : Effect.succeed(sharedScans);
    },
    // decision: native-runtime-and-terse-effect-scan-one-file-at-a-time
    onNone: () => {
      const project = new Project({
        tsConfigFilePath: path.join(process.cwd(), "tsconfig.json"),
        skipAddingFilesFromTsConfig: true,
        compilerOptions: { noResolve: true },
      });
      const filePaths = projectOrderedSourcePaths(
        project,
        A.fromIterable(project.getFileSystem().globSync(options.includePaths ?? SOURCE_FILE_GLOBS)),
        (filePath) => !isExcludedFile(filePath),
        path.dirname
      );
      return Effect.forEach(
        filePaths,
        (filePath) =>
          withReleasedSourceFile(project, filePath, (sourceFile) => {
            const scan = scanSourceFile(sourceFile);
            return options.write && !sourceFile.isSaved()
              ? Effect.as(
                  persist(() => sourceFile.save()),
                  scan
                )
              : Effect.succeed(scan);
          }),
        { concurrency: 1 }
      );
    },
  });
  const touchedScans = A.filter(scans, (scan) => scan.findings.length > 0);
  const findings = A.flatMap(scans, (scan) => scan.findings);
  const rewritableScans = A.filter(scans, (scan) => A.some(scan.findings, (finding) => finding.rewritable));
  const helpersSimplified = countFindingKind(findings, "helper-ref");
  const thunkHelpersSimplified = countFindingKind(findings, "thunk-helper");
  const flowCandidatesDetected = countFindingKind(findings, "flow-candidate");
  const optionObjectCompactionCandidatesDetected = countFindingKind(findings, "option-object-compaction");
  const conditionalOptionalObjectSpreadCandidatesDetected = countFindingKind(
    findings,
    "conditional-optional-object-spread"
  );
  const nestedOptionMatchCandidatesDetected = countFindingKind(findings, "nested-option-match");
  const nestedBoolMatchCandidatesDetected = countFindingKind(findings, "nested-bool-match");
  const dualOverloadCandidatesDetected = countFindingKind(findings, "dual-overload");
  const touchedFiles = touchedScans.length;
  const changedFiles = A.map(touchedScans, (scan) => scan.sourceFilePath);
  const blockingFiles = changedFiles;
  const informationalFiles = A.empty<string>();
  const rewritableFiles = A.map(rewritableScans, (scan) => scan.sourceFilePath);
  const blockingFindings = A.map(findings, (finding) => finding.text);
  const informationalFindings = A.empty<string>();
  const rewritableFindings = pipe(
    findings,
    A.filter((finding) => finding.rewritable),
    A.map((finding) => finding.text)
  );

  const strictFailure = options.strictCheck && findings.length > 0;

  return TerseEffectRulesSummary.make({
    touchedFiles,
    helpersSimplified,
    thunkHelpersSimplified,
    flowCandidatesDetected,
    optionObjectCompactionCandidatesDetected,
    conditionalOptionalObjectSpreadCandidatesDetected,
    nestedOptionMatchCandidatesDetected,
    nestedBoolMatchCandidatesDetected,
    dualOverloadCandidatesDetected,
    strictFailure,
    changedFiles,
    blockingFiles,
    informationalFiles,
    rewritableFiles,
    blockingFindings,
    informationalFindings,
    rewritableFindings,
  });
});
