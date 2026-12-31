import { NodeServices } from "@effect/platform-node"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { $RepoCliId } from "@beep/repo-cli/internal/RepoCliId"
import { findRepoRoot } from "@beep/repo-utils/Root"
import { A } from "@beep/utils"

const encodeUnknownJsonEffect = S.encodeUnknownEffect(S.fromJsonString(S.Unknown))

const $I = $RepoCliId.create("test/coverage-turbo-inputs")

const EXPECTED_COVERAGE_INPUTS: ReadonlyArray<string> = [
  "package.json",
  "server/**",
  "src/**",
  "test/**",
  "tsconfig*.json",
  "vitest.config.ts",
  "vitest.coverage.config.ts",
  "$TURBO_ROOT$/vitest.aliases.generated.json",
  "$TURBO_ROOT$/vitest.shared.ts",
  "$TURBO_ROOT$/vitest.setup.ts",
  "$TURBO_ROOT$/vitest.solver.setup.ts",
  "$TURBO_ROOT$/patches/**"
]

class TurboTaskSummary extends S.Opaque<TurboTaskSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    hash: S.String,
    taskId: S.String
  }).pipe(
    $I.annoteSchema("TurboTaskSummary", {
      description: "Task identity and input hash read from a Turbo run summary fixture."
    })
  )
) {}

class TurboRunSummary extends S.Opaque<TurboRunSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    tasks: S.Array(TurboTaskSummary)
  }).pipe(
    $I.annoteSchema("TurboRunSummary", {
      description: "Subset of a Turbo run summary needed by the coverage input tripwire."
    })
  )
) {}

const TurboConfiguration = S.Struct({
  tasks: S.Struct({
    test: S.Struct({ inputs: S.Array(S.String) }),
    coverage: S.Struct({
      cache: S.Boolean,
      inputs: S.Array(S.String)
    })
  })
}).pipe(
  $I.annoteSchema("TurboConfiguration", {
    description: "Coverage input declaration decoded from the repository Turbo configuration."
  })
)

const decodeTurboConfiguration = S.decodeUnknownEffect(S.fromJsonString(TurboConfiguration))
const decodeTurboRunSummary = S.decodeUnknownEffect(S.fromJsonString(TurboRunSummary))

const writeFixtureFile = Effect.fn("CoverageTurboInputsTest.writeFixtureFile")(function* (
  root: string,
  relativePath: string,
  content: string
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const absolutePath = path.join(root, relativePath)

  yield* fs.makeDirectory(path.dirname(absolutePath), { recursive: true })
  yield* fs.writeFileString(absolutePath, content)
})

const writeFixtureJson = Effect.fn("CoverageTurboInputsTest.writeFixtureJson")(function* (
  root: string,
  relativePath: string,
  document: unknown
) {
  yield* writeFixtureFile(root, relativePath, `${yield* encodeUnknownJsonEffect(document)}\n`)
})

const taskHashFromSummary = Effect.fn("CoverageTurboInputsTest.taskHashFromSummary")(function* (
  root: string,
  turboBinary: string,
  taskName: "coverage" | "test" = "coverage"
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const runsDirectory = path.join(root, ".turbo", "runs")

  yield* fs.remove(runsDirectory, { recursive: true, force: true })
  const run = Bun.spawnSync(
    [turboBinary, "run", taskName, "--filter=@fixture/coverage", "--cache=local:rw", "--summarize"],
    {
      cwd: root,
      env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1", TURBO_UI: "stream" },
      stderr: "pipe",
      stdout: "pipe"
    }
  )
  expect(run.exitCode, `${run.stdout.toString()}\n${run.stderr.toString()}`).toBe(0)

  const readDirectory1 = yield* fs.readDirectory(runsDirectory)
  const summaryFiles = pipe(readDirectory1, A.filter(Str.endsWith(".json")))
  expect(summaryFiles).toHaveLength(1)

  const readFileString2 = yield* fs.readFileString(path.join(runsDirectory, summaryFiles[0] ?? "missing-summary.json"))
  const summary = yield* decodeTurboRunSummary(readFileString2)
  const selectedTask = A.findFirst(summary.tasks, (task) => task.taskId === `@fixture/coverage#${taskName}`)

  expect(O.isSome(selectedTask)).toBe(true)
  return pipe(
    selectedTask,
    O.map((task) => task.hash),
    O.getOrElse(() => "missing-task-hash")
  )
})

it.layer(NodeServices.layer, { timeout: "30 seconds" })("coverage Turbo inputs", (it) => {
  it.effect(
    "invalidates test and coverage hashes on verifier edits and keeps docs outside coverage",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const repoRoot = yield* findRepoRoot()
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "coverage-turbo-inputs-" })
      const turboBinary = path.join(repoRoot, "node_modules", ".bin", "turbo")
      const readFileString3 = yield* fs.readFileString(path.join(repoRoot, "turbo.json"))
      const turboConfiguration = yield* decodeTurboConfiguration(readFileString3)
      const coverageTask = turboConfiguration.tasks.coverage

      expect(coverageTask.cache).toBe(false)
      expect(coverageTask.inputs).toEqual(EXPECTED_COVERAGE_INPUTS)

      yield* writeFixtureJson(root, "package.json", {
        name: "coverage-turbo-input-fixture",
        packageManager: "bun@1.4.0",
        private: true,
        workspaces: ["packages/*"]
      })
      yield* writeFixtureJson(root, "packages/coverage/package.json", {
        name: "@fixture/coverage",
        private: true,
        scripts: { coverage: "echo coverage", test: "echo test" }
      })
      yield* writeFixtureJson(root, "turbo.json", {
        tasks: {
          test: { inputs: turboConfiguration.tasks.test.inputs },
          coverage: {
            cache: coverageTask.cache,
            inputs: coverageTask.inputs
          }
        }
      })
      yield* writeFixtureFile(root, ".gitignore", ".turbo/\n")
      yield* writeFixtureJson(root, "vitest.aliases.generated.json", {})
      yield* writeFixtureFile(root, "vitest.shared.ts", "export const shared = true;\n")
      yield* writeFixtureFile(root, "vitest.setup.ts", "export const setup = true;\n")
      yield* writeFixtureFile(root, "packages/coverage/server/index.ts", "export const serverValue = 1;\n")
      yield* writeFixtureFile(root, "packages/coverage/src/index.ts", "export const value = 1;\n")
      yield* writeFixtureFile(root, "packages/coverage/test/index.test.ts", "export const expected = 1;\n")
      yield* writeFixtureFile(root, "packages/coverage/tsconfig.json", "{}\n")
      yield* writeFixtureFile(root, "packages/coverage/vitest.config.ts", "export default {};\n")
      yield* writeFixtureFile(root, "packages/coverage/vitest.coverage.config.ts", "export default {};\n")
      yield* writeFixtureFile(root, "packages/coverage/README.md", "# Initial docs\n")

      for (const input of ["vitest.solver.setup.ts", "patches/domain.patch"]) {
        yield* writeFixtureFile(root, input, "before")
        for (const task of ["test", "coverage"] as const) {
          const original = yield* taskHashFromSummary(root, turboBinary, task)
          yield* writeFixtureFile(root, input, "after")
          const changed = yield* taskHashFromSummary(root, turboBinary, task)
          expect(changed, `${input} should invalidate ${task}`).not.toBe(original)
          yield* writeFixtureFile(root, input, "before")
          const restored = yield* taskHashFromSummary(root, turboBinary, task)
          expect(restored).toBe(original)
        }
      }

      const baselineHash = yield* taskHashFromSummary(root, turboBinary)

      yield* writeFixtureFile(root, "vitest.shared.ts", "export const shared = false;\n")
      const coverageHashFromSummary4 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary4).not.toBe(baselineHash)
      yield* writeFixtureFile(root, "vitest.shared.ts", "export const shared = true;\n")
      const coverageHashFromSummary5 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary5).toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/README.md", "# Docs-only edit\n")
      const coverageHashFromSummary6 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary6).toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/src/index.ts", "export const value = 2;\n")
      const coverageHashFromSummary8 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary8).not.toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/src/index.ts", "export const value = 1;\n")
      const coverageHashFromSummary9 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary9).toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/test/index.test.ts", "export const expected = 2;\n")
      const coverageHashFromSummary10 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary10).not.toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/test/index.test.ts", "export const expected = 1;\n")
      const coverageHashFromSummary11 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary11).toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/vitest.coverage.config.ts", "export default { test: {} };\n")
      const coverageHashFromSummary12 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary12).not.toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/vitest.coverage.config.ts", "export default {};\n")
      const coverageHashFromSummary13 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary13).toBe(baselineHash)

      yield* writeFixtureFile(root, "packages/coverage/server/index.ts", "export const serverValue = 2;\n")
      const coverageHashFromSummary14 = yield* taskHashFromSummary(root, turboBinary)
      expect(coverageHashFromSummary14).not.toBe(baselineHash)
    })
  )
})
