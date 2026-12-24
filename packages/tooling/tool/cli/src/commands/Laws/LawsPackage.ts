/**
 * Single-project package law worker.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { FsUtils, GlobOptions } from "@beep/repo-utils/FsUtils";
import { createTSMorphService, TSMorphService, TsMorphProjectInspectionRequest } from "@beep/repo-utils/TSMorph/index";
import { normalizePath } from "@beep/schema";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { inspectPackageTestImports, makePackageTestImportInspector } from "../Lint/PackageTestImports.ts";
import { EffectFnRulesOptions, runEffectFnRules } from "./EffectFn.ts";
import { FrozenGrantSetRulesOptions, runFrozenGrantSetRules } from "./FrozenGrantSet.ts";
import { LawScanProject } from "./internal/LawScan.ts";
import { LawsPackageFinding, LawsPackageLaw, LawsPackageReport, LawsPackageScope } from "./LawsPackage.model.ts";
import { NoNativeRuntimeRulesOptions, runNoNativeRuntimeRules } from "./NoNativeRuntime.ts";
import { runTerseEffectRules, TerseEffectRulesOptions } from "./TerseEffect.ts";
import type { SourceFile } from "ts-morph";

/**
 * Resolve a package's law inventory and explicit syntax overlay.
 *
 * **Details**
 * Prefers tsconfig.test.json. Packages without that overlay use their own
 * tsconfig.json for compiler options; file loading still uses the explicitly
 * discovered package surface, with config preload and dependency loading disabled.
 *
 * **Example** (Resolve package scope)
 * ```ts
 * import { resolveLawsPackageScope } from "@beep/repo-cli/commands/Laws/LawsPackage"
 * console.log(resolveLawsPackageScope("/repo", "packages/demo"))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const resolveLawsPackageScope = Effect.fn("LawsPackage.resolveScope")(function* (
  repoRoot: string,
  packageDir: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const testOverlay = path.join(packageDir, "tsconfig.test.json");
  const overlayPath = (yield* fs.exists(path.join(repoRoot, testOverlay)))
    ? testOverlay
    : path.join(packageDir, "tsconfig.json");
  return LawsPackageScope.make({
    repoRoot,
    packageDir,
    overlayPath,
    laws: Str.startsWith("packages/")(packageDir)
      ? LawsPackageLaw.literals
      : LawsPackageLaw.pick(["terse-effect", "native-runtime", "frozen-grant-set", "effect-fn"]).literals,
  });
});

type InspectTestImports = (sourceFiles: ReadonlyArray<SourceFile>) => ReturnType<typeof inspectPackageTestImports>;

const scanPackageLaws = Effect.fnUntraced(function* (scope: LawsPackageScope, inspectTestImports: InspectTestImports) {
  const fsUtils = yield* FsUtils;
  const path = yield* Path.Path;
  const service = yield* TSMorphService;
  const globFiles1 = yield* fsUtils.globFiles(
    [`${scope.packageDir}/**/*.{ts,tsx}`],
    GlobOptions.make({
      cwd: scope.repoRoot,
      ignore: [
        "**/node_modules/**",
        "**/dist/**",
        "**/build/**",
        "**/.turbo/**",
        "**/coverage/**",
        "**/*.d.ts",
        "**/*.d.tsx",
      ],
    })
  );
  const files = A.sort(globFiles1, Order.String);
  if (A.isReadonlyArrayEmpty(files)) {
    yield* Console.log(`lint laws: skipping four laws for ${scope.packageDir}; no TypeScript source files.`);
    const findings = A.empty<LawsPackageFinding>();
    if (A.contains(scope.laws, "package-test-imports")) {
      return LawsPackageReport.make({
        projectSourceFileCount: 0,
        findings: [
          LawsPackageFinding.make({
            law: "package-test-imports",
            findingCount: 0,
            advisory: false,
            strictFailure: false,
            diagnostics: [],
          }),
        ],
      });
    }
    return LawsPackageReport.make({ projectSourceFileCount: 0, findings });
  }
  const request = yield* TsMorphProjectInspectionRequest.packageSyntax(
    scope.repoRoot,
    scope.overlayPath,
    A.map(files, (file) => path.join(scope.repoRoot, file))
  );
  const context = yield* service.inspectProject(request, (context) => context);
  const program = Effect.gen(function* () {
    let findings = A.empty<LawsPackageFinding>();
    for (const law of scope.laws) {
      const finding = yield* LawsPackageLaw.match({
        "terse-effect": () =>
          runTerseEffectRules(TerseEffectRulesOptions.make({ includePaths: files })).pipe(
            Effect.map((result) =>
              LawsPackageFinding.make({
                law,
                findingCount: result.blockingFindings.length,
                advisory: true,
                strictFailure: false,
                diagnostics: result.blockingFindings,
              })
            )
          ),
        "native-runtime": () =>
          runNoNativeRuntimeRules(NoNativeRuntimeRulesOptions.make({ strictCheck: true, includePaths: files })).pipe(
            Effect.map((result) =>
              LawsPackageFinding.make({
                law,
                findingCount: result.diagnostics.length,
                advisory: false,
                strictFailure: result.strictFailure,
                diagnostics: A.map(
                  result.diagnostics,
                  (d) => `[${d.severity}] ${d.file}:${d.line}:${d.column} ${d.message}`
                ),
              })
            )
          ),
        "frozen-grant-set": () =>
          runFrozenGrantSetRules(FrozenGrantSetRulesOptions.make({ strictCheck: true, includePaths: files })).pipe(
            Effect.map((result) =>
              LawsPackageFinding.make({
                law,
                findingCount: result.violationCount,
                advisory: false,
                strictFailure: result.strictFailure,
                diagnostics: A.map(result.diagnostics, (d) => `${d.file}:${d.line}:${d.column} ${d.message}`),
              })
            )
          ),
        "effect-fn": () =>
          runEffectFnRules(EffectFnRulesOptions.make({ strictCheck: true, includePaths: files })).pipe(
            Effect.map((result) =>
              LawsPackageFinding.make({
                law,
                findingCount: result.violationCount,
                advisory: false,
                strictFailure: result.strictFailure,
                diagnostics: A.map(result.diagnostics, (d) => `${d.file}:${d.line}:${d.column} ${d.message}`),
              })
            )
          ),
        "package-test-imports": () =>
          inspectTestImports(context.sourceFiles).pipe(
            Effect.map((result) =>
              LawsPackageFinding.make({
                law,
                findingCount: result.length,
                advisory: false,
                strictFailure: A.isReadonlyArrayNonEmpty(result),
                diagnostics: A.map(
                  result,
                  (d) =>
                    `${normalizePath(path.relative(scope.repoRoot, d.file))}:${d.line} ${d.specifier} -> ${d.replacement}`
                ),
              })
            )
          ),
      })(law);
      findings = A.append(findings, finding);
    }
    return LawsPackageReport.make({ projectSourceFileCount: context.project.getSourceFiles().length, findings });
  });
  return yield* program.pipe(
    Effect.provideService(LawScanProject, { project: context.project, repoRoot: scope.repoRoot })
  );
});

/**
 * Run all package laws against one syntax project without loading dependency sources.
 *
 * **Example** (Compose a package scan)
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { resolveLawsPackageScope, scanLawsPackage } from "@beep/repo-cli/commands/Laws/LawsPackage"
 * console.log(resolveLawsPackageScope("/repo", "packages/demo").pipe(Effect.flatMap(scanLawsPackage)))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const scanLawsPackage = Effect.fn("LawsPackage.scan")((scope: LawsPackageScope) =>
  scanPackageLaws(scope, (sourceFiles) => inspectPackageTestImports(scope.repoRoot, sourceFiles))
);

/**
 * Run all package laws over several packages in one process, one package after another.
 *
 * **Details**
 *
 * Every package gets a TSMorph service of its own, because the service keeps
 * each project it opened for as long as it lives: a shared one would hold the
 * syntax trees of the whole repository at once. The workspace-manifest walk
 * behind `package-test-imports` runs once, for the first package that needs it.
 * A scan that breaks ends as its own package's failed exit, so the packages
 * after it are still scanned.
 *
 * **Example** (Compose a sweep over two packages)
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { scanLawsPackages } from "@beep/repo-cli/commands/Laws/LawsPackage"
 * console.log(Effect.isEffect(scanLawsPackages("/repo", ["packages/demo", "apps/demo"]))) // true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param packageDirs - Repository-relative package directories, in report order.
 * @returns Each package directory with the exit of its scan, in the given order.
 * @category utilities
 * @since 0.0.0
 */
export const scanLawsPackages = Effect.fn("LawsPackage.scanPackages")(function* (
  repoRoot: string,
  packageDirs: ReadonlyArray<string>
) {
  const inspector = yield* Effect.cached(makePackageTestImportInspector(repoRoot));
  const inspectTestImports: InspectTestImports = (sourceFiles) =>
    Effect.map(inspector, (inspect) => inspect(sourceFiles));
  return yield* Effect.forEach(
    packageDirs,
    (packageDir) =>
      resolveLawsPackageScope(repoRoot, packageDir).pipe(
        Effect.flatMap((scope) => scanPackageLaws(scope, inspectTestImports)),
        Effect.provideServiceEffect(TSMorphService, createTSMorphService()),
        Effect.exit,
        Effect.map((exit) => [packageDir, exit] as const)
      ),
    { concurrency: 1 }
  );
});
