import { Git } from "@beep/git/Git";
import { lintCommand } from "@beep/repo-cli/commands/Lint";
import { StepExec } from "@beep/repo-cli/test/PackageScripts";
import { localQualityConcurrencyPlan, rootLintPolicyStepsForTesting } from "@beep/repo-cli/test/Quality";
import { readTurboCacheEnvironment } from "@beep/repo-cli/test/SharedInternals";
import { FsUtilsLive, findRepoRoot, jsonStringifyPretty, TSMorphServiceLive } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { beforeEach, describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { vi } from "vitest";
import { currentCheckoutInventory } from "./support/CheckoutSkip.ts";
import { fixturePackageFiles, policyCliFixtureFiles, writeFixtureFiles } from "./support/PolicyCliFixture.ts";
import type {
  canUseTurboCacheSecretSession,
  turboEnvironmentHealthWarnings,
} from "@beep/repo-cli/test/SharedInternals";

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

const selection = vi.hoisted(() => ({ root: "" }));
vi.mock("@beep/repo-utils", (importOriginal) =>
  importOriginal<typeof import("@beep/repo-utils")>().then((original) => ({
    ...original,
    findRepoRoot: () => (selection.root === "" ? original.findRepoRoot() : Effect.succeed(selection.root)),
  }))
);
const captured = vi.hoisted(() => vi.fn<typeof StepExec.runCaptured>());
const execution = vi.hoisted(() => vi.fn<typeof StepExec.runToExit>());
vi.mock("@beep/repo-cli-kit/process/StepExec", (importOriginal) =>
  importOriginal<typeof StepExec>().then((original) => ({
    ...original,
    runToExit: execution,
    runCaptured: (options: Parameters<typeof StepExec.runCaptured>[0]) =>
      Str.endsWith("/oxlint")(options.command) ? captured(options) : original.runCaptured(options),
  }))
);
// Dispatch tests own process execution; ambient secret-session probes are a separate boundary.
vi.mock("@beep/repo-cli-kit/cli/EnvConfig", (importOriginal) =>
  importOriginal<object>().then((original) => ({
    ...original,
    readTurboCacheEnvironmentSync: () => readTurboCacheEnvironment({}),
    canUseTurboCacheSecretSession: (() => Effect.succeed(false)) satisfies typeof canUseTurboCacheSecretSession,
    turboEnvironmentHealthWarnings: (() => Effect.succeed([])) satisfies typeof turboEnvironmentHealthWarnings,
  }))
);
const platform = Layer.mergeAll(FsUtilsLive, TSMorphServiceLive).pipe(
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer))
);
const runCommand = Command.runWith(lintCommand, { version: "0.0.0" });
// The type-aware sweep takes its worker count from the host's concurrency plan (no
// MemoryStats here, so the unscaled local plan): 4 on CI and small hosts, wider on a workstation.
const oxlintThreadsArg = `--threads=${localQualityConcurrencyPlan().oxlintThreads}`;
const run = (args: ReadonlyArray<string>, env: Record<string, string> = {}) =>
  runCommand(args).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({ BEEP_LINT_TSGOLINT: "true", ...env })
    )
  );
const runSweepCommand = Effect.fnUntraced(function* (
  args: ReadonlyArray<string>,
  content: string,
  env: Record<string, string> = {}
) {
  const fs = yield* FileSystem.FileSystem;
  yield* run(args, env).pipe(
    Effect.provideService(FileSystem.FileSystem, {
      ...fs,
      readFileString: (file, ...options) =>
        Str.endsWith("standards/lint-policy.sweeps.jsonc")(file)
          ? Effect.succeed(content)
          : fs.readFileString(file, ...options),
    })
  );
});
const prefix = "packages/tooling/tool/cli";
const lawAbidingSource = "export const value = 1;\n";
const nativeSetSource = "export const value = new Set();\n";
const wordyThunkSource =
  'import * as A from "effect/Array";\nexport const helper = { onNone: () => A.empty<string>() };\n';
const lawsFixturePackage = (name: string, source: string, scripts = '{ "lint:laws": "beep-cli lint laws" }') => ({
  [`packages/${name}/package.json`]: `{ "name": "@beep/${name}", "scripts": ${scripts} }\n`,
  [`packages/${name}/tsconfig.test.json`]: '{ "include": ["src"] }\n',
  [`packages/${name}/src/index.ts`]: source,
});
const makeLawsFixture = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "lint-laws-sweep-" });
  yield* writeFixtureFiles(root, {
    "package.json": '{ "name": "fixture", "workspaces": ["packages/*"] }\n',
    ...files,
  });
  return root;
});
const textBetween = (line: string, before: string, after: string): string =>
  A.headNonEmpty(Str.split(Str.slice(before.length)(line), after));
const runLaws = Effect.fnUntraced(
  function* (args: ReadonlyArray<string>) {
    const passed = yield* run(["laws", ...args]).pipe(Effect.isSuccess);
    const logged = yield* TestConsole.logLines;
    const lines = A.filter(logged, P.isString);
    const sweptLines = A.filter(lines, Str.includes("; project_source_files="));
    const findingLines = A.filter(lines, Str.startsWith("  - "));
    return {
      passed,
      lines,
      swept: A.map(sweptLines, (line) => textBetween(line, "lint laws: ", ";")),
      failing: A.dedupe(A.map(findingLines, (line) => textBetween(line, "  - ", " "))),
    };
  },
  Effect.provideServiceEffect(Console.Console, TestConsole.make)
);
const decodeTurboTasks = S.decodeEffect(
  S.fromJsonString(
    S.Struct({
      tasks: S.Record(
        S.String,
        S.Struct({
          dependsOn: S.Array(S.String).pipe(S.optionalKey),
          inputs: S.Array(S.String).pipe(S.optionalKey),
        })
      ),
    })
  )
);
beforeEach(() => {
  execution.mockReset().mockImplementation(() => Effect.succeed(0));
  captured.mockReset().mockImplementation(() =>
    Effect.succeed(
      StepExec.CapturedStep.make({
        exitCode: 0,
        output: "2026/10/14 17:01:42.524785 Done assigning files to programs. Total programs: 1. Unmatched files: 0\n",
        truncated: false,
      })
    )
  );
});

describe("thin lint workers", { concurrent: false }, () => {
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    // The Rust ownership proof and the sweep run abreast, so these mocks dispatch on the proof's
    // `--debug=files` argument rather than on call order.
    const isOwnershipProof = (options: Parameters<typeof StepExec.runCaptured>[0]) =>
      A.contains(options.args, "--debug=files");
    const ownershipProofCalls = () => A.filter(captured.mock.calls, ([options]) => isOwnershipProof(options));
    const sweepCalls = () => A.filter(captured.mock.calls, ([options]) => !isOwnershipProof(options));
    for (const inventory of [
      { exitCode: 1, output: "inventory failed", truncated: false },
      { exitCode: 0, output: "packages/example/src/index.ts", truncated: true },
    ]) {
      // A red sweep (exit 2) finishes beside the failed proof; the proof's failure still outranks it.
      for (const sweepExitCode of [0, 2]) {
        it.effect(
          `rejects Rust inventory exit=${inventory.exitCode} truncated=${inventory.truncated} beside sweep exit=${sweepExitCode}`,
          () =>
            Effect.gen(function* () {
              captured.mockImplementation((options) =>
                Effect.succeed(
                  StepExec.CapturedStep.make(
                    isOwnershipProof(options) ? inventory : { exitCode: sweepExitCode, output: "", truncated: false }
                  )
                )
              );
              const error = yield* run(["deprecated-apis", "--package", "."], { BEEP_LINT_TSGOLINT: "false" }).pipe(
                Effect.flip
              );
              expect(error).toMatchObject({ _tag: "LintProgramAssignmentError" });
              expect(error).not.toMatchObject({ _tag: "CliReportedExit" });
              expect(ownershipProofCalls()).toHaveLength(1);
              // The sweep started beside the proof; the proof's failure still decides the outcome.
              expect(sweepCalls()).toHaveLength(1);
            })
        );
      }
    }

    for (const exitCode of [0, 2]) {
      it.effect(`validates Rust ownership beside the worker with exit=${exitCode}`, () =>
        Effect.gen(function* () {
          const root = yield* findRepoRoot();
          captured.mockImplementation((options) =>
            Effect.succeed(
              StepExec.CapturedStep.make(
                isOwnershipProof(options)
                  ? {
                      exitCode: 0,
                      output: "packages/tooling/tool/cli/src/commands/Lint/Lint.errors.ts\n",
                      truncated: false,
                    }
                  : { exitCode, output: "", truncated: false }
              )
            )
          );
          const succeeded = yield* run(["deprecated-apis", "--package", "."], {
            BEEP_LINT_TSGOLINT: "false",
          }).pipe(Effect.isSuccess);
          expect(succeeded).toBe(exitCode === 0);
          expect(captured).toHaveBeenCalledTimes(2);
          expect(ownershipProofCalls()).toHaveLength(1);
          const sweeps = sweepCalls();
          expect(sweeps).toHaveLength(1);
          expect(sweeps[0]?.[0].env).toEqual({
            OXLINT_TSGOLINT_PATH: `${root}/node_modules/.bin/tsrs-lint`,
            RAYON_NUM_THREADS: `${localQualityConcurrencyPlan().oxlintThreads}`,
            TSRS_FAST: "0",
          });
          // The proof inventories exactly the sweep's file selection.
          expect(ownershipProofCalls()[0]?.[0].args).toEqual(["--debug=files", ...(sweeps[0]?.[0].args ?? [])]);
        })
      );
    }

    it.effect(
      "interrupts a running sweep when the Rust ownership proof fails",
      Effect.fnUntraced(function* () {
        const sweepStarted = yield* Deferred.make<void>();
        const sweepInterrupted = yield* Deferred.make<void>();
        captured.mockImplementation((options) =>
          isOwnershipProof(options)
            ? // The proof fails only once the sweep is running, which proves the two run abreast.
              Deferred.await(sweepStarted).pipe(
                Effect.as(StepExec.CapturedStep.make({ exitCode: 1, output: "inventory failed", truncated: false }))
              )
            : Deferred.succeed(sweepStarted, undefined).pipe(
                Effect.andThen(Effect.never),
                Effect.onInterrupt(() => Effect.asVoid(Deferred.succeed(sweepInterrupted, undefined)))
              )
        );
        const error = yield* run(["deprecated-apis", "--package", "."], { BEEP_LINT_TSGOLINT: "false" }).pipe(
          Effect.flip
        );
        expect(error).toMatchObject({
          _tag: "LintProgramAssignmentError",
          message: expect.stringContaining("file inventory failed"),
        });
        const interrupted = yield* Deferred.isDone(sweepInterrupted);
        expect(interrupted).toBe(true);
      })
    );

    // The full sweep runs one process per partition; its proof inventories each partition and the
    // single-run selection, and holds them to an exact, disjoint cover before proving ownership.
    const partitionFiles = {
      "foundation-tooling": ["packages/tooling/tool/cli/src/commands/Lint/Lint.errors.ts"],
      "drivers-apps": ["packages/drivers/acp/src/AcpAgent.service.ts"],
      remainder: ["packages/law-practice/server/src/index.ts"],
    };
    const inventoryPartition = (args: ReadonlyArray<string>) =>
      A.contains(args, "--ignore-pattern")
        ? O.some("remainder" as const)
        : A.contains(args, "packages/drivers")
          ? O.some("drivers-apps" as const)
          : A.contains(args, "packages/foundation")
            ? O.some("foundation-tooling" as const)
            : O.none();
    const mockPartitionedSweep = (options: {
      readonly full?: ReadonlyArray<string>;
      readonly partitions?: Partial<Record<keyof typeof partitionFiles, ReadonlyArray<string>>>;
      readonly sweepExitCode?: (args: ReadonlyArray<string>) => number;
    }) =>
      captured.mockImplementation((call) =>
        Effect.succeed(
          StepExec.CapturedStep.make(
            isOwnershipProof(call)
              ? {
                  exitCode: 0,
                  output: A.join(
                    O.match(inventoryPartition(call.args), {
                      onNone: () => options.full ?? A.flatten(R.values(partitionFiles)),
                      onSome: (name) => options.partitions?.[name] ?? partitionFiles[name],
                    }),
                    "\n"
                  ),
                  truncated: false,
                }
              : { exitCode: options.sweepExitCode?.(call.args) ?? 0, output: "", truncated: false }
          )
        )
      );
    it.effect(
      "runs the Rust full sweep one partition at a time behind an exact-cover proof",
      Effect.fnUntraced(function* () {
        mockPartitionedSweep({});
        yield* run(["deprecated-apis", "--full"], { BEEP_LINT_TSGOLINT: "false" });
        // Three partition inventories plus the single-run inventory.
        expect(ownershipProofCalls()).toHaveLength(4);
        const sweeps = A.map(sweepCalls(), ([call]) => call.args);
        expect(sweeps).toHaveLength(3);
        expect(A.map(sweeps, (args) => O.getOrUndefined(inventoryPartition(args)))).toEqual([
          "foundation-tooling",
          "drivers-apps",
          "remainder",
        ]);
        expect(A.some(ownershipProofCalls(), ([call]) => Str.endsWith(" apps packages")(A.join(call.args, " ")))).toBe(
          true
        );
      })
    );
    it.effect(
      "runs every partition after a red one and reports the first red partition's exit code",
      Effect.fnUntraced(function* () {
        mockPartitionedSweep({ sweepExitCode: (args) => (A.contains(args, "packages/drivers") ? 3 : 0) });
        const error = yield* run(["deprecated-apis", "--full"], { BEEP_LINT_TSGOLINT: "false" }).pipe(Effect.flip);
        expect(error).toMatchObject({
          _tag: "CliReportedExit",
          exitCode: 3,
          message: "lint deprecated-apis: partition drivers-apps: failed with exit code 3.",
        });
        expect(sweepCalls()).toHaveLength(3);
      })
    );
    for (const [label, mock, message] of [
      [
        "overlapping partitions",
        {
          partitions: {
            remainder: ["packages/law-practice/server/src/index.ts", "packages/drivers/acp/src/AcpAgent.service.ts"],
          },
        },
        "partitions overlap",
      ],
      [
        "a file only the single run selects",
        { full: [...A.flatten(R.values(partitionFiles)), "packages/party/src/index.ts"] },
        "packages/party/src/index.ts",
      ],
      ["a partition that selects nothing", { partitions: { "drivers-apps": [] } }, "select no files: drivers-apps"],
    ] as const) {
      it.effect(`rejects ${label} before trusting the partitioned sweep`, () =>
        Effect.gen(function* () {
          mockPartitionedSweep(mock);
          const error = yield* run(["deprecated-apis", "--full"], { BEEP_LINT_TSGOLINT: "false" }).pipe(Effect.flip);
          expect(error).toMatchObject({
            _tag: "LintProgramAssignmentError",
            message: expect.stringContaining(message),
          });
        })
      );
    }

    it.effect(
      "fails closed on every unmatched TypeScript extension, including labs",
      Effect.fnUntraced(function* () {
        const root = yield* findRepoRoot();
        const files = [
          "apps/labs/ciops/nested/seed.ts",
          "apps/labs/ciops/view.tsx",
          "apps/labs/ciops/entry.mts",
          "apps/labs/ciops/entry.cts",
        ];
        captured.mockImplementation(() =>
          Effect.succeed(
            StepExec.CapturedStep.make({
              exitCode: 0,
              output: `2026/10/14 17:01:42.524785 Done assigning files to programs. Total programs: 0. Unmatched files: 6\n${A.join(
                A.map(
                  [...files, "apps/labs/ciops/readme.md", "apps/labs/ciops/data.json"],
                  (file) => `2026/10/14 17:01:42.524790   Unmatched file: ${root}/${file}`
                ),
                "\n"
              )}`,
              truncated: false,
            })
          )
        );
        const error = yield* run(["deprecated-apis", "--package", `${root}/apps/labs/ciops`]).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "LintProgramAssignmentError", files: A.sort(files, Order.String) });
        for (const file of files) expect(error).toMatchObject({ message: expect.stringContaining(file) });
      })
    );
    it.effect(
      "accepts a fully assigned tree and ignores unmatched non-TypeScript inputs",
      Effect.fnUntraced(function* () {
        captured.mockImplementation(() =>
          Effect.succeed(
            StepExec.CapturedStep.make({
              exitCode: 0,
              output:
                "Done assigning files to programs. Total programs: 1. Unmatched files: 2\n  Unmatched file: data.json\n  Unmatched file: readme.md\n",
              truncated: false,
            })
          )
        );
        yield* run(["deprecated-apis", "--package", "."]);
        expect(captured).toHaveBeenCalledOnce();
      })
    );
    it.effect(
      "rejects missing assignment summary",
      Effect.fnUntraced(function* () {
        captured.mockImplementation(() =>
          Effect.succeed(StepExec.CapturedStep.make({ exitCode: 0, output: "", truncated: false }))
        );
        const pipe1 = yield* run(["deprecated-apis", "--package", "."]).pipe(Effect.flip);
        expect(pipe1).toMatchObject({
          _tag: "LintProgramAssignmentError",
          message: expect.stringContaining("summary missing"),
        });
      })
    );
    it.effect(
      "rejects assignment summary count mismatch",
      Effect.fnUntraced(function* () {
        captured.mockImplementation(() =>
          Effect.succeed(
            StepExec.CapturedStep.make({
              exitCode: 0,
              output:
                "Done assigning files to programs. Total programs: 1. Unmatched files: 2\n  Unmatched file: readme.md\n",
              truncated: false,
            })
          )
        );
        const pipe2 = yield* run(["deprecated-apis", "--package", "."]).pipe(Effect.flip);
        expect(pipe2).toMatchObject({
          _tag: "LintProgramAssignmentError",
          message: expect.stringContaining("summary disagrees"),
        });
      })
    );
    it.effect(
      "rejects truncated assignment evidence",
      Effect.fnUntraced(function* () {
        captured.mockImplementation(() =>
          Effect.succeed(StepExec.CapturedStep.make({ exitCode: 0, output: "", truncated: true }))
        );
        const pipe3 = yield* run(["deprecated-apis", "--package", "."]).pipe(Effect.flip);
        expect(pipe3).toMatchObject({
          _tag: "LintProgramAssignmentError",
        });
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "checks and writes the per-task seals independently of formatting and source contents",
      Effect.fnUntraced(function* () {
        const seal = "@beep/repo-cli#lint:policy-fingerprint:";
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "fingerprint-gate-" });
        yield* writeFixtureFiles(root, {
          ...policyCliFixtureFiles([
            { group: "foo", imports: ["@beep/helper"] },
            { group: "bar", imports: ["./BarHelper.ts"] },
          ]),
          ...fixturePackageFiles("helper"),
          ...fixturePackageFiles("other"),
          "packages/cli/src/commands/Bar/BarHelper.ts": "export const value = 1;\n",
          "package.json":
            '{\n  "name": "fixture",\n  "workspaces": ["packages/*"],\n  "scripts": {\n    "foo:check": "beep-cli foo --check",\n    "bar:check": "bun run beep bar",\n    "lint:policy-fingerprint": "beep-cli lint policy-fingerprint --check",\n    "lint:policy-fingerprint:shared": "true"\n  }\n}\n',
          "standards/lint-policy.sweeps.jsonc": "{}\n",
        });
        const turboFile = `${root}/turbo.json`;
        const turboBefore =
          '{\n  "tasks": {\n    "//#lint:policy-fingerprint": {\n      "cache": true,\n      "outputs": [],\n      "inputs": []\n    },\n    "//#lint:policy-fingerprint:shared": { "cache": true, "outputs": [], "inputs": ["package.json"] },\n    "//#foo:check": { "dependsOn": ["^build", "//#lint:policy-fingerprint"] },\n    "//#bar:check": { "dependsOn": ["//#lint:policy-fingerprint"] },\n    "untouched": { "inputs": ["keep/**"] }\n  }\n}\n';
        yield* fs.writeFileString(turboFile, turboBefore);
        const file = `${root}/standards/policy-tools.fingerprint.json`;
        const driftMessage = Effect.fnUntraced(function* () {
          const exit = yield* run(["policy-fingerprint", "--check"]).pipe(Effect.exit);
          exit.pipe(Exit.isFailure, assertTrue);
          return Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
        });
        yield* Effect.gen(function* () {
          selection.root = root;
          const driftMessage4 = yield* driftMessage();
          expect(driftMessage4).toContain(
            'Policy fingerprint drift: standards/policy-tools.fingerprint.json; turbo.json tasks["//#lint:policy-fingerprint"].inputs;'
          );
          yield* run(["policy-fingerprint", "--write"]);
          const declaration = yield* fs.readFileString(file);
          // No fixture module names the sweeps file, so no seal declares it; the check reads the declaration.
          expect(declaration).not.toContain("standards/lint-policy.sweeps.jsonc");
          expect(declaration).toContain("standards/policy-tools.fingerprint.json");
          const turbo = yield* fs.readFileString(turboFile);
          expect(turbo).toContain('"untouched": { "inputs": ["keep/**"] }');
          const tasks = (yield* decodeTurboTasks(turbo)).tasks;
          expect(tasks["//#foo:check"]?.dependsOn).toEqual(["^build", `${seal}foo`]);
          expect(tasks["//#bar:check"]?.dependsOn).toEqual([`${seal}bar`]);
          expect(tasks[`${seal}foo`]?.dependsOn).toEqual([`${seal}shared`]);
          expect(tasks[`${seal}foo`]?.inputs).toContain("$TURBO_ROOT$/packages/helper/src/index.ts");
          expect(tasks[`${seal}bar`]?.inputs).not.toContain("$TURBO_ROOT$/packages/helper/src/index.ts");
          // The legacy root seal and its `true` script are gone: a CLI-workspace seal needs no script.
          expect(tasks["//#lint:policy-fingerprint:shared"]).toBeUndefined();
          const manifest = yield* fs.readFileString(`${root}/package.json`);
          expect(manifest).not.toContain('"lint:policy-fingerprint:shared"');
          expect(manifest).toContain('"lint:policy-fingerprint": "beep-cli lint policy-fingerprint --check"');
          yield* run(["policy-fingerprint", "--check"]);
          // Idempotent bytes.
          yield* run(["policy-fingerprint", "--write"]);
          const readFileString5 = yield* fs.readFileString(file);
          expect(readFileString5).toBe(declaration);
          const readFileString6 = yield* fs.readFileString(turboFile);
          expect(readFileString6).toBe(turbo);
          // Contents and formatting of inputs are not part of the declaration.
          yield* fs.writeFileString(file, `  ${declaration}  `);
          yield* fs.writeFileString(`${root}/packages/helper/src/index.ts`, "export const value = 2;\n");
          yield* fs.writeFileString(`${root}/.oxlintrc.docs.json`, "changed config");
          yield* run(["policy-fingerprint", "--check"]);
          // A new import edge widens one seal and fails the check until --write.
          yield* fs.writeFileString(
            `${root}/packages/cli/src/commands/Bar/BarHelper.ts`,
            'export { value } from "@beep/other";\n'
          );
          const driftMessage7 = yield* driftMessage();
          expect(driftMessage7).toContain(`turbo.json tasks["${seal}bar"]`);
          yield* run(["policy-fingerprint", "--write"]);
          const readFileString8 = yield* fs.readFileString(file);
          expect(readFileString8).toContain("packages/other/src/index.ts");
          yield* run(["policy-fingerprint", "--check"]);
          // An edge the writer owns is restored; a stale seal is reported.
          yield* fs.writeFileString(turboFile, turboBefore);
          const driftMessage9 = yield* driftMessage();
          expect(driftMessage9).toContain('turbo.json tasks["//#foo:check"].dependsOn');
          yield* run(["policy-fingerprint", "--write"]);
          yield* fs.writeFileString(file, "invalid json");
          const fileDrift = yield* driftMessage();
          expect(fileDrift).toContain(
            "Policy fingerprint drift: standards/policy-tools.fingerprint.json; run bun run beep"
          );
          yield* fs.writeFileString(turboFile, "invalid json");
          const pipe10 = yield* run(["policy-fingerprint", "--write"]).pipe(Effect.isFailure);
          expect(pipe10).toBe(true);
          const readFileString11 = yield* fs.readFileString(file);
          expect(readFileString11).toBe("invalid json");
          yield* fs.remove(turboFile);
          const pipe12 = yield* run(["policy-fingerprint", "--check"]).pipe(Effect.isFailure);
          expect(pipe12).toBe(true);
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              selection.root = "";
            })
          )
        );
      })
    );
  });
  // goals/prunable-product-leaves, seam 1b: committed inputs and tasks that name a workspace the
  // checkout pruned or owns are not drift; every other difference still is.
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "ignores fingerprint drift on a pruned or owned workspace, and on nothing else",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "fingerprint-pruned-" });
        yield* writeFixtureFiles(root, {
          ...policyCliFixtureFiles([
            { group: "foo", imports: ["@beep/helper"] },
            { group: "bar", imports: ["@beep/other"] },
            { group: "baz", imports: ["@beep/box"] },
          ]),
          ...fixturePackageFiles("helper"),
          ...fixturePackageFiles("other"),
          // @beep/box is a product leaf (@beep/repo-cli-kit/ProductLeaves) at its declared directory.
          "packages/drivers/box/package.json": '{ "name": "@beep/box", "exports": { ".": "./src/index.ts" } }\n',
          "packages/drivers/box/src/index.ts": "export const value = 1;\n",
          "package.json":
            '{\n  "name": "fixture",\n  "workspaces": ["packages/*", "packages/drivers/*"],\n  "scripts": {\n    "foo:check": "beep-cli foo --check",\n    "bar:check": "beep-cli bar --check",\n    "baz:check": "beep-cli baz --check",\n    "lint:policy-fingerprint": "beep-cli lint policy-fingerprint --check"\n  }\n}\n',
          "turbo.json":
            '{\n  "tasks": {\n    "//#lint:policy-fingerprint": { "cache": true, "outputs": [], "inputs": [] },\n    "//#foo:check": { "dependsOn": ["//#lint:policy-fingerprint"] },\n    "//#bar:check": { "dependsOn": ["//#lint:policy-fingerprint"] },\n    "//#baz:check": { "dependsOn": ["//#lint:policy-fingerprint"] }\n  }\n}\n',
        });
        const declare = (declaration: string) =>
          writeFixtureFiles(root, { "standards/checkout-prune.jsonc": `${declaration}\n` });
        // Fails the test unless the drift check's verdict is `expected`.
        const expectPasses = Effect.fnUntraced(function* (expected: boolean) {
          const passed = yield* run(["policy-fingerprint", "--check"]).pipe(Effect.isSuccess);
          expect(passed).toBe(expected);
        });
        yield* Effect.gen(function* () {
          selection.root = root;
          yield* run(["policy-fingerprint", "--write"]);
          yield* expectPasses(true);

          // A product leaf whose directory is gone is pruned: its inputs are not drift.
          yield* fs.remove(`${root}/packages/drivers/box`, { recursive: true });
          yield* expectPasses(true);
          // Under a keep entry the same missing leaf is drift again.
          yield* declare(
            '{ "version": 1, "keep": [{ "path": "packages/drivers/box", "why": "kept", "packageName": "@beep/box" }] }'
          );
          yield* expectPasses(false);

          // An undeclared missing workspace is drift; declared pruned, it is not.
          yield* declare('{ "version": 1 }');
          yield* fs.remove(`${root}/packages/other`, { recursive: true });
          yield* expectPasses(false);
          yield* declare(
            '{ "version": 1, "prune": [{ "path": "packages/other", "why": "not shipped", "packageName": "@beep/other" }] }'
          );
          yield* expectPasses(true);
          yield* declare(
            '{ "version": 1, "prune": [{ "path": "packages/other", "why": "not shipped", "packageName": "@beep/other" }], "keep": [{ "path": "packages/other", "why": "the keep wins" }] }'
          );
          yield* expectPasses(false);

          // A live workspace the checkout replaced: its widened closure is drift unless it is owned.
          yield* writeFixtureFiles(root, {
            ...fixturePackageFiles("other"),
            "packages/other/src/index.ts": 'export { extra } from "./Extra.ts";\n',
            "packages/other/src/Extra.ts": "export const extra = 1;\n",
          });
          yield* declare('{ "version": 1 }');
          yield* expectPasses(false);
          yield* declare(
            '{ "version": 1, "owned": [{ "path": "packages/other", "why": "replaced", "packageName": "@beep/other" }] }'
          );
          yield* expectPasses(true);
          // A difference outside every pruned or owned workspace is still drift.
          yield* writeFixtureFiles(root, {
            "packages/helper/src/index.ts": 'export { more as value } from "./More.ts";\n',
            "packages/helper/src/More.ts": "export const more = 1;\n",
          });
          yield* expectPasses(false);
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              selection.root = "";
            })
          )
        );
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "runs package deprecated APIs through one bounded type-aware Oxlint process",
      Effect.fnUntraced(function* () {
        const root = yield* findRepoRoot();
        yield* run(["deprecated-apis", "--package", "."]);
        expect(captured).toHaveBeenCalledExactlyOnceWith({
          command: `${root}/node_modules/.bin/oxlint`,
          args: [
            "--config",
            `${root}/.oxlintrc.deprecated-apis.jsonc`,
            "--disable-nested-config",
            oxlintThreadsArg,
            prefix,
          ],
          cwd: root,
          extendEnv: true,
          env: { OXC_LOG: "debug" },
          bound: expect.anything(),
          tee: true,
        });
      })
    );
  });
  it.layer(platform, { timeout: "10 seconds" })((it) => {
    it.effect(
      "runs the standalone deprecated API command through the policy Turbo step",
      Effect.fnUntraced(function* () {
        const root = yield* findRepoRoot();
        yield* run(["deprecated-apis"]);
        const expected = pipe(
          rootLintPolicyStepsForTesting(root, undefined, "origin/main"),
          A.findFirst((step) => step.label === "lint:deprecated-apis"),
          O.getOrUndefined
        );
        expect(execution).toHaveBeenCalledTimes(1);
        expect(execution.mock.calls[0]?.[0]).toMatchObject({
          command: "bun",
          args: [
            "--no-env-file",
            expect.stringMatching(/bin\.(?:ts|js)$/u),
            "cache",
            "execute",
            "--",
            ...A.drop(expected?.args ?? [], 1),
          ],
          cwd: root,
        });
        expect(execution.mock.calls[0]?.[0].args).toContain("--affected");
        expect(execution.mock.calls[0]?.[0].env?.TURBO_SCM_BASE).toBe("origin/main");
        execution.mockClear();
        execution.mockImplementation(() => Effect.succeed(7));
        const pipe13 = yield* run(["deprecated-apis"]).pipe(Effect.isFailure);
        expect(pipe13).toBe(true);
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "runs the full standalone deprecated API command through one bounded Oxlint process per partition",
      Effect.fnUntraced(function* () {
        const root = yield* findRepoRoot();
        yield* run(["deprecated-apis", "--full"], {});
        const options = [
          "--config",
          `${root}/.oxlintrc.deprecated-apis.jsonc`,
          "--disable-nested-config",
          oxlintThreadsArg,
        ];
        expect(A.map(captured.mock.calls, ([call]) => call)).toEqual(
          A.map(
            [
              ["packages/foundation", "packages/tooling"],
              ["packages/drivers", "apps"],
              [
                "packages",
                "--ignore-pattern",
                "packages/foundation/**",
                "--ignore-pattern",
                "packages/tooling/**",
                "--ignore-pattern",
                "packages/drivers/**",
              ],
            ],
            (paths) => ({
              command: `${root}/node_modules/.bin/oxlint`,
              args: [...options, ...paths],
              cwd: root,
              extendEnv: true,
              env: { OXC_LOG: "debug" },
              bound: expect.anything(),
              tee: true,
            })
          )
        );
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "runs the hosted standalone deprecated API command through the same partitioned Oxlint processes",
      Effect.fnUntraced(function* () {
        yield* run(["deprecated-apis", "--base", "refs/heads/caller-base"], { CI: "true" });
        expect(captured).toHaveBeenCalledTimes(3);
        expect(captured.mock.calls[0]?.[0].command).toBe(`${yield* findRepoRoot()}/node_modules/.bin/oxlint`);
        expect(captured.mock.calls[0]?.[0].args).not.toContain("--affected");
      })
    );
  });
  it.layer(platform, { timeout: "10 seconds" })((it) => {
    it.effect(
      "runs full and hosted standalone deprecated sweeps through unfiltered Turbo",
      Effect.fnUntraced(function* () {
        const content = '{"schemaVersion":"lint-policy-sweeps/v1","deprecatedApis":"turbo"}';
        yield* runSweepCommand(["deprecated-apis", "--full"], content);
        expect(A.take(execution.mock.calls[0]?.[0].args ?? [], 6)).toEqual([
          "--no-env-file",
          expect.stringMatching(/\/src\/bin\.ts$/),
          "cache",
          "execute",
          "--",
          "run",
        ]);
        expect(execution.mock.calls[0]?.[0].args).not.toContain("--affected");
        execution.mockClear();
        yield* runSweepCommand(["deprecated-apis"], content, { CI: "true" });
        expect(A.take(execution.mock.calls[0]?.[0].args ?? [], 6)).toEqual([
          "--no-env-file",
          expect.stringMatching(/\/src\/bin\.ts$/),
          "cache",
          "execute",
          "--",
          "run",
        ]);
        expect(execution.mock.calls[0]?.[0].env?.TURBO_SCM_BASE).toBeUndefined();
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "fails the standalone deprecated sweep before execution on malformed configuration",
      Effect.fnUntraced(function* () {
        const error = yield* runSweepCommand(["deprecated-apis", "--full"], "{}").pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "QualityTaskConfigurationError" });
        expect(execution).not.toHaveBeenCalled();
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "passes the standalone caller base only to its affected Turbo child",
      Effect.fnUntraced(function* () {
        const ambientBase = yield* Config.option(Config.String("TURBO_SCM_BASE"));
        // The command reads CI through the test's empty provider, so this is the local affected path.
        yield* run(["deprecated-apis", "--base", "refs/heads/caller-base"]);
        const invocation = execution.mock.calls[0]?.[0];
        expect(invocation?.args).toContain("--affected");
        expect(invocation?.env?.TURBO_SCM_BASE).toBe("refs/heads/caller-base");
        const option14 = yield* Config.option(Config.String("TURBO_SCM_BASE"));
        expect(option14).toEqual(ambientBase);
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "keeps both lab and non-lab packages under the bounded native profile",
      Effect.fnUntraced(function* () {
        const root = yield* findRepoRoot();
        yield* run(["deprecated-apis", "--package", `${root}/apps/labs/ciops`]);
        expect(captured.mock.calls[0]?.[0].args).toEqual([
          "--config",
          `${root}/.oxlintrc.deprecated-apis.jsonc`,
          "--disable-nested-config",
          oxlintThreadsArg,
          "--no-error-on-unmatched-pattern",
          "apps/labs/ciops",
        ]);
        captured.mockClear();
        yield* run(["deprecated-apis", "--package", `${root}/apps/labsx/member`]);
        expect(captured.mock.calls[0]?.[0].args).not.toContain("--no-error-on-unmatched-pattern");
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "does not attach ESLint profile or heap settings to the native worker",
      Effect.fnUntraced(function* () {
        yield* run(["deprecated-apis", "--package", "."], {
          NODE_OPTIONS: "--trace-warnings --max-old-space-size=2048",
        });
        expect(captured.mock.calls[0]?.[0].env).toEqual({ OXC_LOG: "debug" });
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "runs package docs with oxlint and zero warnings",
      Effect.fnUntraced(function* () {
        const root = yield* findRepoRoot();
        yield* run(["jsdoc", "--package", `${root}/${prefix}`], { NODE_OPTIONS: "--trace-warnings" });
        expect(execution).toHaveBeenCalledExactlyOnceWith({
          command: `${root}/node_modules/.bin/oxlint`,
          args: ["--config", `${root}/.oxlintrc.docs.json`, "--max-warnings=0", prefix],
          cwd: root,
          extendEnv: true,
          stdio: "inherit",
        });
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "rejects missing or ambiguous jsdoc scope before spawning",
      Effect.fnUntraced(function* () {
        const pipe15 = yield* run(["jsdoc"]).pipe(Effect.isFailure);
        expect(pipe15).toBe(true);
        const pipe16 = yield* run(["jsdoc", "--package", ".", "--root-only"]).pipe(Effect.isFailure);
        expect(pipe16).toBe(true);
        expect(execution).not.toHaveBeenCalled();
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "selects root docs outside workspace directories and labs, and skips an empty selection",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const fixtureRoot = yield* fs.makeTempDirectoryScoped({ prefix: "lint-workers-" });
        const argument = `${fixtureRoot}/package.json`;
        const jsonStringifyPretty1 = yield* jsonStringifyPretty({
          name: "fixture",
          workspaces: ["packages/*", "apps/*"],
        });
        yield* fs.writeFileString(argument, jsonStringifyPretty1);
        for (const dir of ["packages/member", "packages/unowned", "apps/labs/orphan"]) {
          yield* fs.makeDirectory(`${fixtureRoot}/${dir}`, { recursive: true });
          yield* fs.writeFileString(`${fixtureRoot}/${dir}/example.ts`, "export {};\n");
        }
        yield* fs.writeFileString(`${fixtureRoot}/packages/member/package.json`, '{"name":"member"}');
        selection.root = fixtureRoot;
        try {
          yield* run(["jsdoc", "--root-only"]);
          expect(execution).toHaveBeenCalledExactlyOnceWith({
            command: `${fixtureRoot}/node_modules/.bin/oxlint`,
            args: [
              "--config",
              `${fixtureRoot}/.oxlintrc.docs.json`,
              "--max-warnings=0",
              "--no-error-on-unmatched-pattern",
              "packages/unowned/example.ts",
            ],
            cwd: fixtureRoot,
            extendEnv: true,
            stdio: "inherit",
          });
          execution.mockClear();
          yield* fs.remove(`${fixtureRoot}/packages/unowned/example.ts`);
          yield* run(["jsdoc", "--root-only"]);
          expect(execution).not.toHaveBeenCalled();
        } finally {
          selection.root = "";
        }
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "runs laws in process and propagates findings without subprocesses",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "lint-laws-worker-" });
        yield* fs.makeDirectory(`${root}/packages/fixture/src`, { recursive: true });
        yield* fs.writeFileString(`${root}/packages/fixture/package.json`, '{"name":"@beep/fixture"}');
        yield* fs.writeFileString(`${root}/packages/fixture/tsconfig.test.json`, '{"include":["src","test"]}');
        yield* fs.writeFileString(`${root}/packages/fixture/src/index.ts`, "export const value = 1;");
        selection.root = root;
        try {
          yield* run(["laws", "--package", `${root}/packages/fixture`]);
          expect(execution).not.toHaveBeenCalled();
          yield* fs.makeDirectory(`${root}/packages/failing/src`, { recursive: true });
          yield* fs.writeFileString(`${root}/packages/failing/package.json`, '{"name":"@beep/failing"}');
          yield* fs.writeFileString(`${root}/packages/failing/tsconfig.test.json`, '{"include":["src"]}');
          yield* fs.writeFileString(`${root}/packages/failing/src/index.ts`, "export const value = new Set();");
          const pipe17 = yield* run(["laws", "--package", `${root}/packages/failing`]).pipe(Effect.isFailure);
          expect(pipe17).toBe(true);
          expect(execution).not.toHaveBeenCalled();
        } finally {
          selection.root = "";
        }
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "sweeps every package that declares lint:laws in one process and names each failing one",
      Effect.fnUntraced(function* () {
        const root = yield* makeLawsFixture({
          ...lawsFixturePackage("alpha", nativeSetSource),
          ...lawsFixturePackage("beta", lawAbidingSource),
          ...lawsFixturePackage("gamma", nativeSetSource),
          ...lawsFixturePackage("undeclared", nativeSetSource, "{}"),
        });
        const [beta, gamma] = [`${root}/packages/beta`, `${root}/packages/gamma`];
        selection.root = root;
        try {
          const all = yield* runLaws(["--all-packages"]);
          expect(all.passed).toBe(false);
          expect(all.swept).toEqual(["packages/alpha", "packages/beta", "packages/gamma"]);
          expect(all.failing).toEqual(["packages/alpha", "packages/gamma"]);
          expect(all.lines).toContain("[lint:laws] strict law findings in 2 package(s):");
          expect(all.lines).toContain("  - packages/alpha native-runtime: failed; findings=1");
          expect(all.lines).toContain("lint laws: swept 3 package(s); failed=2");

          const first = yield* runLaws(["--all-packages", "--shard", "1/2"]);
          const second = yield* runLaws(["--all-packages", "--shard", "2/2"]);
          expect(A.sort([...first.swept, ...second.swept], Order.String)).toEqual(all.swept);
          expect([first.passed, second.passed]).toEqual([false, true]);

          const chosen = yield* runLaws(["--target", gamma, "--target", beta, "--target", gamma]);
          expect(chosen.passed).toBe(false);
          expect(chosen.swept).toEqual(["packages/beta", "packages/gamma"]);
          expect(chosen.failing).toEqual(["packages/gamma"]);
          expect(execution).not.toHaveBeenCalled();
        } finally {
          selection.root = "";
        }
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "reports every other package of a laws sweep when the scan of one breaks",
      Effect.fnUntraced(function* () {
        const root = yield* makeLawsFixture({
          ...lawsFixturePackage("alpha", nativeSetSource),
          ...lawsFixturePackage("broken", nativeSetSource),
          ...lawsFixturePackage("gamma", nativeSetSource),
          "packages/broken/tsconfig.test.json": "{ not json\n",
        });
        selection.root = root;
        try {
          const outcome = yield* runLaws(["--all-packages"]);
          expect(outcome.passed).toBe(false);
          expect(outcome.swept).toEqual(["packages/alpha", "packages/gamma"]);
          expect(outcome.lines).toContain("[lint:laws] strict law findings in 2 package(s):");
          expect(outcome.lines).toContain("[lint:laws] the scan itself failed in 1 package(s):");
          expect(A.filter(outcome.lines, Str.startsWith("  - packages/broken: "))).toHaveLength(1);
          expect(outcome.lines).toContain("lint laws: swept 3 package(s); failed=3");
        } finally {
          selection.root = "";
        }
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "prints an advisory finding of a laws sweep without failing it",
      Effect.fnUntraced(function* () {
        const root = yield* makeLawsFixture(lawsFixturePackage("wordy", wordyThunkSource));
        selection.root = root;
        try {
          const outcome = yield* runLaws(["--all-packages"]);
          expect(outcome.passed).toBe(true);
          expect(outcome.failing).toEqual([]);
          expect(outcome.lines).toContain("lint laws: packages/wordy terse-effect; findings=1; advisory=true");
          expect(A.filter(outcome.lines, Str.startsWith("lint laws: packages/wordy terse-effect: "))).toHaveLength(1);
          expect(outcome.lines).toContain("lint laws: swept 1 package(s); failed=0");
        } finally {
          selection.root = "";
        }
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "refuses a laws selection that contradicts itself",
      Effect.fnUntraced(function* () {
        const root = yield* makeLawsFixture(lawsFixturePackage("beta", lawAbidingSource));
        const one = ["--package", `${root}/packages/beta`];
        const target = ["--target", `${root}/packages/beta`];
        selection.root = root;
        try {
          for (const accepted of [["--all-packages"], one, target]) {
            const outcome = yield* runLaws(accepted);
            expect([accepted, outcome.passed]).toEqual([accepted, true]);
          }
          for (const refused of [
            ["--all-packages", ...target],
            [...one, ...target],
            ["--shard", "1/2", ...target],
          ]) {
            const outcome = yield* runLaws(refused);
            expect([refused, outcome.passed, outcome.swept]).toEqual([refused, false, []]);
          }
        } finally {
          selection.root = "";
        }
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "fails a laws sweep that finds no package to scan",
      Effect.fnUntraced(function* () {
        const root = yield* makeLawsFixture(lawsFixturePackage("undeclared", lawAbidingSource, "{}"));
        selection.root = root;
        try {
          const outcome = yield* runLaws(["--all-packages"]);
          expect([outcome.passed, outcome.swept]).toEqual([false, []]);
        } finally {
          selection.root = "";
        }
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "propagates oxlint worker failures",
      Effect.fnUntraced(function* () {
        execution.mockImplementation(() => Effect.succeed(7));
        captured.mockImplementation(() =>
          Effect.succeed(StepExec.CapturedStep.make({ exitCode: 7, output: "", truncated: false }))
        );
        const pipe18 = yield* run(["deprecated-apis", "--package", "."]).pipe(Effect.isFailure);
        expect(pipe18).toBe(true);
        const pipe19 = yield* run(["jsdoc", "--package", "."]).pipe(Effect.isFailure);
        expect(pipe19).toBe(true);
      })
    );
  });
});

// These tests spawn the CLI (native parser, oxlint) for real; under coverage instrumentation on a
// two-worker hosted runner the laws worker took 40 s on main and 60 s on PR #1079, so an explicit
// 60 s cap raced the runner instead of catching hangs. The budget equals the package config's
// coverage and deep-sweep `testTimeout` (300 s) so no per-test cap sits below the lane's own;
// a hang still fails here because the CLI bounds its children.
const EXECUTED_WORKER_TIMEOUT_MILLIS = 300_000;

const installDocsFixture = Effect.fnUntraced(function* (root: string, fixtureRoot: string, worker: string) {
  const fs = yield* FileSystem.FileSystem;
  if (worker !== "jsdoc") return;
  const pluginPackage = "packages/tooling/policy-pack/lint-rules";
  yield* fs.makeDirectory(`${fixtureRoot}/${pluginPackage}`, { recursive: true });
  yield* fs.copy(`${root}/${pluginPackage}/src`, `${fixtureRoot}/${pluginPackage}/src`);
  yield* fs.copy(`${root}/.oxlintrc.docs.json`, `${fixtureRoot}/.oxlintrc.docs.json`);
  yield* fs.copy(`${root}/tsdoc.json`, `${fixtureRoot}/tsdoc.json`);
});

const checkUnassignedFixture = Effect.fnUntraced(function* (root: string, fixture: string, worker: string) {
  const fs = yield* FileSystem.FileSystem;
  if (worker !== "deprecated-apis") return;
  yield* fs.makeDirectory(`${fixture}/scripts/nested`, { recursive: true });
  yield* fs.writeFileString(`${fixture}/scripts/nested/seed.ts`, "export {};\n");
  const unassigned = yield* StepExec.runCaptured({
    command: "bun",
    args: ["run", `${root}/${prefix}/src/bin.ts`, "--", "lint", worker, "--package", "."],
    cwd: fixture,
    env: R.filter(process.env, (_, key) => !Str.startsWith("VITEST")(key)),
    extendEnv: false,
  });
  expect(unassigned.exitCode, unassigned.output).not.toBe(0);
  expect(unassigned.output).toContain("TypeScript files have no tsconfig owner:");
  expect(unassigned.output).toContain("packages/tooling/tool/fixture/scripts/nested/seed.ts");
  yield* fs.remove(`${fixture}/scripts`, { recursive: true });
});

describe("executed lint workers", { concurrent: false }, () => {
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "executes deprecated APIs on the ciops lab package",
      () =>
        Effect.gen(function* () {
          // The lab package is found by name, wherever it lives. It is not a product leaf, so a
          // checkout without @beep/ciops fails here rather than skipping.
          const inventory = yield* currentCheckoutInventory;
          const ciops = yield* Effect.fromOption(HashMap.get(inventory.workspaces, "@beep/ciops"));
          const root = yield* findRepoRoot();
          const result = yield* StepExec.runCaptured({
            command: "bun",
            args: ["run", `${root}/${prefix}/src/bin.ts`, "--", "lint", "deprecated-apis", "--package", "."],
            cwd: `${root}/${ciops}`,
            env: R.filter(process.env, (_, key) => !Str.startsWith("VITEST")(key)),
            extendEnv: false,
          });
          expect(result.exitCode, result.output).toBe(0);
        }),
      EXECUTED_WORKER_TIMEOUT_MILLIS
    );
  });
  for (const worker of ["laws", "jsdoc", "deprecated-apis"]) {
    it.layer(platform, { timeout: "30 seconds" })((it) => {
      it.effect(
        `executes ${worker} against a fixture package surface`,
        Effect.fnUntraced(function* () {
          const root = yield* findRepoRoot();
          const fs = yield* FileSystem.FileSystem;
          // Preserve real oxlint profiles and their import.meta-relative root while keeping
          // generated source outside the production CLI project inspected by concurrent proofs.
          const fixtureRoot = yield* fs.makeTempDirectoryScoped({ prefix: "lint-worker-fixture-" });
          const fixture = `${fixtureRoot}/packages/tooling/tool/fixture`;
          const configPackage = "packages/tooling/policy-pack/repo-configs";
          yield* fs.makeDirectory(`${fixture}/src`, { recursive: true });
          yield* fs.makeDirectory(`${fixtureRoot}/${configPackage}`, { recursive: true });
          // Copy the current source tree so new local profile dependencies are included too.
          yield* fs.copy(`${root}/${configPackage}/src`, `${fixtureRoot}/${configPackage}/src`);
          yield* fs.symlink(`${root}/node_modules`, `${fixtureRoot}/node_modules`);
          yield* fs.writeFileString(`${fixtureRoot}/bun.lock`, "");
          yield* fs.writeFileString(
            `${fixtureRoot}/package.json`,
            '{"private":true,"type":"module","workspaces":["packages/tooling/*/*"]}'
          );
          yield* fs.writeFileString(
            `${fixtureRoot}/tsconfig.json`,
            '{"files":[],"references":[{"path":"./packages/tooling/tool/fixture"}]}'
          );
          yield* installDocsFixture(root, fixtureRoot, worker);
          const nativeProfile = yield* fs.readFileString(`${root}/.oxlintrc.deprecated-apis.jsonc`);
          yield* fs.writeFileString(`${fixtureRoot}/.oxlintrc.deprecated-apis.jsonc`, nativeProfile);
          yield* fs.writeFileString(`${fixture}/package.json`, '{"name":"@beep/lint-worker-fixture","type":"module"}');
          yield* fs.writeFileString(
            `${fixture}/tsconfig.json`,
            '{"compilerOptions":{"target":"ESNext","module":"NodeNext","moduleResolution":"NodeNext","strict":true},"include":["src"]}'
          );
          yield* fs.writeFileString(`${fixture}/tsconfig.test.json`, '{"extends":"./tsconfig.json","include":["src"]}');
          yield* fs.writeFileString(
            `${fixture}/src/index.ts`,
            "/**\n * Isolated lint fixture.\n *\n * @packageDocumentation\n */\nexport {};\n"
          );
          const { exitCode, output } = yield* StepExec.runCaptured({
            command: "bun",
            args: ["run", `${root}/${prefix}/src/bin.ts`, "--", "lint", worker, "--package", "."],
            cwd: fixture,
            env: R.filter(
              process.env,
              (_, key) => !A.contains(["VITEST", "VITEST_MODE", "VITEST_POOL_ID", "VITEST_WORKER_ID"], key)
            ),
            extendEnv: false,
          });
          expect(exitCode, output).toBe(0);
          if (worker === "laws") {
            expect(output).not.toContain("skipping four laws");
            expect(output).toContain("project_source_files=1");
            expect(output).toContain("package-test-imports");
          }
          yield* checkUnassignedFixture(root, fixture, worker);
          if (worker === "jsdoc" || worker === "deprecated-apis") {
            yield* fs.writeFileString(
              `${fixture}/src/index.ts`,
              worker === "jsdoc" ? "export const value = 1;\n" : "/** @deprecated */\nfunction oldApi() {}\noldApi();\n"
            );
            const invalid = yield* StepExec.runCaptured({
              command: "bun",
              args: ["run", `${root}/${prefix}/src/bin.ts`, "--", "lint", worker, "--package", "."],
              cwd: fixture,
              env: R.filter(
                process.env,
                (_, key) => !A.contains(["VITEST", "VITEST_MODE", "VITEST_POOL_ID", "VITEST_WORKER_ID"], key)
              ),
              extendEnv: false,
            });
            expect(invalid.exitCode, invalid.output).not.toBe(0);
            expect(invalid.output).toContain(worker === "jsdoc" ? "beep(require-jsdoc)" : "typescript(no-deprecated)");
          }
        }),
        EXECUTED_WORKER_TIMEOUT_MILLIS
      );
    });
  }
});
