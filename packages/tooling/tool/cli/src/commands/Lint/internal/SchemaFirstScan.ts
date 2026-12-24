/**
 * Scan orchestration for schema-first inventory enforcement.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { optionalProp } from "@beep/repo-cli-kit/cli/OptionRecord";
import { todayYmd } from "@beep/repo-cli-kit/cli/Timing";
import { createRepoTsMorphProject } from "@beep/repo-cli-kit/tsmorph/index";
import { toPosixPath } from "@beep/repo-utils/schemas/TypeScriptSourceExclusions";
import { A, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import { constTrue, dual, flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as MutableHashSet from "effect/MutableHashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Struct from "effect/Struct";
import { Node, SyntaxKind } from "ts-morph";
import { diffMembership, enforceRatchet } from "../../../internal/ratchet/index.ts";
import { SchemaFirstFilesModeError, SchemaFirstFilesPathError, SchemaFirstInventoryReadError } from "../Lint.errors.ts";
import {
  isActiveSchemaFirstRuleAdvisory,
  LiteralKitConstAssertionViolation,
  makeSchemaFirstEntryIdentity,
  makeSchemaFirstEntryKey,
  SchemaFirstIncludedGlobs,
  SchemaFirstInventoryDocument,
  SchemaFirstInventoryEntry,
  SchemaFirstSourceFileGlobs,
  schemaFirstEntryOrder,
  sortSchemaFirstEntries,
} from "../Lint.schemas.ts";
import { SchemaFirstRender } from "../SchemaFirst.render.ts";
import { SchemaFirstArbitraryCoverage } from "./SchemaFirstArbitraryCoverage.ts";
import { SchemaFirstDetectors } from "./SchemaFirstDetectors.ts";
import { diffSchemaFirstParity, toSchemaFirstBacklog } from "./SchemaFirstParity.ts";
import { isSchemaCrispeningPolicyExempt } from "./SchemaFirstPolicy.ts";
import { isSchemaFirstExcludedFile, makeSchemaFirstOwnerResolver } from "./SchemaFirstProject.ts";
import { SchemaFirstSchemaClass } from "./SchemaFirstSchemaClass.ts";
import {
  readCrispeningPolicyDocument,
  readSchemaFirstInventoryDocument,
  writeSchemaFirstInventoryDocument,
} from "./SchemaFirstStore.ts";
import type { CallExpression, SourceFile } from "ts-morph";
import type {
  SchemaCrispeningPolicyDocument,
  SchemaFirstBacklogRow,
  SchemaFirstEntryIdentity,
  SchemaFirstEntryKind,
  SchemaFirstLintOptions,
  SchemaFirstParityFindings,
} from "../Lint.schemas.ts";
import type { SchemaFirstLintFindings } from "../SchemaFirst.render.ts";
import type { FunctionLikeDeclarationNode } from "./SchemaFirstDetectors.ts";
import type { SchemaClassDeclaration } from "./SchemaFirstSchemaClass.ts";

const isLiteralKitConstAssertionArgument = (argument: Node): boolean =>
  Node.isAsExpression(argument) &&
  Node.isArrayLiteralExpression(argument.getExpression()) &&
  argument.getTypeNode()?.getText() === "const";

const appendLiteralKitConstAssertionViolations = (
  violations: Array<LiteralKitConstAssertionViolation>,
  sourceFile: SourceFile,
  filePath: string
): void => {
  for (const callExpression of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (callExpression.getExpression().getText() !== "LiteralKit") {
      continue;
    }

    const args = callExpression.getArguments();
    A.forEach(args, (argument, argumentIndex) => {
      if (!isLiteralKitConstAssertionArgument(argument)) {
        return;
      }

      A.appendInPlace(
        violations,
        LiteralKitConstAssertionViolation.make({
          file: filePath,
          line: sourceFile.getLineAndColumnAtPos(argument.getStart()).line,
          argument: argumentIndex + 1,
        })
      );
    });
  }
};

const makeEmptyRepoProject = Effect.fn("SchemaFirstScan.makeEmptyRepoProject")(function* () {
  const path = yield* Path.Path;
  return createRepoTsMorphProject({
    tsConfigFilePath: path.join(process.cwd(), "tsconfig.json"),
    sourceFileGlobs: [],
  });
});

const discoverSourcePaths = Effect.fn("SchemaFirstScan.discoverSourcePaths")(function* () {
  const project = yield* makeEmptyRepoProject();
  return A.sort(project.getFileSystem().globSync(SchemaFirstSourceFileGlobs), Order.String);
});

const repoRelativePaths = Effect.map(
  Path.Path,
  (path) =>
    (filePath: string): string =>
      toPosixPath(path.relative(process.cwd(), path.resolve(process.cwd(), filePath)))
);

const collectArbitraryCoverageEntries = Effect.fn("SchemaFirstScan.collectArbitraryCoverageEntries")(function* (
  sourcePaths: ReadonlyArray<string>
) {
  const path = yield* Path.Path;
  const ownerResolver = yield* makeSchemaFirstOwnerResolver();
  const project = yield* makeEmptyRepoProject();
  const entries = A.empty<SchemaFirstInventoryEntry>();
  const referencedClassNames = MutableHashSet.empty<string>();
  // Arbitrary coverage is syntax-only. Keep its full existing source/test corpus
  // while avoiding test roots in the production semantic program.
  for (const filePath of sourcePaths) {
    const sourceFile = project.addSourceFileAtPathIfExists(filePath);
    if (sourceFile === undefined) continue;
    const relativePath = toPosixPath(path.relative(process.cwd(), filePath));
    appendArbitraryEntries(entries, sourceFile, relativePath, ownerResolver(filePath));
    A.forEach(SchemaFirstSchemaClass.scanSourceFile(sourceFile.compilerNode).referencedNames, (name) =>
      MutableHashSet.add(referencedClassNames, name)
    );
    sourceFile.forget();
  }
  return { entries, referencedClassNames };
});

const appendOptionEntry = (entries: Array<SchemaFirstInventoryEntry>, entry: O.Option<SchemaFirstInventoryEntry>) => {
  if (O.isSome(entry)) A.appendInPlace(entries, entry.value);
};

const appendCandidate = (
  entries: Array<SchemaFirstInventoryEntry>,
  file: string,
  symbol: string,
  kind: SchemaFirstEntryKind,
  reason: string,
  owner: string
) => {
  A.appendInPlace(entries, SchemaFirstInventoryEntry.make({ file, symbol, kind, status: "candidate", reason, owner }));
};

const appendArbitraryEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  appendOptionEntry(
    entries,
    SchemaFirstArbitraryCoverage.arbitraryTestsEntryFromSourceFile(sourceFile, filePath, owner)
  );
};

const appendInterfaceEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  for (const declaration of sourceFile.getInterfaces()) {
    const symbol = SchemaFirstDetectors.declarationSymbol(declaration, declaration.getName());
    if (!SchemaFirstDetectors.isEffectivelyExported(declaration, symbol)) continue;
    if (!SchemaFirstDetectors.isInterfaceSchemaFirstCandidate(declaration)) continue;
    appendCandidate(
      entries,
      filePath,
      symbol,
      "exported-interface",
      "Exported pure-data interface should be modeled as an annotated schema.",
      owner
    );
  }
};

const appendTypeAliasEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  for (const declaration of sourceFile.getTypeAliases()) {
    const symbol = SchemaFirstDetectors.declarationSymbol(declaration, declaration.getName());
    if (!SchemaFirstDetectors.isEffectivelyExported(declaration, symbol)) continue;
    const typeNode = declaration.getTypeNode();
    if (typeNode === undefined || typeNode.getKind() !== SyntaxKind.TypeLiteral) continue;
    if (!SchemaFirstDetectors.isTypeAliasSchemaFirstCandidate(declaration)) continue;
    appendCandidate(
      entries,
      filePath,
      symbol,
      "exported-type-literal",
      "Exported pure-data type alias should be modeled as an annotated schema.",
      owner
    );
  }
};

const appendSignaledCallEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  callExpression: CallExpression,
  filePath: string,
  owner: string,
  hasNormalizationSignal: boolean,
  hasGetSomesSignal: boolean
) => {
  if (hasNormalizationSignal) {
    appendOptionEntry(
      entries,
      SchemaFirstDetectors.normalizationEntryFromCallExpression(callExpression, filePath, owner)
    );
  }
  if (hasGetSomesSignal) {
    appendOptionEntry(
      entries,
      SchemaFirstDetectors.getsomesStructEntryFromCallExpression(callExpression, filePath, owner)
    );
  }
};

const appendStructOrBoundaryEntry = (
  entries: Array<SchemaFirstInventoryEntry>,
  callExpression: CallExpression,
  filePath: string,
  owner: string
) => {
  if (callExpression.getExpression().getText() !== "S.Struct") {
    if (SchemaFirstDetectors.isJsonParseCallExpression(callExpression)) {
      A.appendInPlace(entries, SchemaFirstDetectors.boundaryCodecEntryFromJsonParse(callExpression, filePath, owner));
    }
    return;
  }
  if (!SchemaFirstDetectors.isStructSchemaFirstCandidate(callExpression)) return;
  appendCandidate(
    entries,
    filePath,
    SchemaFirstDetectors.inferStructSymbol(callExpression),
    "object-struct-schema",
    "Exported bare S.Struct schema should be a branded S.Opaque over that S.Struct with $I.annoteSchema metadata (D1).",
    owner
  );
};

type PlainDataSchemaClassCandidate = {
  readonly declaration: SchemaClassDeclaration;
  readonly file: string;
  readonly owner: string;
};

const appendSchemaClassEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  plainDataCandidates: Array<PlainDataSchemaClassCandidate>,
  referencedNames: MutableHashSet.MutableHashSet<string>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string,
  scanned: boolean
) => {
  const scan = SchemaFirstSchemaClass.scanSourceFile(sourceFile.compilerNode);
  A.forEach(scan.referencedNames, (name) => MutableHashSet.add(referencedNames, name));
  if (!scanned) return;
  const plainDataEligible = !SchemaFirstSchemaClass.isGeneratedSourceText(sourceFile.getFullText());
  for (const declaration of scan.declarations) {
    appendOptionEntry(entries, SchemaFirstSchemaClass.unbrandedEntry(declaration, filePath, owner));
    if (plainDataEligible) A.appendInPlace(plainDataCandidates, { declaration, file: filePath, owner });
  }
};

const appendPlainDataSchemaClassEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  plainDataCandidates: ReadonlyArray<PlainDataSchemaClassCandidate>,
  referencedNames: MutableHashSet.MutableHashSet<string>
) => {
  const names = HashSet.fromIterable(referencedNames);
  for (const { declaration, file, owner } of plainDataCandidates) {
    appendOptionEntry(entries, SchemaFirstSchemaClass.plainDataEntry(declaration, file, owner, names));
  }
};

const appendCallEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  const hasNormalizationSignal = SchemaFirstDetectors.sourceHasNormalizationSignal(sourceFile);
  const hasGetSomesSignal = SchemaFirstDetectors.sourceHasGetSomesSignal(sourceFile);
  for (const callExpression of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    appendSignaledCallEntries(entries, callExpression, filePath, owner, hasNormalizationSignal, hasGetSomesSignal);
    appendStructOrBoundaryEntry(entries, callExpression, filePath, owner);
  }
};

const appendFunctionEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  const candidates: ReadonlyArray<FunctionLikeDeclarationNode> = [
    ...A.filter(sourceFile.getFunctions(), (declaration) => {
      const symbol = SchemaFirstDetectors.declarationSymbol(declaration, declaration.getName());
      return SchemaFirstDetectors.isEffectivelyExported(declaration, symbol);
    }),
    ...SchemaFirstDetectors.sourceExportedArrowFunctions(sourceFile),
  ];
  const inspectFnSchema =
    SchemaFirstDetectors.sourceHasFnSchemaSignal(sourceFile) &&
    SchemaFirstDetectors.isFnSchemaEligibleFilePath(filePath);
  const inspectNullReturn = SchemaFirstDetectors.isNullReturnEligibleFilePath(filePath);
  for (const functionLike of candidates) {
    if (inspectFnSchema) {
      appendOptionEntry(entries, SchemaFirstDetectors.fnSchemaEntryFromFunctionLike(functionLike, filePath, owner));
    }
    if (inspectNullReturn) {
      appendOptionEntry(entries, SchemaFirstDetectors.nullReturnEntryFromFunctionLike(functionLike, filePath, owner));
    }
  }
};

const appendPropertyEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  for (const property of sourceFile.getDescendantsOfKind(SyntaxKind.PropertyAssignment)) {
    appendOptionEntry(entries, SchemaFirstDetectors.numericDomainEntryFromProperty(property, filePath, owner));
    appendOptionEntry(entries, SchemaFirstDetectors.precisionAuditEntryFromProperty(property, filePath, owner));
  }
};

const appendStaticApiEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  if (!SchemaFirstDetectors.sourceHasStaticApiSchemaSignal(sourceFile)) return;
  for (const statement of sourceFile.getDescendantsOfKind(SyntaxKind.SwitchStatement)) {
    appendOptionEntry(entries, SchemaFirstDetectors.staticApiEntryFromSwitch(statement, filePath, owner));
  }
};

const appendDefaultsEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  if (!SchemaFirstDetectors.sourceHasDefaultsSchemaSignal(sourceFile)) return;
  for (const parameter of sourceFile.getDescendantsOfKind(SyntaxKind.Parameter)) {
    appendOptionEntry(entries, SchemaFirstDetectors.defaultsEntryFromParameter(parameter, filePath, owner));
  }
};

const appendEquivalenceEntries = (
  entries: Array<SchemaFirstInventoryEntry>,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) => {
  if (!SchemaFirstDetectors.sourceHasEquivalenceSchemaSignal(sourceFile)) return;
  for (const declaration of sourceFile.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
    appendOptionEntry(
      entries,
      SchemaFirstDetectors.equivalenceEntryFromVariableDeclaration(declaration, filePath, owner)
    );
  }
};

type SemanticScanState = {
  readonly entries: Array<SchemaFirstInventoryEntry>;
  readonly literalKitConstAssertionViolations: Array<LiteralKitConstAssertionViolation>;
  readonly scannedFiles: Array<string>;
  readonly parityEntries: Array<SchemaFirstInventoryEntry>;
  readonly plainDataCandidates: Array<PlainDataSchemaClassCandidate>;
  readonly referencedClassNames: MutableHashSet.MutableHashSet<string>;
};

const collectReferencesOutsideScope = Effect.fn("SchemaFirstScan.collectReferencesOutsideScope")(function* (
  state: SemanticScanState,
  unscannedPaths: ReadonlyArray<string>
) {
  const names = HashSet.fromIterable(state.referencedClassNames);
  const undecided = pipe(
    state.plainDataCandidates,
    A.filter(({ declaration, file, owner }) =>
      O.isSome(SchemaFirstSchemaClass.plainDataEntry(declaration, file, owner, names))
    ),
    A.map(({ declaration }) => declaration.symbol),
    A.dedupe
  );
  if (A.isReadonlyArrayEmpty(undecided)) return;
  const fs = yield* FileSystem.FileSystem;
  const project = yield* makeEmptyRepoProject();
  yield* Effect.forEach(
    unscannedPaths,
    Effect.fnUntraced(function* (filePath) {
      const text = yield* fs
        .readFileString(filePath)
        .pipe(SchemaFirstInventoryReadError.mapError(`Unable to read ${filePath}.`));
      const mayHoldEscapedIdentifier = Str.includes("\\u")(text);
      if (!mayHoldEscapedIdentifier && !A.some(undecided, (symbol) => Str.includes(symbol)(text))) return;
      const sourceFile = project.createSourceFile(filePath, text, { overwrite: true });
      A.forEach(SchemaFirstSchemaClass.scanSourceFile(sourceFile.compilerNode).referencedNames, (name) =>
        MutableHashSet.add(state.referencedClassNames, name)
      );
      sourceFile.forget();
    }),
    { concurrency: 16, discard: true }
  );
});

const isSemanticRootPath = (relativePath: string): boolean =>
  !isSchemaFirstExcludedFile(relativePath) ||
  (Str.endsWith(".d.ts")(relativePath) && !isSchemaFirstExcludedFile(Str.replace(/\.d\.ts$/u, ".ts")(relativePath)));

const semanticChunkRootBudget = 500;

type RuntimeHeap = Pick<typeof Bun, "gc" | "shrink">;

const exposesRuntimeHeap: P.Predicate<RuntimeHeap> = P.Struct({ gc: P.isFunction, shrink: P.isFunction });

const runtimeHeap: O.Option<RuntimeHeap> = O.fromUndefinedOr(globalThis.Bun).pipe(O.filter(exposesRuntimeHeap));

/**
 * Collect a finished semantic chunk's program and hand its pages back to the OS.
 *
 * **Details**
 *
 * The collection runs on the next macrotask, after the chunk's frames have
 * left the stack, then forces a full collection and a heap shrink through the
 * given runtime heap. Under Bun that is `Bun.gc(true)` and `Bun.shrink()`;
 * without them the freed pages stay resident and peak RSS climbs across
 * chunks. With `O.none()` (Node) it only yields the macrotask.
 *
 * **Example** (Release through a recording heap)
 *
 * ```ts
 * import { releaseRetiredSemanticChunk } from "@beep/repo-cli/test/Lint"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const calls: Array<string> = []
 * const heap = { gc: (force?: boolean) => void calls.push(`gc:${force}`), shrink: () => void calls.push("shrink") }
 * Effect.runPromise(releaseRetiredSemanticChunk(O.some(heap))).then(() => console.log(calls)) // ["gc:true", "shrink"]
 * ```
 *
 * @param heap - The runtime's collector, when the runtime exposes one.
 * @returns An effect that completes once the release has run.
 * @category utilities
 * @since 0.0.0
 */
export const releaseRetiredSemanticChunk = (heap: O.Option<RuntimeHeap>): Effect.Effect<void> =>
  Effect.callback<void>((resume) => {
    setImmediate(() => resume(Effect.void));
  }).pipe(
    Effect.andThen(
      Effect.sync(() =>
        O.map(heap, (runtime) => {
          runtime.gc(true);
          // oxlint-disable-next-line typescript/no-deprecated -- Bun.shrink has no replacement and is what returns freed pages between chunks. Owner: @beep/repo-cli. Exit: Bun ships a successor or a probe shows Bun.gc(true) alone holds peak RSS.
          runtime.shrink();
        })
      )
    )
  );

const scanSemanticSourceFile = Effect.fnUntraced(function* (
  state: SemanticScanState,
  sourceFile: SourceFile,
  filePath: string,
  owner: string
) {
  const excluded = isSchemaFirstExcludedFile(filePath);
  appendSchemaClassEntries(
    state.entries,
    state.plainDataCandidates,
    state.referencedClassNames,
    sourceFile,
    filePath,
    owner,
    !excluded
  );
  if (excluded) return;
  appendLiteralKitConstAssertionViolations(state.literalKitConstAssertionViolations, sourceFile, filePath);
  A.appendInPlace(state.scannedFiles, filePath);
  const parityEntries = yield* SchemaFirstDetectors.parityEntriesFromSourceFile(sourceFile, filePath, owner);
  A.appendAllInPlace(state.parityEntries, parityEntries);
  appendInterfaceEntries(state.entries, sourceFile, filePath, owner);
  appendTypeAliasEntries(state.entries, sourceFile, filePath, owner);
  appendCallEntries(state.entries, sourceFile, filePath, owner);
  appendFunctionEntries(state.entries, sourceFile, filePath, owner);
  appendPropertyEntries(state.entries, sourceFile, filePath, owner);
  appendStaticApiEntries(state.entries, sourceFile, filePath, owner);
  appendDefaultsEntries(state.entries, sourceFile, filePath, owner);
  appendEquivalenceEntries(state.entries, sourceFile, filePath, owner);
  sourceFile.forgetDescendants();
});

const scanSemanticChunk = Effect.fn("SchemaFirstScan.scanSemanticChunk")(function* (
  state: SemanticScanState,
  rootPaths: ReadonlyArray<string>,
  ownerOf: (filePath: string) => string
) {
  const path = yield* Path.Path;
  const project = yield* makeEmptyRepoProject();
  for (const rootPath of rootPaths) {
    project.addSourceFileAtPathIfExists(rootPath);
  }
  for (const sourceFile of project.getSourceFiles()) {
    yield* scanSemanticSourceFile(
      state,
      sourceFile,
      toPosixPath(path.relative(process.cwd(), sourceFile.getFilePath())),
      ownerOf(sourceFile.getFilePath())
    );
  }
});

const literalKitConstAssertionViolationOrder = Order.Struct({
  file: Order.String,
  line: Order.Number,
  argument: Order.Number,
});

type SchemaFirstSourceSelection = {
  readonly sourcePaths: ReadonlyArray<string>;
  readonly isScanned: P.Predicate<string>;
};

const semanticChunkRoots = (
  { isScanned, sourcePaths }: SchemaFirstSourceSelection,
  isSemanticRoot: P.Predicate<string>
): ReadonlyArray<ReadonlyArray<string>> =>
  pipe(
    A.filter(sourcePaths, isSemanticRoot),
    A.chunksOf(semanticChunkRootBudget),
    A.filter(A.some(isScanned)),
    A.map(A.filter(P.or(isScanned, Str.endsWith(".d.ts"))))
  );

// decision: schema-first-semantic-pass-runs-in-root-chunks
const scanSchemaFirstInventory = Effect.fn(function* (selection: SchemaFirstSourceSelection) {
  const relativePathOf = yield* repoRelativePaths;
  const ownerResolver = yield* makeSchemaFirstOwnerResolver();
  const coverage = yield* collectArbitraryCoverageEntries(A.filter(selection.sourcePaths, selection.isScanned));
  const state: SemanticScanState = {
    entries: A.fromIterable(coverage.entries),
    literalKitConstAssertionViolations: A.empty<LiteralKitConstAssertionViolation>(),
    scannedFiles: A.empty<string>(),
    parityEntries: A.empty<SchemaFirstInventoryEntry>(),
    plainDataCandidates: A.empty<PlainDataSchemaClassCandidate>(),
    referencedClassNames: coverage.referencedClassNames,
  };
  for (const chunk of semanticChunkRoots(selection, flow(relativePathOf, isSemanticRootPath))) {
    yield* releaseRetiredSemanticChunk(runtimeHeap);
    yield* scanSemanticChunk(state, chunk, ownerResolver);
  }
  yield* releaseRetiredSemanticChunk(runtimeHeap);
  yield* collectReferencesOutsideScope(state, A.filter(selection.sourcePaths, P.not(selection.isScanned)));
  appendPlainDataSchemaClassEntries(state.entries, state.plainDataCandidates, state.referencedClassNames);

  return {
    document: SchemaFirstInventoryDocument.make({
      version: 1,
      generatedOn: todayYmd(),
      scope: A.fromIterable(SchemaFirstIncludedGlobs),
      entries: sortSchemaFirstEntries(
        A.dedupeWith(state.entries, (left, right) => makeSchemaFirstEntryKey(left) === makeSchemaFirstEntryKey(right))
      ),
      backlog: toSchemaFirstBacklog(state.parityEntries),
    }),
    parityEntries: state.parityEntries,
    literalKitConstAssertionViolations: A.sort(
      state.literalKitConstAssertionViolations,
      literalKitConstAssertionViolationOrder
    ),
    scannedFiles: A.sort(state.scannedFiles, Order.String),
  };
});

const parityBacklogToWrite = (
  options: SchemaFirstLintOptions,
  parityEntries: ReadonlyArray<SchemaFirstInventoryEntry>,
  parity: SchemaFirstParityFindings
): ReadonlyArray<SchemaFirstBacklogRow> => {
  const introducedKeys = HashSet.fromIterable(A.map(parity.introduced, makeSchemaFirstEntryKey));
  return toSchemaFirstBacklog(
    options.admitParityBacklog
      ? parityEntries
      : A.filter(parityEntries, (entry) => !HashSet.has(introducedKeys, makeSchemaFirstEntryKey(entry)))
  );
};

type SchemaFirstIdentityIndex = HashMap.HashMap<
  SchemaFirstEntryIdentity,
  A.NonEmptyReadonlyArray<SchemaFirstInventoryEntry>
>;

const indexByIdentity = (entries: ReadonlyArray<SchemaFirstInventoryEntry>): SchemaFirstIdentityIndex =>
  A.reduce(
    entries,
    HashMap.empty<SchemaFirstEntryIdentity, A.NonEmptyReadonlyArray<SchemaFirstInventoryEntry>>(),
    (index, entry) =>
      HashMap.modifyAt(index, makeSchemaFirstEntryIdentity(entry), (group) =>
        O.some(O.match(group, { onNone: () => A.of(entry), onSome: A.append(entry) }))
      )
  );

const uniqueByIdentity = (
  index: SchemaFirstIdentityIndex,
  identity: SchemaFirstEntryIdentity
): O.Option<SchemaFirstInventoryEntry> =>
  pipe(
    HashMap.get(index, identity),
    O.filter((group) => group.length === 1),
    O.map(A.headNonEmpty)
  );

const withLiveLine = (committed: SchemaFirstInventoryEntry, live: SchemaFirstInventoryEntry) =>
  Equal.equals(committed.line, live.line)
    ? committed
    : SchemaFirstInventoryEntry.make({
        ...Struct.omit(committed, ["line"]),
        ...optionalProp("line", O.fromUndefinedOr(live.line)),
      });

/**
 * Merge a live schema-first scan into the committed inventory for `--write`.
 *
 * **Details**
 *
 * A live finding takes over the committed entry with the same
 * {@link SchemaFirstEntryIdentity} (file, symbol, kind and rule id) when that
 * identity is unique on both sides, so a committed `exception` keeps its
 * status and `reason` across edits that only shift lines; the stored `line`
 * follows the live finding. When an identity is shared (several findings of
 * one rule on one symbol), the match falls back to the line-bearing
 * {@link makeSchemaFirstEntryKey}. Unmatched live findings enter as scanned.
 *
 * **Example** (Keep an exception across a line shift)
 *
 * ```ts
 * import { mergeSchemaFirstInventory } from "@beep/repo-cli/test/Lint"
 * import { SchemaFirstInventoryDocument, SchemaFirstInventoryEntry } from "@beep/repo-cli/commands/Lint"
 * import * as O from "effect/Option"
 *
 * const entry = (line: number, status: "advisory" | "exception", reason: string) =>
 *   SchemaFirstInventoryEntry.make({
 *     file: "packages/example/src/Users.ts",
 *     kind: "schema-policy-advisory",
 *     line,
 *     owner: "@beep/example",
 *     reason,
 *     ruleId: "SFV4-null-return",
 *     status,
 *     symbol: "findUser"
 *   })
 * const document = (entries: ReadonlyArray<SchemaFirstInventoryEntry>) =>
 *   SchemaFirstInventoryDocument.make({ version: 1, generatedOn: "2026-10-28", entries, backlog: [] })
 *
 * const merged = mergeSchemaFirstInventory(
 *   document([entry(6, "advisory", "live advisory")]),
 *   O.some(document([entry(1, "exception", "kept")])),
 *   []
 * )
 * console.log(merged.entries[0]?.status, merged.entries[0]?.line) // "exception" 6
 * ```
 *
 * @param liveDocument - The document built from the current scan.
 * @param existingDocument - The committed inventory, when one exists.
 * @param backlog - The parity backlog rows to write.
 * @returns The inventory document to persist.
 * @category utilities
 * @since 0.0.0
 */
export const mergeSchemaFirstInventory: {
  (
    existingDocument: O.Option<SchemaFirstInventoryDocument>,
    backlog: ReadonlyArray<SchemaFirstBacklogRow>
  ): (liveDocument: SchemaFirstInventoryDocument) => SchemaFirstInventoryDocument;
  (
    liveDocument: SchemaFirstInventoryDocument,
    existingDocument: O.Option<SchemaFirstInventoryDocument>,
    backlog: ReadonlyArray<SchemaFirstBacklogRow>
  ): SchemaFirstInventoryDocument;
} = dual(
  3,
  (
    liveDocument: SchemaFirstInventoryDocument,
    existingDocument: O.Option<SchemaFirstInventoryDocument>,
    backlog: ReadonlyArray<SchemaFirstBacklogRow>
  ): SchemaFirstInventoryDocument => {
    const committedEntries = pipe(
      existingDocument,
      O.map((document) => document.entries),
      O.getOrElse(A.empty<SchemaFirstInventoryEntry>)
    );
    const committedByKey = HashMap.fromIterable(
      A.map(committedEntries, (entry): readonly [string, SchemaFirstInventoryEntry] => [
        makeSchemaFirstEntryKey(entry),
        entry,
      ])
    );
    const committedByIdentity = indexByIdentity(committedEntries);
    const liveByIdentity = indexByIdentity(liveDocument.entries);

    const mergedEntries = A.map(liveDocument.entries, (entry) => {
      const identity = makeSchemaFirstEntryIdentity(entry);
      return pipe(
        uniqueByIdentity(liveByIdentity, identity),
        O.flatMap(() => uniqueByIdentity(committedByIdentity, identity)),
        O.map((committed) => withLiveLine(committed, entry)),
        O.orElse(() => HashMap.get(committedByKey, makeSchemaFirstEntryKey(entry))),
        O.getOrElse(() => entry)
      );
    });

    return SchemaFirstInventoryDocument.make({
      version: 1,
      generatedOn: liveDocument.generatedOn,
      scope: liveDocument.scope,
      entries: sortSchemaFirstEntries(mergedEntries),
      backlog,
    });
  }
);

const collectSchemaFirstLintFindings = (
  liveDocument: SchemaFirstInventoryDocument,
  parity: SchemaFirstParityFindings,
  existingDocument: O.Option<SchemaFirstInventoryDocument>,
  mergedDocument: SchemaFirstInventoryDocument,
  policyDocument: O.Option<SchemaCrispeningPolicyDocument>
): SchemaFirstLintFindings => {
  const isExempt = isSchemaCrispeningPolicyExempt(policyDocument);
  const membershipDiff = diffMembership({
    current: liveDocument.entries,
    baseline: pipe(
      existingDocument,
      O.map((document) => document.entries),
      O.getOrElse(A.empty<SchemaFirstInventoryEntry>)
    ),
    equivalence: (left, right) => makeSchemaFirstEntryKey(left) === makeSchemaFirstEntryKey(right),
    order: schemaFirstEntryOrder,
  });
  const missingEntries = A.filter(membershipDiff.introduced, (entry) => !isExempt(entry));
  const staleEntries = A.filter(membershipDiff.resolved, (entry) => !isExempt(entry));
  const policyFilteredEntries = A.filter(mergedDocument.entries, (entry) => !isExempt(entry));
  const policyExemptCount = A.filter(mergedDocument.entries, isExempt).length;
  const boundaryCodecAdvisories = A.filter(
    policyFilteredEntries,
    isActiveSchemaFirstRuleAdvisory("SFV4-boundary-codec")
  );
  const defaultsAdvisories = A.filter(policyFilteredEntries, isActiveSchemaFirstRuleAdvisory("SFV4-defaults"));
  const staticApiAdvisories = A.filter(policyFilteredEntries, isActiveSchemaFirstRuleAdvisory("SFV4-static-api"));
  const equivalenceAdvisories = A.filter(policyFilteredEntries, isActiveSchemaFirstRuleAdvisory("SFV4-equivalence"));
  const precisionAuditAdvisories = A.filter(
    policyFilteredEntries,
    isActiveSchemaFirstRuleAdvisory("SFV4-precision-audit")
  );
  const arbitraryTestsAdvisories = A.filter(
    policyFilteredEntries,
    isActiveSchemaFirstRuleAdvisory("SFV4-arbitrary-tests")
  );
  const numericDomainAdvisories = A.filter(
    policyFilteredEntries,
    isActiveSchemaFirstRuleAdvisory("SFV4-numeric-domain")
  );
  const fnSchemaAdvisories = A.filter(policyFilteredEntries, isActiveSchemaFirstRuleAdvisory("SFV4-fn-schema"));
  const normalizationAdvisories = A.filter(
    policyFilteredEntries,
    isActiveSchemaFirstRuleAdvisory("SFV4-normalization")
  );
  const nullReturnAdvisories = A.filter(policyFilteredEntries, isActiveSchemaFirstRuleAdvisory("SFV4-null-return"));
  const getsomesStructAdvisories = A.filter(
    policyFilteredEntries,
    isActiveSchemaFirstRuleAdvisory("SFV4-getsomes-struct")
  );

  return {
    missingEntries,
    staleEntries,
    enforcedCandidates: A.filter(policyFilteredEntries, (entry) => entry.status === "candidate"),
    boundaryCodecAdvisories,
    defaultsAdvisories,
    staticApiAdvisories,
    equivalenceAdvisories,
    precisionAuditAdvisories,
    arbitraryTestsAdvisories,
    numericDomainAdvisories,
    fnSchemaAdvisories,
    normalizationAdvisories,
    nullReturnAdvisories,
    getsomesStructAdvisories,
    activeAdvisories: [
      ...boundaryCodecAdvisories,
      ...defaultsAdvisories,
      ...staticApiAdvisories,
      ...equivalenceAdvisories,
      ...precisionAuditAdvisories,
      ...arbitraryTestsAdvisories,
      ...numericDomainAdvisories,
      ...fnSchemaAdvisories,
      ...normalizationAdvisories,
      ...nullReturnAdvisories,
      ...getsomesStructAdvisories,
    ],
    parity,
    policyExemptCount,
  };
};

const schemaFirstLintHasFailures = (
  options: SchemaFirstLintOptions,
  findings: SchemaFirstLintFindings,
  literalKitConstAssertionViolations: ReadonlyArray<LiteralKitConstAssertionViolation>
): boolean =>
  A.some(
    [
      findings.enforcedCandidates.length,
      literalKitConstAssertionViolations.length,
      findings.activeAdvisories.length,
      ...(options.write ? [] : [findings.missingEntries.length, findings.staleEntries.length]),
    ],
    (count) => count > 0
  );

const restrictInventoryToFiles = (
  document: SchemaFirstInventoryDocument,
  files: HashSet.HashSet<string>
): SchemaFirstInventoryDocument =>
  SchemaFirstInventoryDocument.make({
    ...document,
    entries: A.filter(document.entries, (entry) => HashSet.has(files, entry.file)),
    backlog: A.filter(document.backlog, (row) => HashSet.has(files, row.file)),
  });

const committedInventoryFiles = (document: O.Option<SchemaFirstInventoryDocument>): HashSet.HashSet<string> =>
  O.match(document, {
    onNone: () => HashSet.empty<string>(),
    onSome: ({ backlog, entries }) =>
      HashSet.fromIterable(
        A.appendAll(
          A.map(entries, (entry) => entry.file),
          A.map(backlog, (row) => row.file)
        )
      ),
  });

const refuseWritingNamedFiles = (options: SchemaFirstLintOptions) =>
  options.write || options.admitParityBacklog
    ? Effect.fail(
        SchemaFirstFilesModeError.make({
          message: "--files checks only the named files; it cannot be combined with --write or --admit-parity-backlog.",
        })
      )
    : Effect.void;

const unusablePathReason = Effect.fn("SchemaFirstScan.unusablePathReason")(function* (file: string, inScope: boolean) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.stat(file).pipe(
    Effect.map(({ type }) => (type === "Directory" ? O.some(`${file} is a directory`) : O.none<string>())),
    Effect.orElseSucceed(() => (inScope ? O.none<string>() : O.some(`${file} does not exist or cannot be read`)))
  );
});

const refuseUnusablePaths = Effect.fn("SchemaFirstScan.refuseUnusablePaths")(function* (
  requested: ReadonlyArray<string>,
  inScope: HashSet.HashSet<string>
) {
  const reasons = yield* Effect.forEach(requested, (file) => unusablePathReason(file, HashSet.has(inScope, file)), {
    concurrency: 16,
  });
  const problems = A.getSomes(reasons);
  if (A.isReadonlyArrayEmpty(problems)) return;
  return yield* SchemaFirstFilesPathError.make({
    message: `--files takes existing files, or deleted files that still have inventory rows: ${A.join(problems, "; ")}.`,
  });
});

const selectNamedFiles = Effect.fn("SchemaFirstScan.selectNamedFiles")(function* (
  options: SchemaFirstLintOptions,
  sourcePaths: ReadonlyArray<string>,
  committed: O.Option<SchemaFirstInventoryDocument>
) {
  yield* refuseWritingNamedFiles(options);
  const relativePathOf = yield* repoRelativePaths;
  const inScope = HashSet.union(
    HashSet.fromIterable(A.map(sourcePaths, relativePathOf)),
    committedInventoryFiles(committed)
  );
  const requested = A.dedupe(A.map(options.files, relativePathOf));
  const named = A.filter(requested, (file) => HashSet.has(inScope, file));
  const outside = A.filter(requested, (file) => !HashSet.has(inScope, file));
  yield* refuseUnusablePaths(requested, inScope);
  yield* SchemaFirstRender.logNamedFiles({ named, outside });
  const files = HashSet.fromIterable(named);
  const isNamed = (filePath: string): boolean => HashSet.has(files, relativePathOf(filePath));
  return {
    selection: { sourcePaths, isScanned: isNamed },
    baseline: O.map(committed, (document) => restrictInventoryToFiles(document, files)),
  };
});

/**
 * Run schema-first inventory verification against the committed baseline.
 *
 * **Details**
 *
 * With `files`, only the named files are scanned and compared with their own
 * committed rows, so a finding the full run would call new or stale in those
 * files fails here too. The rest of the repository is read only to learn
 * whether a plain-data class in them is referenced elsewhere, and for the
 * `.d.ts` files the full run would load beside them. A deleted file that still
 * has committed rows reports them as stale; a directory, or any other path that
 * does not exist, fails with `SchemaFirstFilesPathError`.
 *
 * Class references are collected from test files too, so a class that an
 * `instanceof` assertion uses is never a plain-data candidate. With `--write`
 * the parity backlog only shrinks: an occurrence the committed backlog does not
 * already track stays out unless `--admit-parity-backlog` admits it.
 *
 * **Gotchas**
 *
 * Removing the last reference to a class can create a finding in the file that
 * declares it. A `files` run reports that only when the declaring file is
 * named; the full run always does. A `declare global` in an unnamed `.ts` file
 * is not loaded, so a finding that depends on its types can differ.
 *
 * **Example** (Log schema-first lint name)
 *
 * ```ts
 * console.log("runSchemaFirstLint")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runSchemaFirstLint = Effect.fn("runSchemaFirstLint")(function* (options: SchemaFirstLintOptions) {
  const committedDocument = yield* readSchemaFirstInventoryDocument();
  const sourcePaths = yield* discoverSourcePaths();
  const { selection, baseline: existingDocument } = A.isReadonlyArrayEmpty(options.files)
    ? { selection: { sourcePaths, isScanned: constTrue }, baseline: committedDocument }
    : yield* selectNamedFiles(options, sourcePaths, committedDocument);
  const {
    document: liveDocument,
    parityEntries,
    scannedFiles,
    literalKitConstAssertionViolations,
  } = yield* scanSchemaFirstInventory(selection);
  const parity = diffSchemaFirstParity(
    parityEntries,
    pipe(
      existingDocument,
      O.map((document) => document.backlog),
      O.getOrElse(A.empty<SchemaFirstBacklogRow>)
    )
  );
  const mergedDocument = mergeSchemaFirstInventory(
    liveDocument,
    existingDocument,
    parityBacklogToWrite(options, parityEntries, parity)
  );
  const policyDocument = yield* readCrispeningPolicyDocument();
  const findings = collectSchemaFirstLintFindings(
    liveDocument,
    parity,
    existingDocument,
    mergedDocument,
    policyDocument
  );
  const summary = SchemaFirstRender.makeSchemaFirstLintSummary({
    liveDocument,
    mergedDocument,
    literalKitConstAssertionViolations,
    findings,
    options,
  });

  if (options.write) {
    yield* writeSchemaFirstInventoryDocument(mergedDocument);
  }

  yield* SchemaFirstRender.logSchemaFirstSummary(summary);
  if (options.reportScannedFiles) {
    yield* SchemaFirstRender.logScannedFiles(scannedFiles);
  }
  yield* SchemaFirstRender.logMissingEntries(findings.missingEntries);
  yield* SchemaFirstRender.logStaleEntries(findings.staleEntries);
  yield* SchemaFirstRender.logEnforcedCandidates(findings.enforcedCandidates);
  yield* SchemaFirstRender.logLiteralKitConstAssertionViolations(literalKitConstAssertionViolations);
  yield* SchemaFirstRender.logActiveAdvisories(findings.activeAdvisories);
  const parityRatchetInput2 = yield* SchemaFirstRender.parityRatchetInput(findings.parity, options);
  yield* enforceRatchet(parityRatchetInput2);

  if (schemaFirstLintHasFailures(options, findings, literalKitConstAssertionViolations)) {
    return yield* failWithReportedExit("schema-first: inventory enforcement failed.");
  }

  return summary;
});
