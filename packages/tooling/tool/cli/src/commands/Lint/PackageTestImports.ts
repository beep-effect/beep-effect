/**
 * Package test import policy command.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { failWithPrintedExit, failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { LiteralKit, normalizePath } from "@beep/schema";
import { A, Str, Text, thunkFalse } from "@beep/utils";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { Node, Project, SyntaxKind } from "ts-morph";
import type { SourceFile } from "ts-morph";

const $I = $RepoCliId.create("commands/Lint/PackageTestImports");

class PackageSourceRoot extends S.Opaque<PackageSourceRoot, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String,
    sourceRoot: S.String,
  }).pipe(
    $I.annoteSchema("PackageSourceRoot", {
      description: "Represents the source root of a package, including its name and source root path.",
    })
  )
) {}

class ModuleSpecifierUse extends S.Opaque<ModuleSpecifierUse, { readonly brand: unique symbol }>()(
  S.Struct({
    line: S.Finite,
    specifier: S.String,
  }).pipe(
    $I.annoteSchema("ModuleSpecifierUse", {
      description:
        "Represents a module specifier use within a TypeScript file, including the line number and specifier string.",
    })
  )
) {}

class PackageTestImportViolation extends S.Opaque<PackageTestImportViolation, { readonly brand: unique symbol }>()(
  S.Struct({
    file: S.String,
    line: S.Finite,
    replacement: S.String,
    specifier: S.String,
  }).pipe(
    $I.annoteSchema("PackageTestImportViolation", {
      description:
        "Represents a violation of the package test import policy, including the file, line number, replacement, and specifier.",
    })
  )
) {}

class PackageNameDocument extends S.Opaque<PackageNameDocument, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String,
  }).pipe(
    $I.annoteSchema("PackageNameDocument", {
      title: "Package Name Document",
      description: "Minimal package.json shape used to discover the owning package name for test import policy.",
    })
  )
) {}

const decodePackageNameDocument = S.decodeUnknownEffect(S.fromJsonString(PackageNameDocument));
const moduleExtensionPattern = /\.(?:[cm]?[tj]sx?)$/;
const packageTestFilePattern = /^packages\/.+\/test\/.+\.(?:ts|tsx)$/;
const packageSourceOwnedTestPattern = /\/src\/(?:.*\/)?test\//;
const stripKnownModuleExtension = Str.replace(moduleExtensionPattern, Str.empty);
const bySourceRootLengthDescending = Order.mapInput(
  Order.Number,
  (sourceRoot: PackageSourceRoot) => -sourceRoot.sourceRoot.length
);

const PrunedWalkDirectory = LiteralKit([
  "node_modules",
  "dist",
  "build",
  ".turbo",
  "coverage",
  "storybook-static",
  ".next",
  ".beep",
]);
const isPrunedDirectory = S.is(PrunedWalkDirectory);
const isWalkedDirectory = (entry: FileSystem.DirectoryEntry): boolean =>
  entry.type === "Directory" && !isPrunedDirectory(entry.name);

const exists = (fs: FileSystem.FileSystem, filePath: string): Effect.Effect<boolean> =>
  fs.exists(filePath).pipe(Effect.orElseSucceed(thunkFalse));

const underPackagesRoot = <Item>(
  packagesRoot: string,
  walk: (
    fs: FileSystem.FileSystem,
    path: Path.Path
  ) => Effect.Effect<ReadonlyArray<Item>, never, FileSystem.FileSystem | Path.Path>
): Effect.Effect<ReadonlyArray<Item>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.flatMap(Effect.all([FileSystem.FileSystem, Path.Path], { concurrency: 1 }), ([fs, path]) =>
    Effect.flatMap(exists(fs, packagesRoot), (present) => (present ? walk(fs, path) : Effect.succeed(A.empty<Item>())))
  );

const isRelativeModuleSpecifier = (specifier: string): boolean =>
  Str.startsWith("./")(specifier) || Str.startsWith("../")(specifier);

const isPackageTestFilePath = (relativePath: string): boolean =>
  packageTestFilePattern.test(relativePath) && !packageSourceOwnedTestPattern.test(relativePath);

const toRootImportAlias = (source: PackageSourceRoot, sourceSubpath: string): string => {
  const normalizedSubpath = Str.replace(/\/index$/u, Str.empty)(sourceSubpath);
  return normalizedSubpath === Str.empty || normalizedSubpath === "index"
    ? source.name
    : `${source.name}/${normalizedSubpath}`;
};

const isInsideSourceRoot = (sourceRoot: string, targetPath: string): boolean =>
  targetPath === sourceRoot || Str.startsWith(`${sourceRoot}/`)(targetPath);

const readOptionalPackageName = Effect.fn("PackageTestImports.readOptionalPackageName")(function* (
  packageJsonPath: string
): Effect.fn.Return<O.Option<string>, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const packageJsonExists = yield* exists(fs, packageJsonPath);

  if (!packageJsonExists) {
    return O.none();
  }

  return yield* fs.readFileString(packageJsonPath).pipe(
    Effect.flatMap((content) => decodePackageNameDocument(content).pipe(Effect.option)),
    Effect.map(O.map((document) => document.name)),
    Effect.orElseSucceed(O.none)
  );
});

/**
 * Span name of the workspace-manifest walk, also the policy fingerprint's route marker.
 *
 * **Details**
 *
 * `POLICY_ROOT_FILE_ROUTES` imports this constant, so a seal whose command
 * reaches the walk keeps hashing every workspace `package.json` after a rename.
 * The literal must stay unique to this module: the fingerprint routes the
 * manifest family to every module whose code contains it.
 *
 * **Example** (Read the marker)
 *
 * ```ts
 * import { WORKSPACE_MANIFEST_WALK } from "@beep/repo-cli/commands/Lint/PackageTestImports"
 *
 * console.log(WORKSPACE_MANIFEST_WALK)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const WORKSPACE_MANIFEST_WALK = "PackageTestImports.collectPackageSourceRoots";

const collectPackageSourceRoots = Effect.fn(WORKSPACE_MANIFEST_WALK)((packagesRoot: string) =>
  underPackagesRoot(packagesRoot, (fs, path) => {
    const walk = Effect.fn("PackageTestImports.collectPackageSourceRoots.walk")(function* (
      currentPath: string
    ): Effect.fn.Return<ReadonlyArray<PackageSourceRoot>, never, FileSystem.FileSystem | Path.Path> {
      const packageName = yield* readOptionalPackageName(path.join(currentPath, "package.json"));
      const entries = yield* fs
        .readDirectoryEntries(currentPath)
        .pipe(Effect.orElseSucceed(A.empty<FileSystem.DirectoryEntry>));
      const nested = yield* Effect.forEach(
        A.filter(entries, isWalkedDirectory),
        (entry) => walk(path.join(currentPath, entry.name)),
        { concurrency: 1 }
      );
      const own = pipe(
        packageName,
        O.filter(Str.startsWith("@beep/")),
        O.map((name) => PackageSourceRoot.make({ name, sourceRoot: normalizePath(path.resolve(currentPath, "src")) }))
      );
      return A.appendAll(A.fromOption(own), A.flatten(nested));
    });

    return Effect.map(walk(packagesRoot), A.sort(bySourceRootLengthDescending));
  })
);

const collectPackageTestFiles = Effect.fn("PackageTestImports.collectPackageTestFiles")(
  (packagesRoot: string, repoRoot: string) =>
    underPackagesRoot(packagesRoot, (fs, path) => {
      const walk = Effect.fn("PackageTestImports.collectPackageTestFiles.walk")(function* (
        currentPath: string
      ): Effect.fn.Return<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> {
        const stat = yield* fs.stat(currentPath).pipe(Effect.option);

        if (O.isNone(stat)) {
          return A.empty<string>();
        }

        if (stat.value.type === "File") {
          const relativePath = normalizePath(path.relative(repoRoot, currentPath));
          return isPackageTestFilePath(relativePath) ? A.of(normalizePath(path.resolve(currentPath))) : A.empty();
        }

        if (stat.value.type !== "Directory") {
          return A.empty<string>();
        }

        const entries = yield* fs.readDirectory(currentPath).pipe(Effect.orElseSucceed(A.empty<string>));
        let files = A.empty<string>();

        for (const entry of entries) {
          const walk3 = yield* walk(path.join(currentPath, entry));
          files = A.appendAll(files, walk3);
        }

        return files;
      });

      return Effect.map(walk(packagesRoot), A.sort(Order.String));
    })
);

const collectModuleSpecifierUses = (
  project: Project,
  filePath: string,
  content: string
): ReadonlyArray<ModuleSpecifierUse> => {
  const sourceFile = project.createSourceFile(filePath, content, { overwrite: true });
  const uses = collectSourceModuleSpecifierUses(sourceFile);
  project.removeSourceFile(sourceFile);
  return uses;
};

const collectSourceModuleSpecifierUses = (sourceFile: SourceFile): ReadonlyArray<ModuleSpecifierUse> => {
  let uses = A.empty<ModuleSpecifierUse>();

  for (const declaration of sourceFile.getImportDeclarations()) {
    const specifierNode = declaration.getModuleSpecifier();
    uses = A.append(
      uses,
      ModuleSpecifierUse.make({
        line: specifierNode.getStartLineNumber(),
        specifier: specifierNode.getLiteralText(),
      })
    );
  }

  for (const declaration of sourceFile.getExportDeclarations()) {
    const specifierNode = declaration.getModuleSpecifier();

    if (specifierNode !== undefined) {
      uses = A.append(
        uses,
        ModuleSpecifierUse.make({
          line: specifierNode.getStartLineNumber(),
          specifier: specifierNode.getLiteralText(),
        })
      );
    }
  }

  sourceFile.forEachDescendant((node) => {
    if (!Node.isCallExpression(node) || node.getExpression().getKind() !== SyntaxKind.ImportKeyword) {
      return;
    }

    const firstArg = pipe(node.getArguments(), A.head, O.getOrUndefined);

    if (firstArg !== undefined && Node.isStringLiteral(firstArg)) {
      uses = A.append(
        uses,
        ModuleSpecifierUse.make({
          line: firstArg.getStartLineNumber(),
          specifier: firstArg.getLiteralText(),
        })
      );
    }
  });

  return uses;
};

const resolveViolation = (
  path: Path.Path,
  sources: ReadonlyArray<PackageSourceRoot>,
  filePath: string,
  use: ModuleSpecifierUse
): O.Option<PackageTestImportViolation> => {
  if (!isRelativeModuleSpecifier(use.specifier)) {
    return O.none();
  }

  const targetPath = normalizePath(path.resolve(path.dirname(filePath), use.specifier));
  const source = A.findFirst(sources, (candidate) => isInsideSourceRoot(candidate.sourceRoot, targetPath));

  if (O.isNone(source)) {
    return O.none();
  }

  const sourceSubpath =
    targetPath === source.value.sourceRoot
      ? Str.empty
      : pipe(normalizePath(path.relative(source.value.sourceRoot, targetPath)), stripKnownModuleExtension);

  // biome-ignore lint/plugin/prefer-schema-make-option: Fail closed: None reads as a pass here, so a refused input must throw
  return O.some(
    PackageTestImportViolation.make({
      file: filePath,
      line: use.line,
      replacement: toRootImportAlias(source.value, sourceSubpath),
      specifier: use.specifier,
    })
  );
};

const collectPackageTestImportViolations = Effect.fn("PackageTestImports.collectViolations")(function* (
  files: ReadonlyArray<string>,
  sources: ReadonlyArray<PackageSourceRoot>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const violations = yield* Effect.forEach(
    files,
    (file) =>
      fs.readFileString(file).pipe(
        Effect.orElseSucceed(() => Str.empty),
        Effect.map((content) => collectModuleSpecifierUses(project, file, content)),
        Effect.map((uses) => A.getSomes(A.map(uses, (use) => resolveViolation(path, sources, file, use))))
      ),
    { concurrency: 1 }
  );
  return A.flatten(violations);
});

/**
 * Walk the workspace manifests once and return the check over loaded source files.
 *
 * **Details**
 *
 * The walk reads every manifest under `packages/`, whichever package is
 * inspected, so a caller that inspects several packages keeps the returned
 * function instead of paying for the walk again.
 *
 * **Example** (Compose the manifest walk)
 * ```ts
 * import { makePackageTestImportInspector } from "@beep/repo-cli/commands/Lint/PackageTestImports"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(makePackageTestImportInspector("/repo"))) // true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @returns The violations of the package test files among the given source files.
 * @category utilities
 * @since 0.0.0
 */
export const makePackageTestImportInspector = Effect.fn("PackageTestImports.makeInspector")(function* (
  repoRoot: string
) {
  const path = yield* Path.Path;
  const sources = yield* collectPackageSourceRoots(path.join(repoRoot, "packages"));
  return (sourceFiles: ReadonlyArray<SourceFile>) =>
    A.flatMap(sourceFiles, (file) => {
      const filePath = file.getFilePath();
      if (!isPackageTestFilePath(normalizePath(path.relative(repoRoot, filePath)))) return [];
      return A.getSomes(
        A.map(collectSourceModuleSpecifierUses(file), (use) => resolveViolation(path, sources, filePath, use))
      );
    });
});

/**
 * Inspect package tests using the worker's already-loaded source files.
 *
 * **Details**
 *
 * Source-owned test helpers, where a `src` segment comes before the `test`
 * boundary (`packages/foo/src/internal/test/Example.test-kit.ts`), are out of
 * scope; a package test such as `packages/foo/test/src/Example.test.ts` stays
 * in. The source-root walk skips the directories `lint:laws` drops from its
 * Turbo inputs and never follows a symlinked directory. A suggested alias names
 * a directory module as `@beep/pkg/Foo`, never `@beep/pkg/Foo/index`, because
 * wildcard exports cannot serve the `/index` spelling.
 *
 * **Example** (Compose a shared-source scan)
 * ```ts
 * import { inspectPackageTestImports } from "@beep/repo-cli/commands/Lint/PackageTestImports"
 * console.log(inspectPackageTestImports("/repo", []))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const inspectPackageTestImports = Effect.fn("PackageTestImports.inspectPackageTestImports")(function* (
  repoRoot: string,
  sourceFiles: ReadonlyArray<SourceFile>
) {
  const inspect = yield* makePackageTestImportInspector(repoRoot);
  return inspect(sourceFiles);
});

const runLintPackageTestImports = Effect.fn("PackageTestImports.runLintPackageTestImports")(function* (
  includePaths: ReadonlyArray<string> | undefined,
  includeRoot: string | undefined
) {
  const path = yield* Path.Path;
  const repoRoot = normalizePath(path.resolve(process.cwd()));
  const packagesRoot = path.join(repoRoot, "packages");
  const sources = yield* collectPackageSourceRoots(packagesRoot);
  if (includePaths !== undefined && includeRoot !== undefined) {
    return yield* failWithPrintedExit(
      "check-package-test-imports: --include and --include-root are mutually exclusive."
    );
  }
  const scanRoot = includeRoot === undefined ? packagesRoot : normalizePath(path.resolve(repoRoot, includeRoot));
  const relativeScanRoot = normalizePath(path.relative(packagesRoot, scanRoot));
  if (relativeScanRoot === ".." || Str.startsWith("../")(relativeScanRoot)) {
    return yield* failWithPrintedExit("check-package-test-imports: --include-root must stay under packages/.");
  }
  const files =
    includePaths === undefined
      ? yield* collectPackageTestFiles(scanRoot, repoRoot)
      : pipe(
          includePaths,
          A.filter(isPackageTestFilePath),
          A.map((filePath) => normalizePath(path.resolve(repoRoot, filePath))),
          A.sort(Order.String)
        );
  const violations = yield* collectPackageTestImportViolations(files, sources);

  if (A.isReadonlyArrayNonEmpty(violations)) {
    yield* Console.error(
      "[check-package-test-imports] relative imports from package test files into workspace src are not allowed. Use @beep/* package aliases."
    );

    for (const violation of violations) {
      const relativeFile = normalizePath(path.relative(repoRoot, violation.file));
      yield* Console.error(`${relativeFile}:${violation.line} ${violation.specifier} -> ${violation.replacement}`);
    }

    return yield* failWithReportedExit("check-package-test-imports: violations found.");
  }

  yield* Console.log("[check-package-test-imports] OK: package test imports use package aliases.");
});

/**
 * Lint command for enforcing package aliases from package test files.
 *
 * **Example** (Run the package-test-imports lint command)
 *
 * ```ts
 * console.log("bun run beep lint package-test-imports")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const lintPackageTestImportsCommand = Command.make(
  "package-test-imports",
  {
    include: Flag.String("include").pipe(
      Flag.withDescription("Comma-separated repo-relative test files to scan; defaults to the full package test scope"),
      Flag.withDefault("*")
    ),
    includeRoot: Flag.String("include-root").pipe(
      Flag.withDescription("Repo-relative package directory whose test files should be scanned"),
      Flag.withDefault("*")
    ),
  },
  ({ include, includeRoot }) =>
    runLintPackageTestImports(
      include === "*" ? undefined : Text.splitCommaSeparatedTrimmed(include),
      includeRoot === "*" ? undefined : includeRoot
    )
).pipe(Command.withDescription("Check package test files for relative imports into workspace src roots"));
