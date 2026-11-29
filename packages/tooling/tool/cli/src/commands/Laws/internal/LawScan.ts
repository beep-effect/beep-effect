/**
 * Shared project-scan scaffolding for repo-local supplemental laws.
 *
 * Owns the pieces every ts-morph-backed law repeats: the project inspection
 * request, repo-relative path exclusion, deterministic source-file ordering,
 * per-file diagnostic accumulation, and the scanned/touched/violation summary.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { isExcludedTypeScriptSourcePath, toPosixPath } from "@beep/repo-utils/schemas/TypeScriptSourceExclusions";
import { TSMorphService, TsMorphProjectInspectionRequest } from "@beep/repo-utils/TSMorph/index";
import { A, Str } from "@beep/utils";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import type { TSMorphServiceError } from "@beep/repo-utils/TSMorph/index";
import type { Project, SourceFile } from "ts-morph";

const $I = $RepoCliId.create("commands/Laws/internal/LawScan");

/**
 * Supplies the single read-only package project to existing law visitors.
 *
 * **Example** (Inspect the service key)
 * ```ts
 * import { LawScanProject } from "@beep/repo-cli/commands/Laws"
 * console.log(LawScanProject.key)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class LawScanProject extends Context.Service<
  LawScanProject,
  {
    readonly project: Project;
    readonly repoRoot: string;
  }
>()($I`LawScanProject`) {}

/**
 * Production TypeScript globs scanned by the repo-local supplemental laws.
 *
 * **Example** (Read the default law globs)
 * ```ts
 * import { LAW_SCAN_INCLUDED_GLOBS } from "@beep/repo-cli/test/Laws"
 * console.log(LAW_SCAN_INCLUDED_GLOBS.length) // 3
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const LAW_SCAN_INCLUDED_GLOBS = ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"] as const;

const ECOSYSTEM_MEMBER_SOURCE_PREFIX = "packages/ecosystem/";

/**
 * Reports whether a normalized repo-relative path is inside an ecosystem member.
 *
 * **Example** (Recognize an ecosystem member path)
 * ```ts
 * import { isEcosystemMemberSourcePath } from "@beep/repo-cli/test/Laws"
 * console.log(isEcosystemMemberSourcePath("packages/ecosystem/demo/src/index.ts")) // true
 * console.log(isEcosystemMemberSourcePath("packages/foundation/demo/src/index.ts")) // false
 * ```
 *
 * @param filePath - Repo-relative source path under consideration.
 * @returns `true` for paths shaped as `packages/ecosystem/<member>/...`.
 * @category predicates
 * @since 0.0.0
 */
export const isEcosystemMemberSourcePath = (filePath: string): boolean => {
  const normalized = toPosixPath(filePath);
  return (
    Str.startsWith(ECOSYSTEM_MEMBER_SOURCE_PREFIX)(normalized) &&
    Str.includes("/")(Str.slice(ECOSYSTEM_MEMBER_SOURCE_PREFIX.length)(normalized))
  );
};

type ScannedSourceFile = readonly [file: string, sourceFile: SourceFile];

const byScannedSourceFilePathAscending = Order.mapInput(Order.String, ([file]: ScannedSourceFile) => file);

const decodeProjectInspectionRequest = S.decodeUnknownEffect(TsMorphProjectInspectionRequest);

/**
 * Reports whether a repo-relative path is outside the scanned law surface.
 *
 * @param excludePaths - Repo-relative paths the caller opted out of scanning.
 * @param filePath - The repo-relative path under consideration.
 * @returns `true` when the path is excluded and must not be scanned.
 * @category predicates
 * @since 0.0.0
 */
export const isExcludedLawScanPath: {
  (filePath: string): (excludePaths: ReadonlyArray<string>) => boolean;
  (excludePaths: ReadonlyArray<string>, filePath: string): boolean;
} = dual(2, (excludePaths: ReadonlyArray<string>, filePath: string): boolean => {
  const normalized = toPosixPath(filePath);
  return (
    A.some(excludePaths, (excludePath) => normalized === toPosixPath(excludePath)) ||
    isExcludedTypeScriptSourcePath(normalized)
  );
});

/**
 * Inputs for a single supplemental-law project scan.
 *
 * @category models
 * @since 0.0.0
 */
export type LawScanOptions<Diagnostic> = {
  readonly sourceFileGlobs: ReadonlyArray<string>;
  readonly includePaths: ReadonlyArray<string> | undefined;
  readonly excludePaths: ReadonlyArray<string>;
  readonly strictCheck: boolean;
  readonly collect: (relativeFilePath: string, sourceFile: SourceFile) => ReadonlyArray<Diagnostic>;
};

/**
 * Select the default law globs unless an explicit file scope was supplied.
 *
 * **Example** (Select a changed-file scope)
 *
 * ```ts
 * import { lawScanSourcePaths } from "@beep/repo-cli/test/Laws"
 *
 * console.log(lawScanSourcePaths(["packages/demo/src/index.ts"]))
 * ```
 *
 * @param includePaths - Explicit repo-relative files, or `undefined` for the full law scope.
 * @returns Source paths suitable for ts-morph project inspection.
 * @category utilities
 * @since 0.0.0
 */
export const lawScanSourcePaths = (includePaths: ReadonlyArray<string> | undefined): ReadonlyArray<string> =>
  includePaths ?? LAW_SCAN_INCLUDED_GLOBS;

type LawScanDiagnostics<Diagnostic> = {
  readonly affectedFiles: ReadonlyArray<string>;
  readonly diagnostics: ReadonlyArray<Diagnostic>;
};

const noLawScanDiagnostics = <Diagnostic>(): LawScanDiagnostics<Diagnostic> => ({
  affectedFiles: A.empty<string>(),
  diagnostics: A.empty<Diagnostic>(),
});

const isScannedLawSourcePath = <Diagnostic>(options: LawScanOptions<Diagnostic>, relativeFilePath: string): boolean =>
  !isExcludedLawScanPath(options.excludePaths, relativeFilePath) &&
  (options.includePaths === undefined || A.contains(options.includePaths, relativeFilePath));

const collectScannedSourceFiles = <Diagnostic>(
  options: LawScanOptions<Diagnostic>,
  sourceFiles: ReadonlyArray<SourceFile>,
  toRelativeFilePath: (sourceFile: SourceFile) => string
): ReadonlyArray<ScannedSourceFile> =>
  pipe(
    sourceFiles,
    A.map((sourceFile): ScannedSourceFile => [toRelativeFilePath(sourceFile), sourceFile]),
    A.filter(([relativeFilePath]) => isScannedLawSourcePath(options, relativeFilePath)),
    A.sort(byScannedSourceFilePathAscending)
  );

const collectLawScanDiagnostics = <Diagnostic>(
  scannedSourceFiles: ReadonlyArray<ScannedSourceFile>,
  collect: LawScanOptions<Diagnostic>["collect"]
): LawScanDiagnostics<Diagnostic> =>
  A.reduce(scannedSourceFiles, noLawScanDiagnostics<Diagnostic>(), (scanned, [relativeFilePath, sourceFile]) => {
    const fileDiagnostics = collect(relativeFilePath, sourceFile);
    return A.isReadonlyArrayNonEmpty(fileDiagnostics)
      ? {
          affectedFiles: A.append(scanned.affectedFiles, relativeFilePath),
          diagnostics: A.appendAll(scanned.diagnostics, fileDiagnostics),
        }
      : scanned;
  });

/**
 * Parse one file into a project, run a visitor over it, then release its AST.
 *
 * **Details**
 *
 * The file is removed from the project whether the visitor succeeds or fails, so
 * a scan over many files holds one syntax tree at a time. Read everything the
 * visitor needs, positions included, before it returns.
 *
 * **Example** (Visit one file and release it)
 * ```ts
 * import { withReleasedSourceFile } from "@beep/repo-cli/test/Laws"
 * import * as Effect from "effect/Effect"
 * import { Project } from "ts-morph"
 * const project = new Project({ useInMemoryFileSystem: true })
 * project.createSourceFile("/a.ts", "export const a = 1").saveSync()
 * project.removeSourceFile(project.getSourceFileOrThrow("/a.ts"))
 * const count = withReleasedSourceFile(project, "/a.ts", (sourceFile) =>
 *   Effect.sync(() => sourceFile.getStatements().length)
 * )
 * console.log(Effect.runSync(count), project.getSourceFiles().length) // 1 0
 * ```
 *
 * @param project - Project the file is added to and removed from.
 * @param filePath - Path of the file to parse.
 * @param use - Visitor that reads the parsed file.
 * @returns The visitor's result.
 * @category utilities
 * @since 0.0.0
 */
export const withReleasedSourceFile: {
  <Result, Failure, Requirements>(
    filePath: string,
    use: (sourceFile: SourceFile) => Effect.Effect<Result, Failure, Requirements>
  ): (project: Project) => Effect.Effect<Result, Failure, Requirements>;
  <Result, Failure, Requirements>(
    project: Project,
    filePath: string,
    use: (sourceFile: SourceFile) => Effect.Effect<Result, Failure, Requirements>
  ): Effect.Effect<Result, Failure, Requirements>;
} = dual(
  3,
  <Result, Failure, Requirements>(
    project: Project,
    filePath: string,
    use: (sourceFile: SourceFile) => Effect.Effect<Result, Failure, Requirements>
  ): Effect.Effect<Result, Failure, Requirements> =>
    Effect.acquireUseRelease(
      Effect.sync(() => project.addSourceFileAtPath(filePath)),
      use,
      (sourceFile) => Effect.sync(() => project.removeSourceFile(sourceFile))
    )
);

/**
 * Accumulated result of a supplemental-law project scan.
 *
 * @category models
 * @since 0.0.0
 */
export type LawScanResult<Diagnostic> = {
  readonly scannedFiles: number;
  readonly touchedFiles: number;
  readonly violationCount: number;
  readonly strictFailure: boolean;
  readonly affectedFiles: ReadonlyArray<string>;
  readonly diagnostics: ReadonlyArray<Diagnostic>;
};

/**
 * Scan repo TypeScript source with a per-source-file diagnostic visitor.
 *
 * **Example** (Build a scan over the default globs)
 * ```ts
 * import { LAW_SCAN_INCLUDED_GLOBS, runLawScan } from "@beep/repo-cli/test/Laws"
 * import * as Effect from "effect/Effect"
 * const scan = runLawScan({
 *   sourceFileGlobs: LAW_SCAN_INCLUDED_GLOBS,
 *   includePaths: undefined,
 *   excludePaths: [],
 *   strictCheck: false,
 *   collect: () => [],
 * })
 * console.log(Effect.isEffect(scan)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runLawScan = Effect.fn("LawScan.runLawScan")(function* <Diagnostic>(
  options: LawScanOptions<Diagnostic>
): Effect.fn.Return<LawScanResult<Diagnostic>, S.SchemaError | TSMorphServiceError, TSMorphService | Path.Path> {
  const shared = yield* Effect.serviceOption(LawScanProject);
  const path = yield* Path.Path;

  const inspect = (repoRoot: string, sourceFiles: ReadonlyArray<SourceFile>) => {
    const scannedSourceFiles = collectScannedSourceFiles(options, sourceFiles, (sourceFile) =>
      toPosixPath(path.relative(repoRoot, sourceFile.getFilePath()))
    );
    const { affectedFiles, diagnostics } = collectLawScanDiagnostics(scannedSourceFiles, options.collect);
    const violationCount = A.length(diagnostics);

    return {
      scannedFiles: A.length(scannedSourceFiles),
      touchedFiles: A.length(affectedFiles),
      violationCount,
      strictFailure: options.strictCheck && violationCount > 0,
      affectedFiles,
      diagnostics,
    };
  };
  if (O.isSome(shared)) {
    return inspect(shared.value.repoRoot, shared.value.project.getSourceFiles());
  }
  const service = yield* TSMorphService;
  const request = yield* decodeProjectInspectionRequest({
    entrypoint: { _tag: "tsconfig", tsConfigPath: "tsconfig.json" },
    repoRootPath: null,
    mode: "syntax",
    referencePolicy: "workspaceOnly",
    filePaths: A.empty(),
    sourceFileGlobs: A.fromIterable(options.sourceFileGlobs),
    loadTsconfigFiles: options.includePaths === undefined,
  });
  return yield* service.inspectProject(request, ({ scope, sourceFiles }) => inspect(scope.repoRootPath, sourceFiles));
});
