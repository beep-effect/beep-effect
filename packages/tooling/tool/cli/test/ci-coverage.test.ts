import { Git } from "@beep/git/Git";
import {
  CiCommandError,
  CiLanePartitionProof,
  CiLanePartitionShard,
  CiLaneRunOptions,
} from "@beep/repo-cli/commands/Ci";
import {
  ciCoveragePlan,
  runCiCoverageComparison,
  runCiCoveragePartition,
  runCiLabsCoverage,
} from "@beep/repo-cli/commands/Ci/CiCoverage";
import * as Tasks from "@beep/repo-cli/commands/Quality/Tasks";
import { CiCoverageArtifactPlan, QualityTaskStep } from "@beep/repo-cli/commands/Quality/Tasks";
import { StepExec } from "@beep/repo-cli/test/PackageScripts";
import {
  CoverageArtifacts,
  CoverageCensus,
  CoverageCensusEntry,
  CoverageCensusInvocation,
  CoverageCensusReceipt,
  CoverageCensusRequest,
  CoverageDiagnostics,
  CoverageProducerIdentity,
  CoverageScopeOwner,
  CoverageUnsealedRun,
  coverageNodeVersion,
  discoverWorkspacePackages,
  QualityTaskConfigurationError,
  workspaceCoverageScopeOwners,
} from "@beep/repo-cli/test/Quality";
import { FsUtilsLive } from "@beep/repo-utils";
import { fcRuns } from "@beep/test-utils";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterEach, beforeEach, expect, it } from "@effect/vitest";
import { assertDefined, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { identity as identityFunction } from "effect/Function";
import * as Layer from "effect/Layer";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { vi } from "vitest";
import { parseCLI } from "vitest/node";
import runtimeObligations from "./fixtures/runtime-obligations.json" with { type: "json" };
import { hostNodeExecutable } from "./helpers/native-node.ts";
import type { CoverageDiagnostic, CoverageProducerPackage } from "@beep/repo-cli/test/Quality";

const UnknownJson = S.fromJsonString(S.Unknown);

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

const nativeRunCaptured = StepExec.runCaptured;
type CapturedCommand = Parameters<typeof nativeRunCaptured>[0];
const captured = (output: string) => ({ output, exitCode: 0, truncated: false });

const decodeCensusRequest = S.decodeEffect(S.fromJsonString(CoverageCensusRequest));
const encodeCensusRequest = S.encodeEffect(S.fromJsonString(CoverageCensusRequest));
const decodeCensusReceipt = S.decodeEffect(S.fromJsonString(CoverageCensusReceipt));
const encodeCensusReceipt = S.encodeEffect(S.fromJsonString(CoverageCensusReceipt));
const sameCensusRequest = S.toEquivalence(CoverageCensusRequest);
const sameCensusReceipt = S.toEquivalence(CoverageCensusReceipt);
const isCensus = ({ args = [] }: CapturedCommand) => A.some(args, Str.includes("runCoverageCensusProcess"));
const censusRequests = ({ args = [] }: CapturedCommand) =>
  Effect.forEach(
    A.drop(
      A.dropWhile(args, (arg) => arg !== "--"),
      1
    ),
    (request) => decodeCensusRequest(request),
    { concurrency: 1 }
  );
const answerCensus = (
  input: CapturedCommand,
  filesOf: (request: CoverageCensusRequest) => ReadonlyArray<string>,
  alter: (receipt: CoverageCensusReceipt) => CoverageCensusReceipt = identityFunction
) =>
  censusRequests(input).pipe(
    Effect.map((requests) =>
      alter(
        CoverageCensusReceipt.make({
          testRuntime: input.command === "bun" ? "bun" : "node",
          runtimeVersion: input.command === "bun" ? "1.4.3" : coverageNodeVersion,
          entries: A.map(requests, (request) =>
            CoverageCensusEntry.cases.listed.make({
              testFiles: A.map(filesOf(request), (file) => `${request.cwd}/${file}`),
              sources: request.provider === undefined ? [] : [`${request.cwd}/src/${request.provider}.ts`],
            })
          ),
        })
      )
    ),
    Effect.flatMap(encodeCensusReceipt),
    Effect.map(captured)
  );
const realCensus = Effect.fnUntraced(function* (input: CapturedCommand) {
  const command = input.command === "node" ? yield* hostNodeExecutable : input.command;
  const result = yield* nativeRunCaptured({ ...input, command });
  expect(result.exitCode, result.output).toBe(0);
  const receipt = yield* decodeCensusReceipt(result.output);
  return receipt.testRuntime === "node"
    ? CoverageCensusReceipt.make({ ...receipt, runtimeVersion: coverageNodeVersion })
    : receipt;
});

const runVitestInventory = (vitest: string, input: CapturedCommand) => {
  const args = input.args ?? [];
  const onBun = args[0] === "--bun";
  return nativeRunCaptured({
    ...input,
    command: onBun ? "bun" : "node",
    args: [vitest, ...A.drop(args, onBun ? 2 : 1)],
  });
};
const discoverForReal = (vitest: string) => (input: CapturedCommand) =>
  isCensus(input)
    ? realCensus(input).pipe(Effect.flatMap(encodeCensusReceipt), Effect.map(captured))
    : input.command === "bunx"
      ? runVitestInventory(vitest, input)
      : input.command === "node"
        ? Effect.succeed(captured(coverageNodeVersion))
        : nativeRunCaptured(input);
const nodeCoverageReplacesBunReplay: ReadonlyArray<string> =
  runtimeObligations["node (eligible to replace Bun replay)"];

const literalTest = /^test\/[^*]+\.test\.ts$/u;
const configuredTests = (args: ReadonlyArray<string>): ReadonlyArray<string> => {
  const literal = A.filter(args, (arg) => literalTest.test(arg));
  return A.isReadonlyArrayNonEmpty(literal) ? literal : ["test/b.test.ts", "test/a.test.ts", "test/a.test.ts"];
};

const testScriptRuntimes = (script: string, packageName: string) =>
  A.map(Str.split(" && ")(script), (segment) => {
    const command = Str.match(/^(?:\w+=\S+\s+)*bunx\s+(?:(--bun)\s+)?vitest\s+run(?:\s|$)/u)(segment);
    expect(O.isSome(command), `${packageName}: unclassified test command ${segment}`).toBe(true);
    return O.exists(command, (match) => match[1] === "--bun") ? "bun" : "node";
  });

const mocks = vi.hoisted(() => ({
  plan: vi.fn(),
  run: vi.fn(),
  discover: vi.fn(),
  write: vi.fn(),
  verify: vi.fn(),
  compare: vi.fn<typeof CoverageArtifacts.compareCoverageProducerArtifacts>(),
}));
const recordedCommands = () => A.map(mocks.discover.mock.calls, (call): CapturedCommand => call[0]);
const recordedCensusRequests = Effect.fnUntraced(function* () {
  const requests = yield* Effect.forEach(A.filter(recordedCommands(), isCensus), (input) => censusRequests(input), {
    concurrency: 1,
  });
  return A.flatten(requests);
});

const encode = S.encodeEffect(UnknownJson);
const layer = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer)))
  )
);
const identity = CoverageProducerIdentity.make({
  executionSha: Str.repeat(40)("a"),
  baseSha: Str.repeat(40)("b"),
  runId: "123",
  runAttempt: 1,
  scopeDigest: Str.repeat(64)("c"),
});
const owner = (packageName = "@beep/repo-cli", packagePath = "packages/tool") =>
  CoverageScopeOwner.make({ packageName, packagePath, hasCoverage: true });
const plan = (owners: ReadonlyArray<CoverageScopeOwner>) =>
  CiCoverageArtifactPlan.make({ identity, owners, scoped: true });
const unitProof = (packageName: string) =>
  CiLanePartitionProof.make({
    laneId: "test-unit",
    partition: "unit-b",
    selectedTaskCount: 1,
    partitionTaskCount: 1,
    packages: [packageName],
  });
const options = (values: Partial<CiLaneRunOptions> = {}) =>
  CiLaneRunOptions.make({
    affected: true,
    base: "base-ref",
    head: "HEAD",
    summarize: true,
    mode: "auto",
    to: "HEAD",
    last: false,
    validateEnvelopes: false,
    ...values,
  });

afterEach(vi.unstubAllEnvs);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(Tasks, "resolveCiCoverageArtifactPlan").mockImplementation(mocks.plan);
  vi.spyOn(Tasks, "runQualityTaskStreamingStepGroup").mockImplementation(mocks.run);
  // Compound producers run through the buffered group since they execute two at a time.
  vi.spyOn(Tasks, "runQualityTaskBufferedStepGroup").mockImplementation(mocks.run);
  vi.spyOn(StepExec, "runCaptured").mockImplementation(mocks.discover);
  vi.spyOn(CoverageArtifacts, "writeCoverageProducerArtifact").mockImplementation(mocks.write);
  vi.spyOn(CoverageArtifacts, "compareCoverageProducerArtifacts").mockImplementation(mocks.compare);
  vi.spyOn(CoverageArtifacts, "verifyCoverageInvocationRun").mockImplementation(mocks.verify);
  for (const mock of [mocks.plan, mocks.run, mocks.discover, mocks.write, mocks.verify, mocks.compare])
    mock.mockReset();
  mocks.run.mockReturnValue(Effect.void);
  mocks.write.mockReturnValue(Effect.void);
  mocks.verify.mockImplementation((_root: string, selection: CoverageProducerPackage) =>
    Effect.succeed(CoverageUnsealedRun.make({ selection, actualTestFiles: [] }))
  );
  mocks.compare.mockReturnValue(Effect.void);
});

it.layer(layer, { timeout: "10 seconds" })("CI coverage artifact orchestration", (it) => {
  const fixture = Effect.fnUntraced(function* (
    entries: ReadonlyArray<CoverageScopeOwner> = [owner()],
    script = "bunx --bun vitest run --passWithNoTests --exclude=test/integration/**",
    hasTest = true
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-coverage-" });
    const argument1 = path.join(root, "package.json");
    const encoded1 = yield* encode({
      name: "fixture",
      private: true,
      workspaces: A.map(entries, (entry) => entry.packagePath),
    });
    yield* fs.writeFileString(argument1, encoded1);
    for (const entry of entries) {
      const directory = path.join(root, entry.packagePath);
      yield* fs.makeDirectory(path.join(directory, "coverage"), { recursive: true });
      yield* fs.writeFileString(path.join(directory, "coverage/stale"), "old");
      const argument2 = path.join(directory, "package.json");
      const encoded2 = yield* encode({
        name: entry.packageName,
        version: "0.0.0",
        scripts: {
          coverage: `${Str.replaceAll("--bun ", "")(Str.split(script, " && ")[0] ?? "")} --coverage`,
          "beep:test": script,
          "test:lambda": "bun --version",
          ...(hasTest === true ? { test: "bun run beep:test" } : {}),
        },
      });
      yield* fs.writeFileString(argument2, encoded2);
    }
    mocks.discover.mockImplementation((input: CapturedCommand) =>
      isCensus(input)
        ? answerCensus(input, (request) => configuredTests(request.argv))
        : input.command === "bunx"
          ? encode(
              A.map(configuredTests(input.args ?? []), (file) => ({ file: path.join(input.cwd ?? root, file) }))
            ).pipe(Effect.map(captured))
          : Effect.succeed(captured(input.command === "bun" ? "1.4.3" : coverageNodeVersion))
    );
    mocks.plan.mockReturnValue(Effect.succeed(plan(entries)));
    return { fs, path, root };
  });

  it.effect("refuses an off-pin Node before clearing coverage or emitting rows", () =>
    Effect.gen(function* () {
      const entry = owner();
      const { root, fs, path } = yield* fixture([entry], "bunx vitest run");
      const discover = mocks.discover.getMockImplementation();
      assertDefined(discover);
      mocks.discover.mockImplementation((request) =>
        request.command === "node"
          ? Effect.succeed({ output: "24.22.1", exitCode: 0, truncated: false })
          : discover(request)
      );
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-a",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: [entry.packageName],
      });
      const rows: Array<CoverageDiagnostic> = [];
      const error = yield* runCiCoveragePartition(root, options(), plan([entry]), proof, undefined).pipe(
        Effect.provideService(CoverageDiagnostics, {
          record: (batch) =>
            Effect.sync(() => {
              rows.push(...batch);
            }),
        }),
        Effect.flip
      );
      expect(rows).toEqual([
        {
          _tag: "wrong-runtime",
          packageName: entry.packageName,
          expectedVersion: coverageNodeVersion,
          actualVersion: "24.22.1",
        },
      ]);
      expect(error.message).toContain(`requires Node ${coverageNodeVersion}, found 24.22.1`);
      const previousCoverage = yield* fs.readFileString(path.join(root, entry.packagePath, "coverage/stale"));
      expect(previousCoverage).toBe("old");
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  it.effect("seals a fresh instrumented shard with the complete configured census", () =>
    Effect.gen(function* () {
      const { root, fs, path } = yield* fixture();
      vi.stubEnv("VITEST_COVERAGE_RATCHET", "1");
      const selected = plan([owner()]);
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "repo-cli-1",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: ["@beep/repo-cli"],
        shard: CiLanePartitionShard.make({ index: 1, total: 2 }),
      });
      const step = QualityTaskStep.make({
        label: "unit",
        command: "bunx",
        args: ["turbo"],
        cwd: root,
        env: { CUSTOM: "kept" },
      });
      yield* runCiCoveragePartition(root, options(), selected, proof, step);
      const exists1 = yield* fs.exists(path.join(root, "packages/tool/coverage/stale"));
      expect(exists1).toBe(false);
      expect(mocks.discover).toHaveBeenCalledWith(
        expect.objectContaining({
          args: [
            "--bun",
            "vitest",
            "list",
            "--filesOnly",
            "--passWithNoTests",
            "--exclude=test/integration/**",
            "--json",
          ],
        })
      );
      expect(mocks.run).toHaveBeenCalledTimes(2);
      expect(mocks.run).toHaveBeenNthCalledWith(1, "ci:coverage:compound-prerequisites", expect.any(Array));
      expect(mocks.run).toHaveBeenNthCalledWith(2, "ci:test:@beep/repo-cli:0", [
        expect.objectContaining({
          args: expect.arrayContaining([
            "vitest",
            "run",
            "--coverage.provider=custom",
            `--coverage.customProviderModule=${root}/packages/tooling/tool/cli/src/commands/Ci/CiCoverage.shardProvider.ts`,
            "--shard=1/2",
            "--maxWorkers=3",
          ]),
          env: expect.objectContaining({ CUSTOM: "kept", VITEST_COVERAGE_RATCHET: undefined }),
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(2, "ci:test:@beep/repo-cli:0", [
        expect.objectContaining({ args: expect.not.arrayContaining(["--bun", "--coverage.provider=istanbul"]) }),
      ]);
      expect(mocks.write).toHaveBeenCalledWith(
        root,
        expect.objectContaining({
          partitionId: "repo-cli-1",
          identity,
          packages: [
            expect.objectContaining({
              expectedTestFiles: ["packages/tool/test/a.test.ts", "packages/tool/test/b.test.ts"],
              testRuntime: "node",
              provider: "v8",
              testReportPath: "coverage/unit-results.json",
              shard: { index: 1, total: 2 },
            }),
          ],
        })
      );
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect("gives a package that outlasts its bin more workers and every other package one", () =>
    Effect.gen(function* () {
      const long = owner("@beep/repo-workspaces", "packages/long");
      const short = owner("@beep/glob", "packages/short");
      const { root } = yield* fixture([long, short]);
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-e",
        selectedTaskCount: 2,
        partitionTaskCount: 2,
        packages: [long.packageName, short.packageName],
      });
      const step = QualityTaskStep.make({
        label: "unit",
        command: "bunx",
        cwd: root,
        args: ["turbo", "run", "@beep/repo-workspaces#test", "@beep/glob#test"],
      });
      yield* runCiCoveragePartition(root, options(), plan([long, short]), proof, step);
      expect(mocks.run).toHaveBeenCalledWith("ci:test:@beep/repo-workspaces:0", [
        expect.objectContaining({ args: expect.arrayContaining(["--maxWorkers=4"]) }),
      ]);
      expect(mocks.run).toHaveBeenCalledWith("ci:test:@beep/glob:0", [
        expect.objectContaining({ args: expect.arrayContaining(["--maxWorkers=1"]) }),
      ]);
    })
  );

  it.effect("emits an explicit empty partition without executing tests", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([]);
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-a",
        selectedTaskCount: 0,
        partitionTaskCount: 0,
        packages: [],
      });
      yield* runCiCoveragePartition(root, options(), plan([]), proof, undefined);
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.write).toHaveBeenCalledWith(
        root,
        expect.objectContaining({ artifactRoot: ".beep/ci-coverage", packages: [] })
      );
    })
  );

  it.effect("compares all seventeen unit partitions and selected Labs without running a producer", () =>
    Effect.gen(function* () {
      const entries = [owner(), owner("@beep/example-lab", "apps/labs/example-lab")];
      const { root, path } = yield* fixture(entries);
      yield* runCiCoverageComparison(root, options());
      const input = mocks.compare.mock.calls[0]?.[1];
      assertDefined(input);
      expect(input).toMatchObject({ artifactRoot: ".beep/ci-coverage-inputs", identity, scoped: true });
      expect(A.map(input.expectedPartitions, (partition) => partition.partitionId)).toEqual([
        "repo-cli-1",
        "repo-cli-2",
        "repo-cli-3",
        "repo-cli-4",
        "repo-cli-5",
        "repo-cli-6",
        "repo-cli-7",
        "repo-cli-8",
        "repo-cli-9",
        "repo-cli-10",
        "repo-cli-11",
        "repo-cli-12",
        "repo-cli-13",
        "repo-cli-14",
        "repo-cli-15",
        "repo-cli-16",
        "repo-cli-17",
        "law-practice",
        "unit-a",
        "unit-b",
        "unit-c",
        "unit-d",
        "unit-e",
        "unit-f",
        "unit-g",
        "unit-h",
        "unit-i",
        "unit-j",
        "unit-k",
        "unit-l",
        "unit-m",
        "unit-n",
        "unit-o",
        "unit-p",
        "labs",
      ]);
      const shards = A.map(A.take(input.expectedPartitions, 17), (partition) => partition.packages[0]?.shard);
      const lab = input.expectedPartitions[34]?.packages[0];
      assertDefined(lab);
      expect(shards).toEqual(A.map(A.range(1, 17), (index) => ({ index, total: 17 })));
      expect(lab.packageName).toBe("@beep/example-lab");
      expect(input.sourceCensus).toEqual({
        "@beep/repo-cli:0": [path.join(root, "packages/tool/src/v8.ts")],
        "@beep/example-lab:0": [path.join(root, "apps/labs/example-lab/src/v8.ts")],
      });
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  // The comparison judges a row the pull request lowered against the base floor only when it
  // knows the base; the other affected coverage lanes pass it through TURBO_SCM_BASE.
  it.effect("pins the comparison to the base on affected runs only", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([owner()]);
      yield* runCiCoverageComparison(root, options());
      yield* runCiCoverageComparison(root, options({ affected: false }));
      const [affected, full] = A.map(mocks.compare.mock.calls, (call) => call[1]);
      assertDefined(affected);
      assertDefined(full);
      expect(affected.base).toBe("base-ref");
      expect(full.base).toBeUndefined();
    })
  );

  it.effect("names the reason a comparison refused its artifacts", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([owner()]);
      mocks.compare.mockReturnValue(Effect.fail(QualityTaskConfigurationError.new("missing producer partitions.")));
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error.message).toBe(
        "Coverage producer artifacts are incomplete or failed regression comparison: missing producer partitions."
      );
    })
  );

  it.effect("appends nothing when the failed comparison has no reason of its own", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([owner()]);
      mocks.compare.mockReturnValue(Effect.fail(QualityTaskConfigurationError.new("")));
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error.message).toBe("Coverage producer artifacts are incomplete or failed regression comparison.");
    })
  );

  it.effect("runs Labs checks separately and instruments only selected Labs tests", () =>
    Effect.gen(function* () {
      const entries = [owner(), owner("@beep/example-lab", "apps/labs/example-lab")];
      const { root } = yield* fixture(entries);
      const check = QualityTaskStep.make({ label: "checks", command: "bunx", args: ["check", "lint"], cwd: root });
      yield* runCiLabsCoverage(root, options(), [check]);
      expect(mocks.run).toHaveBeenNthCalledWith(1, "ci:labs:checks", [check]);
      expect(mocks.run).toHaveBeenNthCalledWith(2, "ci:coverage:compound-prerequisites", [
        expect.objectContaining({
          args: expect.arrayContaining(["build", "--filter=@beep/example-lab^..."]),
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(3, "ci:test:@beep/example-lab:0", [
        expect.objectContaining({ args: expect.arrayContaining(["vitest", "run", "--coverage.provider=v8"]) }),
      ]);
      expect(mocks.write).toHaveBeenCalledWith(
        root,
        expect.objectContaining({
          partitionId: "labs",
          packages: [expect.objectContaining({ packageName: "@beep/example-lab" })],
        })
      );
    })
  );

  it.effect("skips Labs checks when separately gated and still emits the empty Labs receipt", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([]);
      yield* runCiLabsCoverage(root, options({ coverageOnly: true }), []);
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.write).toHaveBeenCalledWith(root, expect.objectContaining({ partitionId: "labs", packages: [] }));
      yield* ciCoveragePlan(root, options({ affected: false }));
      expect(mocks.plan).toHaveBeenLastCalledWith(root, [], "base-ref");
    })
  );

  it.effect("rejects a filter that could bypass the authoritative owner plan", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([]);
      const error = yield* Effect.flip(ciCoveragePlan(root, options({ filter: "@beep/repo-cli" })));
      expect(error.message).toContain("--filter is not supported");
      expect(mocks.plan).not.toHaveBeenCalled();
    })
  );

  it.effect("refuses owners without a unit test task instead of dropping them from comparison", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([owner()], undefined, false);
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error.message).toContain("Coverage owners have no unit test task");
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  for (const [name, result] of [
    ["failed", { output: "[]", exitCode: 1, truncated: false }],
    ["truncated", { output: "[]", exitCode: 0, truncated: true }],
    ["invalid", { output: "not-json", exitCode: 0, truncated: false }],
  ] as const) {
    it.effect(`refuses ${name} discovery before test execution or artifact sealing`, () =>
      Effect.gen(function* () {
        const { root } = yield* fixture();
        mocks.discover.mockReturnValue(Effect.succeed(result));
        const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
        expect(error._tag).toBe("CiCommandError");
        expect(mocks.run).not.toHaveBeenCalled();
        expect(mocks.write).not.toHaveBeenCalled();
        expect(mocks.compare).not.toHaveBeenCalled();
      })
    );
    it.effect(`refuses ${name} producer discovery before test execution or artifact sealing`, () =>
      Effect.gen(function* () {
        const entry = owner();
        const { root } = yield* fixture([entry]);
        mocks.discover.mockReturnValue(Effect.succeed(result));
        const error = yield* runCiCoveragePartition(
          root,
          options(),
          plan([entry]),
          unitProof(entry.packageName),
          undefined
        ).pipe(Effect.flip);
        expect(error._tag).toBe("CiCommandError");
        expect(mocks.run).not.toHaveBeenCalled();
        expect(mocks.write).not.toHaveBeenCalled();
      })
    );
  }

  const censusFaults: ReadonlyArray<{
    readonly alter: (receipt: CoverageCensusReceipt) => CoverageCensusReceipt;
    readonly message: RegExp;
    readonly name: string;
  }> = [
    {
      name: "from another runtime",
      alter: (receipt) => CoverageCensusReceipt.make({ ...receipt, testRuntime: "bun" }),
      message: /expected 1 node entries for @beep\/mcpb-kit, received 1 from bun/u,
    },
    {
      name: "with fewer answers than commands",
      alter: (receipt) => CoverageCensusReceipt.make({ ...receipt, entries: [] }),
      message: /expected 1 (?:bun|node) entries for @beep\/mcpb-kit, received 0/u,
    },
    {
      name: "that could not read a package's configuration",
      alter: (receipt) =>
        CoverageCensusReceipt.make({
          ...receipt,
          entries: A.map(receipt.entries, () =>
            CoverageCensusEntry.cases.refused.make({ message: "Cannot resolve vitest.config.ts" })
          ),
        }),
      message: /@beep\/mcpb-kit: Cannot resolve vitest\.config\.ts/u,
    },
  ];
  it.effect.each(censusFaults)("refuses a census $name instead of comparing without it", (fault) =>
    Effect.gen(function* () {
      const { root } = yield* fixture([owner("@beep/mcpb-kit", "packages/tool")]);
      mocks.discover.mockImplementation((input: CapturedCommand) =>
        answerCensus(input, (request) => configuredTests(request.argv), fault.alter)
      );
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error._tag).toBe("CiCommandError");
      expect(error.message).toMatch(fault.message);
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect.prop(
    "keeps every census request and receipt unchanged across the process boundary",
    [Arbitrary.schema(CoverageCensusRequest), Arbitrary.schema(CoverageCensusReceipt)],
    ([request, receipt]) =>
      Effect.gen(function* () {
        const sentRequest = yield* encodeCensusRequest(request);
        const readRequest = yield* decodeCensusRequest(sentRequest);
        assertTrue(sameCensusRequest(readRequest, request));
        const sentReceipt = yield* encodeCensusReceipt(receipt);
        const readReceipt = yield* decodeCensusReceipt(sentReceipt);
        assertTrue(sameCensusReceipt(readReceipt, receipt));
      }),
    { arbitrary: fcRuns(30) }
  );

  it.effect("refuses a census that ran under an off-pin Node", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/mcpb-kit", "packages/tool");
      const { root } = yield* fixture([entry]);
      mocks.discover.mockImplementation((input: CapturedCommand) =>
        answerCensus(
          input,
          (request) => configuredTests(request.argv),
          (receipt) =>
            receipt.testRuntime === "node"
              ? CoverageCensusReceipt.make({ ...receipt, runtimeVersion: "24.22.1" })
              : receipt
        )
      );
      const rows: Array<CoverageDiagnostic> = [];
      const error = yield* runCiCoverageComparison(root, options()).pipe(
        Effect.provideService(CoverageDiagnostics, {
          record: (batch) =>
            Effect.sync(() => {
              rows.push(...batch);
            }),
        }),
        Effect.flip
      );
      expect(rows).toEqual([
        {
          _tag: "wrong-runtime",
          packageName: entry.packageName,
          expectedVersion: coverageNodeVersion,
          actualVersion: "24.22.1",
        },
      ]);
      expect(error.message).toContain(`requires Node ${coverageNodeVersion}, found 24.22.1`);
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect("shares one census process among at most twenty-four commands of the same launch", () =>
    Effect.gen(function* () {
      const { root, path } = yield* fixture([]);
      const invocation = (index: number, testEnvironment: Readonly<Record<string, string>>) =>
        CoverageCensusInvocation.make({
          packageName: `@beep/example-${index}`,
          testRuntime: "node",
          testEnvironment,
          request: CoverageCensusRequest.make({
            cwd: path.join(root, `packages/example-${index}`),
            argv: ["vitest", "run"],
          }),
        });
      const invocations = [
        ...A.map(A.range(1, 50), (index) => invocation(index, {})),
        invocation(51, { MODE: "unit" }),
      ];
      const answers = yield* CoverageCensus.runCoverageCensus(root, invocations);
      const requests = yield* Effect.forEach(recordedCommands(), (input) => censusRequests(input), { concurrency: 1 });
      expect(A.sort(A.map(requests, A.length), Order.Number)).toEqual([1, 2, 24, 24]);
      expect(A.filter(recordedCommands(), (input) => input.env?.MODE === "unit")).toHaveLength(1);
      expect(A.map(answers, (answer) => answer.invocation)).toEqual(invocations);
      for (const answer of answers)
        expect(answer.testFiles).toContain(path.join(answer.invocation.request.cwd, "test/a.test.ts"));
    })
  );

  it.effect("surfaces a typed seal diagnostic and preserves its original cause without rendering its stack", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([]);
      const original = QualityTaskConfigurationError.new(
        "Coverage artifact: missing executable source packages/tool/src/value.ts."
      );
      original.stack = "DO_NOT_RENDER_SEAL_STACK";
      mocks.write.mockReturnValue(Effect.fail(original));
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-a",
        selectedTaskCount: 0,
        partitionTaskCount: 0,
        packages: [],
      });
      const error = yield* runCiCoveragePartition(root, options(), plan([]), proof, undefined).pipe(Effect.flip);
      expect(error.message).toBe(
        "Failed to seal coverage partition unit-a: Coverage artifact: missing executable source packages/tool/src/value.ts."
      );
      expect(error.cause).toBe(original);
      expect(error.message).not.toContain("DO_NOT_RENDER_SEAL_STACK");
      expect(mocks.write).toHaveBeenCalledOnce();
      expect(mocks.run).not.toHaveBeenCalled();
    })
  );

  it.effect("retains opaque seal failures without dumping arbitrary diagnostic or environment fields", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([]);
      const original = { message: "opaque diagnostic", environment: { fixture: "DO_NOT_RENDER_ENVIRONMENT" } };
      mocks.write.mockReturnValue(Effect.fail(original));
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-a",
        selectedTaskCount: 0,
        partitionTaskCount: 0,
        packages: [],
      });
      const error = yield* runCiCoveragePartition(root, options(), plan([]), proof, undefined).pipe(Effect.flip);
      expect(error.message).toBe("Failed to seal coverage partition unit-a.");
      expect(error.cause).toBe(original);
      expect(error.message).not.toContain("opaque diagnostic");
      expect(error.message).not.toContain("DO_NOT_RENDER_ENVIRONMENT");
    })
  );

  it.effect("refuses a missing workspace before running the selected shard", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([]);
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: ["@beep/repo-cli"],
      });
      const error = yield* Effect.flip(runCiCoveragePartition(root, options(), plan([owner()]), proof, undefined));
      expect(error.message).toContain("not a workspace");
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  it.effect("refuses an owner without a canonical test implementation", () =>
    Effect.gen(function* () {
      const { root, fs, path } = yield* fixture();
      const argument3 = path.join(root, "packages/tool/package.json");
      const encoded3 = yield* encode({
        name: "@beep/repo-cli",
        version: "0.0.0",
        scripts: { test: "bun run beep:test" },
      });
      yield* fs.writeFileString(argument3, encoded3);
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error.message).toContain("canonical Vitest");
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect("refuses a missing CLI coverage script before discovering or comparing evidence", () =>
    Effect.gen(function* () {
      const { root, fs, path } = yield* fixture();
      const argument4 = path.join(root, "packages/tool/package.json");
      const encoded4 = yield* encode({
        name: "@beep/repo-cli",
        version: "0.0.0",
        scripts: { test: "bun run beep:test", "beep:test": "bunx --bun vitest run" },
      });
      yield* fs.writeFileString(argument4, encoded4);
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error.message).toContain("canonical Vitest test script");
      expect(mocks.discover).not.toHaveBeenCalled();
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.write).not.toHaveBeenCalled();
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect("refuses an undeclared native continuation before discovering or running tests", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/infra", "infra");
      const { root, fs, path } = yield* fixture([entry]);
      const argument5 = path.join(root, "infra/package.json");
      const encoded5 = yield* encode({
        name: entry.packageName,
        version: "0.0.0",
        scripts: {
          coverage: "bunx vitest run --coverage",
          test: "bun run beep:test",
          "beep:test": "bunx --bun vitest run && bun run test:lambda",
        },
      });
      yield* fs.writeFileString(argument5, encoded5);
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error.message).toBe("Coverage owner @beep/infra has no continuation script test:lambda.");
      expect(mocks.discover).not.toHaveBeenCalled();
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.write).not.toHaveBeenCalled();
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect("keeps an unsharded selected owner in its ordinary unit partition", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/mcpb-kit", "packages/tool");
      const { root } = yield* fixture([entry]);
      yield* runCiCoverageComparison(root, options({ coverageInput: ".beep/downloaded" }));
      expect(mocks.compare).toHaveBeenCalledWith(
        root,
        expect.objectContaining({
          artifactRoot: ".beep/downloaded",
          expectedPartitions: expect.arrayContaining([
            expect.objectContaining({
              partitionId: "unit-p",
              packages: [expect.objectContaining({ packageName: "@beep/mcpb-kit" })],
            }),
          ]),
        })
      );
    })
  );

  it.effect("preserves an infrastructure script continuation once after instrumented Vitest", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/infra", "infra");
      const { root, fs, path } = yield* fixture(
        [entry],
        "bunx --bun vitest run --passWithNoTests && bun run test:lambda"
      );
      const manifestPath = path.join(root, "infra/package.json");
      const encoded = yield* encode({
        name: entry.packageName,
        scripts: {
          coverage: "bun run beep:coverage",
          "beep:coverage": "bun run --cwd node_modules/@example/generated-sdk build && bunx vitest run --coverage",
          test: "bun run beep:test",
          "beep:test": "bunx --bun vitest run --passWithNoTests && bun run test:lambda",
          "test:lambda": `bun -e 'require("node:fs").appendFileSync("lambda.log", "called\\n")'`,
        },
      });
      yield* fs.writeFileString(manifestPath, encoded);
      const preparationRoot = path.join(root, "infra/node_modules/@example/generated-sdk");
      yield* fs.makeDirectory(preparationRoot, { recursive: true });
      const argument6 = path.join(preparationRoot, "package.json");
      const encoded6 = yield* encode({
        scripts: { build: `bun -e 'require("node:fs").appendFileSync("preparation.log", "called\\n")'` },
      });
      yield* fs.writeFileString(argument6, encoded6);
      mocks.run.mockImplementation((_label: string, steps: ReadonlyArray<QualityTaskStep>) =>
        Effect.forEach(
          steps,
          (step) =>
            step.command === "bun"
              ? nativeRunCaptured({
                  command: step.command,
                  args: step.args,
                  cwd: step.cwd,
                  env: step.env,
                  extendEnv: true,
                }).pipe(Effect.asVoid)
              : Effect.void,
          { concurrency: 1, discard: true }
        )
      );
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: [entry.packageName],
      });
      const step = QualityTaskStep.make({
        label: "unit",
        command: "bunx",
        cwd: root,
        args: ["turbo", "run", "@beep/infra#test", "--filter=@beep/infra", "--", "--coverage"],
      });
      yield* runCiCoveragePartition(root, options(), plan([entry]), proof, step);
      const readFileString2 = yield* fs.readFileString(path.join(root, "infra/lambda.log"));
      expect(readFileString2).toBe("called\n");
      const readFileString3 = yield* fs.readFileString(path.join(preparationRoot, "preparation.log"));
      expect(readFileString3).toBe("called\n");
      expect(mocks.run).toHaveBeenCalledTimes(4);
      expect(mocks.run).toHaveBeenNthCalledWith(2, "ci:test:@beep/infra:0:prepare", [
        expect.objectContaining({
          command: "bun",
          args: ["run", "--cwd", "node_modules/@example/generated-sdk", "build"],
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(3, "ci:test:@beep/infra:0", [
        expect.objectContaining({
          command: "bunx",
          args: expect.arrayContaining(["vitest", "run", "--coverage", "--coverage.provider=v8"]),
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(4, "ci:test:@beep/infra:0:test:lambda", [
        expect.objectContaining({ command: "bun", args: ["run", "test:lambda"] }),
      ]);
      expect(mocks.write).toHaveBeenCalledWith(
        root,
        expect.objectContaining({
          packages: [
            expect.objectContaining({
              preparationCommands: [["bun", "run", "--cwd", "node_modules/@example/generated-sdk", "build"]],
              continuationScripts: ["test:lambda"],
            }),
          ],
        })
      );
    })
  );

  it.effect("rejects a failing native script continuation before sealing", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/infra", "infra");
      const { root, fs, path } = yield* fixture([entry], "bunx --bun vitest run && bun run test:lambda");
      const argument7 = path.join(root, "infra/package.json");
      const encoded7 = yield* encode({
        name: entry.packageName,
        scripts: {
          coverage: "bun run beep:coverage",
          "beep:coverage": "bunx vitest run --coverage",
          test: "bun run beep:test",
          "beep:test": "bunx --bun vitest run && bun run test:lambda",
          "test:lambda": "bun -e 'process.exit(7)'",
        },
      });
      yield* fs.writeFileString(argument7, encoded7);
      mocks.run.mockImplementation((_label: string, steps: ReadonlyArray<QualityTaskStep>) =>
        Effect.forEach(
          steps,
          (step) =>
            step.command === "bun"
              ? nativeRunCaptured({
                  command: step.command,
                  args: step.args,
                  cwd: step.cwd,
                  env: step.env,
                  extendEnv: true,
                }).pipe(
                  Effect.flatMap((result) =>
                    result.exitCode === 0
                      ? Effect.void
                      : Effect.fail(CiCommandError.make({ message: `Continuation exited ${result.exitCode}` }))
                  )
                )
              : Effect.void,
          { concurrency: 1, discard: true }
        )
      );
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: [entry.packageName],
      });
      const failure = yield* runCiCoveragePartition(root, options(), plan([entry]), proof, undefined).pipe(Effect.flip);
      expect(failure.message).toBe("Continuation exited 7");
      expect(mocks.run).toHaveBeenCalledTimes(3);
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  it.effect("does not run a script continuation or seal evidence after Vitest failure", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/infra", "infra");
      const { root } = yield* fixture([entry], "bunx --bun vitest run && bun run test:lambda");
      mocks.run.mockImplementation((label: string) =>
        label === "ci:test:@beep/infra:0" ? Effect.fail(CiCommandError.make({ message: "Vitest failed" })) : Effect.void
      );
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: [entry.packageName],
      });
      const failure = yield* runCiCoveragePartition(root, options(), plan([entry]), proof, undefined).pipe(Effect.flip);
      expect(failure.message).toBe("Vitest failed");
      expect(mocks.run).toHaveBeenCalledTimes(2);
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  it.effect(
    "passes canonical CLI coverage arguments through the installed Vitest parser without duplicate booleans",
    () =>
      Effect.gen(function* () {
        const { root } = yield* fixture();
        const proof = CiLanePartitionProof.make({
          laneId: "test-unit",
          partition: "repo-cli-1",
          selectedTaskCount: 1,
          partitionTaskCount: 1,
          packages: ["@beep/repo-cli"],
          shard: CiLanePartitionShard.make({ index: 1, total: 2 }),
        });
        yield* runCiCoveragePartition(root, options(), plan([owner()]), proof, undefined);
        const args = mocks.run.mock.calls[1]?.[1][0]?.args;
        assertDefined(args);
        expect(A.filter(args, (arg) => arg === "--coverage")).toHaveLength(1);
        expect(parseCLI(A.fromIterable(args)).options.coverage?.enabled).toBe(true);
      })
  );

  it.effect("accepts every current workspace coverage owner's canonical script without executing tests", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const repoRoot = path.resolve(import.meta.dirname, "../../../../..");
      const workspaceCoverageScopeOwners4 = yield* workspaceCoverageScopeOwners(repoRoot);
      const owners = A.filter(workspaceCoverageScopeOwners4, (entry) => entry.hasCoverage);
      mocks.plan.mockReturnValue(Effect.succeed(plan(owners)));
      mocks.discover.mockImplementation((input: CapturedCommand) => answerCensus(input, () => ["test/census.test.ts"]));
      yield* runCiCoverageComparison(repoRoot, options());
      expect(owners.length).toBeGreaterThan(100);
      expect(mocks.discover.mock.calls.length).toBeLessThan(owners.length / 4);
      expect(mocks.compare).toHaveBeenCalledOnce();
      expect(mocks.run).not.toHaveBeenCalled();
    })
  );

  it.effect("pins the workspace unit and coverage runtime obligations", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const root = path.resolve(import.meta.dirname, "../../../../..");
      const workspaces = yield* discoverWorkspacePackages(root, path);
      const owners = yield* workspaceCoverageScopeOwners(root);
      const rows = A.flatMap(owners, (owner) => {
        const workspace = MutableHashMap.get(workspaces, owner.packageName);
        const entry = O.getOrUndefined(workspace);
        assertDefined(entry);
        const scripts = entry.packageJson.scripts ?? {};
        if (scripts.test === undefined && !owner.hasCoverage) return [];
        expect(scripts.test, owner.packageName).toBe("bun run beep:test");
        const unitRuntimes = testScriptRuntimes(scripts["beep:test"] ?? "", owner.packageName);
        const coverage = scripts.coverage === "bun run beep:coverage" ? scripts["beep:coverage"] : scripts.coverage;
        const coverageRuntimes = owner.hasCoverage ? testScriptRuntimes(coverage ?? "", owner.packageName) : [];
        const runtimes = A.sort(A.dedupe(A.appendAll(unitRuntimes, coverageRuntimes)), Order.String);
        const obligation = A.contains(nodeCoverageReplacesBunReplay, owner.packageName)
          ? "node (eligible to replace Bun replay)"
          : A.join(runtimes, " and ");
        return [{ packageName: owner.packageName, obligation }];
      });
      expect(
        R.map(
          A.groupBy(rows, (row) => row.obligation),
          A.map((row) => row.packageName)
        )
      ).toEqual(runtimeObligations);
      expect(runtimeObligations["bun and node"]).toContain("@beep/repo-cli");
    })
  );

  it.effect(
    "proves exact nonempty Bun and Node test-file parity for every eligible package",
    () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const root = path.resolve(import.meta.dirname, "../../../../..");
        const workspaces = yield* discoverWorkspacePackages(root, path);
        const workspaceOwners = yield* workspaceCoverageScopeOwners(root);
        const owners = A.filter(workspaceOwners, (owner) =>
          A.contains(nodeCoverageReplacesBunReplay, owner.packageName)
        );
        expect(A.map(owners, (owner) => owner.packageName)).toEqual(nodeCoverageReplacesBunReplay);
        mocks.plan.mockReturnValue(Effect.succeed(plan(owners)));
        const bunFiles = MutableHashMap.empty<string, ReadonlyArray<string>>();
        mocks.discover.mockImplementation((input: CapturedCommand) =>
          Effect.gen(function* () {
            if (!isCensus(input)) {
              expect(path.isAbsolute(input.command), input.command).toBe(true);
              return yield* nativeRunCaptured(input);
            }
            const receipt = yield* realCensus(input);
            const requests = yield* censusRequests(input);
            for (const [request, entry] of A.zip(requests, receipt.entries)) {
              if (receipt.testRuntime === "bun" && entry._tag === "listed")
                MutableHashMap.set(
                  bunFiles,
                  request.cwd,
                  A.sort(
                    A.map(entry.testFiles, (file) => path.relative(root, file)),
                    Order.String
                  )
                );
            }
            const output = yield* encodeCensusReceipt(receipt);
            return captured(output);
          })
        );
        for (const owner of owners) {
          expect(owner.hasCoverage, owner.packageName).toBe(true);
          const scripts = O.getOrUndefined(
            O.map(MutableHashMap.get(workspaces, owner.packageName), (entry) => entry.packageJson.scripts)
          );
          expect(scripts, owner.packageName).toMatchObject({
            test: "bun run beep:test",
            "beep:test": "bunx --bun vitest run",
            coverage: "bunx vitest run --coverage",
          });
        }
        yield* runCiCoverageComparison(root, options());
        const compared = mocks.compare.mock.calls[0]?.[1];
        assertDefined(compared);
        const invocations = A.flatMap(compared.expectedPartitions, (partition) => partition.packages);
        for (const owner of owners) {
          const selected = A.filter(invocations, (entry) => entry.packageName === owner.packageName);
          expect(selected, owner.packageName).toHaveLength(1);
          const invocation = selected[0];
          assertDefined(invocation);
          expect(invocation).toMatchObject({
            testRuntime: "node",
            provider: "v8",
            testOnly: false,
            continuationScripts: [],
            preparationCommands: [],
          });
          expect(invocation.expectedTestFiles.length).toBeGreaterThan(0);
          expect(O.getOrUndefined(MutableHashMap.get(bunFiles, path.join(root, owner.packagePath)))).toEqual(
            invocation.expectedTestFiles
          );
        }
        expect(mocks.run).not.toHaveBeenCalled();
      }),
    { timeout: 30_000 }
  );

  it.effect(
    "discovers the real legacy integration/config census, adds only disjoint Unit files and agrees with the producer's own listing",
    () =>
      Effect.gen(function* () {
        const entry = owner("@beep/mcpb-kit", "packages/tool");
        const { root, fs, path } = yield* fixture([entry]);
        const directory = path.join(root, entry.packagePath);
        yield* fs.makeDirectory(path.join(directory, "test/integration"), { recursive: true });
        for (const file of ["test/shared.test.ts", "test/unit-only.test.ts", "test/integration/repo.test.ts"]) {
          yield* fs.writeFileString(
            path.join(directory, file),
            'throw new Error("discovery must never execute tests");'
          );
        }
        yield* fs.writeFileString(
          path.join(directory, "vitest.config.ts"),
          'export default { test: { include: ["test/**/*.test.ts"], exclude: ["test/integration/**"] } };'
        );
        yield* fs.writeFileString(
          path.join(directory, "vitest.coverage.config.ts"),
          'export default { test: { include: ["test/shared.test.ts", "test/integration/*.test.ts"] } };'
        );
        const argument8 = path.join(directory, "package.json");
        const encoded8 = yield* encode({
          name: entry.packageName,
          scripts: {
            test: "bun run beep:test",
            "beep:test": "MODE=unit bunx --bun vitest run --exclude=test/integration/** && bun run test:lambda",
            "test:lambda": "bun --version",
            coverage: "bunx vitest run --config vitest.coverage.config.ts --coverage",
          },
        });
        yield* fs.writeFileString(argument8, encoded8);
        const vitest = path.resolve(import.meta.dirname, "../../../../../node_modules/vitest/vitest.mjs");
        mocks.discover.mockImplementation(discoverForReal(vitest));
        yield* runCiCoverageComparison(root, options());
        const compared = mocks.compare.mock.calls[0]?.[1];
        assertDefined(compared);
        const selected = A.flatMap(compared.expectedPartitions, (partition) => partition.packages);
        expect(A.map(selected, (invocation) => invocation.expectedTestFiles)).toEqual([
          ["packages/tool/test/integration/repo.test.ts", "packages/tool/test/shared.test.ts"],
          ["packages/tool/test/unit-only.test.ts"],
        ]);
        expect(
          A.makeEquivalence(S.toEquivalence(S.Struct({ runtime: S.String, provider: S.String, testOnly: S.Boolean })))(
            A.map(selected, (invocation) => ({
              runtime: invocation.testRuntime,
              provider: invocation.provider,
              testOnly: invocation.testOnly,
            })),
            [
              { runtime: "node", provider: "v8", testOnly: false },
              { runtime: "bun", provider: "istanbul", testOnly: true },
            ]
          )
        ).toBe(true);
        expect(selected[0]?.testCommand).toContain("vitest.coverage.config.ts");
        expect(selected[1]?.testEnvironment).toEqual({ MODE: "unit" });
        expect(selected[1]?.testCommand).toContain("--exclude=test/shared.test.ts");
        expect(A.map(selected, (invocation) => invocation.continuationScripts)).toEqual([[], ["test:lambda"]]);
        expect(mocks.run).not.toHaveBeenCalled();
        expect(mocks.write).not.toHaveBeenCalled();
        expect(A.some(recordedCommands(), (input) => input.command === "bunx")).toBe(false);
        yield* runCiCoveragePartition(root, options(), plan([entry]), unitProof(entry.packageName), undefined);
        expect(A.some(recordedCommands(), (input) => input.command === "bunx")).toBe(true);
        const sealed = mocks.write.mock.calls[0]?.[1];
        assertDefined(sealed);
        expect(sealed.packages).toEqual(selected);
      }),
    { timeout: 60_000 }
  );

  for (const [name, scripts] of R.toEntries({
    cycle: { coverage: "bun run first", first: "bun run coverage", expectedMessage: "Cyclic coverage script" },
    missing: { coverage: "bun run missing", expectedMessage: "canonical Vitest test script" },
    escaping: {
      coverage: "bun run --cwd node_modules/../outside build && bunx vitest run --coverage",
      expectedMessage: "Invalid preparation command",
    },
    shell: {
      coverage: "bun run --cwd node_modules/helper build; echo bypass && bunx vitest run --coverage",
      expectedMessage: "canonical Vitest test script",
    },
  })) {
    it.effect(`rejects ${name} coverage aliases or preparation before discovery`, () =>
      Effect.gen(function* () {
        const { expectedMessage, ...scriptFields } = scripts;
        const entry = owner("@beep/mcpb-kit", "packages/tool");
        const { root, fs, path } = yield* fixture([entry]);
        const argument9 = path.join(root, entry.packagePath, "package.json");
        const encoded9 = yield* encode({
          name: entry.packageName,
          scripts: { test: "bun run beep:test", "beep:test": "bunx --bun vitest run", ...scriptFields },
        });
        yield* fs.writeFileString(argument9, encoded9);
        const error = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
        expect(error._tag).toBe("CiCommandError");
        expect(error.message).toContain(expectedMessage);
        expect(mocks.discover).not.toHaveBeenCalled();
        expect(mocks.run).not.toHaveBeenCalled();
        expect(mocks.compare).not.toHaveBeenCalled();
      })
    );
  }

  for (const scenario of [
    {
      name: "mixed provider runtimes",
      coverage: "bunx --bun vitest run --coverage && bunx vitest run --coverage",
      message: "Mixed canonical coverage runtimes",
    },
    {
      name: "overlapping coverage invocations",
      coverage: "bunx vitest run --coverage && bunx vitest run --coverage",
      message: "Overlapping canonical coverage invocations",
    },
  ]) {
    it.effect(`rejects ${scenario.name} instead of merging incompatible or duplicate execution`, () =>
      Effect.gen(function* () {
        const entry = owner("@beep/mcpb-kit", "packages/tool");
        const { root, fs, path } = yield* fixture([entry]);
        const argument10 = path.join(root, entry.packagePath, "package.json");
        const encoded10 = yield* encode({
          name: entry.packageName,
          scripts: { test: "bun run beep:test", "beep:test": "bunx --bun vitest run", coverage: scenario.coverage },
        });
        yield* fs.writeFileString(argument10, encoded10);
        const failure = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
        expect(failure.message).toContain(scenario.message);
        expect(mocks.run).not.toHaveBeenCalled();
        expect(mocks.compare).not.toHaveBeenCalled();
      })
    );
  }

  it.effect("rejects a Unit-only rediscovery that still overlaps legacy tests", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/mcpb-kit", "packages/tool");
      const { root } = yield* fixture([entry]);
      mocks.discover.mockImplementation((input: CapturedCommand) =>
        answerCensus(input, (request) =>
          A.contains(request.argv, "--coverage") ? ["test/a.test.ts"] : ["test/a.test.ts", "test/b.test.ts"]
        )
      );
      const failure = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
      expect(failure.message).toContain("Disjoint unit coverage census differs");
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect("counts the sources of a Unit command whose tests the coverage command lists none of", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/mcpb-kit", "packages/tool");
      const { root, path } = yield* fixture([entry]);
      mocks.discover.mockImplementation((input: CapturedCommand) =>
        answerCensus(input, (request) => (A.contains(request.argv, "--coverage") ? [] : ["test/a.test.ts"]))
      );
      yield* runCiCoverageComparison(root, options());
      const compared = mocks.compare.mock.calls[0]?.[1];
      assertDefined(compared);
      const selected = A.flatMap(compared.expectedPartitions, (partition) => partition.packages);
      expect(A.map(selected, (invocation) => invocation.expectedTestFiles)).toEqual([
        [],
        ["packages/tool/test/a.test.ts"],
      ]);
      expect(compared.sourceCensus).toEqual({
        "@beep/mcpb-kit:0": [path.join(root, "packages/tool/src/v8.ts")],
        "@beep/mcpb-kit:1": [path.join(root, "packages/tool/src/istanbul.ts")],
      });
    })
  );

  it.effect("retains an explicitly Bun canonical provider for disjoint Unit additions", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/mcpb-kit", "packages/tool");
      const { root, fs, path } = yield* fixture([entry], "bunx --bun vitest run test/b.test.ts");
      const argument11 = path.join(root, entry.packagePath, "package.json");
      const encoded11 = yield* encode({
        name: entry.packageName,
        scripts: {
          test: "bun run beep:test",
          "beep:test": "bunx --bun vitest run test/b.test.ts",
          coverage: "bunx --bun vitest run test/a.test.ts --coverage",
        },
      });
      yield* fs.writeFileString(argument11, encoded11);
      yield* runCiCoverageComparison(root, options());
      const compared = mocks.compare.mock.calls[0]?.[1];
      assertDefined(compared);
      const selected = A.flatMap(compared.expectedPartitions, (partition) => partition.packages);
      expect(A.map(selected, (invocation) => invocation.expectedTestFiles)).toEqual([
        ["packages/tool/test/a.test.ts"],
        ["packages/tool/test/b.test.ts"],
      ]);
      expect(
        A.every(selected, (invocation) => invocation.testRuntime === "bun" && invocation.provider === "istanbul")
      ).toBe(true);
    })
  );

  it.effect("executes a single Bun coverage invocation with its attested config and environment", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/mcpb-kit", "packages/tool");
      const { root, fs, path } = yield* fixture([entry]);
      const argument12 = path.join(root, entry.packagePath, "package.json");
      const encoded12 = yield* encode({
        name: entry.packageName,
        scripts: {
          test: "bun run beep:test",
          "beep:test": "MODE=unit bunx --bun vitest run",
          coverage: "MODE=coverage bunx --bun vitest run --config coverage.config.ts --coverage",
        },
      });
      yield* fs.writeFileString(argument12, encoded12);
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: [entry.packageName],
      });
      const step = QualityTaskStep.make({
        label: "unit",
        command: "bunx",
        cwd: root,
        args: ["turbo", "run", `${entry.packageName}#test`, `--filter=${entry.packageName}`],
      });
      yield* runCiCoveragePartition(root, options(), plan([entry]), proof, step);
      expect(A.map(mocks.run.mock.calls, ([label]) => label)).toEqual([
        "ci:coverage:compound-prerequisites",
        "ci:test:@beep/mcpb-kit:0",
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(2, "ci:test:@beep/mcpb-kit:0", [
        expect.objectContaining({
          command: "bunx",
          args: expect.arrayContaining([
            "--bun",
            "vitest",
            "run",
            "--config",
            "coverage.config.ts",
            "--coverage.provider=istanbul",
          ]),
          env: expect.objectContaining({ MODE: "coverage", BEEP_COVERAGE_INVOCATION_ID: "0" }),
        }),
      ]);
      expect(mocks.write).toHaveBeenCalledWith(
        root,
        expect.objectContaining({
          packages: [
            expect.objectContaining({
              testEnvironment: { MODE: "coverage" },
              testRuntime: "bun",
              provider: "istanbul",
              testCommand: ["bunx", "--bun", "vitest", "run", "--config", "coverage.config.ts", "--coverage"],
            }),
          ],
        })
      );
    })
  );

  it.effect("stops before Vitest and sealing when a canonical preparation fails", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/infra", "infra");
      const { root, fs, path } = yield* fixture([entry]);
      const argument13 = path.join(root, entry.packagePath, "package.json");
      const encoded13 = yield* encode({
        name: entry.packageName,
        scripts: {
          test: "bun run beep:test",
          "beep:test": "bunx --bun vitest run",
          coverage: "bun run --cwd node_modules/helper build && bunx vitest run --coverage",
        },
      });
      yield* fs.writeFileString(argument13, encoded13);
      mocks.run.mockImplementation((label: string) =>
        Str.endsWith(":prepare")(label)
          ? Effect.fail(CiCommandError.make({ message: "Preparation failed" }))
          : Effect.void
      );
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: [entry.packageName],
      });
      const failure = yield* runCiCoveragePartition(root, options(), plan([entry]), proof, undefined).pipe(Effect.flip);
      expect(failure.message).toBe("Preparation failed");
      expect(mocks.run).toHaveBeenCalledTimes(2);
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  for (const scenario of [
    {
      name: "preparation",
      coverage: "bun run --cwd node_modules/helper build && bunx --bun vitest run --coverage",
      unit: "bunx --bun vitest run",
      labels: ["ci:coverage:compound-prerequisites", "ci:test:@beep/infra:0:prepare", "ci:test:@beep/infra:0"],
    },
    {
      name: "continuation",
      coverage: "bunx --bun vitest run --coverage",
      unit: "bunx --bun vitest run && bun run test:lambda",
      labels: ["ci:coverage:compound-prerequisites", "ci:test:@beep/infra:0", "ci:test:@beep/infra:0:test:lambda"],
    },
  ]) {
    it.effect(`preserves an explicit Bun coverage ${scenario.name} instead of routing it through ordinary Unit`, () =>
      Effect.gen(function* () {
        const entry = owner("@beep/infra", "infra");
        const { root, fs, path } = yield* fixture([entry], scenario.unit);
        const argument14 = path.join(root, "infra/package.json");
        const encoded14 = yield* encode({
          name: entry.packageName,
          scripts: {
            test: "bun run beep:test",
            "beep:test": scenario.unit,
            coverage: scenario.coverage,
            "test:lambda": "bun --version",
          },
        });
        yield* fs.writeFileString(argument14, encoded14);
        const proof = CiLanePartitionProof.make({
          laneId: "test-unit",
          partition: "unit-b",
          selectedTaskCount: 1,
          partitionTaskCount: 1,
          packages: [entry.packageName],
        });
        yield* runCiCoveragePartition(root, options(), plan([entry]), proof, undefined);
        expect(A.map(mocks.run.mock.calls, ([label]) => label)).toEqual(scenario.labels);
        expect(mocks.write).toHaveBeenCalledWith(
          root,
          expect.objectContaining({
            packages: [expect.objectContaining({ testRuntime: "bun", provider: "istanbul" })],
          })
        );
      })
    );
  }

  it.effect("runs compound commands once after dependency builds with isolated reports and runtime declarations", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/repo-utils", "packages/tool");
      const { root } = yield* fixture(
        [entry],
        "TESTCONTAINERS_RYUK_DISABLED=true bunx --bun vitest run --exclude=test/TsNativeApi.test.ts && bunx vitest run test/TsNativeApi.test.ts"
      );
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 2,
        partitionTaskCount: 2,
        packages: [entry.packageName, "@beep/other"],
        shard: CiLanePartitionShard.make({ index: 1, total: 2 }),
      });
      const step = QualityTaskStep.make({
        label: "unit",
        command: "bunx",
        cwd: root,
        args: [
          "turbo",
          "run",
          `${entry.packageName}#test`,
          "@beep/other#test",
          `--filter=${entry.packageName}`,
          "--filter=@beep/other",
          "--",
          "--coverage",
        ],
      });
      yield* runCiCoveragePartition(root, options(), plan([entry]), proof, step);
      expect(mocks.run).toHaveBeenCalledTimes(4);
      expect(mocks.run).toHaveBeenNthCalledWith(1, "unit", [
        expect.objectContaining({ args: expect.arrayContaining(["@beep/other#test", "--filter=@beep/other"]) }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(1, "unit", [
        expect.objectContaining({
          args: expect.not.arrayContaining([`${entry.packageName}#test`, `--filter=${entry.packageName}`]),
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(2, "ci:coverage:compound-prerequisites", [
        expect.objectContaining({
          args: ["turbo", "run", "build", `--filter=${entry.packageName}^...`, "--concurrency=2"],
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(3, `ci:test:${entry.packageName}:0`, [
        expect.objectContaining({
          args: expect.arrayContaining([
            "vitest",
            "run",
            "--coverage.provider=custom",
            "--exclude=test/TsNativeApi.test.ts",
            "--coverage.reportsDirectory=coverage/invocation-0",
            "--outputFile=coverage/invocation-0/unit-results.json",
          ]),
          env: expect.objectContaining({
            TESTCONTAINERS_RYUK_DISABLED: "true",
            BEEP_COVERAGE_INVOCATION_ID: "0",
            BEEP_COVERAGE_RUNTIME_RECEIPT: "coverage/invocation-0/runtime.json",
          }),
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(4, `ci:test:${entry.packageName}:1`, [
        expect.objectContaining({
          args: expect.arrayContaining([
            "vitest",
            "run",
            "test/TsNativeApi.test.ts",
            "--coverage.reportsDirectory=coverage/invocation-1",
            "--outputFile=coverage/invocation-1/unit-results.json",
          ]),
          env: expect.objectContaining({
            BEEP_COVERAGE_INVOCATION_ID: "1",
            BEEP_COVERAGE_RUNTIME_RECEIPT: "coverage/invocation-1/runtime.json",
          }),
        }),
      ]);
      expect(mocks.run).toHaveBeenNthCalledWith(4, `ci:test:${entry.packageName}:1`, [
        expect.objectContaining({ args: expect.not.arrayContaining(["--bun", "&&"]) }),
      ]);
      expect(mocks.write).toHaveBeenCalledWith(
        root,
        expect.objectContaining({
          packages: [
            expect.objectContaining({
              invocationId: "0",
              testRuntime: "node",
              provider: "v8",
              testRuntimeVersion: coverageNodeVersion,
              testEnvironment: { TESTCONTAINERS_RYUK_DISABLED: "true" },
            }),
            expect.objectContaining({
              invocationId: "1",
              testRuntime: "node",
              testRuntimeVersion: coverageNodeVersion,
              testEnvironment: {},
            }),
          ],
        })
      );
    })
  );
  const outsidePlanProof = (...packageNames: ReadonlyArray<string>) =>
    CiLanePartitionProof.make({
      laneId: "test-unit",
      partition: "repo-cli-4",
      selectedTaskCount: A.length(packageNames),
      partitionTaskCount: A.length(packageNames),
      packages: packageNames,
      shard: CiLanePartitionShard.make({ index: 4, total: 9 }),
    });
  const outsidePlanStep = (root: string, ...packageNames: ReadonlyArray<string>) =>
    QualityTaskStep.make({
      label: "ci:test-unit:repo-cli-4",
      command: "bunx",
      cwd: root,
      args: [
        "turbo",
        "run",
        ...A.map(packageNames, (name) => `${name}#test`),
        ...A.map(packageNames, (name) => `--filter=${name}`),
        "--force",
        "--",
        "--coverage",
        "--shard=4/9",
      ],
    });

  it.effect("starts a package's next segment only after its previous segment completes", () =>
    Effect.gen(function* () {
      const law = owner("@beep/law-practice-server", "packages/law");
      const other = owner("@beep/law-practice-client", "packages/client");
      const { root } = yield* fixture(
        [law, other],
        "bunx --bun vitest run --passWithNoTests --exclude=test/boundary.test.ts && BEEP_GATE_CONTINUES=1 bunx vitest run test/boundary.test.ts"
      );
      const timeline: Array<string> = [];
      mocks.run.mockImplementation((label: string) =>
        Effect.sync(() => timeline.push(`start ${label}`)).pipe(
          Effect.andThen(Effect.yieldNow),
          Effect.andThen(Effect.yieldNow),
          Effect.andThen(Effect.sync(() => timeline.push(`end ${label}`)))
        )
      );
      yield* runCiCoveragePartition(
        root,
        options(),
        plan([]),
        outsidePlanProof(law.packageName, other.packageName),
        outsidePlanStep(root, law.packageName, other.packageName)
      );
      const at = (event: string) =>
        O.getOrElse(
          A.findFirstIndex(timeline, (entry) => entry === event),
          () => -1
        );
      for (const name of [law.packageName, other.packageName]) {
        expect(at(`end ci:test:${name}:0`)).toBeGreaterThanOrEqual(0);
        expect(at(`start ci:test:${name}:1`)).toBeGreaterThan(at(`end ci:test:${name}:0`));
      }
      expect(at(`start ci:test:${other.packageName}:0`)).toBeLessThan(at(`end ci:test:${law.packageName}:0`));
    })
  );

  it.effect(
    "gives every segment of a compound script the shard and coverage arguments when the plan leaves it out",
    () =>
      Effect.gen(function* () {
        const entry = owner("@beep/law-practice-server", "packages/law");
        const { root } = yield* fixture(
          [entry],
          "bunx --bun vitest run --passWithNoTests --exclude=test/boundary.test.ts && BEEP_GATE_CONTINUES=1 bunx vitest run test/boundary.test.ts"
        );
        yield* runCiCoveragePartition(
          root,
          options(),
          plan([]),
          outsidePlanProof(entry.packageName),
          outsidePlanStep(root, entry.packageName)
        );
        const labels = A.map(mocks.run.mock.calls, ([label]) => label);
        expect(labels).toEqual([
          "ci:coverage:compound-prerequisites",
          `ci:test:${entry.packageName}:0`,
          `ci:test:${entry.packageName}:1`,
        ]);
        for (const segment of ["0", "1"]) {
          expect(mocks.run).toHaveBeenCalledWith(`ci:test:${entry.packageName}:${segment}`, [
            expect.objectContaining({ args: expect.arrayContaining(["--coverage", "--shard=4/9"]) }),
          ]);
        }
        expect(mocks.verify).toHaveBeenCalledTimes(2);
        expect(mocks.write).toHaveBeenCalledWith(
          root,
          expect.objectContaining({
            partitionId: "repo-cli-4",
            packages: [],
            unsealedRuns: [
              expect.objectContaining({ actualTestFiles: [] }),
              expect.objectContaining({ actualTestFiles: [] }),
            ],
          })
        );
      })
  );

  it.effect("runs a single-segment script outside the plan as one sharded invocation", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/law-practice-server", "packages/law");
      const { root } = yield* fixture([entry], "bunx --bun vitest run --passWithNoTests");
      yield* runCiCoveragePartition(
        root,
        options(),
        plan([]),
        outsidePlanProof(entry.packageName),
        outsidePlanStep(root, entry.packageName)
      );
      const labels = A.map(mocks.run.mock.calls, ([label]) => label);
      expect(labels).toEqual(["ci:coverage:compound-prerequisites", `ci:test:${entry.packageName}:0`]);
      expect(mocks.run).toHaveBeenCalledWith(`ci:test:${entry.packageName}:0`, [
        expect.objectContaining({
          args: expect.arrayContaining(["vitest", "run", "--passWithNoTests", "--coverage", "--shard=4/9"]),
        }),
      ]);
      expect(mocks.verify).toHaveBeenCalledTimes(1);
    })
  );

  it.effect("records an unsharded run outside the plan without a shard", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/law-practice-server", "packages/law");
      const { root } = yield* fixture([entry], "bunx --bun vitest run --passWithNoTests");
      const step = outsidePlanStep(root, entry.packageName);
      yield* runCiCoveragePartition(
        root,
        options(),
        plan([]),
        CiLanePartitionProof.make({
          laneId: "test-unit",
          partition: "law-practice",
          selectedTaskCount: 1,
          partitionTaskCount: 1,
          packages: [entry.packageName],
        }),
        QualityTaskStep.make({ ...step, args: A.filter(step.args, (arg) => arg !== "--shard=4/9") })
      );
      expect(mocks.run).toHaveBeenCalledWith(`ci:test:${entry.packageName}:0`, [
        expect.objectContaining({ args: expect.not.arrayContaining(["--shard=4/9"]) }),
      ]);
      expect(mocks.write).toHaveBeenCalledWith(
        root,
        expect.objectContaining({
          packages: [],
          unsealedRuns: [
            expect.objectContaining({ selection: expect.not.objectContaining({ shard: expect.anything() }) }),
          ],
        })
      );
    })
  );

  it.effect("refuses an undivided compound script before any test runs", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/law-practice-server", "packages/law");
      const { root, fs, path } = yield* fixture(
        [entry],
        "bunx --bun vitest run --exclude=test/boundary.test.ts && bunx vitest run test/boundary.test.ts"
      );
      const manifest = yield* encode({
        name: entry.packageName,
        version: "0.0.0",
        scripts: {
          "beep:test": "bunx --bun vitest run --exclude=test/boundary.test.ts && bunx vitest run test/boundary.test.ts",
          test: "bun run beep:test",
        },
      });
      yield* fs.writeFileString(path.join(root, entry.packagePath, "package.json"), manifest);
      const error = yield* Effect.flip(
        runCiCoveragePartition(
          root,
          options(),
          plan([]),
          outsidePlanProof(entry.packageName),
          outsidePlanStep(root, entry.packageName)
        )
      );
      expect(error.message).toContain("reach only the last segment of a compound beep:test");
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  it.effect("stops a compound chain after failure and never seals partial coverage", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/repo-utils", "packages/tool");
      const { root } = yield* fixture(
        [entry],
        "bunx --bun vitest run --exclude=test/TsNativeApi.test.ts && bunx vitest run test/TsNativeApi.test.ts"
      );
      mocks.run.mockImplementation((label: string) =>
        label === `ci:test:${entry.packageName}:0`
          ? Effect.fail(CiCommandError.make({ message: "first invocation failed" }))
          : Effect.void
      );
      const proof = CiLanePartitionProof.make({
        laneId: "test-unit",
        partition: "unit-b",
        selectedTaskCount: 1,
        partitionTaskCount: 1,
        packages: [entry.packageName],
      });
      const step = QualityTaskStep.make({
        label: "unit",
        command: "bunx",
        cwd: root,
        args: ["turbo", "run", `${entry.packageName}#test`],
      });
      const failure = yield* runCiCoveragePartition(root, options(), plan([entry]), proof, step).pipe(Effect.flip);
      expect(failure.message).toBe("first invocation failed");
      expect(mocks.run).toHaveBeenCalledTimes(2);
      expect(mocks.write).not.toHaveBeenCalled();
    })
  );

  it.effect("keeps optional JSON output switch last so a positional test filter cannot become an output path", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/mcpb-kit", "packages/tool");
      const { root } = yield* fixture([entry], "bunx vitest run test/TsNativeApi.test.ts");
      yield* runCiCoverageComparison(root, options());
      expect(mocks.run).not.toHaveBeenCalled();
      const requests = yield* recordedCensusRequests();
      expect(A.map(requests, (request) => request.argv)).toEqual([
        ["vitest", "run", "test/TsNativeApi.test.ts", "--coverage"],
        ["vitest", "run", "test/TsNativeApi.test.ts"],
      ]);
      mocks.discover.mockClear();
      yield* runCiCoveragePartition(root, options(), plan([entry]), unitProof(entry.packageName), undefined);
      expect(mocks.discover).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          args: ["vitest", "list", "--filesOnly", "test/TsNativeApi.test.ts", "--coverage", "--json"],
        })
      );
    })
  );

  for (const scenario of [
    {
      name: "Bun coverage instead of canonical Node",
      unit: "bunx --bun vitest run",
      coverage: "bunx --bun vitest run --coverage",
    },
    {
      name: "different test arguments",
      unit: "bunx --bun vitest run --exclude=test/a.test.ts",
      coverage: "bunx vitest run --coverage",
    },
    {
      name: "different package environment",
      unit: "MODE=a bunx --bun vitest run",
      coverage: "MODE=b bunx vitest run --coverage",
    },
    {
      name: "multiple coverage commands",
      unit: "bunx --bun vitest run",
      coverage: "bunx vitest run --coverage && bunx vitest run --coverage",
    },
    {
      name: "multiple canonical unit commands",
      unit: "bunx --bun vitest run && bunx --bun vitest run",
      coverage: "bunx vitest run --coverage",
    },
  ])
    it.effect(`refuses CLI provider migration with ${scenario.name}`, () =>
      Effect.gen(function* () {
        const { root, fs, path } = yield* fixture();
        const argument15 = path.join(root, "packages/tool/package.json");
        const encoded15 = yield* encode({
          name: "@beep/repo-cli",
          version: "0.0.0",
          scripts: { test: "bun run beep:test", "beep:test": scenario.unit, coverage: scenario.coverage },
        });
        yield* fs.writeFileString(argument15, encoded15);
        const failure = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
        expect(failure.message).toContain("CLI coverage must preserve");
        expect(mocks.discover).not.toHaveBeenCalled();
        expect(mocks.compare).not.toHaveBeenCalled();
      })
    );
  it.effect("refuses runtime-dependent CLI test census differences even with equivalent literal arguments", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture();
      mocks.discover.mockImplementation((input: CapturedCommand) =>
        answerCensus(input, () => [input.command === "bun" ? "test/bun-only.test.ts" : "test/a.test.ts"])
      );
      const failure = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
      expect(failure.message).toContain("CLI coverage test census differs");
      expect(mocks.run).not.toHaveBeenCalled();
      expect(mocks.compare).not.toHaveBeenCalled();
    })
  );

  it.effect("expands the Epistemic coverage glob into eight canonical tests with no Unit extras", () =>
    Effect.gen(function* () {
      const entry = owner("@beep/epistemic-server", "packages/tool");
      const { root, fs, path } = yield* fixture([entry]);
      const directory = path.join(root, entry.packagePath);
      const names = [
        "BoundedShaclValidator",
        "ContradictionTriage.observability",
        "EpistemicRepositoryDriverFailure.pglite",
        "EpistemicServer",
        "GovernedEgress",
        "GovernedTierGate",
        "IdentityShaclProjection.e2e",
      ];
      const files = A.map(names, (name) => `test/${name}.test.ts`);
      const integration = "test/integration/ContradictionTriage.pglite.test.ts";
      yield* fs.makeDirectory(path.join(directory, "test/integration"), { recursive: true });
      for (const file of [...files, integration]) {
        yield* fs.writeFileString(path.join(directory, file), 'throw new Error("discovery must never execute tests");');
      }
      const argument16 = path.join(directory, "package.json");
      const encoded16 = yield* encode({
        name: entry.packageName,
        version: "0.0.0",
        scripts: {
          test: "bun run beep:test",
          "beep:test": "bunx --bun vitest run test/*.test.ts",
          coverage: `bunx vitest run --coverage test/*.test.ts ${integration}`,
        },
      });
      yield* fs.writeFileString(argument16, encoded16);
      yield* fs.writeFileString(
        path.join(directory, "vitest.config.ts"),
        'export default { test: { include: ["test/**/*.test.ts"] } };'
      );
      const vitest = path.resolve(import.meta.dirname, "../../../../../node_modules/vitest/vitest.mjs");
      mocks.discover.mockImplementation(discoverForReal(vitest));
      yield* runCiCoverageComparison(root, options());
      const compared = mocks.compare.mock.calls[0]?.[1];
      assertDefined(compared);
      const packages = A.flatMap(compared.expectedPartitions, (partition) => partition.packages);
      expect(packages).toHaveLength(1);
      expect(packages[0]?.testOnly).toBe(false);
      expect(packages[0]?.expectedTestFiles).toHaveLength(8);
      expect(packages[0]?.testCommand).toEqual(["bunx", "vitest", "run", "--coverage", ...files, integration]);
      const requests = yield* recordedCensusRequests();
      expect(requests).toHaveLength(2);
      for (const request of requests) expect(request.argv).not.toContain("test/*.test.ts");
    })
  );
  A.forEach(
    [
      { word: "'test/*.test.ts'", expected: "test/*.test.ts" },
      { word: '"test/*.test.ts"', expected: "test/*.test.ts" },
      { word: "test/\\*.test.ts", expected: "test/*.test.ts" },
      { word: "missing/*.test.ts", expected: "missing/*.test.ts" },
      { word: "--exclude=test/*.test.ts", expected: "--exclude=test/*.test.ts" },
    ],
    (scenario) =>
      it.effect(`preserves canonical literal argument ${scenario.word}`, () =>
        Effect.gen(function* () {
          const { root, fs, path } = yield* fixture([owner("@beep/example")], `bunx vitest run ${scenario.word}`);
          yield* fs.makeDirectory(path.join(root, "packages/tool/test"), { recursive: true });
          yield* fs.writeFileString(path.join(root, "packages/tool/test/present.test.ts"), "");
          yield* runCiCoverageComparison(root, options());
          const requests = yield* recordedCensusRequests();
          expect(requests).toHaveLength(2);
          for (const request of requests) expect(request.argv).toContain(scenario.expected);
        })
      )
  );

  it.effect("expands sorted pathname matches containing spaces into separate arguments", () =>
    Effect.gen(function* () {
      const { root, fs, path } = yield* fixture([owner("@beep/example")], "bunx vitest run test/*.test.ts");
      yield* fs.makeDirectory(path.join(root, "packages/tool/test"), { recursive: true });
      for (const name of ["z last", "a first"]) {
        yield* fs.writeFileString(path.join(root, `packages/tool/test/${name}.test.ts`), "");
      }
      const argument17 = path.join(root, "packages/tool/package.json");
      const encoded17 = yield* encode({
        name: "@beep/example",
        scripts: {
          test: "bun run beep:test",
          "beep:test": "bunx vitest run test/*.test.ts",
          coverage: "bunx vitest run --coverage test/*.test.ts",
          "shell-contract": "printf '<%s>\\n' test/*.test.ts",
        },
      });
      yield* fs.writeFileString(argument17, encoded17);
      const shell = yield* nativeRunCaptured({
        command: "bun",
        args: ["run", "--silent", "shell-contract"],
        cwd: path.join(root, "packages/tool"),
        source: "stdout",
        trim: true,
      });
      expect(shell.exitCode).toBe(0);
      expect(shell.output).toBe("<test/a first.test.ts>\n<test/z last.test.ts>");
      yield* runCiCoverageComparison(root, options());
      const requests = yield* recordedCensusRequests();
      expect(A.map(requests, (request) => request.argv)).toEqual([
        ["vitest", "run", "--coverage", "test/a first.test.ts", "test/z last.test.ts"],
        ["vitest", "run", "test/a first.test.ts", "test/z last.test.ts"],
      ]);
    })
  );
  A.forEach(
    [
      "../*.test.ts",
      "/tmp/*.test.ts",
      "node_modules/*.test.ts",
      "test/**/*.test.ts",
      "test/?.test.ts",
      "test/[a].test.ts",
      "test/space\\ dir/*.test.ts",
      "test/\\*/*.test.ts",
    ],
    (pattern) =>
      it.effect(`refuses unsupported or escaping pathname pattern ${pattern}`, () =>
        Effect.gen(function* () {
          const { root } = yield* fixture([owner("@beep/example")], `bunx vitest run ${pattern}`);
          const failure = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
          expect(failure.message).toMatch(/pathname pattern/u);
          expect(mocks.discover).not.toHaveBeenCalled();
        })
      )
  );

  it.effect("reports filesystem pathname enumeration failures before test discovery", () =>
    Effect.gen(function* () {
      const { root, fs, path } = yield* fixture([owner("@beep/example")], "bunx vitest run test/*.test.ts");
      const failure = yield* fs.readFileString(path.join(root, "missing-file")).pipe(Effect.flip);
      vi.spyOn(fs, "glob").mockReturnValueOnce(Effect.fail(failure));
      const error = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
      expect(error.message).toContain("Failed to expand test/*.test.ts");
      expect(mocks.discover).not.toHaveBeenCalled();
    })
  );

  const scriptVariants = [
    { name: "identity Node", script: "bunx vitest run", runtimes: [false], env: {} },
    { name: "app Bun", script: "bunx --bun vitest run", runtimes: [true], env: {} },
    { name: "library Bun", script: "bunx --bun vitest run --passWithNoTests", runtimes: [true], env: {} },
    {
      name: "excluded integration",
      script: "bunx --bun vitest run --exclude=test/integration/**",
      runtimes: [true],
      env: {},
    },
    {
      name: "default library",
      script: "bunx --bun vitest run --passWithNoTests --exclude=test/integration/**",
      runtimes: [true],
      env: {},
    },
    {
      name: "drizzle and postgres environment",
      script: "TESTCONTAINERS_RYUK_DISABLED=true bunx --bun vitest run --passWithNoTests --exclude=test/integration/**",
      runtimes: [true],
      env: { TESTCONTAINERS_RYUK_DISABLED: "true" },
    },
    {
      name: "multiple literal assignments",
      script: "FIRST=one SECOND=two bunx --bun vitest run",
      runtimes: [true],
      env: { FIRST: "one", SECOND: "two" },
    },
    {
      name: "repo-utils split runtime",
      script: "bunx --bun vitest run --exclude=test/TsNativeApi.test.ts && bunx vitest run test/TsNativeApi.test.ts",
      runtimes: [true, false],
      env: {},
    },
    {
      name: "effect-drizzle split runtime",
      script:
        "bunx --bun vitest run --passWithNoTests --exclude=test/integration/** --exclude=test/import-boundary.test.ts && bunx vitest run test/import-boundary.test.ts",
      runtimes: [true, false],
      env: {},
    },
  ];
  for (const variant of scriptVariants) {
    it.effect(`discovers ${variant.name} unit census while preserving canonical coverage runtime without a shell`, () =>
      Effect.gen(function* () {
        const entry = owner("@beep/mcpb-kit", "packages/tool");
        const { root } = yield* fixture([entry], variant.script);
        yield* runCiCoverageComparison(root, options());
        for (const bun of variant.runtimes) {
          expect(mocks.discover).toHaveBeenCalledWith(
            expect.objectContaining({
              command: bun ? "bun" : "node",
              args: expect.arrayContaining(["--input-type=module", "--eval", "--"]),
              env: expect.objectContaining(variant.env),
              extendEnv: true,
            })
          );
        }
        const compared = mocks.compare.mock.calls[0]?.[1];
        assertDefined(compared);
        const selected = A.flatMap(compared.expectedPartitions, (partition) => partition.packages);
        expect(selected.length).toBeGreaterThan(0);
        expect(
          A.every(selected, (invocation) => invocation.testRuntime === "node" && invocation.provider === "v8")
        ).toBe(true);
        expect(mocks.run).not.toHaveBeenCalled();
        yield* runCiCoveragePartition(root, options(), plan([entry]), unitProof(entry.packageName), undefined);
        for (const bun of variant.runtimes) {
          expect(mocks.discover).toHaveBeenCalledWith(
            expect.objectContaining({
              command: "bunx",
              args: expect.arrayContaining(
                bun ? ["--bun", "vitest", "list", "--filesOnly", "--json"] : ["vitest", "list", "--filesOnly", "--json"]
              ),
              env: expect.objectContaining(variant.env),
              extendEnv: true,
            })
          );
        }
        const sealed = mocks.write.mock.calls[0]?.[1];
        assertDefined(sealed);
        expect(sealed.packages).toEqual(selected);
      })
    );
  }
  for (const invalidVersion of [
    { output: "", exitCode: 0, truncated: false },
    { output: "1.4.3", exitCode: 1, truncated: false },
    { output: "1.4.3", exitCode: 0, truncated: true },
  ]) {
    it.effect(
      `refuses invalid runtime provenance ${Result.getOrThrowWith(S.encodeUnknownResult(UnknownJson)(invalidVersion), identityFunction)}`,
      () =>
        Effect.gen(function* () {
          const entry = owner();
          const { root } = yield* fixture([entry]);
          mocks.discover.mockImplementation(({ command }: CapturedCommand) =>
            Effect.succeed(command === "bunx" ? captured("[]") : invalidVersion)
          );
          const failure = yield* runCiCoveragePartition(
            root,
            options(),
            plan([entry]),
            unitProof(entry.packageName),
            undefined
          ).pipe(Effect.flip);
          expect(failure.message).toContain("Invalid test runtime version");
          expect(mocks.write).not.toHaveBeenCalled();
          expect(mocks.run).not.toHaveBeenCalled();
        })
    );
  }

  for (const script of [
    "bunx vitest run; echo unsafe",
    'bunx vitest run "test/"*.test.ts',
    "bunx vitest run `echo unsafe`",
    "bunx vitest run > output",
    "bunx vitest run 'unterminated",
    "TOKEN=$(echo unsafe) bunx vitest run",
    "bunx vitest run | other",
    "bunx vitest run && custom-test-command",
    "bunx vitest run && bun run --help",
    "bunx vitest run && bun run --",
    "bunx vitest runner",
    "bunx --bun vitest run --flag=$VALUE",
  ]) {
    it.effect(`refuses shell evaluation or noncanonical invocation: ${script}`, () =>
      Effect.gen(function* () {
        const { root } = yield* fixture([owner()], script);
        const failure = yield* runCiCoverageComparison(root, options()).pipe(Effect.flip);
        expect(failure.message).toContain("canonical Vitest test script");
        expect(mocks.discover).not.toHaveBeenCalled();
        expect(mocks.run).not.toHaveBeenCalled();
      })
    );
  }

  it.effect("refuses a noncanonical command rather than guessing its test inventory", () =>
    Effect.gen(function* () {
      const { root } = yield* fixture([owner()], "custom-test-command");
      const error = yield* Effect.flip(runCiCoverageComparison(root, options()));
      expect(error.message).toContain("canonical Vitest test script");
      expect(mocks.discover).not.toHaveBeenCalled();
    })
  );
});

it("sizes the census from the host's cores and its memory limit before installed memory, and always runs one process", () => {
  const bytes = (gibibytes: number | undefined) => () => (gibibytes === undefined ? undefined : gibibytes * 1024 ** 3);
  const width = (cores: number, installed: number | undefined, limit?: number) =>
    CoverageCensus.coverageCensusWidth({
      cores,
      memory: { constrainedMemoryBytes: bytes(limit), totalMemoryBytes: bytes(installed), residentBytes: () => 0 },
    });
  expect([width(4, 16), width(2, 16), width(16, 7), width(4, 1)]).toEqual([4, 2, 3, 1]);
  expect([width(16, 64, 7), width(4, 16, 16), width(4, undefined, 6), width(4, undefined)]).toEqual([3, 4, 3, 1]);
});
