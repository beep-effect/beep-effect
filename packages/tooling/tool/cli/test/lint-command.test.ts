import { lintCommand } from "@beep/repo-cli";
import {
  DeprecatedApiPartition,
  DeprecatedApiPartitionName,
  deprecatedApiPartitionArgs,
  deprecatedApiPartitionCovers,
  deprecatedApiSweepPartitions,
  deprecatedApiSweepRoots,
} from "@beep/repo-cli/commands/Lint/LintDeprecatedApis.schemas";
import { localQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality";
import { findRepoRoot, TSMorphServiceLive } from "@beep/repo-utils";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { it } from "@beep/test-runner";
import { A, Str } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";
import { expectReportedExit, NodeCommandTestLayer, temporaryWorkingDirectory } from "./support/CommandTest.ts";

const dispatchLintCommand = Command.runWith(lintCommand, { version: "0.0.0" });
const runLintCommand = (args: ReadonlyArray<string>) =>
  dispatchLintCommand(args).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_LINT_TSGOLINT: "true" }))
  );
// The type-aware sweep takes its worker count from the host's concurrency plan: 4 on CI and
// small hosts, wider on a workstation.
const oxlintThreadsArg = `--threads=${localQualityConcurrencyPlan().oxlintThreads}`;
const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const testLayer = Layer.mergeAll(
  NodeCommandTestLayer,
  FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  TSMorphServiceLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)))
);

const writePackage = Effect.fn(function* (packageDir: string, packageName: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  yield* fs.makeDirectory(path.join(packageDir, "src"), { recursive: true });
  yield* fs.writeFileString(
    path.join(packageDir, "package.json"),
    `${encodeJson({
      name: packageName,
      version: "0.0.0",
      type: "module",
    })}\n`
  );
});

const writeDeprecatedApiLintFixture = Effect.fn("writeDeprecatedApiLintFixture")(function* (fails: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString("bun.lock", "");
  yield* fs.makeDirectory("standards", { recursive: true });
  yield* fs.writeFileString(
    "standards/lint-policy.sweeps.jsonc",
    '{"schemaVersion":"lint-policy-sweeps/v1","deprecatedApis":"oxlint"}'
  );
  yield* Effect.forEach(["apps", "packages"], (directory) => fs.makeDirectory(directory, { recursive: true }), {
    concurrency: 1,
  });
  const binary = path.join("node_modules", ".bin", "oxlint");
  yield* fs.makeDirectory(path.dirname(binary), { recursive: true });
  yield* fs.writeFileString(
    binary,
    A.join(
      [
        "#!/usr/bin/env sh",
        'echo "$*" >> native-invocations.txt',
        // The worker requires tsgolint's assignment summary as positive coverage evidence (#1791).
        'echo "2026/10/14 00:00:00.000000 Done assigning files to programs. Total programs: 1. Unmatched files: 0"',
        fails ? "exit 7" : "exit 0",
        "",
      ],
      "\n"
    )
  );
  yield* fs.chmod(binary, 0o755);
});

const nativeInvocations = Effect.fn("LintTest.nativeInvocations")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const readFileString1 = yield* fs.readFileString("native-invocations.txt");
  return A.filter(Str.split(readFileString1, "\n"), Str.isNonEmpty);
});

const writeCircularLintFixture = Effect.fn("LintTest.circularFixture")(function* (cycle: boolean) {
  const root = yield* findRepoRoot();
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* temporaryWorkingDirectory;
  yield* fs.writeFileString("bun.lock", "");
  yield* fs.writeFileString("package.json", encodeJson({ name: "@beep/cycle-fixture", private: true }));
  yield* fs.writeFileString(
    "tsconfig.json",
    encodeJson({ compilerOptions: { module: "esnext", moduleResolution: "bundler" } })
  );
  yield* fs.copyFile(path.join(root, ".oxlintrc.circular.json"), ".oxlintrc.circular.json");
  yield* fs.makeDirectory("node_modules/.bin", { recursive: true });
  yield* fs.symlink(path.join(root, "node_modules/.bin/oxlint"), "node_modules/.bin/oxlint");
  yield* fs.makeDirectory("packages/tooling/tool/cli/src", { recursive: true });
  yield* fs.makeDirectory("packages/tooling/library/repo-utils/src", { recursive: true });
  yield* fs.writeFileString(
    "packages/tooling/tool/cli/src/a.ts",
    'import { b } from "./b.ts"; export const a = () => b;'
  );
  yield* fs.writeFileString(
    "packages/tooling/tool/cli/src/b.ts",
    cycle ? 'import { a } from "./a.ts"; export const b = () => a;' : "export const b = 1;"
  );
});

it.layer(testLayer, { concurrent: false, timeout: "5 seconds" })((it) => {
  describe("native circular dependency lint", () => {
    it.effect("reports a value-import cycle and fails the command", () =>
      Effect.gen(function* () {
        yield* writeCircularLintFixture(true);
        const exit = yield* Effect.exit(runLintCommand(["circular"]));
        expectReportedExit(exit);
        const errors = yield* TestConsole.errorLines;
        expect(errors).toEqual(expect.arrayContaining([expect.stringContaining("Dependency cycle detected")]));
        expect(errors).toEqual(expect.arrayContaining([expect.stringContaining("a.ts")]));
        expect(errors).toEqual(expect.arrayContaining([expect.stringContaining("b.ts")]));
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts a clean value-import graph", () =>
      Effect.gen(function* () {
        yield* writeCircularLintFixture(false);
        yield* runLintCommand(["circular"]);
        const logLines2 = yield* TestConsole.logLines;
        expect(logLines2).toContain("No circular dependencies found.");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("ignores type-only import cycles", () =>
      Effect.gen(function* () {
        yield* writeCircularLintFixture(true);
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(
          "packages/tooling/tool/cli/src/a.ts",
          'import type { B } from "./b.ts"; export type A = { b: B };'
        );
        yield* fs.writeFileString(
          "packages/tooling/tool/cli/src/b.ts",
          'import type { A } from "./a.ts"; export type B = { a: A };'
        );
        yield* runLintCommand(["circular"]);
        const logLines3 = yield* TestConsole.logLines;
        expect(logLines3).toContain("No circular dependencies found.");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("rejects a zero-file analysis", () =>
      Effect.gen(function* () {
        yield* writeCircularLintFixture(false);
        const fs = yield* FileSystem.FileSystem;
        yield* fs.remove("packages/tooling/tool/cli/src/a.ts");
        yield* fs.remove("packages/tooling/tool/cli/src/b.ts");
        const error = yield* Effect.flip(runLintCommand(["circular"]));
        expect(error).toHaveProperty("_tag", "LintCircularAnalysisError");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports a missing native executable as an analysis failure", () =>
      Effect.gen(function* () {
        yield* writeCircularLintFixture(false);
        const fs = yield* FileSystem.FileSystem;
        yield* fs.remove("node_modules/.bin/oxlint");
        const error = yield* Effect.flip(runLintCommand(["circular"]));
        expect(error).toHaveProperty("_tag", "LintCircularAnalysisError");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  describe("deprecated-apis full-sweep partition plan", () => {
    const covering = (file: string) =>
      A.filter(deprecatedApiSweepPartitions, (partition) => deprecatedApiPartitionCovers(partition)(file));
    // One probe per root, per claimed family, per unclaimed family and per family that does not exist yet.
    const probes = [
      "apps/oip-web/src/index.ts",
      "packages/foundation/capability/walker/src/index.ts",
      "packages/tooling/tool/cli/src/bin.ts",
      "packages/drivers/git/src/Git.ts",
      "packages/law-practice/server/src/index.ts",
      "packages/shared/domain/src/index.ts",
      "packages/a-family-added-later/kit/src/index.ts",
      "packages/foundation-adjacent/kit/src/index.ts",
      "packages/root-file.ts",
    ];

    it("names every partition exactly once", () => {
      const names = A.map(deprecatedApiSweepPartitions, (partition) => partition.name);
      expect(A.dedupe(names)).toEqual(names);
      expect(A.sort(names, Order.String)).toEqual(A.sort(DeprecatedApiPartitionName.literals, Order.String));
    });

    it("covers every file under the two roots with exactly one partition", () => {
      for (const probe of probes) {
        expect({ probe, owners: A.length(covering(probe)) }).toEqual({ probe, owners: 1 });
      }
    });

    it("covers nothing outside the two roots", () => {
      for (const outside of ["goals/x/README.md", "scripts/cloud/bootstrap.ts", "appsx/a.ts", "infra/src/a.ts"]) {
        expect(covering(outside)).toEqual([]);
      }
    });

    it("keeps every target and exclude inside a root, and excludes only directories other partitions lint", () => {
      const underRoot = (directory: string) =>
        A.some(deprecatedApiSweepRoots, (root) => directory === root || Str.startsWith(`${root}/`)(directory));
      const targets = A.flatMap(deprecatedApiSweepPartitions, (partition) => partition.targets);
      const excludes = A.flatMap(deprecatedApiSweepPartitions, (partition) => partition.excludes);
      expect(A.every([...targets, ...excludes], underRoot)).toBe(true);
      expect(A.every(deprecatedApiSweepRoots, (root) => A.contains(targets, root))).toBe(true);
      // An exclude is a directory another partition targets, never a hole in the cover.
      expect(A.every(excludes, (exclude) => A.contains(targets, exclude))).toBe(true);
    });

    it("renders excludes as oxlint ignore patterns after the targets", () => {
      expect(
        deprecatedApiPartitionArgs(
          DeprecatedApiPartition.make({ name: "remainder", targets: ["apps", "packages"], excludes: ["packages/a"] })
        )
      ).toEqual(["apps", "packages", "--ignore-pattern", "packages/a/**"]);
    });
  });

  describe("deprecated-apis lint command", { concurrent: false }, () => {
    // The full sweep runs one bounded native process per partition, one after another.
    const partitionPaths = [
      "packages/foundation packages/tooling",
      "packages/drivers apps",
      "packages --ignore-pattern packages/foundation/** --ignore-pattern packages/tooling/** --ignore-pattern packages/drivers/**",
    ];
    it.effect("executes one bounded native process per full-sweep partition without ESLint caching", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false);
        yield* runLintCommand(["deprecated-apis", "--full"]);
        const calls = yield* nativeInvocations();
        expect(calls).toHaveLength(partitionPaths.length);
        A.forEach(partitionPaths, (paths, index) => {
          expect(calls[index]).toContain(`--disable-nested-config ${oxlintThreadsArg} ${paths}`);
          expect(calls[index]).toContain(".oxlintrc.deprecated-apis.jsonc");
          expect(calls[index]).not.toContain("--cache");
        });
        const logs = yield* TestConsole.logLines;
        expect(A.filter(logs, (line) => Str.includes("] partition ")(String(line)))).toHaveLength(
          partitionPaths.length
        );
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
    it.effect("runs every partition and propagates the native process exit code", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(true);
        const exit = yield* Effect.exit(runLintCommand(["deprecated-apis", "--full"]));
        expectReportedExit(exit, 7);
        const nativeInvocations4 = yield* nativeInvocations();
        expect(nativeInvocations4).toHaveLength(partitionPaths.length);
      })
    );
    it.effect("keeps the full apps scope beside the drivers", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false);
        yield* runLintCommand(["deprecated-apis", "--full"]);
        const calls = yield* nativeInvocations();
        expect(calls).toHaveLength(partitionPaths.length);
        expect(calls[1]).toContain("packages/drivers apps");
      })
    );
    it.effect("uses the same bounded worker for a package scope", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false);
        yield* runLintCommand(["deprecated-apis", "--package", "packages"]);
        const calls = yield* nativeInvocations();
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain(`--disable-nested-config ${oxlintThreadsArg} packages`);
        expect(calls[0]).not.toContain("apps packages");
      })
    );
    // The changed-scope policy plan hands every Turbo-selected package directory to one process.
    it.effect("lints every --target directory in one native process", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false);
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory("apps/demo", { recursive: true });
        yield* runLintCommand([
          "deprecated-apis",
          "--target",
          "packages",
          "--target",
          "apps/demo",
          "--target",
          "packages",
        ]);
        const calls = yield* nativeInvocations();
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain(`--disable-nested-config ${oxlintThreadsArg} packages apps/demo`);
      })
    );
    it.effect("rejects --target beside --package or --full before spawning", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false);
        for (const extra of [["--full"], ["--package", "packages"]]) {
          const exit = yield* Effect.exit(runLintCommand(["deprecated-apis", "--target", "apps", ...extra]));
          expectReportedExit(exit);
        }
        const fs = yield* FileSystem.FileSystem;
        const exists5 = yield* fs.exists("native-invocations.txt");
        expect(exists5).toBe(false);
      })
    );
  });

  describe("unknown lint subcommand", () => {
    it.effect("fails, names the word and lists the subcommands", () =>
      Effect.gen(function* () {
        yield* Effect.flip(runLintCommand(["unknown-policy"]));
        const logged = yield* TestConsole.logLines;
        const errors = yield* TestConsole.errorLines;
        const text = A.join(A.map([...logged, ...errors], String), "\n");
        expect(text).toContain('Unknown subcommand "unknown-policy"');
        expect(text).toContain("circular");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  describe("policy lint command", () => {
    it.effect("rejects --full beside --affected", () =>
      Effect.gen(function* () {
        const exit6 = yield* Effect.exit(runLintCommand(["policy", "--full", "--affected"]));
        expectReportedExit(exit6);
      })
    );
  });

  describe("package test import lint command", { concurrent: false }, () => {
    it.effect("rejects conflicting and out-of-package scan scopes", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const conflicting = yield* Effect.exit(
            runLintCommand([
              "package-test-imports",
              "--include",
              "packages/example/test/Example.test.ts",
              "--include-root",
              "packages/example",
            ])
          );
          const outside = yield* Effect.exit(runLintCommand(["package-test-imports", "--include-root", "standards"]));

          expectReportedExit(conflicting);
          expectReportedExit(outside);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("scopes the scan to one package root", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const selected = path.join("packages", "foundation", "modeling", "selected");
          const ignored = path.join("packages", "foundation", "modeling", "ignored");

          yield* writePackage(selected, "@beep/selected");
          yield* writePackage(ignored, "@beep/ignored");
          yield* fs.makeDirectory(path.join(ignored, "test"), { recursive: true });
          yield* fs.writeFileString(
            path.join(ignored, "test", "Ignored.test.ts"),
            `import { ignored } from "../src/index.ts";\nvoid ignored;\n`
          );

          yield* runLintCommand(["package-test-imports", "--include-root", selected]);

          const logLines9 = yield* TestConsole.logLines;
          expect(logLines9).toEqual(["[check-package-test-imports] OK: package test imports use package aliases."]);
          const errorLines10 = yield* TestConsole.errorLines;
          expect(errorLines10).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports same-package relative imports into src", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const packageDir = path.join("packages", "foundation", "modeling", "example");

          yield* writePackage(packageDir, "@beep/example");
          yield* fs.makeDirectory(path.join(packageDir, "test"), { recursive: true });
          yield* fs.writeFileString(
            path.join(packageDir, "test", "Example.test.ts"),
            `import { example } from "../src/index.ts";\nvoid example;\n`
          );

          const exit = yield* Effect.exit(runLintCommand(["package-test-imports"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain(
            "[check-package-test-imports] relative imports from package test files into workspace src are not allowed. Use @beep/* package aliases."
          );
          expect(errorLines).toContain(
            "packages/foundation/modeling/example/test/Example.test.ts:1 ../src/index.ts -> @beep/example"
          );
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("skips manifests under pruned build directories when collecting source roots", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const packageDir = path.join("packages", "foundation", "modeling", "example");

          yield* writePackage(packageDir, "@beep/example");
          yield* writePackage(path.join(packageDir, "dist", "inner"), "@beep/inner");
          yield* fs.makeDirectory(path.join(packageDir, "test"), { recursive: true });
          yield* fs.writeFileString(
            path.join(packageDir, "test", "Example.test.ts"),
            `import { inner } from "../dist/inner/src/index.ts";\nvoid inner;\n`
          );

          yield* runLintCommand(["package-test-imports"]);

          const logLines = yield* TestConsole.logLines;
          const errorLines = yield* TestConsole.errorLines;
          expect(logLines).toEqual(["[check-package-test-imports] OK: package test imports use package aliases."]);
          expect(errorLines).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("does not follow symlinked directories when collecting source roots", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const packageDir = path.join("packages", "foundation", "modeling", "example");
          const linkedTarget = path.join("outside", "linked");

          yield* writePackage(packageDir, "@beep/example");
          yield* writePackage(linkedTarget, "@beep/linked");
          yield* fs.symlink(path.resolve(linkedTarget), path.join(packageDir, "linked"));
          yield* fs.makeDirectory(path.join(packageDir, "test"), { recursive: true });
          yield* fs.writeFileString(
            path.join(packageDir, "test", "Example.test.ts"),
            `import { linked } from "../linked/src/index.ts";\nvoid linked;\n`
          );

          yield* runLintCommand(["package-test-imports"]);

          const logLines = yield* TestConsole.logLines;
          const errorLines = yield* TestConsole.errorLines;
          expect(logLines).toEqual(["[check-package-test-imports] OK: package test imports use package aliases."]);
          expect(errorLines).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("allows relative imports to local test fixtures", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const packageDir = path.join("packages", "foundation", "modeling", "example");

          yield* writePackage(packageDir, "@beep/example");
          yield* fs.makeDirectory(path.join(packageDir, "test", "fixtures"), { recursive: true });
          yield* fs.writeFileString(
            path.join(packageDir, "test", "fixtures", "src-helper.ts"),
            "export const helper = 1;\n"
          );
          yield* fs.writeFileString(
            path.join(packageDir, "test", "Example.test.ts"),
            `import { helper } from "./fixtures/src-helper.ts";\nvoid helper;\n`
          );

          yield* runLintCommand(["package-test-imports"]);

          const logLines = yield* TestConsole.logLines;
          const errorLines = yield* TestConsole.errorLines;
          expect(logLines).toEqual(["[check-package-test-imports] OK: package test imports use package aliases."]);
          expect(errorLines).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("allows source test-kit files under src internal test directories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const packageDir = path.join("packages", "foundation", "modeling", "example");

          yield* writePackage(packageDir, "@beep/example");
          yield* fs.makeDirectory(path.join(packageDir, "src", "internal", "test"), { recursive: true });
          yield* fs.writeFileString(
            path.join(packageDir, "src", "internal", "helper.ts"),
            "export const helper = 1;\n"
          );
          yield* fs.writeFileString(
            path.join(packageDir, "src", "internal", "test", "Example.test-kit.ts"),
            `import { helper } from "../helper.ts";\nvoid helper;\n`
          );

          yield* runLintCommand(["package-test-imports"]);

          const logLines = yield* TestConsole.logLines;
          const errorLines = yield* TestConsole.errorLines;
          expect(logLines).toEqual(["[check-package-test-imports] OK: package test imports use package aliases."]);
          expect(errorLines).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("allows internal package alias imports", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const packageDir = path.join("packages", "foundation", "modeling", "example");

          yield* writePackage(packageDir, "@beep/example");
          yield* fs.makeDirectory(path.join(packageDir, "test"), { recursive: true });
          yield* fs.writeFileString(
            path.join(packageDir, "test", "Example.test.ts"),
            `import { Hidden } from "@beep/example/internal/Hidden";\nvoid Hidden;\n`
          );

          yield* runLintCommand(["package-test-imports"]);

          const logLines = yield* TestConsole.logLines;
          const errorLines = yield* TestConsole.errorLines;
          expect(logLines).toEqual(["[check-package-test-imports] OK: package test imports use package aliases."]);
          expect(errorLines).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  const BASELINE_FILE = "baseline.jsonc";

  const blindSpotBaselineText = (input: {
    readonly findings: ReadonlyArray<{
      readonly package: string;
      readonly directory: string;
      readonly kind: string;
    }>;
    readonly notes?: Readonly<Record<string, string>>;
  }): string =>
    `${encodeJson({
      schema_version: 1,
      command: "bun run beep lint package-test-typecheck",
      regeneration_command: "bun run beep lint package-test-typecheck --write-baseline",
      comparison: "fail-on-growth: every blind-spot package must already be listed in the committed baseline",
      new_package_handling: "New packages are compliant by construction.",
      notes: input.notes ?? {},
      check: {
        total_findings: A.length(input.findings),
        missing_test_tsconfig: A.length(A.filter(input.findings, (f) => f.kind === "missing-test-tsconfig")),
        unwired_test_tsconfig: A.length(A.filter(input.findings, (f) => f.kind === "unwired-test-tsconfig")),
      },
      findings: input.findings,
    })}\n`;

  const writeTestTypecheckPackage = Effect.fn("writeTestTypecheckPackage")(function* (input: {
    readonly directory: string;
    readonly name: string;
    readonly scripts: Readonly<Record<string, string>>;
    readonly tsconfigs: ReadonlyArray<{ readonly fileName: string; readonly include: ReadonlyArray<string> }>;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    yield* fs.makeDirectory(path.join(input.directory, "src"), { recursive: true });
    yield* fs.makeDirectory(path.join(input.directory, "test"), { recursive: true });
    yield* fs.writeFileString(
      path.join(input.directory, "package.json"),
      `${encodeJson({ name: input.name, version: "0.0.0", type: "module", scripts: input.scripts })}\n`
    );
    yield* fs.writeFileString(path.join(input.directory, "src", "index.ts"), "export const example = 1;\n");
    yield* fs.writeFileString(
      path.join(input.directory, "test", "Example.test.ts"),
      'import { example } from "@beep/example";\nvoid example;\n'
    );

    yield* Effect.forEach(
      input.tsconfigs,
      Effect.fnUntraced(function* (config) {
        yield* fs.writeFileString(
          path.join(input.directory, config.fileName),
          `${encodeJson({ include: config.include })}\n`
        );
      }),
      { concurrency: 1 }
    );
  });

  describe("package test-typecheck lint command", { concurrent: false }, () => {
    it.effect(
      "reports a package whose check script never typechecks its test sources",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: { check: "bun run beep:check", "beep:check": "tsgo -b tsconfig.json" },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }],
            });
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]));

            const errorLines = yield* TestConsole.errorLines;
            expectReportedExit(exit);
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "accepts a package whose check script transitively runs a test-covering project",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] },
              ],
            });
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]);

            const logLines = yield* TestConsole.logLines;
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0 baseline=0 introduced=0"]);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "reports a test-covering project the check script never runs",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] },
              ],
            });
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]));

            const errorLines = yield* TestConsole.errorLines;
            expectReportedExit(exit);
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [unwired-test-tsconfig]"
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "does not treat compiler names echoed as script text as test typechecking",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": 'echo "tsgo -p tsconfig.test.json --noEmit" && tsgo -b tsconfig.json',
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] },
              ],
            });
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]));

            const errorLines = yield* TestConsole.errorLines;
            expectReportedExit(exit);
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [unwired-test-tsconfig]"
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "treats a baselined blind spot as green",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: { check: "bun run beep:check", "beep:check": "tsgo -b tsconfig.json" },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }],
            });
            yield* fs.writeFileString(
              BASELINE_FILE,
              blindSpotBaselineText({
                findings: [{ package: "@beep/example", directory: "packages/example", kind: "missing-test-tsconfig" }],
              })
            );

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]);

            const logLines = yield* TestConsole.logLines;
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=1 baseline=1 introduced=0"]);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "reports a tail-filtered include that leaves a sibling helper unselected",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;

            // `test/**/*.test.ts` selects the test files but not the helper
            // sitting beside them, so the helper is never typechecked.
            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test/**/*.test.ts"] },
              ],
            });
            yield* fs.makeDirectory(path.join("packages", "example", "test", "support"), { recursive: true });
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "support", "Helper.ts"),
              "export const helper = 1;\n"
            );
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]));

            const errorLines = yield* TestConsole.errorLines;
            expectReportedExit(exit);
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "accepts a tail-filtered include when it selects every test source",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            // Same glob shape as the case above; here every test source is a
            // .test.ts file, so nothing is left unselected.
            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test/**/*.test.ts"] },
              ],
            });
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]);

            const logLines = yield* TestConsole.logLines;
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0 baseline=0 introduced=0"]);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "reports a one-level include because nested sources stay unselected",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test/*.ts"] },
              ],
            });
            yield* fs.makeDirectory(path.join("packages", "example", "test", "unit"), { recursive: true });
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "unit", "Nested.test.ts"),
              "export const nested = 1;\n"
            );
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]));

            const errorLines = yield* TestConsole.errorLines;
            expectReportedExit(exit);
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "accepts a bare test directory include as a recursive subtree",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] },
              ],
            });
            yield* fs.makeDirectory(path.join("packages", "example", "test", "unit"), { recursive: true });
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "unit", "Nested.test.ts"),
              "export const nested = 1;\n"
            );
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "Helper.ts"),
              "export const helper = 1;\n"
            );
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]);

            const logLines = yield* TestConsole.logLines;
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0 baseline=0 introduced=0"]);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "honors exclude when deciding which test sources a project selects",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;

            // `test` would cover everything, but the excluded helper is pulled
            // back out of the program, so no project typechecks it.
            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }],
            });
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "Helper.ts"),
              "export const helper = 1;\n"
            );
            yield* fs.writeFileString(
              path.join("packages", "example", "tsconfig.test.json"),
              `${encodeJson({ include: ["src", "test"], exclude: ["test/Helper.ts"] })}\n`
            );
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]));

            const errorLines = yield* TestConsole.errorLines;
            expectReportedExit(exit);
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "follows check-script delegation through bun run flags",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            // --silent, --filter=<pkg>, and the two-token --cwd <path> form all
            // sit between `bun run` and the script name.
            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run --silent beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run --cwd . --filter=@beep/example beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit",
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] },
              ],
            });
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }));

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]);

            const logLines = yield* TestConsole.logLines;
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0 baseline=0 introduced=0"]);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );

    it.effect(
      "preserves hand-authored notes when rewriting the baseline",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: { check: "bun run beep:check", "beep:check": "tsgo -b tsconfig.json" },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }],
            });
            yield* fs.writeFileString(
              BASELINE_FILE,
              blindSpotBaselineText({ findings: [], notes: { "@beep/example": "Deferred deliberately." } })
            );

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE, "--write-baseline"]);

            const rewritten = yield* fs.readFileString(BASELINE_FILE);
            expect(rewritten).toContain('"@beep/example": "Deferred deliberately."');
            expect(rewritten).toContain('"kind": "missing-test-tsconfig"');
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    );
  });
});
