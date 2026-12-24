import { resolveLawsPackageScope, scanLawsPackage, scanLawsPackages } from "@beep/repo-cli/commands/Laws/LawsPackage";
import {
  LawsPackageFinding,
  LawsPackageLaw,
  LawsPackageReport,
  LawsPackageScope,
} from "@beep/repo-cli/commands/Laws/LawsPackage.model";
import { FsUtilsLive, TSMorphServiceLive } from "@beep/repo-utils";
import { TSMorphService, TsMorphProjectInspectionRequest } from "@beep/repo-utils/TSMorph/index";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";

const platform = FsUtilsLive.pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));
const write = Effect.fn("LawsPackageTest.write")(function* (root: string, name: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(root, name);
  yield* fs.makeDirectory(path.dirname(target), { recursive: true });
  yield* fs.writeFileString(target, text);
});
const fixture = Effect.fn("LawsPackageTest.fixture")(function* (directory: string, overlay: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "laws-package-" });
  yield* write(root, "tsconfig.json", '{"include":["unrelated/**/*.ts"]}');
  yield* write(root, "unrelated/root.ts", "export const rootOnly = new Set();");
  yield* write(root, `${directory}/package.json`, '{"name":"@beep/fixture","beep":{"kind":"lab"}}');
  yield* write(
    root,
    `${directory}/${overlay ? "tsconfig.test.json" : "tsconfig.json"}`,
    '{"include":["src","test","../../unrelated/**/*.ts"],"references":[]}'
  );
  yield* write(
    root,
    `${directory}/src/index.ts`,
    A.join(
      [
        'import * as A from "effect/Array";',
        'import * as Effect from "effect/Effect";',
        'import { value } from "../../upstream/src/index.ts";',
        "export const helper = { onNone: () => A.empty<string>() };",
        "export const native = new Set();",
        "export const grants = FrozenGrantSet.make([]);",
        "export const load = () => Effect.gen(function* () { return value; });",
      ],
      "\n"
    )
  );
  yield* write(root, `${directory}/test/index.test.ts`, 'import { load } from "../src/index.ts";');
  yield* write(root, "packages/upstream/package.json", '{"name":"@beep/upstream"}');
  yield* write(root, "packages/upstream/src/index.ts", "export const value = new Set();");
  return yield* resolveLawsPackageScope(root, directory);
});

const ScopeArbitrary = Arbitrary.schema(LawsPackageScope);
const ReportArbitrary = Arbitrary.schema(LawsPackageReport);
const FindingArbitrary = Arbitrary.schema(LawsPackageFinding);
const LawArbitrary = Arbitrary.schema(LawsPackageLaw);
const encodeScope = S.encodeEffect(S.fromJsonString(LawsPackageScope));
const decodeScope = S.decodeEffect(S.fromJsonString(LawsPackageScope));
const encodeReport = S.encodeEffect(S.fromJsonString(LawsPackageReport));
const decodeReport = S.decodeEffect(S.fromJsonString(LawsPackageReport));
const encodeFinding = S.encodeEffect(S.fromJsonString(LawsPackageFinding));
const decodeFinding = S.decodeEffect(S.fromJsonString(LawsPackageFinding));
const encodeLaw = S.encodeEffect(S.fromJsonString(LawsPackageLaw));
const decodeLaw = S.decodeEffect(S.fromJsonString(LawsPackageLaw));

it.layer(platform, { concurrent: false, timeout: "30 seconds" })("package-local law project", (it) => {
  it.effect.prop(
    "round trips the Laws domain schemas",
    [ScopeArbitrary, ReportArbitrary, FindingArbitrary, LawArbitrary],
    Effect.fnUntraced(function* ([scope, report, finding, law]) {
      const pipe1 = yield* encodeScope(scope).pipe(Effect.flatMap(decodeScope));
      expect(pipe1).toEqual(scope);
      const pipe2 = yield* encodeReport(report).pipe(Effect.flatMap(decodeReport));
      expect(pipe2).toEqual(report);
      const pipe3 = yield* encodeFinding(finding).pipe(Effect.flatMap(decodeFinding));
      expect(pipe3).toEqual(finding);
      const pipe4 = yield* encodeLaw(law).pipe(Effect.flatMap(decodeLaw));
      expect(pipe4).toEqual(law);
    }),
    { arbitrary: fcRuns(30) }
  );

  it.layer(TSMorphServiceLive, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect(
      "finds one violation per law with no root or dependency preload",
      Effect.fnUntraced(function* () {
        const scope = yield* fixture("packages/fixture", true);
        const report = yield* scanLawsPackage(scope);
        expect(report.projectSourceFileCount).toBe(2);
        expect(A.map(report.findings, (finding) => [finding.law, finding.findingCount])).toEqual([
          ["terse-effect", 1],
          ["native-runtime", 1],
          ["frozen-grant-set", 1],
          ["effect-fn", 1],
          ["package-test-imports", 1],
        ]);
        expect(report.findings[0]?.advisory).toBe(true);
        expect(report.findings[0]?.strictFailure).toBe(false);
        expect(A.every(A.drop(report.findings, 1), (finding) => finding.strictFailure)).toBe(true);
        expect(
          A.join(
            A.flatMap(report.findings, (finding) => finding.diagnostics),
            "\n"
          )
        ).not.toContain("rootOnly");
        const service = yield* TSMorphService;
        const request = yield* TsMorphProjectInspectionRequest.packageSyntax(scope.repoRoot, scope.overlayPath, []);
        const actualCount = yield* service.inspectProject(request, ({ project }) => project.getSourceFiles().length);
        expect(actualCount).toBe(2);
        const preloaded = TsMorphProjectInspectionRequest.make({ ...request, loadTsconfigFiles: true });
        const inspectProject5 = yield* service.inspectProject(
          preloaded,
          ({ project }) => project.getSourceFiles().length
        );
        expect(inspectProject5).toBe(3);
        const inspectProject6 = yield* service.inspectProject(
          request,
          ({ project }) => project.getSourceFiles().length
        );
        expect(inspectProject6).toBe(2);
      })
    );
  });

  it.layer(TSMorphServiceLive, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect(
      "gives each package of a sweep the report a scan of that package alone gives",
      Effect.fnUntraced(function* () {
        const { repoRoot } = yield* fixture("packages/fixture", true);
        yield* write(repoRoot, "apps/demo/package.json", '{"name":"@beep/demo"}');
        yield* write(repoRoot, "apps/demo/tsconfig.json", '{"include":["src"]}');
        yield* write(repoRoot, "apps/demo/src/index.ts", "export const names = new Set();");
        const packageDirs = ["packages/fixture", "apps/demo"];
        const alone = yield* Effect.forEach(
          packageDirs,
          (packageDir) =>
            resolveLawsPackageScope(repoRoot, packageDir).pipe(
              Effect.flatMap(scanLawsPackage),
              Effect.exit,
              Effect.map((exit) => [packageDir, exit] as const)
            ),
          { concurrency: 1 }
        );
        const swept = yield* scanLawsPackages(repoRoot, packageDirs);
        expect(swept).toEqual(alone);
        const reports = A.getSomes(A.map(swept, ([, exit]) => Exit.getSuccess(exit)));
        expect(A.map(reports, (report) => report.projectSourceFileCount)).toEqual([2, 1]);
      })
    );
  });

  for (const directory of ["apps/demo", "apps/labs/demo", "infra"]) {
    it.layer(TSMorphServiceLive, { concurrent: false, timeout: "30 seconds" })((it) => {
      it.effect(
        `omits package test imports for ${directory}`,
        Effect.fnUntraced(function* () {
          const scope = yield* fixture(directory, true);
          const report = yield* scanLawsPackage(scope);
          expect(report.projectSourceFileCount).toBe(2);
          expect(A.map(report.findings, (finding) => finding.law)).toEqual(
            LawsPackageLaw.pick(["terse-effect", "native-runtime", "frozen-grant-set", "effect-fn"]).literals
          );
        })
      );
    });
  }

  it.layer(TSMorphServiceLive, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect(
      "uses a package config when the test overlay is absent and adds root-owned TSX",
      Effect.fnUntraced(function* () {
        const scope = yield* fixture("packages/fixture", false);
        yield* write(scope.repoRoot, "packages/fixture/setup.tsx", "export const setup = FrozenGrantSet.make([]);");
        const report = yield* scanLawsPackage(scope);
        expect(scope.overlayPath).toBe("packages/fixture/tsconfig.json");
        expect(report.projectSourceFileCount).toBe(3);
        const finding = A.findFirst(report.findings, (finding) => finding.law === "frozen-grant-set");
        assertSome(finding, LawsPackageFinding.make({ ...O.getOrThrow(finding), findingCount: 2 }));
      })
    );
  });

  it.layer(TSMorphServiceLive, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect(
      "preserves law exclusions while package-test-imports checks every owner's manifest",
      Effect.fnUntraced(function* () {
        const scope = yield* fixture("packages/ecosystem/fixture", true);
        yield* write(
          scope.repoRoot,
          `${scope.packageDir}/test/index.test.ts`,
          'import { value } from "../../../upstream/src/index.ts";'
        );
        const report = yield* scanLawsPackage(scope);
        expect(A.map(report.findings, (finding) => finding.findingCount)).toEqual([0, 0, 1, 1, 1]);
        expect(report.findings[4]?.diagnostics[0]).toContain("@beep/upstream");
      })
    );
  });

  it.layer(TSMorphServiceLive, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect(
      "skips the four syntax laws but retains test-import ownership for an empty package",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "laws-empty-" });
        yield* write(root, "packages/empty/package.json", '{"name":"@beep/empty"}');
        const scope = yield* resolveLawsPackageScope(root, "packages/empty");
        const scanLawsPackage7 = yield* scanLawsPackage(scope);
        expect(scanLawsPackage7).toEqual(
          LawsPackageReport.make({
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
          })
        );
      })
    );
  });

  it.layer(TSMorphServiceLive, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect(
      "reports an empty non-packages directory with no findings at all",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "laws-empty-app-" });
        yield* write(root, "apps/empty/package.json", '{"name":"@beep/empty-app"}');
        const scope = yield* resolveLawsPackageScope(root, "apps/empty");
        const scanLawsPackage8 = yield* scanLawsPackage(scope);
        expect(scanLawsPackage8).toEqual(LawsPackageReport.make({ projectSourceFileCount: 0, findings: [] }));
      })
    );
  });
});
