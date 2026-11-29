/**
 * Repo-local no-native-runtime parity checker.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { createRepoTsMorphProject } from "@beep/repo-cli-kit/tsmorph/index";
import {
  getAllowlistDiagnostics,
  getAllowlistEntries,
  isViolationAllowlisted,
} from "@beep/repo-configs/laws/EffectLawsAllowlist";
import {
  isNoNativeRuntimeErrorFile,
  isNoNativeRuntimeExtraCheckHotspot,
} from "@beep/repo-configs/laws/NoNativeRuntimeHotspots";
import { toPosixPath } from "@beep/repo-utils/schemas/TypeScriptSourceExclusions";
import { LiteralKit } from "@beep/schema";
import { ArrayKeyDefaultEmpty, BoolKeyDefaultFalse } from "@beep/schema/SchemaUtils/withKeyDefaults";
import { A, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Inspectable from "effect/Inspectable";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { Node } from "ts-morph";
import {
  isEcosystemMemberSourcePath,
  isExcludedLawScanPath,
  LawScanProject,
  withReleasedSourceFile,
} from "./internal/LawScan.ts";
import { NoNativeRuntimeRulesExecutionError } from "./Laws.errors.ts";
import type {
  BinaryExpression,
  CallExpression,
  ImportDeclaration,
  NewExpression,
  SourceFile,
  SwitchStatement,
} from "ts-morph";

const $I = $RepoCliId.create("commands/Laws/NoNativeRuntime");

const INCLUDED_GLOBS = [
  "apps/**/*.{ts,tsx}",
  "packages/**/*.{ts,tsx}",
  "scratchpad/effect-ontology/**/*.{ts,tsx}",
] as const;
const SOURCE_FILE_GLOBS = [...INCLUDED_GLOBS, "!**/docs/**"] as const;
const ALLOWLIST_PATH = "standards/effect-laws.allowlist.jsonc";
const NO_NATIVE_RUNTIME_RULE_ID = "beep-laws/no-native-runtime";

const OBJECT_METHODS = HashSet.fromIterable([
  "keys",
  "values",
  "entries",
  "fromEntries",
  "assign",
  "hasOwn",
  "freeze",
  "seal",
  "create",
]);
const DATE_METHODS = HashSet.fromIterable(["now", "parse", "UTC"]);
const ARRAY_STATIC_METHODS = HashSet.fromIterable(["from", "isArray", "of"]);
const MAP_SET_CTORS = HashSet.fromIterable(["Map", "Set"]);
const WEAK_COLLECTION_CTORS = HashSet.fromIterable(["WeakMap", "WeakSet"]);
const PLATFORM_AVAILABILITY_GLOBALS = HashSet.fromIterable([
  "document",
  "localStorage",
  "navigator",
  "sessionStorage",
  "window",
]);
const NATIVE_ERROR_CTORS = HashSet.fromIterable([
  "AggregateError",
  "Error",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
]);
const NODE_RUNTIME_IMPORTS = HashSet.fromIterable(["node:fs", "node:path", "node:child_process"]);
const STRING_METHODS = HashSet.fromIterable(["split", "trim", "startsWith", "endsWith"]);
const EQUALITY_OPERATORS = HashSet.fromIterable(["===", "==", "!==", "!="]);
const TYPEOF_RUNTIME_LITERALS = HashSet.fromIterable([
  "string",
  "number",
  "boolean",
  "object",
  "function",
  "undefined",
  "symbol",
  "bigint",
]);

/**
 * Repository-relative directory prefix accepted by `--include-prefix`: no leading slash, no `..`
 * segment, no glob metacharacters, so a prefix can only narrow the scan to a directory inside
 * the repository.
 *
 * **Example** (Recognize a scoped prefix)
 * ```ts
 * import { RepoRelativeDirectoryPrefix } from "@beep/repo-cli/commands/Laws/NoNativeRuntime"
 * import * as S from "effect/Schema"
 * console.log(S.is(RepoRelativeDirectoryPrefix)("scratchpad/probe")) // true
 * console.log(S.is(RepoRelativeDirectoryPrefix)("../outside")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RepoRelativeDirectoryPrefix = S.String.check(
  S.isPattern(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^*?[\]{}!]+$/u, {
    title: "RepoRelativeDirectoryPrefix",
    description: "Repository-relative directory without a leading slash, a `..` segment or glob characters.",
  })
);

/**
 * Derived guard for {@link RepoRelativeDirectoryPrefix} used before a prefix reaches the scan globs.
 *
 * **Example** (Reject an escaping prefix)
 * ```ts
 * import { isRepoRelativeDirectoryPrefix } from "@beep/repo-cli/commands/Laws/NoNativeRuntime"
 * console.log(isRepoRelativeDirectoryPrefix("packages/*")) // false
 * ```
 *
 * @category guards
 * @since 0.0.0
 */
export const isRepoRelativeDirectoryPrefix = S.is(RepoRelativeDirectoryPrefix);

/**
 * **Example** (Configure native-runtime scanning)
 * ```ts
 * console.log("NoNativeRuntimeRulesOptions")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class NoNativeRuntimeRulesOptions extends S.Opaque<
  NoNativeRuntimeRulesOptions,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    strictCheck: BoolKeyDefaultFalse,
    excludePaths: ArrayKeyDefaultEmpty(S.String),
    includePaths: S.Array(S.String).pipe(S.optionalKey),
    includePrefixes: ArrayKeyDefaultEmpty(RepoRelativeDirectoryPrefix),
  }).pipe(
    $I.annoteSchema("NoNativeRuntimeRulesOptions", {
      description: "Runtime options for repo-local native runtime checks.",
    })
  )
) {}

const NoNativeRuntimeSeverity = LiteralKit(["warn", "error"]);

/**
 * **Example** (Reference the native-runtime diagnostic)
 *
 * ```ts
 * console.log("NoNativeRuntimeDiagnostic")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class NoNativeRuntimeDiagnostic extends S.Opaque<NoNativeRuntimeDiagnostic, { readonly brand: unique symbol }>()(
  S.Struct({
    severity: NoNativeRuntimeSeverity,
    file: S.String,
    line: S.Finite,
    column: S.Finite,
    message: S.String,
    messageId: S.String.pipe(S.UndefinedOr, S.optionalKey),
  }).pipe(
    $I.annoteSchema("NoNativeRuntimeDiagnostic", {
      description: "Single repo-local native runtime diagnostic.",
    })
  )
) {}

/**
 * **Example** (Reference the native-runtime diagnostic)
 *
 * ```ts
 * console.log("NoNativeRuntimeDiagnostic")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export declare namespace NoNativeRuntimeDiagnostic {
  /**
   * Encoded representation of {@link NoNativeRuntimeDiagnostic}.
   *
   * **Example** (Reference the encoded companion)
   *
   * ```ts
   * console.log("Encoded")
   * ```
   *
   * @category models
   * @since 0.0.0
   */
  export type Encoded = typeof NoNativeRuntimeDiagnostic.Encoded;
}

/**
 * **Example** (Reference the native-runtime rules summary)
 *
 * ```ts
 * console.log("NoNativeRuntimeRulesSummary")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class NoNativeRuntimeRulesSummary extends S.Opaque<
  NoNativeRuntimeRulesSummary,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    scannedFiles: S.Finite,
    touchedFiles: S.Finite,
    warningCount: S.Finite,
    errorCount: S.Finite,
    strictFailure: S.Boolean,
    affectedFiles: ArrayKeyDefaultEmpty(S.String),
    allowlistedCount: S.Finite.pipe(
      S.withConstructorDefault(Effect.succeed(0)),
      S.withDecodingDefaultKey(Effect.succeed(0))
    ),
    unusedAllowlistEntries: ArrayKeyDefaultEmpty(S.String),
    diagnostics: ArrayKeyDefaultEmpty(NoNativeRuntimeDiagnostic),
  }).pipe(
    $I.annoteSchema("NoNativeRuntimeRulesSummary", {
      description: "Summary of repo-local native runtime checks.",
    })
  )
) {}

/**
 * **Example** (Reference the violation-key options)
 *
 * ```ts
 * console.log("NativeRuntimeViolationKeyOptions")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class NativeRuntimeViolationKeyOptions extends S.Opaque<
  NativeRuntimeViolationKeyOptions,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    relativeFilePath: S.String,
    inHotspotScope: S.Boolean,
  }).pipe(
    $I.annoteSchema("NativeRuntimeViolationKeyOptions", {
      description: "Options for collecting native-runtime allowlist lookup keys.",
    })
  )
) {}

type MemberCall = readonly [string, string];

type ViolationData = Readonly<Record<string, string>>;

type NativeRuntimeViolation = Readonly<{
  kind: string;
  messageId: string;
  node: import("ts-morph").Node;
  data?: undefined | ViolationData;
}>;

type ScannedSourceFile = readonly [relativeFilePath: string, filePath: string];

const byScannedSourceFilePathAscending: Order.Order<ScannedSourceFile> = Order.mapInput(
  Order.String,
  ([relativeFilePath]) => relativeFilePath
);

const makeViolation = (
  node: import("ts-morph").Node,
  kind: string,
  messageId: string,
  data?: ViolationData
): NativeRuntimeViolation => (P.isUndefined(data) ? { kind, messageId, node } : { kind, messageId, node, data });

const makeAllowlistKey = (filePath: string, kind: string): string =>
  `${NO_NATIVE_RUNTIME_RULE_ID}::${toPosixPath(filePath)}::${kind}`;

const getMemberCall = (node: import("ts-morph").Node): O.Option<MemberCall> => {
  if (Node.isPropertyAccessExpression(node)) {
    const objectNode = node.getExpression();
    if (!Node.isIdentifier(objectNode)) {
      return O.none();
    }
    return O.some<MemberCall>([objectNode.getText(), node.getName()]);
  }

  if (Node.isElementAccessExpression(node)) {
    const objectNode = node.getExpression();
    const argumentNode = node.getArgumentExpression();

    if (!Node.isIdentifier(objectNode) || argumentNode === undefined || !Node.isStringLiteral(argumentNode)) {
      return O.none();
    }

    return O.some<MemberCall>([objectNode.getText(), argumentNode.getLiteralValue()]);
  }

  return O.none();
};

const getRuntimeTypeLiteral = (node: import("ts-morph").Node): O.Option<string> => {
  if (!Node.isStringLiteral(node)) {
    return O.none();
  }

  const value = node.getLiteralValue();
  return HashSet.has(TYPEOF_RUNTIME_LITERALS, value) ? O.some(value) : O.none();
};

const getTypeofIdentifierName = (node: import("ts-morph").Node): O.Option<string> => {
  if (!Node.isTypeOfExpression(node)) {
    return O.none();
  }

  const expression = node.getExpression();
  return Node.isIdentifier(expression) ? O.some(expression.getText()) : O.none();
};

const isPlatformAvailabilityGuard = (typeofNode: import("ts-morph").Node, literal: O.Option<string>): boolean =>
  O.exists(literal, (value) => value === "undefined") &&
  pipe(
    getTypeofIdentifierName(typeofNode),
    O.exists((identifierName) => HashSet.has(PLATFORM_AVAILABILITY_GLOBALS, identifierName))
  );

const isIgnoredPlatformTypeofComparison = (
  typeofCandidate: import("ts-morph").Node,
  literalCandidate: import("ts-morph").Node
): boolean =>
  Node.isTypeOfExpression(typeofCandidate) &&
  isPlatformAvailabilityGuard(typeofCandidate, getRuntimeTypeLiteral(literalCandidate));

const hasRuntimeTypeofComparison = (
  typeofCandidate: import("ts-morph").Node,
  literalCandidate: import("ts-morph").Node
): boolean => Node.isTypeOfExpression(typeofCandidate) && O.isSome(getRuntimeTypeLiteral(literalCandidate));

const detectImportViolation = (node: ImportDeclaration, inHotspotScope: boolean): O.Option<NativeRuntimeViolation> => {
  if (!inHotspotScope) {
    return O.none();
  }

  const moduleName = node.getModuleSpecifierValue();
  return HashSet.has(NODE_RUNTIME_IMPORTS, moduleName)
    ? O.some(makeViolation(node, "node-runtime-import", "nodeRuntimeImport", { moduleName }))
    : O.none();
};

const detectIdentifierConstructorViolation = (
  node: NewExpression,
  constructorName: string
): O.Option<NativeRuntimeViolation> =>
  Match.value(constructorName).pipe(
    Match.when(
      (ctor) => HashSet.has(MAP_SET_CTORS, ctor),
      (ctor) => O.some(makeViolation(node, "new-map-set", "mapSetCtor", { ctor }))
    ),
    Match.when(
      (ctor) => HashSet.has(WEAK_COLLECTION_CTORS, ctor),
      (ctor) => O.some(makeViolation(node, "weak-collection", "weakCollectionCtor", { ctor }))
    ),
    Match.when("Date", () => O.some(makeViolation(node, "new-date", "newDate"))),
    Match.when(
      (ctor) => HashSet.has(NATIVE_ERROR_CTORS, ctor),
      (ctor) => O.some(makeViolation(node, "native-error", "nativeError", { ctor }))
    ),
    Match.orElse(O.none<NativeRuntimeViolation>)
  );

const detectNewExpressionViolation = (node: NewExpression): O.Option<NativeRuntimeViolation> => {
  const expression = node.getExpression();

  if (Node.isIdentifier(expression)) {
    return detectIdentifierConstructorViolation(node, expression.getText());
  }

  return pipe(
    getMemberCall(expression),
    O.filter(
      ([objectName, propertyName]) => objectName === "globalThis" && HashSet.has(NATIVE_ERROR_CTORS, propertyName)
    ),
    O.map(([, ctor]) => makeViolation(node, "native-error", "nativeError", { ctor }))
  );
};

const detectCallExpressionViolation = (
  node: CallExpression,
  inHotspotScope: boolean
): O.Option<NativeRuntimeViolation> => {
  const expression = node.getExpression();

  if (Node.isIdentifier(expression)) {
    const calleeName = expression.getText();

    if (HashSet.has(NATIVE_ERROR_CTORS, calleeName)) {
      return O.some(makeViolation(node, "native-error", "nativeError", { ctor: calleeName }));
    }

    if (inHotspotScope && calleeName === "fetch") {
      return O.some(makeViolation(node, "native-fetch", "nativeFetch"));
    }

    return O.none();
  }

  return pipe(
    getMemberCall(expression),
    O.flatMap(([objectName, propertyName]) => {
      if (objectName === "globalThis" && HashSet.has(NATIVE_ERROR_CTORS, propertyName)) {
        return O.some(makeViolation(node, "native-error", "nativeError", { ctor: propertyName }));
      }

      if (inHotspotScope && objectName === "globalThis" && propertyName === "fetch") {
        return O.some(makeViolation(node, "native-fetch", "nativeFetch"));
      }

      if (objectName === "Object" && HashSet.has(OBJECT_METHODS, propertyName)) {
        return O.some(makeViolation(node, "object-method", "objectMethod", { method: propertyName }));
      }

      if (objectName === "Date" && HashSet.has(DATE_METHODS, propertyName)) {
        return O.some(makeViolation(node, "date-static", "dateStatic", { method: propertyName }));
      }

      if (objectName === "Array" && HashSet.has(ARRAY_STATIC_METHODS, propertyName)) {
        return O.some(makeViolation(node, "array-static", "arrayStatic", { method: propertyName }));
      }

      if (inHotspotScope && propertyName === "sort" && objectName !== "A") {
        return O.some(makeViolation(node, "native-sort", "nativeSort"));
      }

      if (inHotspotScope && HashSet.has(STRING_METHODS, propertyName) && objectName !== "Str") {
        return O.some(makeViolation(node, "string-method", "stringMethod", { method: propertyName }));
      }

      return O.none();
    })
  );
};

const detectBinaryExpressionViolation = (node: BinaryExpression): O.Option<NativeRuntimeViolation> => {
  const operator = node.getOperatorToken().getText();
  if (!HashSet.has(EQUALITY_OPERATORS, operator)) {
    return O.none();
  }

  const leftNode = node.getLeft();
  const rightNode = node.getRight();

  if (
    isIgnoredPlatformTypeofComparison(leftNode, rightNode) ||
    isIgnoredPlatformTypeofComparison(rightNode, leftNode)
  ) {
    return O.none();
  }

  return hasRuntimeTypeofComparison(leftNode, rightNode) || hasRuntimeTypeofComparison(rightNode, leftNode)
    ? O.some(makeViolation(node, "typeof-runtime", "typeofRuntime"))
    : O.none();
};

const detectSwitchStatementViolation = (node: SwitchStatement): O.Option<NativeRuntimeViolation> =>
  O.some(makeViolation(node, "native-switch", "nativeSwitch"));

const formatViolationMessage = (violation: NativeRuntimeViolation): string => {
  const data = violation.data;

  return Match.value(violation.messageId).pipe(
    Match.when("allowlistInvalid", () => `Effect laws allowlist is invalid: ${data?.detail ?? ""}`),
    Match.when(
      "objectMethod",
      () => `Avoid Object.${data?.method ?? ""} in domain logic. Use Effect modules or add an allowlist entry.`
    ),
    Match.when(
      "mapSetCtor",
      () =>
        `Avoid new ${data?.ctor ?? ""} in domain logic. Use Effect HashMap/HashSet variants or add an allowlist entry.`
    ),
    Match.when(
      "weakCollectionCtor",
      () =>
        `new ${data?.ctor ?? ""} has no Effect equivalent. Keep it only where weak identity is required and add an allowlist entry that documents the identity/GC reason.`
    ),
    Match.when(
      "newDate",
      () => "Avoid new Date() in domain logic. Use Effect DateTime/Clock or add an allowlist entry."
    ),
    Match.when(
      "nativeError",
      () =>
        `Avoid native ${data?.ctor ?? ""} in production code. Use S.TaggedError from effect/Schema or add an allowlist entry.`
    ),
    Match.when(
      "dateStatic",
      () => `Avoid Date.${data?.method ?? ""} in domain logic. Use Effect DateTime/Clock or add an allowlist entry.`
    ),
    Match.when(
      "arrayStatic",
      () => `Avoid Array.${data?.method ?? ""} in domain logic. Use effect/Array helpers or add an allowlist entry.`
    ),
    Match.when(
      "typeofRuntime",
      () => "Avoid runtime typeof checks. Use effect/Predicate guards (for example P.isString)."
    ),
    Match.when(
      "nodeRuntimeImport",
      () =>
        `Avoid ${data?.moduleName ?? ""} runtime imports in hotspot runtime code. Use Effect FileSystem/Path/process services.`
    ),
    Match.when(
      "nativeFetch",
      () => "Avoid native fetch in hotspot runtime code. Use effect/http HttpClient and runtime client layers."
    ),
    Match.when("nativeSort", () => "Avoid native .sort in hotspot runtime code. Use A.sort with an explicit Order."),
    Match.when(
      "nativeSwitch",
      () =>
        "Avoid native switch statements. Use effect/Match, Match.tagsExhaustive for _tag unions, or schema .match for tagged-union schemas."
    ),
    Match.orElse(
      () =>
        `Avoid native string method .${data?.method ?? ""} in hotspot runtime code. Prefer effect/String and shared schema transforms.`
    )
  );
};

const collectNativeRuntimeViolations = (
  sourceFile: SourceFile,
  inHotspotScope: boolean
): ReadonlyArray<NativeRuntimeViolation> => {
  let violations = A.empty<NativeRuntimeViolation>();

  sourceFile.forEachDescendant((node: import("ts-morph").Node) => {
    const violation = Match.value(node).pipe(
      Match.when(Node.isImportDeclaration, (declaration) => detectImportViolation(declaration, inHotspotScope)),
      Match.when(Node.isNewExpression, detectNewExpressionViolation),
      Match.when(Node.isCallExpression, (expression) => detectCallExpressionViolation(expression, inHotspotScope)),
      Match.when(Node.isBinaryExpression, detectBinaryExpressionViolation),
      Match.when(Node.isSwitchStatement, detectSwitchStatementViolation),
      Match.orElse(O.none<NativeRuntimeViolation>)
    );

    if (O.isSome(violation)) {
      violations = A.append(violations, violation.value);
    }
  });

  return violations;
};

/**
 * Collect normalized native-runtime violation keys for allowlist integrity checks.
 *
 * **Example** (Reference the violation-key collector)
 *
 * ```ts
 * console.log("collectNativeRuntimeViolationKeys")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const collectNativeRuntimeViolationKeys: {
  (sourceFile: SourceFile, options: NativeRuntimeViolationKeyOptions): ReadonlyArray<string>;
  (options: NativeRuntimeViolationKeyOptions): (sourceFile: SourceFile) => ReadonlyArray<string>;
} = dual(
  2,
  (sourceFile: SourceFile, options: NativeRuntimeViolationKeyOptions): ReadonlyArray<string> =>
    pipe(
      collectNativeRuntimeViolations(sourceFile, options.inHotspotScope),
      A.map((violation) => makeAllowlistKey(options.relativeFilePath, violation.kind))
    )
);

/**
 * Run repo-local native runtime checks.
 *
 * Non-hotspot files remain warning-only for `--check` so the P3 cutover preserves the
 * old warn-vs-error split while moving the blocking path away from the repo-wide ESLint lane.
 *
 * **Example** (Reference the native-runtime rules runner)
 *
 * ```ts
 * console.log("runNoNativeRuntimeRules")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runNoNativeRuntimeRules = Effect.fn("runNoNativeRuntimeRules")(function* (
  options: NoNativeRuntimeRulesOptions
) {
  const path = yield* Path.Path;
  const shared = yield* Effect.serviceOption(LawScanProject);
  const cwd = O.isSome(shared) ? shared.value.repoRoot : process.cwd();
  const allowlistDiagnostics = getAllowlistDiagnostics();
  const expectedAllowlistKeys = pipe(
    getAllowlistEntries(),
    A.filter((entry) => entry.rule === NO_NATIVE_RUNTIME_RULE_ID),
    A.map((entry) => makeAllowlistKey(entry.file, entry.kind))
  );
  let usedAllowlistKeys = HashSet.empty<string>();

  const isExcludedFile = (filePath: string): boolean =>
    isEcosystemMemberSourcePath(filePath) || isExcludedLawScanPath(options.excludePaths, filePath);

  const sourceFileGlobs =
    P.isUndefined(options.includePaths) && A.isReadonlyArrayEmpty(options.includePrefixes)
      ? SOURCE_FILE_GLOBS
      : pipe(
          options.includePaths ?? A.empty<string>(),
          A.appendAll(A.map(options.includePrefixes, (prefix) => `${Str.replace(/\/+$/u, "")(prefix)}/**/*.{ts,tsx}`)),
          A.dedupe,
          A.append("!**/docs/**")
        );

  const project = O.isSome(shared)
    ? shared.value.project
    : createRepoTsMorphProject({
        tsConfigFilePath: path.join(cwd, "tsconfig.json"),
        sourceFileGlobs: A.empty(),
      });

  // decision: native-runtime-and-terse-effect-scan-one-file-at-a-time
  const candidateFilePaths = O.isSome(shared)
    ? A.map(project.getSourceFiles(), (sourceFile) => sourceFile.getFilePath())
    : A.dedupe(project.getFileSystem().globSync(sourceFileGlobs));

  const sourceFiles = pipe(
    candidateFilePaths,
    A.map((filePath): ScannedSourceFile => [toPosixPath(path.relative(cwd, filePath)), filePath]),
    A.filter(([relativeFilePath]) => !isExcludedFile(relativeFilePath)),
    A.sort(byScannedSourceFilePathAscending)
  );

  const withSourceFile = <Result, Failure>(
    filePath: string,
    use: (sourceFile: SourceFile) => Effect.Effect<Result, Failure>
  ): Effect.Effect<Result, Failure> =>
    O.isSome(shared) ? use(project.getSourceFileOrThrow(filePath)) : withReleasedSourceFile(project, filePath, use);

  let warningCount = 0;
  let errorCount = 0;
  let affectedFiles = A.empty<string>();
  let diagnostics = A.empty<(typeof NoNativeRuntimeDiagnostic)["Type"]>();

  for (const detail of allowlistDiagnostics) {
    errorCount += 1;
    diagnostics = A.append(
      diagnostics,
      NoNativeRuntimeDiagnostic.make({
        severity: "error",
        file: ALLOWLIST_PATH,
        line: 1,
        column: 1,
        message: `Effect laws allowlist is invalid: ${detail}`,
        messageId: "allowlistInvalid",
      })
    );
  }

  if (A.length(allowlistDiagnostics) > 0) {
    affectedFiles = A.append(affectedFiles, ALLOWLIST_PATH);
  }

  const appendViolation = (
    sourceFile: SourceFile,
    relativeFilePath: string,
    baseSeverity: "warn" | "error",
    violation: NativeRuntimeViolation
  ): void => {
    const isAllowlisted = isViolationAllowlisted({
      ruleId: NO_NATIVE_RUNTIME_RULE_ID,
      filePath: relativeFilePath,
      kind: violation.kind,
    });

    if (isAllowlisted) {
      usedAllowlistKeys = HashSet.add(usedAllowlistKeys, makeAllowlistKey(relativeFilePath, violation.kind));
      return;
    }

    const { line, column } = sourceFile.getLineAndColumnAtPos(violation.node.getStart());
    const severity = violation.kind === "native-switch" ? "error" : baseSeverity;

    if (severity === "error") {
      errorCount += 1;
    } else {
      warningCount += 1;
    }

    diagnostics = A.append(
      diagnostics,
      NoNativeRuntimeDiagnostic.make({
        severity,
        file: relativeFilePath,
        line,
        column,
        message: formatViolationMessage(violation),
        messageId: violation.messageId,
      })
    );
  };

  for (const [relativeFilePath, filePath] of sourceFiles) {
    const inHotspotScope = isNoNativeRuntimeExtraCheckHotspot(relativeFilePath);
    const baseSeverity = isNoNativeRuntimeErrorFile(relativeFilePath) ? "error" : "warn";
    const diagnosticsBeforeFile = A.length(diagnostics);

    yield* withSourceFile(filePath, (sourceFile) =>
      Effect.try({
        try: () => {
          for (const violation of collectNativeRuntimeViolations(sourceFile, inHotspotScope)) {
            appendViolation(sourceFile, relativeFilePath, baseSeverity, violation);
          }
        },
        catch: (cause) =>
          NoNativeRuntimeRulesExecutionError.new(
            `Failed to evaluate ${relativeFilePath}: ${Inspectable.toStringUnknown(cause, 0)}`
          ),
      })
    );

    if (A.length(diagnostics) > diagnosticsBeforeFile) {
      affectedFiles = A.append(affectedFiles, relativeFilePath);
    }
  }

  return NoNativeRuntimeRulesSummary.make({
    scannedFiles: sourceFiles.length,
    touchedFiles: affectedFiles.length,
    warningCount,
    errorCount,
    strictFailure: options.strictCheck && (warningCount > 0 || errorCount > 0),
    affectedFiles,
    allowlistedCount: HashSet.size(usedAllowlistKeys),
    unusedAllowlistEntries: A.filter(expectedAllowlistKeys, (key) => !HashSet.has(usedAllowlistKeys, key)),
    diagnostics,
  });
});
