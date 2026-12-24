import { lintCommand } from "@beep/repo-cli";
import {
  DeprecatedApiPartition,
  DeprecatedApiPartitionName,
  deprecatedApiPartitionArgs,
  deprecatedApiPartitionCovers,
  deprecatedApiSweepPartitions,
  deprecatedApiSweepRoots,
} from "@beep/repo-cli/commands/Lint/LintDeprecatedApis.schemas";
import { LintCommandTestKit } from "@beep/repo-cli/test/Lint";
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
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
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

it.layer(testLayer)("unknown lint subcommand", (it) => {
  it.effect("fails, names the word and lists the subcommands", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(runLintCommand(["instrumentation-catalog"]));
      expect(Exit.isFailure(exit)).toBe(true);
      const logged = yield* TestConsole.logLines;
      const errors = yield* TestConsole.errorLines;
      const text = A.join(A.map([...logged, ...errors], String), "\n");
      expect(text).toContain('Unknown subcommand "instrumentation-catalog"');
      expect(text).toContain("schema-catalog");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );
});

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

const writeSchemaFirstFileFixture = Effect.fn("writeSchemaFirstFileFixture")(function* (
  relativePath: string,
  sourceLines: ReadonlyArray<string>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  yield* fs.writeFileString(
    "package.json",
    `${encodeJson({
      name: "@beep/test-root",
      private: true,
      type: "module",
      workspaces: ["packages/*"],
    })}\n`
  );
  yield* fs.writeFileString("tsconfig.json", `${encodeJson({ compilerOptions: { strictNullChecks: true } })}\n`);
  yield* fs.makeDirectory(path.dirname(relativePath), { recursive: true });
  yield* fs.writeFileString(relativePath, A.join(sourceLines, "\n"));
});

const writeSchemaFirstSourceFixture = Effect.fn("writeSchemaFirstSourceFixture")(function* (
  sourceLines: ReadonlyArray<string>
) {
  yield* writeSchemaFirstFileFixture("packages/example/src/Example.ts", sourceLines);
});

const writeDeprecatedApiLintFixture = Effect.fn("writeDeprecatedApiLintFixture")(function* (
  fails: boolean,
  omitLabs: boolean
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString("bun.lock", "");
  yield* fs.makeDirectory("standards", { recursive: true });
  yield* fs.writeFileString(
    "standards/lint-policy.sweeps.jsonc",
    '{"schemaVersion":"lint-policy-sweeps/v1","deprecatedApis":"oxlint"}'
  );
  yield* Effect.forEach(
    ["apps", "packages", ...(omitLabs ? [] : ["apps/labs"])],
    (directory) => fs.makeDirectory(directory, { recursive: true }),
    { concurrency: 1 }
  );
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

  describe("tooling schema-first lint detectors", () => {
    it("reports runtime and schema metadata violations through the pure test seam", () => {
      const kinds = LintCommandTestKit.runtimeSchemaFirstViolationKinds(
        "packages/tooling/tool/cli/src/commands/Lint/index.ts",
        A.join(
          [
            'import * as Fs from "node:fs";',
            "export class MissingMetadata extends S.Class<MissingMetadata>($I`MissingMetadata`)({ value: S.String }) {}",
            'export class MissingIdentity extends Context.Service<MissingIdentity, {}>()("missing") {}',
            "const values = [2, 1];",
            "values.sort();",
            'const text = " value ";',
            "text.trim();",
            'const request = fetch("https://example.com");',
            "void request;",
          ],
          "\n"
        )
      );

      expect(kinds).toEqual(
        expect.arrayContaining([
          "native-fetch",
          "native-sort",
          "node-runtime-import",
          "schema-annotation",
          "service-id",
          "string-method",
        ])
      );
    });
  });

  describe("tooling schema-class identity annotations", () => {
    const annotationKinds = (lines: ReadonlyArray<string>) =>
      A.filter(
        LintCommandTestKit.runtimeSchemaFirstViolationKinds(
          "packages/tooling/tool/cli/src/commands/Lint/Example.ts",
          A.join(lines, "\n")
        ),
        (kind) => kind === "schema-annotation"
      );

    it("flags branded S.Class and inline S.Opaque declarations without $I annotations", () => {
      expect(
        annotationKinds([
          "export class Branded extends S.Class<Branded, { readonly brand: unique symbol }>($I`Branded`)({ a: S.String }) {}",
          "export class Nested extends S.Class<Nested, Brand<Readonly<{ tag: string }>>>($I`Nested`)({ a: S.String }) {}",
          "export class Plain extends S.Opaque<Plain, { readonly brand: unique symbol }>()(",
          '  S.Struct({ a: S.String }).annotate({ identifier: "Plain" })',
          ") {}",
        ])
      ).toEqual(["schema-annotation", "schema-annotation", "schema-annotation"]);
    });

    it("accepts $I.annote / $I.annoteSchema metadata and skips classes without $I identity or over named schemas", () => {
      expect(
        annotationKinds([
          "export class Branded extends S.Class<Branded, { readonly brand: unique symbol }>($I`Branded`)(",
          "  { a: S.String },",
          '  $I.annote("Branded", { description: "Branded." })',
          ") {}",
          "export class Plain extends S.Opaque<Plain, { readonly brand: unique symbol }>()(",
          '  S.Struct({ a: S.String }).pipe($I.annoteSchema("Plain", { description: "Plain." }))',
          ") {}",
          "export class Named extends S.Opaque<Named, { readonly brand: unique symbol }>()(PlainStruct) {}",
          'export class Legacy extends S.Class<Legacy>("Legacy")({ a: S.String }) {}',
        ])
      ).toEqual([]);
    });
  });

  describe("deprecated-apis full-sweep partition plan", () => {
    const covering = (file: string) =>
      A.filter(deprecatedApiSweepPartitions, (partition) => deprecatedApiPartitionCovers(partition)(file));
    // One probe per root, per claimed family, per unclaimed family and per family that does not exist yet.
    const probes = [
      "apps/oip-web/src/index.ts",
      "apps/labs/ciops/src/index.ts",
      "packages/foundation/capability/walker/src/index.ts",
      "packages/tooling/tool/cli/src/bin.ts",
      "packages/drivers/acp/src/AcpAgent.service.ts",
      "packages/law-practice/server/src/index.ts",
      "packages/shared/domain/src/index.ts",
      "packages/_internal/db-admin/src/index.ts",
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
        yield* writeDeprecatedApiLintFixture(false, false);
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
        yield* writeDeprecatedApiLintFixture(true, false);
        const exit = yield* Effect.exit(runLintCommand(["deprecated-apis", "--full"]));
        expectReportedExit(exit, 7);
        const nativeInvocations4 = yield* nativeInvocations();
        expect(nativeInvocations4).toHaveLength(partitionPaths.length);
      })
    );
    it.effect("keeps the full apps scope when the labs directory is absent", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false, true);
        yield* runLintCommand(["deprecated-apis", "--full"]);
        const calls = yield* nativeInvocations();
        expect(calls).toHaveLength(partitionPaths.length);
        expect(calls[1]).toContain("packages/drivers apps");
        expect(calls[1]).not.toContain("--no-error-on-unmatched-pattern");
      })
    );
    it.effect("uses the same bounded worker for a package scope", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false, false);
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
        yield* writeDeprecatedApiLintFixture(false, false);
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory("apps/labs/demo", { recursive: true });
        yield* runLintCommand([
          "deprecated-apis",
          "--target",
          "packages",
          "--target",
          "apps/labs/demo",
          "--target",
          "packages",
        ]);
        const calls = yield* nativeInvocations();
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain(
          `--disable-nested-config ${oxlintThreadsArg} --no-error-on-unmatched-pattern packages apps/labs/demo`
        );
      })
    );
    it.effect("rejects --target beside --package or --full before spawning", () =>
      Effect.gen(function* () {
        yield* temporaryWorkingDirectory;
        yield* writeDeprecatedApiLintFixture(false, false);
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

  describe("policy lint command", () => {
    it.effect("rejects --full beside --affected", () =>
      Effect.gen(function* () {
        const exit6 = yield* Effect.exit(runLintCommand(["policy", "--full", "--affected"]));
        expectReportedExit(exit6);
      })
    );
  });

  const writePrecisionAuditInventory = Effect.fn("writePrecisionAuditInventory")(function* (
    status: "advisory" | "exception",
    reason: string
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    yield* fs.makeDirectory("standards");
    yield* fs.writeFileString(
      path.join("standards", "schema-first.inventory.jsonc"),
      `${encodeJson({
        version: 1,
        generatedOn: "2026-06-08",
        scope: ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"],
        entries: [
          {
            file: "packages/example/src/Example.ts",
            symbol: "Contact.email",
            kind: "schema-policy-advisory",
            status,
            ruleId: "SFV4-precision-audit",
            line: 3,
            owner: "@beep/example",
            reason,
          },
        ],
      })}\n`
    );
  });

  const runSchemaFirstAndExpectNoErrors = Effect.fn("runSchemaFirstAndExpectNoErrors")(function* () {
    yield* runLintCommand(["schema-first"]);
    const errorLines = yield* TestConsole.errorLines;
    expect(errorLines).toEqual([]);
  });

  describe("schema-first lint command", { concurrent: false }, () => {
    it.effect("reports redundant LiteralKit const assertions", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import { LiteralKit } from "@beep/schema";',
            'const Status = LiteralKit(["active", "inactive"] as const);',
            "void Status;",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] redundant LiteralKit const assertions:");
          expect(errorLines).toContain(
            "- packages/example/src/Example.ts:2 arg1 [literal-kit-const-assertion] Inline LiteralKit array arguments do not need as const."
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"literal-kit-const-assertion",' +
            '"severity":"error","file":"packages/example/src/Example.ts","line":2,"symbol":"LiteralKit",' +
            '"message":"Inline LiteralKit array arguments do not need as const.",' +
            '"remediation":"Remove the redundant as const assertion; LiteralKit already uses const type parameters."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("lists redundant LiteralKit const assertions in file, line and argument order", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import { LiteralKit } from "@beep/schema";',
            'const Status = LiteralKit(["active"] as const, ["inactive"] as const);',
            'const Mode = LiteralKit(["light", "dark"] as const);',
            "void Status;",
            "void Mode;",
            "",
          ]);
          yield* writeSchemaFirstFileFixture("packages/example/src/A/Deep.ts", [
            'import { LiteralKit } from "@beep/schema";',
            'export const Level = LiteralKit(["low", "high"] as const);',
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(
            A.filter(
              errorLines,
              (line) =>
                P.isString(line) && Str.endsWith("Inline LiteralKit array arguments do not need as const.")(line)
            )
          ).toEqual([
            "- packages/example/src/A/Deep.ts:2 arg1 [literal-kit-const-assertion] Inline LiteralKit array arguments do not need as const.",
            "- packages/example/src/Example.ts:2 arg1 [literal-kit-const-assertion] Inline LiteralKit array arguments do not need as const.",
            "- packages/example/src/Example.ts:2 arg2 [literal-kit-const-assertion] Inline LiteralKit array arguments do not need as const.",
            "- packages/example/src/Example.ts:3 arg1 [literal-kit-const-assertion] Inline LiteralKit array arguments do not need as const.",
          ]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts direct LiteralKit inline arrays without const assertions", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import { LiteralKit } from "@beep/schema";',
            'const Status = LiteralKit(["active", "inactive"]);',
            "void Status;",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports the scanned files, leaving out excluded paths, only when asked", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture(["export const example = 1;", ""]);
          yield* writeSchemaFirstFileFixture("packages/example/src/generated/Hidden.ts", [
            "export const hidden = 1;",
            "",
          ]);
          yield* writeSchemaFirstFileFixture("packages/example/src/Types.d.ts", ["export type X = 1;", ""]);

          yield* runLintCommand(["schema-first"]);
          const scannedLine = (lines: ReadonlyArray<unknown>) =>
            A.filter(lines, (line) => P.isString(line) && Str.startsWith("[schema-first:scanned] ")(line));
          const logLines7 = yield* TestConsole.logLines;
          expect(scannedLine(logLines7)).toEqual([]);

          yield* runLintCommand(["schema-first", "--report-scanned-files"]);
          const logLines8 = yield* TestConsole.logLines;
          expect(scannedLine(logLines8)).toEqual(['[schema-first:scanned] ["packages/example/src/Example.ts"]']);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    const writeSchemaClassFixtures = Effect.fn("writeSchemaClassFixtures")(function* () {
      yield* writeSchemaFirstSourceFixture([
        'import * as S from "effect/Schema";',
        'export class Plain extends S.Class<Plain>("Plain")({ id: S.String }) {}',
        'export class Behaviour extends S.Class<Behaviour, { readonly brand: unique symbol }>("Behaviour")({',
        "  id: S.String,",
        "}) {",
        "  get label(): string {",
        "    return this.id;",
        "  }",
        "}",
        'export class Checked extends S.Class<Checked, { readonly brand: unique symbol }>("Checked")({ id: S.String }) {}',
        "export class Structural extends S.Opaque<Structural, {}>()(S.Struct({ id: S.String })) {}",
        "export class Branded extends S.Opaque<Branded, { readonly brand: unique symbol }>()(S.Struct({ id: S.String })) {}",
        "",
      ]);
      yield* writeSchemaFirstFileFixture("packages/example/src/Generated.ts", [
        "// @generated by the example generator. Do not edit.",
        'import * as S from "effect/Schema";',
        'export class Gen extends S.Class<Gen>("Gen")({ id: S.String }) {}',
        "",
      ]);
      yield* writeSchemaFirstFileFixture("packages/example/test/Example.test.ts", [
        'import { Checked } from "../src/Example.ts";',
        "export const isChecked = (value: unknown) => value instanceof Checked;",
        "",
      ]);
    });

    const schemaClassFindingLines = (lines: ReadonlyArray<unknown>, symbol: string) =>
      A.filter(
        lines,
        (line) =>
          P.isString(line) && Str.startsWith("- packages/example/src/")(line) && Str.includes(` :: ${symbol} [`)(line)
      );

    it.effect("reports plain-data and unbranded schema classes, keeping classes with a reason to stay classes", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaClassFixtures();

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain(
            "- packages/example/src/Example.ts :: Plain [plain-data-schema-class] Plain-data S.Class should be a branded S.Opaque over S.Struct (D1)."
          );
          expect(errorLines).toContain(
            "- packages/example/src/Example.ts :: Plain [unbranded-schema-class] S.Class declaration has no brand type argument; add { readonly brand: unique symbol } (D4)."
          );
          expect(errorLines).toContain(
            "- packages/example/src/Example.ts :: Structural [unbranded-schema-class] S.Opaque declaration carries the structural {} brand; use { readonly brand: unique symbol } or record a schema-first exception (D4)."
          );
          expect(errorLines).toContain(
            "- packages/example/src/Generated.ts :: Gen [unbranded-schema-class] S.Class declaration has no brand type argument; add { readonly brand: unique symbol } (D4)."
          );
          expect(schemaClassFindingLines(errorLines, "Gen")).toHaveLength(2);
          expect(schemaClassFindingLines(errorLines, "Behaviour")).toEqual([]);
          expect(schemaClassFindingLines(errorLines, "Checked")).toEqual([]);
          expect(schemaClassFindingLines(errorLines, "Branded")).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts inventoried exceptions for the schema-class kinds", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaClassFixtures();
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const exception = (file: string, symbol: string, kind: string) => ({
            file,
            symbol,
            kind,
            status: "exception",
            owner: "@beep/example",
            reason: "Fixture exception.",
          });
          yield* fs.makeDirectory("standards");
          yield* fs.writeFileString(
            path.join("standards", "schema-first.inventory.jsonc"),
            `${encodeJson({
              version: 1,
              generatedOn: "2026-10-14",
              scope: ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"],
              entries: [
                exception("packages/example/src/Example.ts", "Plain", "plain-data-schema-class"),
                exception("packages/example/src/Example.ts", "Plain", "unbranded-schema-class"),
                exception("packages/example/src/Example.ts", "Structural", "unbranded-schema-class"),
                exception("packages/example/src/Generated.ts", "Gen", "unbranded-schema-class"),
              ],
            })}\n`
          );

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 numeric-domain advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            'export class WorkerOptions extends S.Class<WorkerOptions>("WorkerOptions")({',
            "  timeoutMs: S.Number,",
            "  accountId: S.Number,",
            "  retryCount: S.Int,",
            "}) {}",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            '- packages/example/src/Example.ts :: WorkerOptions.timeoutMs [schema-policy-advisory] Broad numeric schema field "timeoutMs" should use S.Finite, S.Int, or a range check unless NaN and infinity are intentional.'
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-numeric-domain",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":3,' +
            '"symbol":"WorkerOptions.timeoutMs",' +
            '"message":"Broad numeric schema field \\"timeoutMs\\" should use S.Finite, S.Int, or a range check unless NaN and infinity are intentional.",' +
            '"remediation":"Review the numeric domain and replace broad S.Number/S.NumberFromString with S.Finite, S.Int, or checks; then run bun run beep lint schema-first --write if the broad domain is intentional."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 static-api discriminator switch advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "const JobEvent = S.TaggedUnion({});",
            'export const render = (event: { readonly _tag: "Created" | "Failed"; readonly id?: string; readonly reason?: string }) => {',
            "  switch (event._tag) {",
            '    case "Created":',
            '      return event.id ?? "";',
            '    case "Failed":',
            '      return event.reason ?? "";',
            "  }",
            "};",
            "void JobEvent;",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            '- packages/example/src/Example.ts :: render.switch(event._tag) [schema-policy-advisory] Schema-modeled discriminator switch "event._tag" should use schema-derived .match/.guards or LiteralKit.match when semantics match.'
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-static-api",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":4,' +
            '"symbol":"render.switch(event._tag)",' +
            '"message":"Schema-modeled discriminator switch \\"event._tag\\" should use schema-derived .match/.guards or LiteralKit.match when semantics match.",' +
            '"remediation":"Prefer schema-derived .match/.guards/.cases, or LiteralKit\'s match, is, Enum, or toTaggedUnion, or run bun run beep lint schema-first --write with a justification when behavior intentionally differs."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 precision-audit broad email advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            'export class Contact extends S.Class<Contact>("Contact")({',
            "  email: S.String,",
            "}) {}",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            '- packages/example/src/Example.ts :: Contact.email [schema-policy-advisory] Broad string field "email" should use @beep/schema Email, a local precise email schema, or a documented external-protocol exception.'
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-precision-audit",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":3,' +
            '"symbol":"Contact.email",' +
            '"message":"Broad string field \\"email\\" should use @beep/schema Email, a local precise email schema, or a documented external-protocol exception.",' +
            '"remediation":"Replace broad email S.String fields with @beep/schema Email or a local precise email schema; inventory only external protocol fields that intentionally allow non-email strings."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts precise email schemas without precision-audit advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import { Email } from "@beep/schema";',
            'import * as S from "effect/Schema";',
            "export class Contact extends S.Opaque<Contact, { readonly brand: unique symbol }>()(S.Struct({",
            "  email: Email,",
            "})) {}",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 fn-schema advisories for a .ts function (R17-2 still-fires case)", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            'export class Widget extends S.Class<Widget>("Widget")({',
            "  id: S.String,",
            "}) {}",
            "export function updateWidget(input: { id: string; name: string }): void {}",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            '- packages/example/src/Example.ts :: updateWidget [schema-policy-advisory] Exported function "updateWidget" carries inline object contracts in a schema-modeled file; model them with Fn({ input, output }) from @beep/schema or an S.Class so the contract is executable.'
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-fn-schema",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":5,' +
            '"symbol":"updateWidget",' +
            '"message":"Exported function \\"updateWidget\\" carries inline object contracts in a schema-modeled file; model them with Fn({ input, output }) from @beep/schema or an S.Class so the contract is executable.",' +
            '"remediation":"Model inline object parameter/return contracts with Fn({ input, output }) from @beep/schema or an S.Class, or run bun run beep lint schema-first --write with a justification when the shape intentionally stays inline."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("does not report SFV4 fn-schema advisories for a .tsx component (R17-2 newly-excluded case)", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/src/Example.tsx", [
            'import * as S from "effect/Schema";',
            "export class Widget extends S.Opaque<Widget, { readonly brand: unique symbol }>()(S.Struct({",
            "  id: S.String,",
            "})) {}",
            "export function UpdateWidgetDemo(input: { id: string; name: string }): void {}",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("excludes inventoried precision-audit exceptions from active advisory counts", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "export class Contact extends S.Opaque<Contact, { readonly brand: unique symbol }>()(S.Struct({",
            "  email: S.String,",
            "})) {}",
            "",
          ]);
          yield* writePrecisionAuditInventory(
            "exception",
            "External protocol preserves raw email text before domain validation."
          );

          yield* runLintCommand(["schema-first"]);

          const logLines = yield* TestConsole.logLines;
          const errorLines = yield* TestConsole.errorLines;
          expect(logLines).toContain("[schema-first] sfv4_precision_audit_advisories=0");
          expect(errorLines).toEqual([]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("blocks tracked active schema-first advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            'export class Contact extends S.Class<Contact>("Contact")({',
            "  email: S.String,",
            "}) {}",
            "",
          ]);
          yield* writePrecisionAuditInventory(
            "advisory",
            'Broad string field "email" should use @beep/schema Email, a local precise email schema, or a documented external-protocol exception.'
          );

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const logLines = yield* TestConsole.logLines;
          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(logLines).toContain("[schema-first] sfv4_precision_audit_advisories=1");
          expect(errorLines).toContain("[schema-first] repo still contains advisory findings:");
          expect(errorLines).toContain(
            '- packages/example/src/Example.ts :: Contact.email [schema-policy-advisory] Broad string field "email" should use @beep/schema Email, a local precise email schema, or a documented external-protocol exception.'
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-precision-audit",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":3,' +
            '"symbol":"Contact.email",' +
            '"message":"Broad string field \\"email\\" should use @beep/schema Email, a local precise email schema, or a documented external-protocol exception.",' +
            '"remediation":"Resolve the schema-first advisory or move the entry to exception with a documented reason."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 arbitrary-tests static-only schema test advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Example.test.ts", [
            'import * as S from "effect/Schema";',
            "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
            "export const staticChecks = [",
            '  S.decodeUnknownEffect(Worker)({ id: "a", retryCount: 1 }),',
            '  S.decodeUnknownEffect(Worker)({ id: "b", retryCount: 2 }),',
            '  S.encodeEffect(Worker)({ id: "c", retryCount: 3 }),',
            "];",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            "- packages/example/test/Example.test.ts :: schema-codec-tests [schema-policy-advisory] Schema-heavy test file has 3 Schema codec assertions but no schema-derived property coverage."
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-arbitrary-tests",' +
            '"severity":"warning","file":"packages/example/test/Example.test.ts","line":4,' +
            '"symbol":"schema-codec-tests",' +
            '"message":"Schema-heavy test file has 3 Schema codec assertions but no schema-derived property coverage.",' +
            '"remediation":"Add a focused property test using Arbitrary.schema(sourceSchema) and Arbitrary.checkEffect, or keep the inventory entry when the file is intentionally golden/snapshot/regression-only coverage."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts schema-derived property tests without arbitrary-tests advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Example.test.ts", [
            'import * as fc from "fast-check";',
            'import * as S from "effect/Schema";',
            "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
            "const WorkerArbitrary = S.toArbitrary(Worker)(fc);",
            "export const staticChecks = [",
            '  S.decodeUnknownEffect(Worker)({ id: "a", retryCount: 1 }),',
            '  S.decodeUnknownEffect(Worker)({ id: "b", retryCount: 2 }),',
            '  S.encodeEffect(Worker)({ id: "c", retryCount: 3 }),',
            "];",
            "export const property = fc.property(WorkerArbitrary, (worker) => worker.retryCount === Math.trunc(worker.retryCount));",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("does not treat a non-schema-derived fast-check property as arbitrary-tests coverage", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Example.test.ts", [
            'import * as fc from "fast-check";',
            'import * as S from "effect/Schema";',
            "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
            "export const staticChecks = [",
            '  S.decodeUnknownEffect(Worker)({ id: "a", retryCount: 1 }),',
            '  S.decodeUnknownEffect(Worker)({ id: "b", retryCount: 2 }),',
            '  S.encodeEffect(Worker)({ id: "c", retryCount: 3 }),',
            "];",
            'export const property = fc.property(fc.string(), (id) => typeof id === "string");',
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain(
            "- packages/example/test/Example.test.ts :: schema-codec-tests [schema-policy-advisory] Schema-heavy test file has 3 Schema codec assertions but no schema-derived property coverage."
          );
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("counts class-local static codec calls toward the arbitrary-tests threshold", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Example.test.ts", [
            'import * as S from "effect/Schema";',
            'class Worker extends S.Class<Worker>("Worker")({ id: S.String }) {',
            "  static readonly decodeUnknownSync = S.decodeUnknownSync(Worker);",
            "}",
            "export const staticChecks = [",
            '  Worker.decodeUnknownSync({ id: "a" }),',
            '  Worker.decodeUnknownSync({ id: "b" }),',
            '  Worker.decodeUnknownSync({ id: "c" }),',
            "];",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain(
            "- packages/example/test/Example.test.ts :: schema-codec-tests [schema-policy-advisory] Schema-heavy test file has 4 Schema codec assertions but no schema-derived property coverage."
          );
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports SFV4 arbitrary-tests advisories for synchronous schema codec helpers", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Sync.test.ts", [
            'import * as S from "effect/Schema";',
            "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
            "export const staticChecks = [",
            '  S.decodeUnknownSync(Worker)({ id: "a", retryCount: 1 }),',
            '  S.decodeSync(Worker)({ id: "b", retryCount: 2 }),',
            '  S.encodeSync(Worker)({ id: "c", retryCount: 3 }),',
            "];",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain(
            "- packages/example/test/Sync.test.ts :: schema-codec-tests [schema-policy-advisory] Schema-heavy test file has 3 Schema codec assertions but no schema-derived property coverage."
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-arbitrary-tests",' +
            '"severity":"warning","file":"packages/example/test/Sync.test.ts","line":4,' +
            '"symbol":"schema-codec-tests",' +
            '"message":"Schema-heavy test file has 3 Schema codec assertions but no schema-derived property coverage.",' +
            '"remediation":"Add a focused property test using Arbitrary.schema(sourceSchema) and Arbitrary.checkEffect, or keep the inventory entry when the file is intentionally golden/snapshot/regression-only coverage."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("skips arbitrary-tests advisories for non-test support modules", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          for (const supportFile of [
            "packages/example/test/support/harness.ts",
            "packages/example/test/fixtures/process.ts",
            "packages/example/test/fixture.ts",
          ])
            yield* writeSchemaFirstFileFixture(supportFile, [
              'import * as S from "effect/Schema";',
              "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
              "export const staticChecks = [",
              '  S.decodeUnknownEffect(Worker)({ id: "a", retryCount: 1 }),',
              '  S.decodeUnknownEffect(Worker)({ id: "b", retryCount: 2 }),',
              '  S.encodeEffect(Worker)({ id: "c", retryCount: 3 }),',
              "];",
              "",
            ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("still reports arbitrary-tests advisories for tsx test files", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Harness.test.tsx", [
            'import * as S from "effect/Schema";',
            "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
            "export const staticChecks = [",
            '  S.decodeUnknownEffect(Worker)({ id: "a", retryCount: 1 }),',
            '  S.decodeUnknownEffect(Worker)({ id: "b", retryCount: 2 }),',
            '  S.encodeEffect(Worker)({ id: "c", retryCount: 3 }),',
            "];",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain(
            "- packages/example/test/Harness.test.tsx :: schema-codec-tests [schema-policy-advisory] Schema-heavy test file has 3 Schema codec assertions but no schema-derived property coverage."
          );
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("does not count S.Unknown codec plumbing toward the arbitrary-tests threshold", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Example.test.ts", [
            'import * as S from "effect/Schema";',
            "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
            "const UnknownJson = S.fromJsonString(S.Unknown);",
            "const encodeJson = S.encodeUnknownSync(S.fromJsonString(S.Unknown));",
            "const decodeJson = S.decodeUnknownSync(UnknownJson);",
            "const decodeValue = Schema.decodeUnknownSync(Schema.Unknown);",
            "export const staticChecks = [",
            '  S.decodeUnknownEffect(Worker)({ id: "a", retryCount: 1 }),',
            '  S.encodeEffect(Worker)({ id: "c", retryCount: 3 }),',
            "];",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("still counts codecs over concrete schemas beside S.Unknown plumbing", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/test/Example.test.ts", [
            'import * as S from "effect/Schema";',
            "const Worker = S.Struct({ id: S.String, retryCount: S.Int });",
            "let UnknownJson = S.fromJsonString(S.Unknown);",
            "const encodeJson = S.encodeUnknownSync(S.fromJsonString(S.Unknown));",
            "export const staticChecks = [",
            '  S.decodeUnknownEffect(S.fromJsonString(Worker))("{}"),',
            '  S.decodeUnknownEffect(UnknownJson)("{}"),',
            '  S.encodeEffect(Worker)({ id: "c", retryCount: 3 }),',
            "];",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain(
            "- packages/example/test/Example.test.ts :: schema-codec-tests [schema-policy-advisory] Schema-heavy test file has 3 Schema codec assertions but no schema-derived property coverage."
          );
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts schema-derived static match usage without static-api advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "const JobEvent = S.TaggedUnion({});",
            "export const render = (event: unknown) =>",
            "  JobEvent.match(event, {",
            '    Created: () => "created",',
            '    Failed: () => "failed",',
            "  });",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 equivalence manual equals advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            'export class Worker extends S.Class<Worker>("Worker")({',
            "  id: S.String,",
            "  name: S.String,",
            "}) {}",
            "export const equals = (left: Worker, right: Worker) => left.id === right.id && left.name === right.name;",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            '- packages/example/src/Example.ts :: equals [schema-policy-advisory] Exported schema-modeled equality helper "equals" should derive from S.toEquivalence(schema) unless comparison intentionally differs from schema semantics.'
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-equivalence",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":6,' +
            '"symbol":"equals",' +
            '"message":"Exported schema-modeled equality helper \\"equals\\" should derive from S.toEquivalence(schema) unless comparison intentionally differs from schema semantics.",' +
            '"remediation":"Derive comparison from S.toEquivalence(schema); use S.overrideToEquivalence only when schema semantics intentionally differ."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts schema-derived equivalence helpers without equivalence advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "export class Worker extends S.Opaque<Worker, { readonly brand: unique symbol }>()(S.Struct({",
            "  id: S.String,",
            "  name: S.String,",
            "})) {}",
            "export const equals = S.toEquivalence(Worker);",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 boundary-codec JSON.parse advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            "export const parseConfig = (text: string) => {",
            "  return JSON.parse(text);",
            "};",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            "- packages/example/src/Example.ts :: parseConfig.JSON.parse [schema-policy-advisory] Direct JSON.parse boundary should use S.fromJsonString(schema) so parsing and validation stay schema-owned."
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-boundary-codec",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":2,' +
            '"symbol":"parseConfig.JSON.parse",' +
            '"message":"Direct JSON.parse boundary should use S.fromJsonString(schema) so parsing and validation stay schema-owned.",' +
            '"remediation":"Replace direct JSON.parse with S.fromJsonString(schema) plus an Effect/Result/Option decoder, or inventory the exception when the protocol is intentionally non-standard."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts schema JSON codecs without boundary-codec advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "const UnknownFromJsonString = S.fromJsonString(S.Unknown);",
            "export const decodeConfig = S.decodeUnknownEffect(UnknownFromJsonString);",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports untracked SFV4 defaults parameter object advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            'export class WorkerOptions extends S.Class<WorkerOptions>("WorkerOptions")({',
            "  timeoutMs: S.Finite,",
            "}) {}",
            "export const runWorker = (params = { timeoutMs: 5000 }) => params.timeoutMs;",
            "",
          ]);

          const exit = yield* Effect.exit(runLintCommand(["schema-first"]));

          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain(
            '- packages/example/src/Example.ts :: runWorker.params [schema-policy-advisory] Parameter default object for "params" should move fallback values into schema defaults so construction, decoding, and tests share one source of truth.'
          );
          const structuredIssueLine =
            '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-defaults",' +
            '"severity":"warning","file":"packages/example/src/Example.ts","line":5,' +
            '"symbol":"runWorker.params",' +
            '"message":"Parameter default object for \\"params\\" should move fallback values into schema defaults so construction, decoding, and tests share one source of truth.",' +
            '"remediation":"Move option/request fallback values into schema fields with S.withConstructorDefault and S.withDecodingDefaultTypeKey (or S.withDecodingDefaultType for missing-or-undefined input); inventory the exception only when the fallback intentionally differs from schema construction semantics."}';
          expect(errorLines).toContain(structuredIssueLine);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("accepts schema-owned constructor defaults without defaults advisories", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import { Effect } from "effect";',
            'import * as S from "effect/Schema";',
            "export class WorkerOptions extends S.Opaque<WorkerOptions, { readonly brand: unique symbol }>()(S.Struct({",
            "  timeoutMs: S.Finite.pipe(S.withConstructorDefault(Effect.succeed(5000))),",
            "})) {}",
            "export const runWorker = (params = WorkerOptions.make({})) => params.timeoutMs;",
            "",
          ]);

          yield* runSchemaFirstAndExpectNoErrors();
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("writes SFV4 numeric-domain advisories to the schema-first inventory", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            'export class WorkerOptions extends S.Class<WorkerOptions>("WorkerOptions")({',
            "  timeoutMs: S.Number,",
            "  retryCount: S.Int,",
            "}) {}",
            "",
          ]);

          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          yield* fs.makeDirectory("standards");
          const exit = yield* Effect.exit(runLintCommand(["schema-first", "--write"]));

          const inventory = yield* fs.readFileString(path.join("standards", "schema-first.inventory.jsonc"));
          const errorLines = yield* TestConsole.errorLines;
          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(errorLines).toContain("[schema-first] repo still contains advisory findings:");
          expect(inventory).toContain('"ruleId": "SFV4-numeric-domain"');
          expect(inventory).toContain('"symbol": "WorkerOptions.timeoutMs"');
          expect(inventory).not.toContain("retryCount");
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("filters generic and wholly runtime declarations before inventory comparison", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            "interface BaseData { readonly inheritedId: string }",
            "interface GenericBase<Value> { readonly value: Value }",
            "interface AstNode { readonly type: string }",
            "declare namespace O {",
            '  type Option<Value> = { readonly _tag: "None" } | { readonly _tag: "Some"; readonly value: Value };',
            "}",
            "declare namespace pulumi { type Input<Value> = Value | Promise<Value> }",
            "export interface Generic<Value> { readonly value: Value }",
            "export interface GenericDerived<Value extends string = string> extends GenericBase<Value> {}",
            "export type GenericAlias<Value = string> = { readonly value: Value };",
            "export type PureAlias = { readonly id: string };",
            "export type RuntimeAlias = { readonly node: AstNode; readonly visit: () => void };",
            "export interface RuntimeOnly {",
            "  readonly layer: Layer.Layer<never>;",
            "  readonly run: (input: string) => Effect.Effect<void>;",
            "}",
            "interface D3Only extends d3.SimulationNodeDatum {}",
            "export { D3Only };",
            "export interface D3Mixed extends d3.SimulationNodeDatum { readonly id: string }",
            "export interface OptionalRuntimeOnly {",
            "  readonly signal?: AbortSignal;",
            "  readonly secret?: pulumi.Input<string>;",
            "}",
            "export interface RpcRuntimeOnly {",
            '  readonly client: RpcClient.Protocol["Service"];',
            "  readonly incoming: Stream.Stream<string>;",
            "  readonly notify: { (value: string): Effect.Effect<void> };",
            "}",
            "export type AstTraversal = {",
            "  readonly object: O.Option<AstNode>;",
            "  readonly property: AstNode | null;",
            "};",
            "export interface RuntimeContainers {",
            "  readonly array: ReadonlyArray<AstNode>;",
            "  readonly mutableArray: AstNode[];",
            "  readonly tuple: readonly [AstNode];",
            "  readonly set: ReadonlySet<AstNode>;",
            "}",
            "export interface PrimitiveContainers {",
            "  readonly array: ReadonlyArray<string>;",
            "  readonly mutableArray: number[];",
            "  readonly tuple: readonly [string, number];",
            "  readonly map: ReadonlyMap<string, number>;",
            "}",
            "export type RuntimeRecord = { readonly values: Readonly<Record<string, AstNode>> };",
            "export type PrimitiveRecord = { readonly values: Readonly<Record<string, string>> };",
            "export interface MixedContract {",
            "  readonly id: string;",
            "  readonly run: () => Effect.Effect<void>;",
            "}",
            "export interface CallableOnly { (): void }",
            "export interface CallableMixed { (): void; readonly id: string }",
            "export interface ConstructOnly { new (): RuntimeOnly }",
            "export interface ConstructMixed { new (): RuntimeOnly; readonly id: string }",
            "export interface UnionMixed { readonly state: string | AbortSignal }",
            "export interface NestedMixed {",
            "  readonly state: { readonly id: string; readonly signal: AbortSignal };",
            "}",
            "export interface ImmutableCollections {",
            "  readonly map: HashMap.HashMap<string, string>;",
            "  readonly set: HashSet.HashSet<string>;",
            "}",
            "declare function makePayload(): { readonly id: string };",
            "export interface ReturnTypePayload { readonly payload: ReturnType<typeof makePayload> }",
            "class SchemaFlags { readonly enabled!: boolean }",
            "export interface InheritedMixed extends SchemaFlags { readonly run: () => Effect.Effect<void> }",
            "export interface DerivedData extends BaseData {}",
            "export interface BinaryPayload { readonly bytes: Uint8Array }",
            "export interface JournalPayload { readonly entry: EventJournal.Entry }",
            "export interface SuccessPayload { readonly success: Effect.Success<string, Error> }",
            "export interface ResultPayload { readonly result: OperationResult }",
            "export interface SchemaOwned { readonly id: string }",
            'export const SchemaOwned: SchemaOwned = Field({ id: "schema" });',
            "",
          ]);

          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* fs.makeDirectory("standards");
          const exit = yield* Effect.exit(runLintCommand(["schema-first", "--write"]));
          const inventory = yield* fs.readFileString(path.join("standards", "schema-first.inventory.jsonc"));

          expectReportedExit(exit);
          expect(inventory).toContain('"symbol": "MixedContract"');
          expect(inventory).toContain('"symbol": "D3Mixed"');
          expect(inventory).toContain('"symbol": "CallableMixed"');
          expect(inventory).toContain('"symbol": "ConstructMixed"');
          expect(inventory).toContain('"symbol": "UnionMixed"');
          expect(inventory).toContain('"symbol": "NestedMixed"');
          expect(inventory).toContain('"symbol": "ImmutableCollections"');
          expect(inventory).toContain('"symbol": "ReturnTypePayload"');
          expect(inventory).toContain('"symbol": "InheritedMixed"');
          expect(inventory).toContain('"symbol": "PrimitiveContainers"');
          expect(inventory).toContain('"symbol": "PrimitiveRecord"');
          expect(inventory).toContain('"symbol": "DerivedData"');
          expect(inventory).toContain('"symbol": "BinaryPayload"');
          expect(inventory).toContain('"symbol": "JournalPayload"');
          expect(inventory).toContain('"symbol": "SuccessPayload"');
          expect(inventory).toContain('"symbol": "ResultPayload"');
          expect(inventory).toContain('"symbol": "PureAlias"');
          expect(inventory).not.toContain('"symbol": "Generic"');
          expect(inventory).not.toContain('"symbol": "GenericDerived"');
          expect(inventory).not.toContain('"symbol": "GenericAlias"');
          expect(inventory).not.toContain('"symbol": "CallableOnly"');
          expect(inventory).not.toContain('"symbol": "ConstructOnly"');
          expect(inventory).not.toContain('"symbol": "OptionalRuntimeOnly"');
          expect(inventory).not.toContain('"symbol": "RpcRuntimeOnly"');
          expect(inventory).not.toContain('"symbol": "AstTraversal"');
          expect(inventory).not.toContain('"symbol": "RuntimeContainers"');
          expect(inventory).not.toContain('"symbol": "RuntimeRecord"');
          expect(inventory).not.toContain('"symbol": "RuntimeOnly"');
          expect(inventory).not.toContain('"symbol": "D3Only"');
          expect(inventory).not.toContain('"symbol": "RuntimeAlias"');
          expect(inventory).not.toContain('"symbol": "SchemaOwned"');
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("limits normalization advisories to exported schema-boundary helpers", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "const Model = S.Struct({ value: S.String });",
            "const privateToken = (value: string): string => value.toLowerCase();",
            "const unrelated = (value: string): string => value.trim();",
            "const normalizeValue = (input: unknown): string =>",
            "  S.decodeUnknownSync(Model)(input).value.trim();",
            "class Normalizer {",
            "  public normalize(input: unknown): string {",
            "    return S.decodeUnknownSync(Model)(input).value.toUpperCase();",
            "  }",
            "  private privateNormalize(input: unknown): string {",
            "    return S.decodeUnknownSync(Model)(input).value.toLowerCase();",
            "  }",
            "  protected protectedNormalize(input: unknown): string {",
            "    return S.decodeUnknownSync(Model)(input).value.trim();",
            "  }",
            "}",
            "export { Normalizer, normalizeValue, unrelated };",
            "void privateToken;",
            "",
          ]);

          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* fs.makeDirectory("standards");
          const exit = yield* Effect.exit(runLintCommand(["schema-first", "--write"]));
          const inventory = yield* fs.readFileString(path.join("standards", "schema-first.inventory.jsonc"));

          expectReportedExit(exit);
          expect(inventory).toContain('"symbol": "normalizeValue.trim"');
          expect(inventory).toContain('"symbol": "Normalizer.toUpperCase"');
          expect(inventory).not.toContain("privateToken.toLowerCase");
          expect(inventory).not.toContain("unrelated.trim");
          expect(inventory).not.toContain("privateNormalize");
          expect(inventory).not.toContain("protectedNormalize");
          expect(inventory).not.toContain("Normalizer.toLowerCase");
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("omits render contracts without hiding pure data declared in TSX", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/src/Example.tsx", [
            "export interface WidgetProps {",
            "  readonly label: string;",
            "  readonly children: React.ReactNode;",
            "}",
            "export type PanelProps = { readonly title: string };",
            "export interface DataPayload { readonly id: string }",
            "",
          ]);
          const fs = yield* FileSystem.FileSystem;
          yield* fs.writeFileString(
            "packages/example/src/ReactProps.ts",
            A.join(
              [
                'import type React from "react";',
                "export type RendererProps = {",
                "  readonly title: string;",
                "  readonly component: React.FunctionComponent;",
                "};",
                "",
              ],
              "\n"
            )
          );

          yield* fs.makeDirectory("standards");
          const exit = yield* Effect.exit(runLintCommand(["schema-first", "--write"]));
          const inventory = yield* fs.readFileString("standards/schema-first.inventory.jsonc");

          expectReportedExit(exit);
          expect(inventory).toContain('"symbol": "DataPayload"');
          expect(inventory).not.toContain('"symbol": "WidgetProps"');
          expect(inventory).not.toContain('"symbol": "PanelProps"');
          expect(inventory).not.toContain('"symbol": "RendererProps"');
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("recognizes local export lists for declarations, schema companions, structs, and functions", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "interface ListedData { readonly id: string }",
            "type ListedAlias = { readonly id: string };",
            "interface AliasedData { readonly id: string }",
            "export default interface DefaultData { readonly id: string }",
            "interface ListedSchemaOwned { readonly id: string }",
            "class ListedSchemaOwned extends S.Opaque<ListedSchemaOwned, { readonly brand: unique symbol }>()(S.Struct({",
            "  id: S.String,",
            "})) {}",
            "const ListedStruct = S.Struct({ id: S.String });",
            "const AliasedStruct = S.Struct({ id: S.String });",
            "function listedFunction(input: { readonly id: string }): void { void input; }",
            "function aliasedFunction(input: { readonly id: string }): void { void input; }",
            "const listedArrow = (input: { readonly id: string }): void => { void input; };",
            "export {",
            "  AliasedData as PublicData,",
            "  AliasedStruct as PublicStruct,",
            "  ListedAlias,",
            "  ListedData,",
            "  ListedSchemaOwned,",
            "  ListedStruct,",
            "  aliasedFunction as publicFunction,",
            "  listedArrow,",
            "  listedFunction,",
            "};",
            "",
          ]);

          const fs = yield* FileSystem.FileSystem;
          yield* fs.makeDirectory("standards");
          const exit = yield* Effect.exit(runLintCommand(["schema-first", "--write"]));
          const inventory = yield* fs.readFileString("standards/schema-first.inventory.jsonc");

          expectReportedExit(exit);
          expect(inventory).toContain('"symbol": "ListedData"');
          expect(inventory).toContain('"symbol": "ListedAlias"');
          expect(inventory).toContain('"symbol": "AliasedData"');
          expect(inventory).toContain('"symbol": "DefaultData"');
          expect(inventory).toContain('"symbol": "ListedStruct"');
          expect(inventory).toContain('"symbol": "AliasedStruct"');
          expect(inventory).toContain('"symbol": "listedFunction"');
          expect(inventory).toContain('"symbol": "aliasedFunction"');
          expect(inventory).toContain('"symbol": "listedArrow"');
          expect(inventory).not.toContain('"symbol": "ListedSchemaOwned"');
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("recognizes anonymous direct default exports with stable fallback symbols", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstFileFixture("packages/example/src/DefaultInterface.ts", [
            "export default interface { readonly id: string }",
            "",
          ]);
          const fs = yield* FileSystem.FileSystem;
          yield* fs.writeFileString(
            "packages/example/src/DefaultFunction.ts",
            A.join(
              [
                'import * as S from "effect/Schema";',
                "const Model = S.Struct({ id: S.String });",
                "export default function(input: { readonly id: string }): void { void input; }",
                "void Model;",
                "",
              ],
              "\n"
            )
          );
          yield* fs.writeFileString(
            "packages/example/src/DefaultArrow.ts",
            A.join(
              [
                'import * as S from "effect/Schema";',
                "const Model = S.Struct({ id: S.String });",
                "export default (input: { readonly id: string }): void => { void input; };",
                "void Model;",
                "",
              ],
              "\n"
            )
          );
          yield* fs.writeFileString(
            "packages/example/src/DefaultStruct.ts",
            A.join(['import * as S from "effect/Schema";', "export default S.Struct({ id: S.String });", ""], "\n")
          );

          yield* fs.makeDirectory("standards");
          const exit = yield* Effect.exit(runLintCommand(["schema-first", "--write"]));
          const inventory = yield* fs.readFileString("standards/schema-first.inventory.jsonc");

          expectReportedExit(exit);
          expect(O.getOrNull(Str.match(/"symbol": "default@\d+"/g)(inventory))).toHaveLength(4);
          expect(inventory).not.toContain('"symbol": ""');
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("inventories only exported top-level plain S.Struct object models", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          yield* writeSchemaFirstSourceFixture([
            'import * as S from "effect/Schema";',
            "const fields = { id: S.String };",
            "const internal = S.Struct({ id: S.String });",
            "const nested = S.Struct({ child: S.Struct({ id: S.String }) });",
            "const dynamic = S.Struct(fields);",
            "const spread = S.Struct({ ...fields });",
            "export const build = () => S.Struct({ id: S.String });",
            "export const PublicModel = S.Struct({ id: S.String });",
            "void internal;",
            "void nested;",
            "void dynamic;",
            "void spread;",
            "",
          ]);

          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* fs.makeDirectory("standards");
          const exit = yield* Effect.exit(runLintCommand(["schema-first", "--write"]));
          const inventory = yield* fs.readFileString(path.join("standards", "schema-first.inventory.jsonc"));
          const errorLines = yield* TestConsole.errorLines;

          expectReportedExit(exit);
          expect(errorLines).toContain("[schema-first] untracked live findings:");
          expect(inventory).toContain('"symbol": "PublicModel"');
          expect(inventory).not.toContain('"symbol": "internal"');
          expect(inventory).not.toContain('"symbol": "nested"');
          expect(inventory).not.toContain('"symbol": "dynamic"');
          expect(inventory).not.toContain('"symbol": "spread"');
          expect(inventory).not.toContain('"symbol": "build"');
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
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
