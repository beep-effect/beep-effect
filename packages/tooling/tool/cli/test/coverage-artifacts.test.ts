import * as NodeCrypto from "@effect/platform-node/NodeCrypto"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { afterEach, describe, expect, it, vi } from "@effect/vitest"
import { assertDefined } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import { constant, pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Struct from "effect/Struct"

import { createInstrumenter } from "@vitest/istanbul-lib-instrument"
import convertV8 from "ast-v8-to-istanbul"
import { ts } from "ts-morph"
import { parse } from "vite"

import { Git } from "@beep/git/Git"
import { manifestParser } from "@beep/repo-cli-kit/ManifestRead"
import { StepExec } from "@beep/repo-cli/test/PackageScripts"
import type { CoverageDiagnostic } from "@beep/repo-cli/test/Quality"
import {
  CoverageDiagnostics,
  CoveragePackageArtifact,
  CoverageProducerCompareOptions,
  CoverageProducerIdentity,
  CoverageProducerManifest,
  CoverageProducerPackage,
  CoverageProducerPartition,
  CoverageProducerWriteOptions,
  CoverageRawFile,
  CoverageRegressionBaseline,
  CoverageRuntimeReceipt,
  CoverageUnsealedRun,
  collectCoverageProducerArtifacts,
  compareCoverageProducerArtifacts,
  discoverCoverageArtifactSources,
  resolveCoverageProducerIdentity,
  verifyCoverageInvocationRun,
  verifyLockRepair,
  verifyLockViolation,
  verifyNightlyModelResults,
  writeCoverageProducerArtifact
} from "@beep/repo-cli/test/Quality"
import { sha256Hex } from "@beep/repo-utils/Sha256Hex"
import { currentHostPlatform } from "@beep/utils"

import { hostNodeExecutable } from "./helpers/native-node.ts"
import { CoverageDiscoveryReplayLayer } from "./support/CoverageDiscoveryReplay.ts"
import { fixtureDefect } from "./support/RepoCliFixture.ts"

class CoverageArtifactsTestOperationError extends S.TaggedError<
  CoverageArtifactsTestOperationError,
  { readonly brand: unique symbol }
>()(
  "CoverageArtifactsTestOperationError",
  { cause: S.Defect({ includeStack: true }) },
  { description: "A failed external operation in coverage-artifacts.test.ts." }
) {}

const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer))

const nativeTestRuntime = process.versions.bun === undefined ? "node" : "bun"
const nativeTestVersion = process.versions.bun ?? process.versions.node

const runtimeVersions = (bun: string | undefined) =>
  vi.stubGlobal(
    "process",
    new Proxy(process, {
      get: (target, key, receiver) =>
        key === "versions"
          ? new Proxy(target.versions, {
              get: (versions, versionKey, versionReceiver) =>
                versionKey === "bun" ? bun : Reflect.get(versions, versionKey, versionReceiver)
            })
          : Reflect.get(target, key, receiver)
    })
  )
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const encode = S.encodeEffect(S.fromJsonString(S.Unknown))
const decodeManifest = S.decodeUnknownEffect(S.fromJsonString(CoverageProducerManifest))
const packagePath = "packages/example"
const chooseSource = "export const choose = (flag: boolean) => flag ? 1 : 2;\n"

class CoverageRepositoryTemplate extends Context.Service<
  CoverageRepositoryTemplate,
  { readonly root: string; readonly head: string }
>()("@beep/repo-cli/test/coverage-artifacts.test/CoverageRepositoryTemplate") {}

const loadNativeProviderBeforeAnyRuntimeStub = (root: string) => discoverCoverageArtifactSources(root, packagePath)

const CoverageRepositoryTemplateLive = Layer.effect(
  CoverageRepositoryTemplate,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "coverage-artifacts-template-" })
    const packageRoot = path.join(root, packagePath)
    yield* fs.makeDirectory(path.join(packageRoot, "src"), { recursive: true })
    yield* fs.makeDirectory(path.join(packageRoot, "coverage"), { recursive: true })
    yield* fs.writeFileString(
      path.join(root, "package.json"),
      '{"name":"@beep/fixture-root","private":true,"workspaces":["packages/*"]}'
    )
    yield* fs.writeFileString(
      path.join(packageRoot, "package.json"),
      '{"name":"@beep/example","type":"module","scripts":{"coverage":"vitest run --coverage"}}'
    )
    yield* fs.writeFileString(
      path.join(packageRoot, "vitest.config.ts"),
      'export default { test: { coverage: { include: ["src/**/*.ts"], exclude: ["src/excluded.ts"] } } }'
    )
    yield* fs.writeFileString(path.join(packageRoot, "src/choose.ts"), chooseSource)
    yield* fs.writeFileString(path.join(packageRoot, "src/index.ts"), 'export { choose } from "./choose.js";\n')
    yield* fs.writeFileString(path.join(packageRoot, "src/excluded.ts"), "export const excluded = 1;\n")
    const git = yield* StepExec.runCaptured({ command: "git", args: ["init", "--quiet"], cwd: root })
    expect(git.exitCode).toBe(0)
    yield* fs.makeDirectory(path.join(root, "vendor/alchemy"), { recursive: true })
    yield* fs.writeFileString(path.join(root, "vendor/alchemy/sources.json"), "{}")
    yield* fs.writeFileString(path.join(root, "bun.lock"), "{}")
    yield* fs.makeDirectory(path.join(root, "patches"))
    yield* fs.writeFileString(path.join(root, "patches/domain.patch"), "patch")
    yield* fs.writeFileString(path.join(root, "vitest.solver.setup.ts"), "export {}")
    const staged = yield* StepExec.runCaptured({
      command: "git",
      args: ["add", "packages", "bun.lock", "vendor/alchemy", "package.json", "patches", "vitest.solver.setup.ts"],
      cwd: root
    })
    expect(staged.exitCode).toBe(0)
    const commit = yield* StepExec.runCaptured({
      command: "git",
      args: [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "commit",
        "--allow-empty",
        "--no-gpg-sign",
        "-m",
        "fixture"
      ],
      cwd: root
    })
    expect(commit.exitCode).toBe(0)
    const head = yield* StepExec.runCaptured({ command: "git", args: ["rev-parse", "HEAD"], cwd: root })
    yield* loadNativeProviderBeforeAnyRuntimeStub(root)
    return { root, head: Str.trim(head.output) }
  })
)

const fixture = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const template = yield* CoverageRepositoryTemplate
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "coverage-artifacts-" })
  const root = path.join(directory, "repository")
  yield* fs.copy(template.root, root)
  const packageRoot = path.join(root, packagePath)
  const encoded1 = yield* encode(["@beep/example"])
  const identity = CoverageProducerIdentity.make({
    executionSha: template.head,
    baseSha: template.head,
    runId: "123",
    runAttempt: 1,
    scopeDigest: yield* sha256Hex(encoded1)
  })
  const tests = [`${packagePath}/test/one.test.ts`, `${packagePath}/test/two.test.ts`]
  const instrumenter = createInstrumenter({ esModules: true })
  const { outputText } = ts.transpileModule(chooseSource, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext }
  })
  instrumenter.instrumentSync(outputText, path.join(packageRoot, "src/choose.ts"))
  const raw = instrumenter.lastFileCoverage()
  if (raw === null || raw === undefined) {
    return yield* fixtureDefect("Fixture instrumentation produced no coverage map")
  }
  runtimeVersions(process.versions.bun ?? "fixture-bun")
  const selection = (index: number) =>
    CoverageProducerPackage.make({
      packageName: "@beep/example",
      packagePath,
      expectedTestFiles: tests,
      testReportPath: "coverage/unit-results.json",
      testRuntime: nativeTestRuntime,
      testRuntimeVersion: nativeTestVersion,
      shard: { index, total: 2 }
    })
  const write = Effect.fnUntraced(function* (
    index: number,
    includeBarrel?: boolean,
    runAttempt = 1,
    unsealedRuns: ReadonlyArray<CoverageUnsealedRun> = []
  ) {
    const coverage = {
      ...raw,
      s: R.map(raw.s, () => 1),
      f: R.map(raw.f, () => 1),
      b: R.map(raw.b, (hits) => A.map(hits, (_, branch) => (branch === index - 1 ? 1 : 0)))
    }
    const argument2 = path.join(packageRoot, "coverage/coverage-final.json")
    const encoded4 = yield* encode({
      [raw.path]: coverage,
      ...(includeBarrel === true
        ? {
            [path.join(packageRoot, "src/index.ts")]: {
              path: path.join(packageRoot, "src/index.ts"),
              statementMap: {},
              fnMap: {},
              branchMap: {},
              s: {},
              f: {},
              b: {}
            }
          }
        : {})
    })
    yield* fs.writeFileString(argument2, encoded4)
    const argument3 = path.join(packageRoot, "coverage/unit-results.json")
    const encoded6 = yield* encode({
      success: true,
      numFailedTests: 0,
      numFailedTestSuites: 0,
      testResults: [{ name: path.join(root, tests[index - 1] ?? ""), status: "passed" }]
    })
    yield* fs.writeFileString(argument3, encoded6)
    const argument4 = path.join(packageRoot, "coverage/runtime.json")
    const encoded7 = yield* encode(
      CoverageRuntimeReceipt.make({
        schemaVersion: "coverage-runtime/v1",
        invocationId: "0",
        testRuntime: nativeTestRuntime,
        runtimeVersion: nativeTestVersion,
        provider: "istanbul",
        success: true
      })
    )
    yield* fs.writeFileString(argument4, encoded7)
    yield* writeCoverageProducerArtifact(
      root,
      CoverageProducerWriteOptions.make({
        artifactRoot: `.beep/artifacts/shard-${index}`,
        identity: CoverageProducerIdentity.make({ ...identity, runAttempt }),
        partitionId: `unit-${index}`,
        unsealedRuns,
        packages: [selection(index)]
      })
    )
  })
  const options = CoverageProducerCompareOptions.make({
    artifactRoot: ".beep/artifacts",
    identity,
    scoped: true,
    expectedPartitions: A.map([1, 2], (index) =>
      CoverageProducerPartition.make({ partitionId: `unit-${index}`, packages: [selection(index)] })
    )
  })
  return { root, fs, path, packageRoot, packagePath, identity, tests, raw, options, write }
})

const BranchHitsJson = S.fromJsonString(CoverageRawFile.fields.b)
const encodeBranchHits = S.encodeEffect(BranchHitsJson)
const decodeBranchHits = S.decodeEffect(BranchHitsJson)
const sameBranchHits = S.toEquivalence(CoverageRawFile.fields.b)
const decodeRawFixture = S.decodeUnknownEffect(S.fromJsonString(S.Record(S.String, CoverageRawFile)))
const signedV8Fixture = Effect.fnUntraced(function* () {
  const f = yield* fixture()
  const file = f.path.join(f.packageRoot, "src/choose.ts")
  const code = "export function choose(flag) { if (flag) { return 1; } return 2; }\n"
  yield* f.fs.writeFileString(file, code)
  yield* f.fs.remove(f.path.join(f.packageRoot, "src/index.ts"))
  const consequent = pipe(code, Str.indexOf("{ return 1; }"), O.getOrElse(constant(-1)))
  const fileUrl = yield* f.path.toFileUrl(file)
  const converted = yield* Effect.forEach(
    [3, 0],
    (count) =>
      Effect.tryPromise({
        try: () =>
          convertV8({
            code,
            ast: parse("choose.js", code).then((result) => result.program),
            coverage: {
              url: fileUrl.href,
              functions: [
                {
                  functionName: "choose",
                  isBlockCoverage: true,
                  ranges: [
                    { startOffset: 0, endOffset: code.length, count: 1 },
                    { startOffset: consequent + 1, endOffset: consequent + "{ return 1; }".length - 1, count }
                  ]
                }
              ]
            }
          }),
        catch: (cause) => CoverageArtifactsTestOperationError.make({ cause })
      }).pipe(Effect.flatMap(encode), Effect.flatMap(decodeRawFixture), Effect.map(R.values)),
    { concurrency: 1 }
  )
  const first = converted[0]?.[0]
  const second = converted[1]?.[0]
  if (first === undefined || second === undefined) {
    return yield* fixtureDefect("Expected real converter maps")
  }
  expect(first.b["0"]).toEqual([3, -2])
  expect(second.b["0"]).toEqual([0, 1])
  const node = yield* hostNodeExecutable
  const version = yield* StepExec.runCaptured({ command: node, args: ["--print", "process.versions.node"] })
  const searchPath = yield* Config.String("PATH")
  const delimiter = currentHostPlatform === "win32" ? ";" : ":"
  const selection = (index: number, provider: "v8" | "istanbul" = "v8") =>
    CoverageProducerPackage.make({
      packageName: "@beep/example",
      packagePath: f.packagePath,
      expectedTestFiles: f.tests,
      testReportPath: "coverage/unit-results.json",
      testRuntime: "node",
      testRuntimeVersion: Str.trim(version.output),
      provider,
      testCommand: ["bunx", "vitest", "run"],
      testEnvironment: { PATH: `${f.path.dirname(node)}${delimiter}${searchPath}` },
      shard: { index, total: 2 }
    })
  const write = Effect.fnUntraced(function* (index: number, raw: unknown, provider: "v8" | "istanbul" = "v8") {
    const invocation = selection(index, provider)
    const argument5 = f.path.join(f.packageRoot, "coverage/coverage-final.json")
    const encoded8 = yield* encode(raw === undefined ? {} : { [file]: raw })
    yield* f.fs.writeFileString(argument5, encoded8)
    const argument6 = f.path.join(f.packageRoot, "coverage/unit-results.json")
    const encoded12 = yield* encode({
      success: true,
      numFailedTests: 0,
      numFailedTestSuites: 0,
      testResults: [{ name: f.path.join(f.root, f.tests[index - 1] ?? ""), status: "passed" }]
    })
    yield* f.fs.writeFileString(argument6, encoded12)
    const argument7 = f.path.join(f.packageRoot, "coverage/runtime.json")
    const encoded13 = yield* encode(
      CoverageRuntimeReceipt.make({
        schemaVersion: "coverage-runtime/v1",
        invocationId: invocation.invocationId,
        testRuntime: "node",
        runtimeVersion: invocation.testRuntimeVersion,
        provider,
        success: true
      })
    )
    yield* f.fs.writeFileString(argument7, encoded13)
    yield* writeCoverageProducerArtifact(
      f.root,
      CoverageProducerWriteOptions.make({
        artifactRoot: `.beep/signed-artifacts/shard-${index}`,
        identity: f.identity,
        partitionId: `signed-${index}`,
        packages: [invocation]
      })
    )
  })
  const options = CoverageProducerCompareOptions.make({
    artifactRoot: ".beep/signed-artifacts",
    identity: f.identity,
    scoped: true,
    expectedPartitions: A.map([1, 2], (index) =>
      CoverageProducerPartition.make({
        partitionId: `signed-${index}`,
        packages: [selection(index)]
      })
    )
  })
  return { ...f, first, second, write, options }
})

type ArtifactFixture = Effect.Success<ReturnType<typeof fixture>>
const sealedFixture = Effect.fnUntraced(function* () {
  const f = yield* fixture()
  yield* f.write(1)
  yield* f.write(2)
  const manifestPath = f.path.join(f.root, ".beep/artifacts/shard-2/manifest.json")
  const manifest = yield* f.fs.readFileString(manifestPath).pipe(Effect.flatMap(decodeManifest))
  const entry = manifest.packages[0]
  if (entry === undefined) {
    return yield* fixtureDefect("Expected sealed package")
  }
  return { ...f, manifest, manifestPath, entry }
})
const rejectChangedManifest = Effect.fnUntraced(function* (
  f: Effect.Success<ReturnType<typeof sealedFixture>>,
  manifest: CoverageProducerManifest
) {
  const encoded = yield* encode(manifest)
  yield* f.fs.writeFileString(f.manifestPath, encoded)
  const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
  expect(failure.message).toContain("Coverage artifact:")
})

const compoundFixture = Effect.fnUntraced(function* (secondRuntime: "bun" | "node", testOnly = false) {
  const f = yield* fixture()
  const runtimes: ReadonlyArray<"bun" | "node"> = testOnly === true ? ["node", "bun"] : ["bun", secondRuntime]
  const bunVersion = yield* StepExec.runCaptured({ command: "bun", args: ["--print", "process.versions.bun"] })
  const node = yield* hostNodeExecutable
  const searchPath = yield* Config.String("PATH")
  const delimiter = currentHostPlatform === "win32" ? ";" : ":"
  const nodeVersion = yield* StepExec.runCaptured({ command: node, args: ["--print", "process.versions.node"] })
  const packages = yield* Effect.forEach(
    runtimes,
    Effect.fnUntraced(function* (runtime, index) {
      const invocationId = `invocation-${index}`
      const directory = `coverage/${invocationId}`
      yield* f.fs.makeDirectory(f.path.join(f.packageRoot, directory), { recursive: true })
      const selection = CoverageProducerPackage.make({
        packageName: "@beep/example",
        packagePath: f.packagePath,
        invocationId,
        testRuntime: runtime,
        testOnly: testOnly === true && index === 1,
        provider: testOnly === true && index === 0 ? "v8" : "istanbul",
        testEnvironment: runtime === "node" ? { PATH: `${f.path.dirname(node)}${delimiter}${searchPath}` } : {},
        testRuntimeVersion: runtime === "bun" ? Str.trim(bunVersion.output) : Str.trim(nodeVersion.output),
        expectedTestFiles: testOnly === true ? A.take(A.drop(f.tests, index), 1) : f.tests,
        testReportPath: `${directory}/unit-results.json`,
        runtimeReportPath: `${directory}/runtime.json`,
        testCommand: runtime === "bun" ? ["bunx", "--bun", "vitest", "run"] : ["bunx", "vitest", "run"]
      })
      const raw = {
        ...f.raw,
        s: R.map(f.raw.s, () => 1),
        f: R.map(f.raw.f, () => 1),
        b: R.map(f.raw.b, (hits) => A.map(hits, (_, branch) => (branch === index ? 1 : 0)))
      }
      const argument8 = f.path.join(f.packageRoot, directory, "coverage-final.json")
      const encoded14 = yield* encode({
        [f.raw.path]: raw,
        ...(selection.provider === "v8"
          ? {
              [f.path.join(f.packageRoot, "src/index.ts")]: {
                path: f.path.join(f.packageRoot, "src/index.ts"),
                statementMap: {},
                fnMap: {},
                branchMap: {},
                s: {},
                f: {},
                b: {}
              }
            }
          : {})
      })
      yield* f.fs.writeFileString(argument8, encoded14)
      const argument9 = f.path.join(f.packageRoot, selection.testReportPath)
      const encoded15 = yield* encode({
        success: true,
        numFailedTests: 0,
        numFailedTestSuites: 0,
        testResults: A.map(selection.expectedTestFiles, (file) => ({
          name: f.path.join(f.root, file),
          status: "passed"
        }))
      })
      yield* f.fs.writeFileString(argument9, encoded15)
      const argument10 = f.path.join(f.packageRoot, selection.runtimeReportPath)
      const encoded16 = yield* encode(
        CoverageRuntimeReceipt.make({
          schemaVersion: "coverage-runtime/v1",
          invocationId,
          testRuntime: runtime,
          runtimeVersion: selection.testRuntimeVersion,
          provider: selection.provider,
          success: true
        })
      )
      yield* f.fs.writeFileString(argument10, encoded16)
      return selection
    }),
    { concurrency: 1 }
  )
  const options = CoverageProducerCompareOptions.make({
    artifactRoot: ".beep/compound",
    identity: f.identity,
    scoped: true,
    expectedPartitions: [CoverageProducerPartition.make({ partitionId: "compound", packages })]
  })
  const write = writeCoverageProducerArtifact(
    f.root,
    CoverageProducerWriteOptions.make({
      artifactRoot: ".beep/compound/one",
      identity: f.identity,
      partitionId: "compound",
      packages
    })
  )
  return { ...f, packages, options, write }
})

const solverSha256 = "591c5a534abf69c74d6c21813ef36c7e1b2d9b6151bf871a7be4803f542fa377"
const docketAssertions = () => {
  const proof = {
    title: "proves completed messages cannot change and every attempt leaves the initial state",
    meta: {
      modelProof: {
        model: "Docket",
        engine: "Prove.report",
        solverSha256,
        proved: true,
        commands: [{ command: "AssessMessage", paths: 11, schema: "Proved" }],
        invariants: [],
        transitions: [
          "NoWritesAfterSettlement",
          "OnlyFailuresRetry",
          "OnlyProvisionalEntriesRequestReview",
          "AttemptsLeaveUnseen"
        ]
      }
    },
    status: "passed"
  } satisfies Omit<CoverageUnsealedRun["modelResults"][number], "file">
  const evidence = {
    model: "Docket",
    engine: "Explore.check",
    solverSha256,
    depth: 3,
    budget: 1000,
    complete: 3,
    sequences: 28,
    states: 12
  }
  const search = {
    title: "reaches both events and rejection within three attempts",
    status: "passed",
    meta: { modelSearch: evidence }
  } satisfies Omit<CoverageUnsealedRun["modelResults"][number], "file">
  return { proof, search, evidence }
}

it.layer(Layer.provideMerge(CoverageRepositoryTemplateLive, CoverageDiscoveryReplayLayer), { timeout: "30 seconds" })(
  "coverage artifact integrity",
  (it) => {
    describe("runtime invocation integrity", () => {
      it.effect("refuses to publish Bun provenance from a Node runtime", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          runtimeVersions(undefined)
          const failure = yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/rejected-node",
              identity: f.identity,
              partitionId: "node",
              packages: []
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("must run under Bun")
          const exists1 = yield* f.fs.exists(f.path.join(f.root, ".beep/rejected-node/manifest.json"))
          expect(exists1).toBe(false)
        })
      )

      for (const [kind, source] of R.toEntries({
        imported: 'import { Runtime } from "./excluded.ts"; export const it = Runtime.it;',
        namespace: 'import * as Runtime from "./excluded.ts"; export const it = Runtime.it;',
        default: 'import Runtime from "./excluded.ts"; export const it = Runtime.it;',
        typeOnly: 'import type { Runtime } from "./excluded.ts"; export const it = Runtime.it;',
        destructured: 'import { Runtime } from "./excluded.ts"; export const { it } = Runtime;',
        uninitialized: 'import { Runtime } from "./excluded.ts"; export const it: unknown;',
        mutable: 'import { Runtime } from "./excluded.ts"; export let it = Runtime.it;',
        callback: 'import { Runtime } from "./excluded.ts"; export const it = () => Runtime.it;',
        call: 'import { Runtime } from "./excluded.ts"; export const it = Runtime.it();',
        local: "const Runtime = { it: 1 }; export const it = Runtime.it;",
        initializer: 'import { Runtime } from "./excluded.ts"; export const it = Runtime.it, extra = 1;'
      })) {
        it.effect(
          `validates present V8 zero maps against real provider and immutable import-binding shape: ${kind}`,
          () =>
            Effect.gen(function* () {
              const f = yield* signedV8Fixture()
              yield* f.fs.writeFileString(f.path.join(f.packageRoot, "src/choose.ts"), source)
              yield* f.fs.writeFileString(
                f.path.join(f.packageRoot, "src/excluded.ts"),
                "export const Runtime = { it: 1 };"
              )
              const empty = { ...f.first, statementMap: {}, fnMap: {}, branchMap: {}, s: {}, f: {}, b: {} }
              if (kind === "imported" || kind === "default") {
                yield* f.write(1, empty)
                yield* f.write(2, empty)
                const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
                expect(snapshots[0]?.baseline.uncovered).toEqual({
                  lines: 0,
                  statements: 0,
                  functions: 0,
                  branches: 0
                })
              } else {
                const failure = yield* f.write(1, empty).pipe(Effect.flip)
                expect(failure.message).toContain("missing executable source")
              }
            })
        )
      }

      it.effect("records the resolved CLI coverage-processing library version", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const packageJsonPath = yield* f.path.fromFileUrl(
            new URL("../package.json", import.meta.resolve("@vitest/istanbul-lib-coverage"))
          )
          const library = yield* f.fs
            .readFileString(packageJsonPath)
            .pipe(Effect.flatMap(manifestParser(["name", "version"])))
          expect(library.name).toBe("@vitest/istanbul-lib-coverage")
          expect(f.manifest.coverageLibraryVersion).toBe(library.version)
        })
      )
      it.effect("rejects a producer manifest claiming the stale coverage library version", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const encoded2 = yield* encode({ ...f.manifest, coverageLibraryVersion: "1.0.2" })
          yield* f.fs.writeFileString(f.manifestPath, encoded2)
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain("invalid producer manifest")
        })
      )
      it.effect("merges every explicit Bun and Node invocation while preserving their runtime receipts", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("node")
          yield* f.write
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots).toHaveLength(1)
          expect(snapshots[0]?.baseline.branches).toBe(100)
          const manifest = yield* f.fs
            .readFileString(f.path.join(f.root, ".beep/compound/one/manifest.json"))
            .pipe(Effect.flatMap(decodeManifest))
          expect(A.map(manifest.packages, (entry) => entry.selection.testRuntime)).toEqual(["bun", "node"])
          expect(manifest.producerRuntime).toBe("bun")
          expect(A.dedupe(A.map(manifest.packages, (entry) => entry.reportPath))).toHaveLength(2)
        })
      )
      it.effect("seals the packages of one partition side by side and lists them in plan order", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("node")
          const secondStarted = yield* Deferred.make<void>()
          const receipt = (index: number) => f.path.join(f.packageRoot, `coverage/invocation-${index}/runtime.json`)
          const meetingFs = FileSystem.make({
            ...f.fs,
            readFile: Effect.fnUntraced(function* (file: string) {
              if (file === receipt(1)) yield* Deferred.succeed(secondStarted, void 0)
              if (file === receipt(0)) yield* Deferred.await(secondStarted)
              return yield* f.fs.readFile(file)
            })
          })
          yield* f.write.pipe(Effect.provideService(FileSystem.FileSystem, meetingFs))
          const met = yield* Deferred.isDone(secondStarted)
          expect(met).toBe(true)
          const manifest = yield* f.fs
            .readFileString(f.path.join(f.root, ".beep/compound/one/manifest.json"))
            .pipe(Effect.flatMap(decodeManifest))
          expect(A.map(manifest.packages, (entry) => entry.selection.invocationId)).toEqual([
            "invocation-0",
            "invocation-1"
          ])
        })
      )
      it.effect("rejects two canonical invocations that use different coverage providers", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("bun", true)
          const packages = A.map(f.packages, (selection) =>
            CoverageProducerPackage.make({ ...selection, testOnly: false })
          )
          yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/mixed-providers/one",
              identity: f.identity,
              partitionId: "mixed",
              packages
            })
          )
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({
              ...f.options,
              artifactRoot: ".beep/mixed-providers",
              expectedPartitions: [CoverageProducerPartition.make({ partitionId: "mixed", packages })]
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("mixed coverage providers within one package")
        })
      )
      it.effect("rejects evidence consisting entirely of test-only invocations", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("bun", true)
          const packages = A.map(f.packages, (selection) =>
            CoverageProducerPackage.make({ ...selection, testOnly: true })
          )
          yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/test-only/one",
              identity: f.identity,
              partitionId: "test-only",
              packages
            })
          )
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({
              ...f.options,
              artifactRoot: ".beep/test-only",
              expectedPartitions: [CoverageProducerPartition.make({ partitionId: "test-only", packages })]
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("missing canonical coverage invocation")
        })
      )
      it.effect("authenticates Bun-only Unit receipts without adding their hits to canonical Node/V8 coverage", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("bun", true)
          yield* f.write
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots[0]?.baseline.branches).toBe(50)
          expect(snapshots[0]?.baseline.uncovered.branches).toBe(1)
          const manifestPath = f.path.join(f.root, ".beep/compound/one/manifest.json")
          const manifest = yield* f.fs.readFileString(manifestPath).pipe(Effect.flatMap(decodeManifest))
          expect(A.map(manifest.packages, (entry) => entry.selection.testOnly)).toEqual([false, true])
          const unit = manifest.packages[1]
          assertDefined(unit)
          yield* f.fs.writeFileString(f.path.join(f.root, ".beep/compound/one", unit.runtimeReceiptPath), "{}")
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain("runtime receipt digest mismatch")
        })
      )

      it.effect("rejects a compound package whose second canonical invocation is absent", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("node")
          yield* f.write
          const manifestPath = f.path.join(f.root, ".beep/compound/one/manifest.json")
          const manifest = yield* f.fs.readFileString(manifestPath).pipe(Effect.flatMap(decodeManifest))
          const encoded3 = yield* encode(
            CoverageProducerManifest.make({ ...manifest, packages: A.take(manifest.packages, 1) })
          )
          yield* f.fs.writeFileString(manifestPath, encoded3)
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain("package assignment differs for compound: @beep/example:invocation-1.")
        })
      )
      it.effect("rejects a manifest that lists one assigned invocation twice", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("node")
          yield* f.write
          const manifestPath = f.path.join(f.root, ".beep/compound/one/manifest.json")
          const manifest = yield* f.fs.readFileString(manifestPath).pipe(Effect.flatMap(decodeManifest))
          const repeated = yield* encode(
            CoverageProducerManifest.make({
              ...manifest,
              packages: A.appendAll(manifest.packages, A.take(manifest.packages, 1))
            })
          )
          yield* f.fs.writeFileString(manifestPath, repeated)
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain("package assignment differs for compound: a repeated package.")
        })
      )
      it.effect("rejects duplicate invocation identities even when different runtimes are claimed", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("node")
          const packages = A.map(f.packages, (selection) =>
            CoverageProducerPackage.make({ ...selection, invocationId: "duplicate" })
          )
          const failure = yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/duplicate-invocations",
              identity: f.identity,
              partitionId: "duplicate",
              packages
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("duplicate producer package invocation")
        })
      )

      it.effect("rejects repeated test files across two same-runtime invocations", () =>
        Effect.gen(function* () {
          const f = yield* compoundFixture("bun")
          yield* f.write
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain("overlapping same-runtime invocations")
        })
      )
      for (const [scenario, patch] of R.toEntries({
        invocation: { invocationId: "different" },
        runtime: { testRuntime: nativeTestRuntime === "bun" ? "node" : "bun" },
        version: { runtimeVersion: "unexpected-version" },
        provider: { provider: "v8" },
        failed: { success: false }
      })) {
        it.effect(`rejects ${scenario} runtime attestation mismatch before sealing`, () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            const receipt = {
              schemaVersion: "coverage-runtime/v1",
              invocationId: "0",
              testRuntime: f.entry.selection.testRuntime,
              runtimeVersion: f.entry.selection.testRuntimeVersion,
              provider: f.entry.selection.provider,
              success: true,
              ...patch
            }
            const argument11 = f.path.join(f.packageRoot, "coverage/runtime.json")
            const encoded17 = yield* encode(receipt)
            yield* f.fs.writeFileString(argument11, encoded17)
            const failure = yield* writeCoverageProducerArtifact(
              f.root,
              CoverageProducerWriteOptions.make({
                artifactRoot: ".beep/invalid-runtime",
                identity: f.identity,
                partitionId: "invalid",
                packages: [f.entry.selection]
              })
            ).pipe(Effect.flip)
            expect(failure.message).toContain("runtime receipt differs")
          })
        )
      }
      for (const rewriteHash of [false, true]) {
        it.effect(
          `rejects runtime attestation tampering with ${rewriteHash ? "a rewritten" : "the original"} digest`,
          () =>
            Effect.gen(function* () {
              const f = yield* sealedFixture()
              const text = yield* encode({
                schemaVersion: "coverage-runtime/v1",
                invocationId: "0",
                testRuntime: "node",
                runtimeVersion: "wrong",
                provider: "istanbul",
                success: true
              })
              yield* f.fs.writeFileString(
                f.path.join(f.root, ".beep/artifacts/shard-2", f.entry.runtimeReceiptPath),
                text
              )
              const entry = CoveragePackageArtifact.make({
                ...f.entry,
                runtimeReceiptSha256: rewriteHash ? yield* sha256Hex(text) : f.entry.runtimeReceiptSha256
              })
              yield* rejectChangedManifest(f, CoverageProducerManifest.make({ ...f.manifest, packages: [entry] }))
            })
        )
      }
    })
    describe("source census and raw merging", () => {
      it.effect("discovers the declared environment and explicit config without executing test bodies", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          vi.stubEnv("VITEST_COVERAGE_RATCHET", "1")
          yield* f.fs.writeFileString(
            f.path.join(f.packageRoot, "selected.config.ts"),
            'export default { test: { coverage: { include: process.env.VITEST_COVERAGE_RATCHET === "1" ? ["src/choose.ts"] : process.env.SELECTED_SOURCE === "alternate" ? ["src/excluded.ts"] : ["src/choose.ts"] } } }'
          )
          const invocation = CoverageProducerPackage.make({
            ...f.entry.selection,
            testEnvironment: { SELECTED_SOURCE: "alternate" },
            testCommand: ["bunx", "vitest", "run", "--config", "selected.config.ts"]
          })
          const files = yield* discoverCoverageArtifactSources(f.root, f.packagePath, invocation)
          expect(files).toEqual([`${f.packagePath}/src/excluded.ts`])
          const failure = yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/config-mismatch",
              identity: f.identity,
              partitionId: "config-mismatch",
              packages: [invocation]
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("unexpected coverage sources")
        })
      )
      it.effect("rejects a canonical discovery child whose runtime version differs from its declaration", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          const invocation = CoverageProducerPackage.make({
            packageName: "@beep/example",
            packagePath: f.packagePath,
            expectedTestFiles: f.tests,
            testReportPath: "coverage/unit-results.json",
            testRuntime: nativeTestRuntime,
            testRuntimeVersion: "invalid-declared-version"
          })
          const failure = yield* discoverCoverageArtifactSources(f.root, f.packagePath, invocation).pipe(Effect.flip)
          expect(failure.message).toContain("canonical invocation source discovery failed")
          expect(failure.message).toContain("Coverage discovery runtime differs")
        })
      )
      for (const provider of ["istanbul", "v8"] as const) {
        it.effect(`selects ${provider} sources by path alone, so equal trees may replay one real census`, () =>
          Effect.gen(function* () {
            const f = yield* fixture()
            const unrepeatedCensus = Effect.fnUntraced(function* (text: string) {
              yield* f.fs.writeFileString(f.path.join(f.packageRoot, "src/choose.ts"), text)
              const invocation = CoverageProducerPackage.make({
                packageName: "@beep/example",
                packagePath: f.packagePath,
                expectedTestFiles: f.tests,
                testReportPath: "coverage/unit-results.json",
                testRuntime: nativeTestRuntime,
                testRuntimeVersion: nativeTestVersion,
                testEnvironment: { SOURCE_CENSUS_TEXT: text },
                provider
              })
              return yield* discoverCoverageArtifactSources(f.root, f.packagePath, invocation)
            })
            const executable = yield* unrepeatedCensus("export const choose = () => 1;\n")
            const unparsable = yield* unrepeatedCensus("export const = {{{")
            expect(executable).toEqual([`${f.packagePath}/src/choose.ts`, `${f.packagePath}/src/index.ts`])
            expect(unparsable).toEqual(executable)
          })
        )
      }

      it.effect("retains the configuration cause when source discovery cannot initialize Vitest", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.fs.writeFileString(
            f.path.join(f.packageRoot, "vitest.config.ts"),
            'throw new Error("invalid fixture coverage configuration"); export default {};'
          )
          const failure = yield* discoverCoverageArtifactSources(f.root, f.packagePath).pipe(Effect.flip)
          expect(failure.message).toContain("cannot resolve Vitest configuration")
          expect(failure.message).toContain("invalid fixture coverage configuration")
        })
      )

      it.effect("rejects a barrel that changes into executable source after its inventory was validated", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const barrel = f.path.join(f.packageRoot, "src/index.ts")
          let reads = 0
          const racingFs = FileSystem.make({
            ...f.fs,
            readFile: Effect.fnUntraced(function* (file: string) {
              if (file === barrel) {
                reads += 1
                if (reads === 2) {
                  yield* f.fs.writeFileString(barrel, "export const changed = 1;\n")
                }
              }
              return yield* f.fs.readFile(file)
            })
          })
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(
            Effect.provideService(FileSystem.FileSystem, racingFs),
            Effect.flip
          )
          expect(reads).toBe(2)
          expect(failure.message).toContain(`missing source ${f.packagePath}/src/index.ts`)
          const readFileString4 = yield* f.fs.readFileString(barrel)
          expect(readFileString4).toContain("export const changed = 1")
        })
      )

      it.effect(
        "discovers the sources of an invocation once for all its shards, and not at all from a given census",
        () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            const commands = vi.spyOn(StepExec, "runCaptured")
            const discoveries = () =>
              A.length(
                A.filter(commands.mock.calls, ([command]) =>
                  A.some(command.args ?? [], Str.includes("runCoverageConfigRuntimeDiscovery"))
                )
              )
            const discovered = yield* collectCoverageProducerArtifacts(f.root, f.options)
            expect(discoveries()).toBe(1)
            commands.mockClear()
            const given = yield* collectCoverageProducerArtifacts(
              f.root,
              CoverageProducerCompareOptions.make({
                ...f.options,
                sourceCensus: {
                  "@beep/example:0": [
                    f.path.join(f.packageRoot, "src/choose.ts"),
                    f.path.join(f.packageRoot, "src/index.ts")
                  ]
                }
              })
            )
            expect(discoveries()).toBe(0)
            expect(given).toEqual(discovered)
          })
      )

      for (const [name, sources, message] of [
        ["lacks a source the shards sealed", ["src/choose.ts"], "stale source census"],
        [
          "holds an executable source the shards left out",
          ["src/choose.ts", "src/excluded.ts", "src/index.ts"],
          "missing executable source packages/example/src/excluded.ts"
        ],
        ["lacks a source the shards reported hits for", ["src/index.ts"], "unexpected coverage sources"]
      ] as const) {
        it.effect(`rejects sealed shards when the comparator's own census ${name}`, () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            const failure = yield* collectCoverageProducerArtifacts(
              f.root,
              CoverageProducerCompareOptions.make({
                ...f.options,
                sourceCensus: { "@beep/example:0": A.map(sources, (source) => f.path.join(f.packageRoot, source)) }
              })
            ).pipe(Effect.flip)
            expect(failure.message).toContain(message)
          })
        )
      }

      it.effect("validates the shards of one package side by side", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const secondStarted = yield* Deferred.make<void>()
          const receipt = (index: number) =>
            f.path.join(f.root, `.beep/artifacts/shard-${index}`, f.entry.runtimeReceiptPath)
          const meetingFs = FileSystem.make({
            ...f.fs,
            readFile: Effect.fnUntraced(function* (file: string) {
              if (file === receipt(2)) yield* Deferred.succeed(secondStarted, void 0)
              if (file === receipt(1)) yield* Deferred.await(secondStarted)
              return yield* f.fs.readFile(file)
            })
          })
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(
            Effect.provideService(FileSystem.FileSystem, meetingFs)
          )
          const met = yield* Deferred.isDone(secondStarted)
          expect(met).toBe(true)
          expect(snapshots).toHaveLength(1)
        })
      )

      it.effect("rejects an omitted V8 source instead of borrowing an Istanbul zero witness", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const { shard: _shard, ...whole } = f.entry.selection
          const selection = CoverageProducerPackage.make({ ...whole, provider: "v8" })
          const argument12 = f.path.join(f.packageRoot, "coverage/runtime.json")
          const encoded18 = yield* encode(
            CoverageRuntimeReceipt.make({
              schemaVersion: "coverage-runtime/v1",
              invocationId: selection.invocationId,
              testRuntime: selection.testRuntime,
              runtimeVersion: selection.testRuntimeVersion,
              provider: "v8",
              success: true
            })
          )
          yield* f.fs.writeFileString(argument12, encoded18)
          const failure = yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/missing-v8",
              identity: f.identity,
              partitionId: "v8",
              packages: [selection]
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("missing V8 source")
        })
      )
      it.effect("counts a source only one V8 shard reported from that shard alone", () =>
        Effect.gen(function* () {
          const f = yield* signedV8Fixture()
          yield* f.write(1, f.first)
          yield* f.write(2, undefined)
          const manifest = yield* f.fs
            .readFileString(f.path.join(f.root, ".beep/signed-artifacts/shard-2/manifest.json"))
            .pipe(Effect.flatMap(decodeManifest))
          expect(A.map(manifest.packages, (entry) => A.length(entry.sources))).toEqual([0])
          expect(
            A.flatMap(manifest.packages, (entry) => A.map(entry.unreportedSources, (source) => source.path))
          ).toEqual([`${f.packagePath}/src/choose.ts`])
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots[0]?.baseline.files[`${f.packagePath}/src/choose.ts`]?.lines).toBeGreaterThan(0)
        })
      )
      it.effect("rejects a V8 source that no shard reported", () =>
        Effect.gen(function* () {
          const f = yield* signedV8Fixture()
          yield* f.write(1, undefined)
          yield* f.write(2, undefined)
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain(`missing V8 source ${f.packagePath}/src/choose.ts; no shard reported it.`)
        })
      )
      it.effect("rejects a V8 shard that hides the source it left out", () =>
        Effect.gen(function* () {
          const f = yield* signedV8Fixture()
          yield* f.write(1, undefined)
          yield* f.write(2, undefined)
          yield* Effect.forEach(
            [1, 2],
            (index) =>
              Effect.gen(function* () {
                const file = f.path.join(f.root, `.beep/signed-artifacts/shard-${index}/manifest.json`)
                const manifest = yield* f.fs.readFileString(file).pipe(Effect.flatMap(decodeManifest))
                const hidden = yield* encode({
                  ...manifest,
                  packages: A.map(manifest.packages, (entry) => ({ ...entry, unreportedSources: [] }))
                })
                yield* f.fs.writeFileString(file, hidden)
              }),
            { concurrency: 1 }
          )
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain("stale source census")
        })
      )
      it.effect.prop(
        "round trips schema-generated signed branch records without changing hit counts",
        { branches: CoverageRawFile.fields.b },
        Effect.fnUntraced(function* ({ branches }) {
          const text = yield* encodeBranchHits(branches)
          const decoded = yield* decodeBranchHits(text)
          expect(sameBranchHits(branches, decoded)).toBe(true)
        }),
        { arbitrary: { runs: 64, seed: 1934 } }
      )

      it.effect("preserves real V8 implicit-else residuals through native merge and uncovered summaries", () =>
        Effect.gen(function* () {
          const f = yield* signedV8Fixture()
          yield* f.write(1, f.first)
          yield* f.write(2, f.second)
          const manifest = yield* f.fs
            .readFileString(f.path.join(f.root, ".beep/signed-artifacts/shard-1/manifest.json"))
            .pipe(Effect.flatMap(decodeManifest))
          const entry = manifest.packages[0]
          if (entry === undefined) {
            return yield* fixtureDefect("Expected signed report")
          }
          const raw = yield* f.fs
            .readFileString(f.path.join(f.root, ".beep/signed-artifacts/shard-1", entry.reportPath))
            .pipe(Effect.flatMap(decodeRawFixture))
          expect(R.values(raw)[0]?.b["0"]).toEqual([3, -2])
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          const row = snapshots[0]?.baseline.files[`${f.packagePath}/src/choose.ts`]
          expect(row?.branches).toBe(50)
          expect(row?.uncovered.branches).toBe(1)
          expect(snapshots[0]?.uncoveredLines).toEqual({
            [`${f.packagePath}/src/choose.ts`]: { lines: [], statements: [], functions: [], branches: [1] }
          })
        })
      )

      it.effect("locates the statements and functions no invocation ran", () =>
        Effect.gen(function* () {
          const f = yield* signedV8Fixture()
          const unrun = (raw: CoverageRawFile) => ({
            ...raw,
            s: R.map(raw.s, () => 0),
            f: R.map(raw.f, () => 0)
          })
          yield* f.write(1, unrun(f.first))
          yield* f.write(2, unrun(f.second))
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots[0]?.uncoveredLines).toEqual({
            [`${f.packagePath}/src/choose.ts`]: { lines: [1], statements: [1], functions: [1], branches: [1] }
          })
        })
      )

      it.effect("rejects an Istanbul signed residual even when its shape matches V8", () =>
        Effect.gen(function* () {
          const f = yield* signedV8Fixture()
          const failure = yield* f.write(1, f.first, "istanbul").pipe(Effect.flip)
          expect(failure.message).toContain("invalid branch counters")
        })
      )

      for (const [kind, mutate] of R.toEntries({
        explicitElse: (raw: CoverageRawFile) => ({
          ...raw,
          branchMap: R.map(raw.branchMap, (branch) => ({ ...branch, locations: [branch.loc, branch.loc] }))
        }),
        wrongType: (raw: CoverageRawFile) => ({
          ...raw,
          branchMap: R.map(raw.branchMap, (branch) => ({ ...branch, type: "cond-expr" }))
        }),
        wrongArity: (raw: CoverageRawFile) => ({ ...raw, b: { "0": [3, -2, 0] } }),
        negativeFirst: (raw: CoverageRawFile) => ({ ...raw, b: { "0": [-1, 2] } }),
        negativeParent: (raw: CoverageRawFile) => ({ ...raw, b: { "0": [1, -2] } }),
        wrongFirstLocation: (raw: CoverageRawFile) => ({
          ...raw,
          branchMap: R.map(raw.branchMap, (branch) => ({
            ...branch,
            locations: [{ start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }, branch.locations[1]]
          }))
        }),
        negativeStatement: (raw: CoverageRawFile) => ({ ...raw, s: R.map(raw.s, () => -1) }),
        negativeFunction: (raw: CoverageRawFile) => ({ ...raw, f: R.map(raw.f, () => -1) }),
        fractional: (raw: CoverageRawFile) => ({ ...raw, b: { "0": [3, -0.5] } })
      })) {
        it.effect(`rejects ${kind} signed coverage outside the V8 implicit-else contract`, () =>
          Effect.gen(function* () {
            const f = yield* signedV8Fixture()
            const failure = yield* f.write(1, mutate(f.first)).pipe(Effect.flip)
            expect(failure.message).toContain("Coverage artifact:")
          })
        )
      }

      it.effect("rejects mixed providers within one package before merging maps", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const selection = CoverageProducerPackage.make({ ...f.entry.selection, provider: "v8" })
          const manifest = CoverageProducerManifest.make({
            ...f.manifest,
            packages: [CoveragePackageArtifact.make({ ...f.entry, selection })]
          })
          const encoded5 = yield* encode(manifest)
          yield* f.fs.writeFileString(f.manifestPath, encoded5)
          const options = CoverageProducerCompareOptions.make({
            ...f.options,
            expectedPartitions: A.map(f.options.expectedPartitions, (partition) =>
              partition.partitionId === "unit-2"
                ? CoverageProducerPartition.make({ ...partition, packages: [selection] })
                : partition
            )
          })
          const failure = yield* collectCoverageProducerArtifacts(f.root, options).pipe(Effect.flip)
          expect(failure.message).toContain("mixed coverage providers")
        })
      )
      it.effect("merges complementary branch hits and retains an instrumenter-proven empty barrel", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          yield* f.write(2)
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots).toHaveLength(1)
          expect(snapshots[0]?.baseline.branches).toBe(100)
          expect(snapshots[0]?.baseline.uncovered).toEqual({ lines: 0, statements: 0, functions: 0, branches: 0 })
          expect(R.keys(snapshots[0]?.baseline.files ?? {})).toEqual([
            `${f.packagePath}/src/choose.ts`,
            `${f.packagePath}/src/index.ts`
          ])
          const discoverCoverageArtifactSources6 = yield* discoverCoverageArtifactSources(f.root, f.packagePath)
          expect(discoverCoverageArtifactSources6).toEqual([
            `${f.packagePath}/src/choose.ts`,
            `${f.packagePath}/src/index.ts`
          ])
        })
      )

      it.effect("merges a genuine empty barrel present in one shard and omitted in another", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1, true)
          yield* f.write(2)
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots[0]?.baseline.files[`${f.packagePath}/src/index.ts`]?.uncovered).toEqual({
            lines: 0,
            statements: 0,
            functions: 0,
            branches: 0
          })
        })
      )

      for (const [kind, source] of R.toEntries({
        schemaError:
          'import { TaggedError, String as StringSchema } from "effect/Schema"; export class DomainError extends TaggedError<DomainError>()("DomainError", { message: StringSchema }) {}',
        typeDeclarations: 'export interface Model { value: string } export type Value = Model["value"];',
        typeReexports:
          'import type { Model } from "./types.js"; export type { Model }; export { choose } from "./choose.js";'
      })) {
        it.effect(`retains ${kind} only when the real instrumenter proves zero units`, () =>
          Effect.gen(function* () {
            const f = yield* fixture()
            yield* f.fs.writeFileString(f.path.join(f.packageRoot, "src/model.ts"), source)
            yield* f.write(1)
            yield* f.write(2)
            const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
            expect(snapshots[0]?.baseline.files[`${f.packagePath}/src/model.ts`]?.uncovered).toEqual({
              lines: 0,
              statements: 0,
              functions: 0,
              branches: 0
            })
          })
        )
      }
      it.effect("retains a default registry call only when Istanbul assigns no own units", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.fs.writeFileString(
            f.path.join(f.packageRoot, "src/registry.ts"),
            'import { definePlugin, rule } from "./rules.js"; export default definePlugin({ meta: { name: "fixture" }, rules: { stable: rule } });'
          )
          yield* f.write(1)
          yield* f.write(2)
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots[0]?.baseline.files[`${f.packagePath}/src/registry.ts`]?.uncovered).toEqual({
            lines: 0,
            statements: 0,
            functions: 0,
            branches: 0
          })
        })
      )

      it.effect("retains a directive-prologue re-export only when Istanbul proves zero own units", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.fs.writeFileString(
            f.path.join(f.packageRoot, "src/direction.ts"),
            '"use client"; "use strict"; export { DirectionProvider, useDirection } from "@base-ui/react/direction-provider";'
          )
          yield* f.write(1)
          yield* f.write(2)
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          expect(snapshots[0]?.baseline.files[`${f.packagePath}/src/direction.ts`]?.uncovered).toEqual({
            lines: 0,
            statements: 0,
            functions: 0,
            branches: 0
          })
        })
      )

      for (const [kind, source] of R.toEntries({
        method: "export class Runtime { run() { return 1; } }",
        field: "export class Runtime { value = 1; }",
        static: "export class Runtime { static { console.log(1); } }",
        decorator: "@decorate export class Runtime {}",
        callbackBase: "export class Runtime extends (() => Object)() {}",
        enum: "export enum Runtime { First }",
        defaultCallback: "export default definePlugin({ create: () => 1 });",
        defaultMethod: "export default definePlugin({ create() { return 1; } });",
        defaultBranch: "export default definePlugin({ value: flag ? 1 : 2 });",
        defaultMutable: "export default (globalThis.value = 1);",
        mixedDefault: "export const value = 1; export default definePlugin({ value });",
        exportEquals: "export = definePlugin({});",
        nonPrologueString: 'export { choose } from "./choose.js"; "use client";',
        computedDirective: '("use client"); export { choose } from "./choose.js";',
        directiveRuntime: '"use client"; export const value = sideEffect();',
        directiveCallback: '"use client"; export default definePlugin({ create: () => 1 });'
      })) {
        it.effect(`rejects missing ${kind} coverage instead of treating it as a zero-unit declaration`, () =>
          Effect.gen(function* () {
            const f = yield* fixture()
            yield* f.fs.writeFileString(f.path.join(f.packageRoot, "src/runtime.ts"), source)
            const failure = yield* f.write(1).pipe(Effect.flip)
            expect(failure.message).toContain("missing executable source")
          })
        )
      }

      it.effect("compares sealed snapshots with existing floors without a local coverage producer", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          yield* f.write(2)
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          const first = snapshots[0]
          if (first === undefined) {
            return yield* fixtureDefect("Expected validated snapshot")
          }
          yield* f.fs.makeDirectory(f.path.join(f.root, "ledgers"))
          const baseline = CoverageRegressionBaseline.make({
            schema_version: 2,
            generated_at: "fixture",
            git_sha: f.identity.executionSha,
            command: "fixture",
            epsilon: 0.001,
            minimum: {
              lines: first.baseline.lines,
              statements: first.baseline.statements,
              functions: first.baseline.functions,
              branches: first.baseline.branches
            },
            exemptions: {},
            follow_ups: {},
            packages: { "@beep/example": first.baseline }
          })
          const argument13 = f.path.join(f.root, "ledgers/coverage.regression-baseline.jsonc")
          const encoded19 = yield* encode(baseline)
          yield* f.fs.writeFileString(argument13, encoded19)
          yield* f.fs.remove(f.path.join(f.packageRoot, "coverage"), { recursive: true })
          yield* compareCoverageProducerArtifacts(f.root, f.options).pipe(
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({}))
          )
          const exists7 = yield* f.fs.exists(f.path.join(f.packageRoot, "coverage"))
          expect(exists7).toBe(false)
        })
      )

      it.effect("reads the floors from the pinned base instead of the checkout", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          yield* f.write(2)
          const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
          const first = snapshots[0]
          if (first === undefined) {
            return yield* fixtureDefect("Expected validated snapshot")
          }
          yield* f.fs.makeDirectory(f.path.join(f.root, "ledgers"))
          const argument14 = f.path.join(f.root, "ledgers/coverage.regression-baseline.jsonc")
          const encoded20 = yield* encode(
            CoverageRegressionBaseline.make({
              schema_version: 2,
              generated_at: "fixture",
              git_sha: f.identity.executionSha,
              command: "fixture",
              epsilon: 0.001,
              minimum: {
                lines: first.baseline.lines,
                statements: first.baseline.statements,
                functions: first.baseline.functions,
                branches: first.baseline.branches
              },
              exemptions: {},
              follow_ups: {},
              packages: { "@beep/example": first.baseline }
            })
          )
          yield* f.fs.writeFileString(argument14, encoded20)
          const failure = yield* compareCoverageProducerArtifacts(f.root, {
            ...f.options,
            base: "refs/heads/missing-base"
          }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})), Effect.flip)
          expect(failure.message).toContain(
            "Failed to read the coverage comparison baseline from refs/heads/missing-base"
          )
        })
      )
    })
    describe("checkout and source identity", () => {
      it.effect("keeps the explicit run base and scope stable when origin main advances", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          const resolve = resolveCoverageProducerIdentity(f.root, {
            base: f.identity.baseSha,
            packageNames: ["@beep/example"]
          }).pipe(
            Effect.provideService(
              ConfigProvider.ConfigProvider,
              ConfigProvider.fromUnknown({ GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" })
            )
          )
          const before = yield* resolve
          for (const args of [
            ["update-ref", "refs/remotes/origin/main", f.identity.baseSha],
            [
              "-c",
              "user.name=Fixture",
              "-c",
              "user.email=fixture@example.test",
              "commit",
              "--allow-empty",
              "--no-gpg-sign",
              "-m",
              "advanced main"
            ],
            ["update-ref", "refs/remotes/origin/main", "HEAD"],
            ["update-ref", "HEAD", f.identity.executionSha]
          ]) {
            const result = yield* StepExec.runCaptured({ command: "git", args, cwd: f.root })
            expect(result.exitCode).toBe(0)
          }
          const moving = yield* StepExec.runCaptured({
            command: "git",
            args: ["rev-parse", "origin/main"],
            cwd: f.root
          })
          expect(Str.trim(moving.output)).not.toBe(before.baseSha)
          const resolved8 = yield* resolve
          expect(resolved8).toEqual(before)
        })
      )

      it.effect("fails closed when a selected shard never uploaded", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          const rows: Array<CoverageDiagnostic> = []
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(
            Effect.provideService(CoverageDiagnostics, {
              record: (batch) =>
                Effect.sync(() => {
                  rows.push(...batch)
                })
            }),
            Effect.flip
          )
          expect(failure.message).toContain("missing producer partitions: unit-2.")
          expect(rows).toEqual([{ _tag: "missing-producer-artifact", partitionId: "unit-2" }])
        })
      )

      it.effect("accepts an unallocated partition that expects no package", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          yield* f.write(2)
          const complete = yield* collectCoverageProducerArtifacts(f.root, f.options)
          const planned = CoverageProducerCompareOptions.make({
            ...f.options,
            expectedPartitions: A.append(
              f.options.expectedPartitions,
              CoverageProducerPartition.make({ partitionId: "unit-empty", packages: [] })
            )
          })
          const absent = yield* collectCoverageProducerArtifacts(f.root, planned)
          expect(absent).toEqual(complete)
          yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/artifacts/shard-empty",
              identity: f.identity,
              partitionId: "unit-empty",
              packages: []
            })
          )
          const present = yield* collectCoverageProducerArtifacts(f.root, planned)
          expect(present).toEqual(complete)
        })
      )

      it.effect("rejects changed checkout identity before consuming reports", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({
              ...f.options,
              identity: CoverageProducerIdentity.make({ ...f.identity, executionSha: Str.repeat(40)("b") })
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("differs from the checkout")
        })
      )

      it.effect("refuses to overwrite an existing producer manifest", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          const failure = yield* f.write(1).pipe(Effect.flip)
          expect(failure.message).toContain("already exists")
        })
      )

      it.effect("rejects a newly selected executable source omitted by the producer", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.fs.writeFileString(
            f.path.join(f.packageRoot, "src/untouched.ts"),
            "export const untouched = () => 42;\n"
          )
          const failure = yield* f.write(1).pipe(Effect.flip)
          expect(failure.message).toContain("missing executable source")
        })
      )

      it.effect("binds the actual execution SHA while keeping the requested PR head separate", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          const identity = yield* resolveCoverageProducerIdentity(f.root, {
            base: "HEAD",
            packageNames: ["@beep/example"]
          }).pipe(
            Effect.provideService(
              ConfigProvider.ConfigProvider,
              ConfigProvider.fromUnknown({
                BEEP_COVERAGE_RUN_ID: "producer",
                BEEP_COVERAGE_RUN_ATTEMPT: "3",
                GITHUB_RUN_ID: "consumer",
                GITHUB_RUN_ATTEMPT: "9",
                BEEP_COVERAGE_REQUEST_HEAD_SHA: Str.repeat(40)("b")
              })
            )
          )
          expect(identity.executionSha).toBe(f.identity.executionSha)
          expect(identity.baseSha).toBe(f.identity.executionSha)
          expect(identity.requestHeadSha).toBe(Str.repeat(40)("b"))
          expect(identity.runId).toBe("producer")
          expect(identity.runAttempt).toBe(3)
          const fallback = yield* resolveCoverageProducerIdentity(f.root, {
            base: "HEAD",
            packageNames: ["@beep/example"]
          }).pipe(
            Effect.provideService(
              ConfigProvider.ConfigProvider,
              ConfigProvider.fromUnknown({ GITHUB_RUN_ID: "producer", GITHUB_RUN_ATTEMPT: "3" })
            )
          )
          expect(fallback.scopeDigest).toBe(identity.scopeDigest)
          expect(fallback.requestHeadSha).toBeUndefined()
        })
      )

      it.effect("accepts genuine remapped Istanbul ranges and implicit else locations without losing counters", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          const remapped = {
            ...f.raw,
            statementMap: R.map(f.raw.statementMap, (range) => ({ ...range, end: { ...range.end, column: null } })),
            fnMap: R.map(f.raw.fnMap, ({ line: _line, ...fn }) => ({
              ...fn,
              loc: { ...fn.loc, end: { ...fn.loc.end, column: null } }
            })),
            branchMap: R.map(f.raw.branchMap, ({ line: _line, ...branch }) => ({
              ...branch,
              locations: A.map(branch.locations, (range, index) => (index === 0 ? range : { start: {}, end: {} }))
            })),
            s: R.map(f.raw.s, () => 1),
            f: R.map(f.raw.f, () => 1),
            b: R.map(f.raw.b, (hits) => A.map(hits, () => 1))
          }
          const argument15 = f.path.join(f.packageRoot, "coverage/coverage-final.json")
          const encoded21 = yield* encode({ [f.raw.path]: remapped })
          yield* f.fs.writeFileString(argument15, encoded21)
          const selection = CoverageProducerPackage.make({
            packageName: "@beep/example",
            packagePath: f.packagePath,
            expectedTestFiles: [f.tests[0] ?? ""],
            testReportPath: "coverage/unit-results.json",
            testRuntime: nativeTestRuntime,
            testRuntimeVersion: nativeTestVersion
          })
          yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/remapped/one",
              identity: f.identity,
              partitionId: "one",
              packages: [selection]
            })
          )
          const snapshots = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({
              artifactRoot: ".beep/remapped",
              identity: f.identity,
              scoped: true,
              expectedPartitions: [CoverageProducerPartition.make({ partitionId: "one", packages: [selection] })]
            })
          )
          expect(snapshots[0]?.baseline.uncovered).toEqual({ lines: 0, statements: 0, functions: 0, branches: 0 })
          expect(snapshots[0]?.baseline.branches).toBe(100)
        })
      )
    })
    describe("manifest and raw counter validation", () => {
      it.effect("decodes an older sealed manifest as canonical coverage with no preparation commands", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const encoded9 = yield* encode({
            ...f.manifest,
            packages: [{ ...f.entry, selection: Struct.omit(f.entry.selection, ["preparationCommands", "testOnly"]) }]
          })
          const manifest = yield* decodeManifest(encoded9)
          expect(manifest.packages[0]?.selection.preparationCommands).toEqual([])
          expect(manifest.packages[0]?.selection.testOnly).toBe(false)
        })
      )
      it.effect("selects the newest sealed attempt per partition without replaying successful older partitions", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          yield* f.fs.rename(
            f.path.join(f.root, ".beep/artifacts/shard-2"),
            f.path.join(f.root, ".beep/artifacts/old-shard-2")
          )
          yield* f.write(2, false, 2)
          yield* f.fs.writeFileString(
            f.path.join(f.root, ".beep/artifacts/old-shard-2", f.entry.reportPath),
            "obsolete report"
          )
          const snapshots = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({
              ...f.options,
              identity: CoverageProducerIdentity.make({ ...f.identity, runAttempt: 3 })
            })
          )
          expect(snapshots[0]?.baseline.branches).toBe(100)
        })
      )

      it.effect("rejects a newer corrupted attempt instead of falling back to an older sealed partition", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          yield* f.fs.rename(
            f.path.join(f.root, ".beep/artifacts/shard-2"),
            f.path.join(f.root, ".beep/artifacts/old-shard-2")
          )
          yield* f.write(2, false, 2)
          yield* f.fs.writeFileString(
            f.path.join(f.root, ".beep/artifacts/shard-2", f.entry.reportPath),
            "corrupted report"
          )
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({
              ...f.options,
              identity: CoverageProducerIdentity.make({ ...f.identity, runAttempt: 2 })
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("digest")
        })
      )

      for (const scenario of ["missing", "attempt", "git"] as const) {
        it.effect(`rejects ${scenario} execution provenance`, () =>
          Effect.gen(function* () {
            const f = yield* fixture()
            const failure = yield* resolveCoverageProducerIdentity(f.root, {
              base: scenario === "git" ? "nonexistent-ref" : "HEAD",
              packageNames: []
            }).pipe(
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromUnknown(
                  scenario === "missing"
                    ? {}
                    : { GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: scenario === "attempt" ? "invalid" : "1" }
                )
              ),
              Effect.flip
            )
            expect(failure.message).toContain(
              scenario === "missing"
                ? "required"
                : scenario === "attempt"
                  ? "invalid workflow attempt"
                  : "cannot resolve"
            )
          })
        )
      }

      it.effect("rejects report bytes from an unsuccessful suite", () =>
        Effect.gen(function* () {
          const f = yield* fixture()
          yield* f.write(1)
          const argument16 = f.path.join(f.packageRoot, "coverage/unit-results.json")
          const encoded22 = yield* encode({
            success: false,
            numFailedTests: 1,
            numFailedTestSuites: 1,
            testResults: []
          })
          yield* f.fs.writeFileString(argument16, encoded22)
          const failure = yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/artifacts/failed",
              identity: f.identity,
              partitionId: "failed",
              packages: [
                CoverageProducerPackage.make({
                  packageName: "@beep/example",
                  packagePath: f.packagePath,
                  expectedTestFiles: f.tests,
                  testReportPath: "coverage/unit-results.json",
                  testRuntime: nativeTestRuntime,
                  testRuntimeVersion: nativeTestVersion
                })
              ]
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("unsuccessful")
        })
      )

      for (const [scenario, patch] of R.toEntries({
        attempt: { runAttempt: 2 },
        run: { runId: "different-run" },
        requestHead: { requestHeadSha: Str.repeat(40)("b") },
        base: { baseSha: Str.repeat(40)("b") },
        scope: { scopeDigest: Str.repeat(64)("b") }
      })) {
        it.effect(`rejects stale ${scenario} provenance`, () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            yield* rejectChangedManifest(
              f,
              CoverageProducerManifest.make({
                ...f.manifest,
                identity: CoverageProducerIdentity.make({ ...f.manifest.identity, ...patch })
              })
            )
          })
        )
      }
      for (const [scenario, patch] of R.toEntries({
        partition: { partitionId: "unplanned" },
        assignment: { packages: [] }
      })) {
        it.effect(`rejects unexpected ${scenario}`, () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            yield* rejectChangedManifest(f, CoverageProducerManifest.make({ ...f.manifest, ...patch }))
          })
        )
      }
      const packagePatches = {
        preparation: (_f: ArtifactFixture, entry: CoveragePackageArtifact) => ({
          ...entry,
          selection: CoverageProducerPackage.make({
            ...entry.selection,
            preparationCommands: [["bun", "run", "--cwd", "node_modules/unexpected", "build"]]
          })
        }),
        continuation: (_f: ArtifactFixture, entry: CoveragePackageArtifact) => ({
          ...entry,
          selection: CoverageProducerPackage.make({ ...entry.selection, continuationScripts: ["test:unexpected"] })
        }),
        overlap: (f: ArtifactFixture, entry: CoveragePackageArtifact) => ({
          ...entry,
          actualTestFiles: [f.tests[0] ?? ""]
        }),
        missingTests: (_f: ArtifactFixture, entry: CoveragePackageArtifact) => ({ ...entry, actualTestFiles: [] }),
        sourceHash: (_f: ArtifactFixture, entry: CoveragePackageArtifact) => ({
          ...entry,
          sources: A.map(entry.sources, (source) => ({ ...source, sha256: Str.repeat(64)("b") }))
        }),
        structuralZero: (_f: ArtifactFixture, entry: CoveragePackageArtifact) => ({
          ...entry,
          sources: A.map(entry.sources, (source) => ({ ...source, structuralZero: !source.structuralZero }))
        }),
        reportHash: (_f: ArtifactFixture, entry: CoveragePackageArtifact) => ({
          ...entry,
          reportSha256: Str.repeat(64)("b")
        })
      }
      for (const [scenario, patch] of R.toEntries(packagePatches)) {
        it.effect(`rejects ${scenario} envelope corruption`, () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            yield* rejectChangedManifest(
              f,
              CoverageProducerManifest.make({
                ...f.manifest,
                packages: [CoveragePackageArtifact.make(patch(f, f.entry))]
              })
            )
          })
        )
      }
      const rawPatches = {
        emptyMap: (_f: ArtifactFixture) => ({ statementMap: {}, fnMap: {}, branchMap: {}, s: {}, f: {}, b: {} }),
        counterMap: (_f: ArtifactFixture) => ({ s: {} }),
        negativeHits: (f: ArtifactFixture) => ({ s: R.map(f.raw.s, () => -1) }),
        branchArity: (f: ArtifactFixture) => ({ b: R.map(f.raw.b, () => []) }),
        keyPath: (f: ArtifactFixture) => ({ path: `${f.packagePath}/src/different.ts` }),
        instrumentation: (f: ArtifactFixture) => ({
          statementMap: R.map(f.raw.statementMap, (range) => ({ ...range, start: { ...range.start, line: 10 } }))
        })
      }
      for (const [scenario, patch] of R.toEntries(rawPatches)) {
        it.effect(`rejects ${scenario} raw counter corruption`, () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            const rawPath = `${f.packagePath}/src/choose.ts`
            const report = yield* encode({ [rawPath]: { ...f.raw, path: rawPath, ...patch(f) } })
            yield* f.fs.writeFileString(f.path.join(f.root, ".beep/artifacts/shard-2", f.entry.reportPath), report)
            yield* rejectChangedManifest(
              f,
              CoverageProducerManifest.make({
                ...f.manifest,
                packages: [CoveragePackageArtifact.make({ ...f.entry, reportSha256: yield* sha256Hex(report) })]
              })
            )
          })
        )
      }
    })
    describe("partition completeness", () => {
      it.effect("rejects a consumer plan that omits a selected package", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({ ...f.options, expectedPartitions: [] })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("selected package scope")
        })
      )
      it.effect("rejects a complete partition set containing an incomplete package shard set", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const encoded10 = yield* encode(CoverageProducerManifest.make({ ...f.manifest, packages: [] }))
          yield* f.fs.writeFileString(f.manifestPath, encoded10)
          const expectedPartitions = A.map(f.options.expectedPartitions, (partition) =>
            partition.partitionId === "unit-2"
              ? CoverageProducerPartition.make({ ...partition, packages: [] })
              : partition
          )
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({ ...f.options, expectedPartitions })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("incomplete shard set")
        })
      )
      it.effect("rejects two reported slices for the same shard index", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const selection = CoverageProducerPackage.make({ ...f.entry.selection, shard: { index: 1, total: 2 } })
          const encoded11 = yield* encode(
            CoverageProducerManifest.make({
              ...f.manifest,
              packages: [CoveragePackageArtifact.make({ ...f.entry, selection })]
            })
          )
          yield* f.fs.writeFileString(f.manifestPath, encoded11)
          const expectedPartitions = A.map(f.options.expectedPartitions, (partition) =>
            partition.partitionId === "unit-2"
              ? CoverageProducerPartition.make({ ...partition, packages: [selection] })
              : partition
          )
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({ ...f.options, expectedPartitions })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("shard indexes")
        })
      )
      for (const scenario of ["missing-report", "unexpected-test", "unexpected-source"] as const) {
        it.effect(`refuses to seal ${scenario} producer evidence`, () =>
          Effect.gen(function* () {
            const f = yield* sealedFixture()
            if (scenario === "missing-report") {
              yield* f.fs.remove(f.path.join(f.packageRoot, "coverage/unit-results.json"))
            } else if (scenario === "unexpected-test") {
              const argument17 = f.path.join(f.packageRoot, "coverage/unit-results.json")
              const encoded23 = yield* encode({
                success: true,
                numFailedTests: 0,
                numFailedTestSuites: 0,
                testResults: [{ name: f.path.join(f.root, "test/unselected.test.ts"), status: "passed" }]
              })
              yield* f.fs.writeFileString(argument17, encoded23)
            } else {
              const extra = f.path.join(f.packageRoot, "src/excluded.ts")
              const argument18 = f.path.join(f.packageRoot, "coverage/coverage-final.json")
              const encoded24 = yield* encode({ [f.raw.path]: f.raw, [extra]: { ...f.raw, path: extra } })
              yield* f.fs.writeFileString(argument18, encoded24)
            }
            const failure = yield* writeCoverageProducerArtifact(
              f.root,
              CoverageProducerWriteOptions.make({
                artifactRoot: ".beep/rejected",
                identity: f.identity,
                partitionId: "rejected",
                packages: [f.entry.selection]
              })
            ).pipe(Effect.flip)
            expect(failure.message).toContain("Coverage artifact:")
          })
        )
      }
    })
    describe("contained filesystem artifacts", () => {
      it.effect("refuses to publish through a symlinked artifact directory", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const fs = yield* FileSystem.FileSystem
          const outside = f.path.join(f.root, "outside-artifacts")
          yield* fs.makeDirectory(outside)
          yield* fs.symlink(outside, f.path.join(f.root, ".beep/unsafe-output"))
          const failure = yield* writeCoverageProducerArtifact(
            f.root,
            CoverageProducerWriteOptions.make({
              artifactRoot: ".beep/unsafe-output",
              identity: f.identity,
              partitionId: "unsafe",
              packages: [f.entry.selection]
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("cannot seal runtime receipt")
          const readDirectory12 = yield* fs.readDirectory(outside)
          expect(readDirectory12).toEqual([])
        })
      )

      it.effect("rejects a sealed report replaced by a filesystem symlink", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const fs = yield* FileSystem.FileSystem
          const reportPath = f.path.join(f.root, ".beep/artifacts/shard-2", f.entry.reportPath)
          const original = yield* fs.readFileString(reportPath)
          const outside = f.path.join(f.root, "outside-report.json")
          yield* fs.writeFileString(outside, original)
          yield* fs.remove(reportPath)
          yield* fs.symlink(outside, reportPath)
          const failure = yield* collectCoverageProducerArtifacts(f.root, f.options).pipe(Effect.flip)
          expect(failure.message).toContain("cannot safely read")
        })
      )

      it.effect("rejects duplicate partitions even when their manifests are identical", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          yield* f.fs.makeDirectory(f.path.join(f.root, ".beep/artifacts/duplicate"), { recursive: true })
          const argument19 = f.path.join(f.root, ".beep/artifacts/duplicate/manifest.json")
          const encoded25 = yield* encode(f.manifest)
          yield* f.fs.writeFileString(argument19, encoded25)
          yield* rejectChangedManifest(f, f.manifest)
        })
      )
      it.effect("rejects tied obsolete attempts even when a newer partition is available", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          yield* f.fs.copy(
            f.path.join(f.root, ".beep/artifacts/shard-2"),
            f.path.join(f.root, ".beep/artifacts/duplicate-old-shard-2")
          )
          yield* f.fs.rename(
            f.path.join(f.root, ".beep/artifacts/shard-2"),
            f.path.join(f.root, ".beep/artifacts/old-shard-2")
          )
          yield* f.write(2, false, 2)
          const failure = yield* collectCoverageProducerArtifacts(
            f.root,
            CoverageProducerCompareOptions.make({
              ...f.options,
              identity: CoverageProducerIdentity.make({ ...f.identity, runAttempt: 3 })
            })
          ).pipe(Effect.flip)
          expect(failure.message).toContain("duplicate producer partition attempt")
        })
      )
      it.effect("rejects source bytes changed after the producer executed", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          yield* f.fs.writeFileString(f.path.join(f.packageRoot, "src/choose.ts"), "export const changed = 1;\n")
          yield* rejectChangedManifest(f, f.manifest)
        })
      )
      it.effect("rejects report paths escaping the selected source root", () =>
        Effect.gen(function* () {
          const f = yield* sealedFixture()
          const report = yield* encode({ "../escape.ts": f.raw })
          yield* f.fs.writeFileString(f.path.join(f.root, ".beep/artifacts/shard-2", f.entry.reportPath), report)
          yield* rejectChangedManifest(
            f,
            CoverageProducerManifest.make({
              ...f.manifest,
              packages: [CoveragePackageArtifact.make({ ...f.entry, reportSha256: yield* sha256Hex(report) })]
            })
          )
        })
      )
    })
  }
)

const grantTitle = "proves grant union and principal isolation for every two-matter grant triple"
const grantProof = {
  model: "Authorize",
  engine: "finite-table",
  rule: "IsolatedGrantUnion",
  policies: 64,
  reads: 256,
  proved: true
}
it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "verifyCoverageInvocationRun",
  (it) => {
    const listed = ["packages/law/test/a.test.ts", "packages/law/test/b.test.ts", "packages/law/test/c.test.ts"]
    const verify = Effect.fnUntraced(function* (
      ran: ReadonlyArray<string>,
      withCoverage: boolean,
      expectedTestFiles: ReadonlyArray<string> = listed,
      shard = { index: 1, total: 2 }
    ) {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-coverage-run-" })
      yield* fs.makeDirectory(path.join(root, "packages/law/coverage"), { recursive: true })
      const results = yield* encode({
        success: true,
        numFailedTests: 0,
        numFailedTestSuites: 0,
        testResults: A.map(ran, (file) => ({ name: path.join(root, file), status: "passed" }))
      })
      yield* fs.writeFileString(path.join(root, "packages/law/coverage/unit-results.json"), results)
      if (withCoverage) yield* fs.writeFileString(path.join(root, "packages/law/coverage/coverage-final.json"), "{}")
      const selection = CoverageProducerPackage.make({
        packageName: "@beep/law",
        packagePath: "packages/law",
        expectedTestFiles,
        testReportPath: "coverage/unit-results.json",
        testRuntime: "node",
        testRuntimeVersion: "22.22.3",
        shard
      })
      const exit = yield* Effect.exit(verifyCoverageInvocationRun(root, selection))
      return Exit.match(exit, { onSuccess: (run) => `ran ${A.length(run.actualTestFiles)}`, onFailure: Cause.pretty })
    })

    const replayTitle = "replays the exact verdict, lock and refused verdict on a fresh ReviewBatch"
    const verdictStep = (recordedAt: number) => ({
      _tag: "RecordVerdict",
      judgment: { itemId: "x", batchId: "A", verdict: "right", note: "x", recordedAt }
    })
    const proofReports: Readonly<Record<string, unknown>> = {
      [grantTitle]: { modelProof: grantProof },
      "proves the revision bounds across all allowed option counts": {
        modelProof: {
          model: "Question",
          engine: "Prove.report",
          solverSha256,
          proved: true,
          commands: [{ command: "AnswerQuestion", paths: 51, schema: "Proved" }],
          invariants: ["LatestWithinMaximum"],
          transitions: ["MaximumNeverDecreases"]
        }
      },
      [replayTitle]: {
        lockReplay: {
          trace: [verdictStep(300), { _tag: "LockBatch", batchId: "A", lockedAt: 400 }, verdictStep(500)],
          outcome: "BatchAlreadyLocked"
        }
      },
      "proves revision maxima and safe allocation with one prior counter": {
        modelProof: {
          model: "RevisionStep",
          engine: "Prove.report",
          solverSha256,
          proved: true,
          commands: [{ command: "Observe", paths: 4, schema: "Proved" }],
          invariants: [],
          transitions: ["KeepsMaximum", "AllocatesSuccessor", "AppendsSelectedItem"]
        }
      },
      "proves lock safety independently of the pure revision operations": {
        modelProof: {
          model: "ReviewBatch",
          engine: "Prove.report",
          solverSha256,
          proved: true,
          commands: [
            { command: "RecordVerdict", paths: 7, schema: "Proved" },
            { command: "LockBatch", paths: 5, schema: "Proved" }
          ],
          invariants: ["LockRequiresJudgment"],
          transitions: ["NoWritesAfterLock"]
        }
      },
      "proves a batch must have a verdict before locking and cannot change after locking": {
        modelProof: {
          model: "Batch",
          engine: "Prove.report",
          solverSha256,
          proved: true,
          commands: [
            { command: "RecordVerdict", paths: 2, schema: "Proved" },
            { command: "LockBatch", paths: 3, schema: "Proved" }
          ],
          invariants: ["OnlyRecordedBatchesLock"],
          transitions: ["NoWritesAfterLock"]
        }
      },
      "finds the shortest write after lock when the verdict guard is missing": {
        modelProof: {
          model: "BrokenBatch",
          engine: "Prove.report",
          solverSha256,
          proved: false,
          commands: [
            { command: "RecordVerdict", paths: 2, schema: "Proved" },
            { command: "LockBatch", paths: 3, schema: "Proved" }
          ],
          invariants: ["OnlyRecordedBatchesLock"],
          transitions: ["NoWritesAfterLock"]
        },
        modelCounterexample: ["RecordVerdict", "LockBatch", "RecordVerdict"]
      },
      "checks both rules with the native engine and exposes the missing guard": {
        modelNative: [
          {
            complete: true,
            depth: 3,
            transitions: 32,
            rules: [
              { name: "Batch.OnlyRecordedBatchesLock", standing: "proved" },
              { name: "Batch.NoWritesAfterLock", standing: "proved" }
            ]
          },
          {
            complete: true,
            depth: 3,
            transitions: 32,
            rules: [
              { name: "BrokenBatch.OnlyRecordedBatchesLock", standing: "proved" },
              { name: "BrokenBatch.NoWritesAfterLock", standing: "broken" }
            ]
          }
        ]
      }
    }
    const modelReports = [
      {
        owner: "matters",
        files: [
          {
            file: "Authorize.search.test.ts",
            search: {
              index: 0,
              evidence: { model: "Authorize", engine: "enumeration", staffingPairs: 16, reads: 576 }
            },
            titles: ["checks both namespaces for every pair of two-matter staffing subsets", grantTitle]
          }
        ]
      },
      {
        owner: "review",
        files: [
          {
            file: "Batch.prove.test.ts",
            search: {
              index: 1,
              evidence: {
                model: "Batch",
                engine: "Explore.check",
                solverSha256,
                depth: 3,
                budget: 1000,
                complete: 3,
                sequences: 5,
                states: 5
              }
            },
            titles: [
              "proves a batch must have a verdict before locking and cannot change after locking",
              "explores the qualification batch across three commands",
              "finds the shortest write after lock when the verdict guard is missing",
              "checks both rules with the native engine and exposes the missing guard"
            ]
          },
          {
            file: "ReviewBatch.test.ts",
            search: {
              index: 2,
              evidence: {
                model: "ReviewBatch",
                engine: "Explore.check",
                solverSha256,
                depth: 3,
                budget: 1000,
                complete: 3,
                sequences: 125,
                states: 94
              }
            },
            titles: [
              "proves revision maxima and safe allocation with one prior counter",
              "proves lock safety independently of the pure revision operations",
              "reaches all outcomes except revision exhaustion from an empty sitting in three commands",
              replayTitle
            ]
          },
          {
            file: "RevisionStep.search.test.ts",
            search: {
              index: 0,
              evidence: {
                model: "RevisionStep",
                engine: "enumeration",
                items: ["x", "y"],
                revisions: [1, 2, 9007199254740990, 9007199254740991],
                depth: 3,
                histories: 512
              }
            },
            titles: ["checks revision maxima and exhaustion across three observations"]
          },
          {
            file: "Question.search.test.ts",
            search: {
              index: 0,
              evidence: { model: "Question", engine: "enumeration", sizes: [2, 3, 4, 5], depth: 3, histories: 20672 }
            },
            titles: [
              "checks every choice at both timestamps in three-step histories, including ties and late arrivals",
              "proves the revision bounds across all allowed option counts"
            ]
          }
        ]
      }
    ]
    it.effect("requires two failed lock replays with the exact forbidden write", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.makeTempDirectoryScoped()
        const directory = `${root}/.beep/model-nightly`
        yield* fs.makeDirectory(directory, { recursive: true })
        const trace = [verdictStep(300), { _tag: "LockBatch", batchId: "A", lockedAt: 400 }, verdictStep(500)]
        const lockReplay = { trace, outcome: ["VerdictRecorded"] }
        const assertion = { title: replayTitle, status: "failed", meta: { lockReplay } }
        const file = {
          name: "packages/review/domain/test/ReviewBatch.test.ts",
          status: "failed",
          assertionResults: [assertion]
        }
        const report = { success: false, numFailedTests: 1, numFailedTestSuites: 1, testResults: [file] }
        const verify = verifyLockViolation(root)
        const original = `${directory}/review.json`
        const replay = `${directory}/replay.json`
        const failed = yield* encode(report)
        const reject = Effect.gen(function* () {
          const exit = yield* Effect.exit(verify)
          expect(Exit.isFailure(exit)).toBe(true)
        })
        yield* fs.writeFileString(original, failed)
        yield* reject
        for (const invalid of [
          { ...report, success: true },
          { ...report, numFailedTests: 2 },
          {
            ...report,
            testResults: [{ ...file, assertionResults: [assertion, { title: "other", status: "passed" }] }]
          },
          { ...report, testResults: [file, file] },
          { ...report, testResults: [{ ...file, name: "test/ReviewBatch.test.ts" }] },
          { ...report, testResults: [{ ...file, assertionResults: [assertion, assertion] }] },
          ...A.map(
            [
              { ...assertion, status: "skipped" },
              { ...assertion, title: "other" },
              { ...assertion, meta: {} },
              { ...assertion, meta: { lockReplay: { ...lockReplay, trace: A.take(trace, 2) } } },
              { ...assertion, meta: { lockReplay: { ...lockReplay, outcome: "BatchAlreadyLocked" } } },
              { ...assertion, meta: { lockReplay: { ...lockReplay, outcome: ["BatchLocked"] } } }
            ],
            (test) => ({ ...report, testResults: [{ ...file, assertionResults: [test] }] })
          )
        ]) {
          const text = yield* encode(invalid)
          yield* fs.writeFileString(replay, text)
          yield* reject
        }
        yield* fs.writeFileString(replay, failed)
        yield* fs.writeFileString(original, "truncated")
        yield* reject
        const multiple = yield* encode({
          ...report,
          numFailedTests: 2,
          testResults: [{ ...file, assertionResults: [assertion, { title: "other", status: "failed" }] }]
        })
        yield* fs.writeFileString(original, multiple)
        const finding = yield* verify
        expect(finding).toEqual({
          model: "ReviewBatch",
          rule: "ReviewBatch.NoWritesAfterLock",
          original: lockReplay,
          replay: lockReplay
        })
      })
    )

    it.effect("accepts only the isolated forbidden write followed by the same trace refused on the candidate", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.makeTempDirectoryScoped()
        const directory = `${root}/.beep/model-nightly`
        yield* fs.makeDirectory(directory, { recursive: true })
        const trace = [verdictStep(300), { _tag: "LockBatch", batchId: "A", lockedAt: 400 }, verdictStep(500)]
        const replay = { trace, outcome: ["VerdictRecorded"] }
        const candidate = { trace, outcome: "BatchAlreadyLocked" }
        const name = "packages/review/domain/test/ReviewBatch.test.ts"
        const failed = { title: replayTitle, status: "failed", meta: { lockReplay: replay } }
        const passed = { title: replayTitle, status: "passed", meta: { lockReplay: candidate } }
        const skipped = { title: "sibling", status: "skipped" }
        const file = { name, status: "passed", assertionResults: [passed, skipped] }
        const green = { success: true, numFailedTests: 0, numFailedTestSuites: 0, testResults: [file] }
        const red = {
          success: false,
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [{ name, status: "failed", assertionResults: [failed, skipped] }]
        }
        const write = Effect.fn("writeReplay")(function* (run: string, report: unknown) {
          const text = yield* encode(report)
          yield* fs.writeFileString(`${directory}/${run}.json`, text)
        })
        const verify = verifyLockRepair(root)
        const reject = Effect.gen(function* () {
          const exit = yield* Effect.exit(verify)
          expect(Exit.isFailure(exit)).toBe(true)
        })
        yield* write("candidate", green)
        yield* reject
        yield* write("replay", green)
        yield* reject
        yield* write("replay", red)
        const evidence = yield* verify
        expect(evidence).toEqual({ replay, candidate })
        for (const invalid of [
          red,
          { ...green, testResults: [] },
          { ...green, testResults: [file, file] },
          { ...green, testResults: [{ ...file, name: "other.ts" }] },
          { ...green, testResults: [{ name, status: "passed" }] }
        ]) {
          yield* write("candidate", invalid)
          yield* reject
        }
        for (const assertionResults of [
          [skipped],
          [passed, passed],
          [passed, { ...skipped, status: "pending" }],
          [passed, { ...skipped, status: "passed" }],
          [
            { ...passed, status: "skipped" },
            { ...skipped, status: "passed" }
          ],
          [{ title: replayTitle, status: "passed" }],
          [{ ...passed, meta: { lockReplay: replay } }],
          [{ ...passed, meta: { lockReplay: { ...candidate, trace: [verdictStep(500)] } } }],
          [{ ...passed, meta: { lockReplay: { ...candidate, trace: [trace[1], trace[0], trace[2]] } } }]
        ]) {
          yield* write("candidate", { ...green, testResults: [{ ...file, assertionResults }] })
          yield* reject
        }
      })
    )

    it.effect("requires deep searches alongside every proof in the nightly reports", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.makeTempDirectoryScoped()
        const directory = `${root}/.beep/model-nightly`
        yield* fs.makeDirectory(directory, { recursive: true })
        const write = Effect.fnUntraced(function* (owner: string, testResults: ReadonlyArray<unknown>) {
          const text = yield* encode({ success: true, numFailedTests: 0, numFailedTestSuites: 0, testResults })
          yield* fs.writeFileString(`${directory}/${owner}.json`, text)
        })
        const bounds = { depth: 5, complete: 5, budget: 30000 }
        const searches: Readonly<
          Record<string, { readonly title: string; readonly counts: Readonly<Record<string, number>> }>
        > = {
          Authorize: {
            title: "checks both namespaces for every pair of three-matter staffing subsets",
            counts: { staffingPairs: 64, reads: 4096 }
          },
          Batch: {
            title: "explores the qualification batch across five commands",
            counts: { ...bounds, sequences: 9, states: 9 }
          },
          ReviewBatch: {
            title: "checks locks and verdicts across five commands",
            counts: { ...bounds, sequences: 8590, states: 7114 }
          },
          RevisionStep: {
            title: "checks revision maxima and exhaustion across four observations",
            counts: { depth: 4, histories: 4096 }
          },
          Question: {
            title: "checks every choice at both timestamps in four-step histories",
            counts: { depth: 4, histories: 368928 }
          }
        }
        const { proof, search, evidence } = docketAssertions()
        const deep = {
          ...search,
          title: "checks settlement and retry across five attempts",
          meta: { modelSearch: { ...evidence, ...bounds, sequences: 48, states: 20 } }
        }
        const docket = {
          name: "packages/intake/domain/test/Docket.test.ts",
          status: "passed",
          assertionResults: [proof, deep]
        }
        const verify = verifyNightlyModelResults(root)
        yield* write("intake", [docket])
        const profiles = A.map(modelReports, ({ owner, files }) => {
          const report = (shallow?: string) =>
            A.map(files, ({ file, titles, search }) => ({
              name: `packages/${owner}/domain/test/${file}`,
              status: "passed",
              assertionResults: A.map(titles, (title, index) => {
                if (search.index !== index) return { title, status: "passed", meta: proofReports[title] }
                const deep = O.getOrThrow(R.get(searches, search.evidence.model))
                return {
                  title: deep.title,
                  status: "passed",
                  meta: { modelSearch: { ...search.evidence, ...(shallow === deep.title ? {} : deep.counts) } }
                }
              })
            }))
          return { owner, files, report }
        })
        for (const { owner, report } of profiles) yield* write(owner, report())
        yield* verify
        for (const { owner, files, report } of profiles) {
          for (const { search } of files) {
            const { title } = O.getOrThrow(R.get(searches, search.evidence.model))
            yield* write(owner, report(title))
            const failure = yield* Effect.flip(verify)
            expect(failure.message).toContain(title)
            expect(failure.message).toContain("unexpected model evidence")
          }
          yield* write(owner, report())
        }
        for (const invalid of [
          [],
          [docket, docket],
          [{ ...docket, assertionResults: [proof, search] }],
          [{ ...docket, assertionResults: [proof, { ...deep, meta: search.meta }] }],
          [{ ...docket, assertionResults: [deep] }],
          [{ ...docket, assertionResults: undefined }]
        ]) {
          yield* write("intake", invalid)
          const rejected = yield* Effect.exit(verify)
          expect(Exit.isFailure(rejected)).toBe(true)
        }
        yield* write("intake", [docket])
        const accepted = yield* verify
        expect(accepted).toHaveLength(15)
        const deepAccess = {
          title: O.getOrThrow(R.get(searches, "Authorize")).title,
          status: "passed",
          meta: { modelSearch: { model: "Authorize", engine: "enumeration", staffingPairs: 64, reads: 4096 } }
        }
        for (const extra of [
          [],
          [{ title: grantTitle, status: "passed", meta: { modelProof: { ...grantProof, proved: false } } }]
        ]) {
          yield* write("matters", [
            {
              name: "packages/matters/domain/test/Authorize.search.test.ts",
              status: "passed",
              assertionResults: [deepAccess, ...extra]
            }
          ])
          const failure = yield* Effect.flip(verify)
          expect(failure.message).toContain(grantTitle)
        }
      })
    )
    for (const { owner, files } of modelReports) {
      it.effect(`requires each ${owner} model assertion even when all files pass`, () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "model-assertions-" })
          const packagePath = `packages/${owner}/domain`
          const directory = path.join(root, packagePath, "coverage")
          yield* fs.makeDirectory(directory, { recursive: true })
          yield* fs.writeFileString(path.join(directory, "coverage-final.json"), "{}")
          const selection = CoverageProducerPackage.make({
            packageName: `@beep/${owner}-domain`,
            packagePath,
            expectedTestFiles: A.map(files, ({ file }) => `${packagePath}/test/${file}`),
            testReportPath: "coverage/unit-results.json",
            testRuntime: "node",
            testRuntimeVersion: "22.22.3"
          })
          const check = Effect.fnUntraced(function* (
            skipped?: string,
            omitEvidenceFor?: string,
            alter?: (json: string) => string
          ) {
            const testResults = A.map(files, ({ file, titles, search }) => ({
              name: path.join(root, packagePath, "test", file),
              status: "passed",
              assertionResults: A.map(titles, (title, index) => ({
                title,
                status: title === skipped ? "pending" : "passed",
                meta:
                  title === omitEvidenceFor
                    ? undefined
                    : search?.index === index
                      ? { modelSearch: search.evidence }
                      : proofReports[title]
              }))
            }))
            const results = yield* encode({ success: true, numFailedTests: 0, numFailedTestSuites: 0, testResults })
            yield* fs.writeFileString(
              path.join(directory, "unit-results.json"),
              alter === undefined ? results : alter(results)
            )
            return yield* verifyCoverageInvocationRun(root, selection).pipe(
              Effect.match({ onFailure: (error) => error.message, onSuccess: () => "accepted" })
            )
          })
          const complete = yield* check()
          expect(complete).toBe("accepted")
          if (owner === "review") {
            for (const alter of [
              Str.replace('"RecordVerdict","LockBatch","RecordVerdict"', '"RecordVerdict","RecordVerdict","LockBatch"'),
              Str.replace('"recordedAt":500', '"recordedAt":501'),
              Str.replace('"lockedAt":400', '"lockedAt":400,"extra":true'),
              Str.replace('"outcome":"BatchAlreadyLocked"', '"outcome":"RevisionExhausted"'),
              Str.replace('"outcome":"BatchAlreadyLocked"', '"outcome":["VerdictRecorded"]'),
              Str.replace('"standing":"broken"', '"standing":"proved"'),
              Str.replace('"proved":false', '"proved":true'),
              Str.replace('"sequences":5,"states":5', '"sequences":4,"states":5'),
              Str.replace('"histories":512', '"histories":511'),
              Str.replace("9007199254740990,9007199254740991", "3,4"),
              Str.replace('"schema":"Proved"', '"schema":"Unknown"')
            ]) {
              const altered = yield* check(undefined, undefined, alter)
              expect(altered).toContain("unexpected model evidence")
            }
          }
          for (const { file, titles } of files) {
            for (const title of titles) {
              const failure = yield* check(title)
              expect(failure).toContain(title)
              const omitted = yield* check(undefined, title)
              expect(omitted).toContain("unexpected model evidence")
              expect(omitted).toContain(file)
            }
          }
        })
      )
    }

    it.effect("requires the Docket proof and search even when the suite passed", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "model-results-" })
        const packagePath = "packages/intake/domain"
        const file = `${packagePath}/test/Docket.test.ts`
        const directory = path.join(root, packagePath, "coverage")
        yield* fs.makeDirectory(directory, { recursive: true })
        yield* fs.writeFileString(path.join(directory, "coverage-final.json"), "{}")
        const selection = CoverageProducerPackage.make({
          packageName: "@beep/intake-domain",
          packagePath,
          expectedTestFiles: [file],
          testReportPath: "coverage/unit-results.json",
          testRuntime: "node",
          testRuntimeVersion: "22.22.3"
        })
        const { proof, search, evidence } = docketAssertions()
        const check = Effect.fnUntraced(function* (
          assertionResults?: ReadonlyArray<{ readonly title: string; readonly status: string; readonly meta?: unknown }>
        ) {
          const results = yield* encode({
            success: true,
            numFailedTests: 0,
            numFailedTestSuites: 0,
            testResults: [{ name: path.join(root, file), status: "passed", assertionResults }]
          })
          yield* fs.writeFileString(path.join(directory, "unit-results.json"), results)
          return yield* Effect.exit(verifyCoverageInvocationRun(root, selection))
        })
        const complete = yield* check([proof, search])
        expect((yield* complete).modelResults).toEqual([
          { file, ...proof },
          { file, ...search }
        ])
        for (const change of [
          { solverSha256: undefined },
          { solverSha256: "unexpected" },
          { model: "ReviewBatch" },
          { engine: "enumeration" },
          { depth: 2 },
          { budget: 10 },
          { complete: 2 },
          { sequences: 27 },
          { states: 11 },
          { truncated: true },
          { counterexample: ["unexpected transition"] }
        ]) {
          const invalid = yield* check([proof, { ...search, meta: { modelSearch: { ...evidence, ...change } } }])
          expect(Exit.isFailure(invalid)).toBe(true)
        }
        for (const change of [
          { solverSha256: undefined },
          { solverSha256: "unexpected" },
          { proved: false },
          { proved: "inconclusive" },
          { timeout: true },
          { commands: [] },
          { transitions: [] },
          { model: "Question" },
          { engine: "story" }
        ]) {
          const rejected = yield* check([
            { ...proof, meta: { modelProof: { ...proof.meta.modelProof, ...change } } },
            search
          ])
          expect(Exit.isFailure(rejected)).toBe(true)
        }
        const misplaced = yield* check([
          { ...proof, meta: search.meta },
          { title: search.title, status: "passed" }
        ])
        expect(Exit.isFailure(misplaced)).toBe(true)
        const skipped = yield* check([search, { ...proof, status: "pending" }])
        const missing = yield* check([proof])
        const noAssertions = yield* check()
        const duplicate = yield* check([proof, search, search])
        expect(Exit.isSuccess(complete)).toBe(true)
        expect(Exit.isFailure(skipped)).toBe(true)
        expect(Exit.isFailure(missing)).toBe(true)
        expect(Exit.isFailure(noAssertions)).toBe(true)
        expect(Exit.isFailure(duplicate)).toBe(true)
        const empty = yield* encode({ success: true, numFailedTests: 0, numFailedTestSuites: 0, testResults: [] })
        yield* fs.writeFileString(path.join(directory, "unit-results.json"), empty)
        const omitted = yield* Effect.exit(verifyCoverageInvocationRun(root, selection))
        const removed = yield* Effect.exit(
          verifyCoverageInvocationRun(
            root,
            CoverageProducerPackage.make({
              ...selection,
              expectedTestFiles: []
            })
          )
        )
        const otherShard = yield* Effect.exit(
          verifyCoverageInvocationRun(
            root,
            CoverageProducerPackage.make({
              ...selection,
              shard: { index: 2, total: 2 }
            })
          )
        )
        expect(Exit.isFailure(omitted)).toBe(true)
        expect(Exit.isFailure(removed)).toBe(true)
        expect(Exit.isSuccess(otherShard)).toBe(true)
      })
    )

    it.effect("accepts a shard that ran exactly its slice and left coverage data", () =>
      Effect.gen(function* () {
        const outcome = yield* verify(A.take(listed, 2), true)
        expect(outcome).toBe("ran 2")
      })
    )

    it.effect("accepts a shard whose count follows its own sequencer", () =>
      Effect.gen(function* () {
        const outcome = yield* verify(A.take(listed, 1), true)
        expect(outcome).toBe("ran 1")
      })
    )

    it.effect("fails a sharded segment that ran every listed file", () =>
      Effect.gen(function* () {
        const outcome = yield* verify(listed, true, listed, { index: 4, total: 8 })
        expect(outcome).toContain(
          "@beep/law segment 0, shard 4/8: ran all 3 listed test files, so its --shard argument never reached this segment."
        )
      })
    )

    it.effect("accepts an empty slice with no files and no coverage data", () =>
      Effect.gen(function* () {
        const outcome = yield* verify([], false, A.take(listed, 1), { index: 4, total: 8 })
        expect(outcome).toBe("ran 0")
      })
    )

    it.effect("fails a shard that ran its files but left no coverage data", () =>
      Effect.gen(function* () {
        const outcome = yield* verify(A.take(listed, 2), false)
        expect(outcome).toContain("missing required file")
      })
    )
  }
)

it.layer(Layer.provideMerge(CoverageRepositoryTemplateLive, CoverageDiscoveryReplayLayer), { timeout: "30 seconds" })(
  "model results and unsealed shard runs at the collector",
  (it) => {
    const listed = ["packages/law/test/a.test.ts", "packages/law/test/b.test.ts", "packages/law/test/c.test.ts"]
    const collectWithUnsealed = Effect.fnUntraced(function* (
      ranByShard: ReadonlyArray<ReadonlyArray<string>>,
      total: number | "unsharded" = A.length(ranByShard),
      listedByShard: ReadonlyArray<ReadonlyArray<string>> = [],
      packageName = "@beep/law",
      modelResults: CoverageUnsealedRun["modelResults"] = []
    ) {
      const f = yield* fixture()
      for (const offset of [0, 1]) {
        const ran = ranByShard[offset]
        if (ran === undefined) {
          yield* f.write(offset + 1)
          continue
        }
        const selection = CoverageProducerPackage.make({
          packageName,
          invocationId: packageName === "@beep/example" ? "unsealed" : "0",
          packagePath: "packages/law",
          expectedTestFiles: listedByShard[offset] ?? listed,
          testReportPath: "coverage/unit-results.json",
          testRuntime: "node",
          testRuntimeVersion: "22.22.3",
          ...(total === "unsharded" ? {} : { shard: { index: offset + 1, total } })
        })
        yield* f.write(offset + 1, false, 1, [
          CoverageUnsealedRun.make({ selection, actualTestFiles: ran, modelResults })
        ])
      }
      const exit = yield* Effect.exit(collectCoverageProducerArtifacts(f.root, f.options))
      return Exit.match(exit, { onSuccess: () => "complete", onFailure: Cause.pretty })
    })

    it.effect("rejects a changed proof outcome after upload even when the search still passes", () =>
      Effect.gen(function* () {
        const file = "packages/intake/domain/test/Docket.test.ts"
        const { proof, search } = docketAssertions()
        const collect = (proved: boolean) =>
          collectWithUnsealed([[file]], "unsharded", [[file]], "@beep/intake-domain", [
            { file, ...proof, meta: { modelProof: { ...proof.meta.modelProof, proved } } },
            { file, ...search }
          ])
        const valid = yield* collect(true)
        expect(valid).toBe("complete")
        const changed = yield* collect(false)
        expect(changed).toContain(proof.title)
      })
    )

    const file = "packages/matters/domain/test/Authorize.search.test.ts"
    const grantRecord = {
      file,
      title: grantTitle,
      status: "passed",
      meta: { modelProof: grantProof }
    } satisfies CoverageUnsealedRun["modelResults"][number]
    const record = {
      file,
      title: "checks both namespaces for every pair of two-matter staffing subsets",
      status: "passed",
      meta: { modelSearch: { model: "Authorize", engine: "enumeration", staffingPairs: 16, reads: 576 } }
    } satisfies CoverageUnsealedRun["modelResults"][number]

    it.effect("seals only required model evidence and rejects its removal after upload", () =>
      Effect.gen(function* () {
        const f = yield* fixture()
        yield* f.write(1)
        const packageName = "@beep/matters-domain"
        const scope = yield* encode([packageName])
        const identity = CoverageProducerIdentity.make({ ...f.identity, scopeDigest: yield* sha256Hex(scope) })
        const selection = CoverageProducerPackage.make({
          packageName,
          packagePath: f.packagePath,
          expectedTestFiles: [file],
          testReportPath: "coverage/unit-results.json",
          testRuntime: nativeTestRuntime,
          testRuntimeVersion: nativeTestVersion
        })
        const results = yield* encode({
          success: true,
          numFailedTests: 0,
          numFailedTestSuites: 0,
          testResults: [
            {
              name: f.path.join(f.root, file),
              status: "passed",
              assertionResults: [
                { title: record.title, status: record.status, meta: { ...record.meta, debugPath: f.root } },
                grantRecord,
                { title: "unrelated story", status: "passed" }
              ]
            }
          ]
        })
        yield* f.fs.writeFileString(f.path.join(f.packageRoot, selection.testReportPath), results)
        const partition = CoverageProducerPartition.make({ partitionId: "model", packages: [selection] })
        const artifactRoot = ".beep/models"
        yield* writeCoverageProducerArtifact(
          f.root,
          CoverageProducerWriteOptions.make({
            ...partition,
            identity,
            artifactRoot: `${artifactRoot}/model`
          })
        )
        const manifestPath = f.path.join(f.root, artifactRoot, "model/manifest.json")
        const text = yield* f.fs.readFileString(manifestPath)
        const manifest = yield* decodeManifest(text)
        expect(manifest.packages[0]?.modelResults).toEqual([record, grantRecord])
        const options = CoverageProducerCompareOptions.make({
          ...f.options,
          identity,
          artifactRoot,
          expectedPartitions: [partition]
        })
        yield* collectCoverageProducerArtifacts(f.root, options)
        const git = yield* Git
        const missingInput = yield* collectCoverageProducerArtifacts(f.root, options).pipe(
          Effect.provideService(
            Git,
            Git.makeTest({
              revParse: (cwd, ref, options) => git.revParse(cwd, ref === "HEAD" ? ref : "HEAD:missing-input", options)
            })
          ),
          Effect.flip
        )
        expect(missingInput.message).toContain("cannot resolve model input packages")
        expect(A.map(manifest.modelInputs, (input) => input.path)).toEqual([
          "packages",
          "bun.lock",
          "vendor/alchemy",
          "package.json",
          "patches",
          "vitest.solver.setup.ts"
        ])
        for (const modelInputs of [
          A.take(manifest.modelInputs, 3),
          [],
          ...A.map(manifest.modelInputs, (changed) =>
            A.map(manifest.modelInputs, (input) =>
              input.path === changed.path ? { ...input, objectId: identity.executionSha } : input
            )
          )
        ]) {
          const altered = yield* encode({ ...manifest, modelInputs })
          yield* f.fs.writeFileString(manifestPath, altered)
          const stale = yield* Effect.flip(collectCoverageProducerArtifacts(f.root, options))
          expect(stale.message).toContain("model inputs differ")
        }
        const removed = yield* encode({
          ...manifest,
          packages: A.map(manifest.packages, (entry) => ({ ...entry, modelResults: [] }))
        })
        yield* f.fs.writeFileString(manifestPath, removed)
        const error = yield* Effect.flip(collectCoverageProducerArtifacts(f.root, options))
        expect(error.message).toContain(record.title)
      })
    )

    it.effect("rechecks model evidence after the manifest crosses the artifact boundary", () =>
      Effect.gen(function* () {
        const collect = (records: CoverageUnsealedRun["modelResults"]) =>
          collectWithUnsealed([[file]], "unsharded", [[file]], "@beep/matters-domain", records)
        const valid = yield* collect([record, grantRecord])
        expect(valid).toBe("complete")
        for (const incomplete of [[], [record], [grantRecord]]) {
          const missing = yield* collect(incomplete)
          expect(missing).toContain("Expected one passing model check")
        }
        for (const update of [{ policies: 63 }, { reads: 255 }, { proved: false }, { rule: "Other" }]) {
          const invalid = yield* collect([
            record,
            { ...grantRecord, meta: { modelProof: { ...grantProof, ...update } } }
          ])
          expect(invalid).toContain("unexpected model evidence")
        }
        const changed = yield* collect([
          { ...record, meta: { modelSearch: { ...record.meta.modelSearch, reads: 575 } } },
          grantRecord
        ])
        expect(changed).toContain("unexpected model evidence")
        const extra = yield* collect([record, grantRecord, { ...record, title: "unplanned" }])
        expect(extra).toContain("Unexpected model evidence")
      })
    )

    it.effect("accepts shards that together ran every listed file once", () =>
      Effect.gen(function* () {
        const outcome = yield* collectWithUnsealed([A.take(listed, 1), A.drop(listed, 1)])
        expect(outcome).toBe("complete")
      })
    )

    it.effect("names the file a sequencer dropped from every shard", () =>
      Effect.gen(function* () {
        const outcome = yield* collectWithUnsealed([A.take(listed, 1), A.take(A.drop(listed, 1), 1)])
        expect(outcome).toContain(
          "@beep/law segment 0, shards 1,2 of 2: ran 2 distinct of 3 listed test files; missing [packages/law/test/c.test.ts]; extra []; duplicate []."
        )
      })
    )

    it.effect("names a file two shards both ran", () =>
      Effect.gen(function* () {
        const outcome = yield* collectWithUnsealed([A.take(listed, 2), A.drop(listed, 1)])
        expect(outcome).toContain(
          "@beep/law segment 0, shards 1,2 of 2: ran 3 distinct of 3 listed test files; missing []; extra []; duplicate [packages/law/test/b.test.ts]."
        )
      })
    )

    it.effect("refuses a shard set with a shard missing", () =>
      Effect.gen(function* () {
        const outcome = yield* collectWithUnsealed([A.take(listed, 1)], 2)
        expect(outcome).toContain("@beep/law segment 0, shards 1 of 2: incomplete or duplicate shard set.")
      })
    )

    it.effect("accepts an unsharded run that ran every listed file", () =>
      Effect.gen(function* () {
        const outcome = yield* collectWithUnsealed([listed], "unsharded")
        expect(outcome).toBe("complete")
      })
    )

    it.effect("refuses shards that listed different test files", () =>
      Effect.gen(function* () {
        const outcome = yield* collectWithUnsealed([A.take(listed, 1), A.drop(listed, 1)], 2, [
          listed,
          A.drop(listed, 1)
        ])
        expect(outcome).toContain("@beep/law segment 0, shards 1,2 of 2: the shards listed different test files.")
      })
    )

    it.effect("refuses an unsealed run of a package the plan seals", () =>
      Effect.gen(function* () {
        const rows: Array<CoverageDiagnostic> = []
        const outcome = yield* collectWithUnsealed([listed], "unsharded", [], "@beep/example").pipe(
          Effect.provideService(CoverageDiagnostics, {
            record: (batch) =>
              Effect.sync(() => {
                rows.push(...batch)
              })
          })
        )
        expect(outcome).toContain("unsealed run of planned package @beep/example; planned packages must be sealed.")
        expect(rows).toEqual([
          { _tag: "failed-producer-artifact", packageName: "@beep/example", packagePath: "packages/law" }
        ])
      })
    )

    it.effect("names only the first ten missing files", () =>
      Effect.gen(function* () {
        const many = A.map(A.range(10, 22), (index) => `packages/law/test/t${index}.test.ts`)
        const outcome = yield* collectWithUnsealed([A.take(many, 1), A.take(A.drop(many, 1), 1)], 2, [many, many])
        expect(outcome).toContain(
          `ran 2 distinct of 13 listed test files; missing [${A.join(A.take(A.drop(many, 2), 10), ", ")} and 1 more]`
        )
      })
    )

    it.effect("writes each unsealed run into the producer manifest beside the sealed packages", () =>
      Effect.gen(function* () {
        const f = yield* fixture()
        const selection = CoverageProducerPackage.make({
          packageName: "@beep/law",
          packagePath: "packages/law",
          expectedTestFiles: listed,
          testReportPath: "coverage/unit-results.json",
          testRuntime: "node",
          testRuntimeVersion: "22.22.3",
          shard: { index: 1, total: 2 }
        })
        yield* writeCoverageProducerArtifact(
          f.root,
          CoverageProducerWriteOptions.make({
            artifactRoot: ".beep/unsealed-only",
            identity: f.identity,
            partitionId: "repo-cli-1",
            packages: [],
            unsealedRuns: [CoverageUnsealedRun.make({ selection, actualTestFiles: A.take(listed, 1) })]
          })
        )
        const manifest = yield* f.fs
          .readFileString(f.path.join(f.root, ".beep/unsealed-only/manifest.json"))
          .pipe(Effect.flatMap(decodeManifest))
        expect(A.map(manifest.unsealedRuns, (run) => run.actualTestFiles)).toEqual([A.take(listed, 1)])
        expect(manifest.packages).toEqual([])
      })
    )

    it.effect("decodes a manifest written before unsealed runs existed as having none", () =>
      Effect.gen(function* () {
        const f = yield* fixture()
        yield* f.write(1)
        yield* f.write(2)
        const manifestPath = f.path.join(f.root, ".beep/artifacts/shard-1/manifest.json")
        const written = yield* f.fs.readFileString(manifestPath)
        const older = Str.replace(/,\s*"unsealedRuns":\s*\[\]/u, "")(written)
        expect(Str.includes("unsealedRuns")(older)).toBe(false)
        yield* f.fs.writeFileString(manifestPath, older)
        const manifest = yield* decodeManifest(older)
        expect(manifest.unsealedRuns).toEqual([])
        const snapshots = yield* collectCoverageProducerArtifacts(f.root, f.options)
        expect(A.length(snapshots)).toBe(1)
      })
    )
  }
)
