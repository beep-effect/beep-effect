import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { describe, expect } from "@effect/vitest"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Command from "effect/cli/Command"
import * as TestConsole from "effect/testing/TestConsole"

import { lintCommand } from "@beep/repo-cli"
import { TSMorphServiceLive } from "@beep/repo-utils"
import { FsUtilsLive } from "@beep/repo-utils/FsUtils"
import { it } from "@beep/test-runner"
import { A } from "@beep/utils"

import { NodeCommandTestLayer, expectReportedExit, temporaryWorkingDirectory } from "./support/CommandTest.ts"

const runLintCommand = Command.runWith(lintCommand, { version: "0.0.0" })
const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow)
const testLayer = Layer.mergeAll(
  NodeCommandTestLayer,
  FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  TSMorphServiceLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)))
)

it.layer(testLayer, { concurrent: false, timeout: "5 seconds" })((it) => {
  describe("unknown lint subcommand", () => {
    it.effect("fails, names the word and lists the subcommands", () =>
      Effect.gen(function* () {
        yield* Effect.flip(runLintCommand(["unknown-policy"]))
        const logged = yield* TestConsole.logLines
        const errors = yield* TestConsole.errorLines
        const text = A.join(A.map([...logged, ...errors], String), "\n")
        expect(text).toContain('Unknown subcommand "unknown-policy"')
        expect(text).toContain("package-test-typecheck")
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    )
  })

  describe("policy lint command", () => {
    it.effect("rejects --full beside --affected", () =>
      Effect.gen(function* () {
        const exit6 = yield* Effect.exit(runLintCommand(["policy", "--full", "--affected"]))
        expectReportedExit(exit6)
      })
    )
  })

  const BASELINE_FILE = "baseline.jsonc"

  const blindSpotBaselineText = (input: {
    readonly findings: ReadonlyArray<{
      readonly package: string
      readonly directory: string
      readonly kind: string
    }>
    readonly notes?: Readonly<Record<string, string>>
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
        unwired_test_tsconfig: A.length(A.filter(input.findings, (f) => f.kind === "unwired-test-tsconfig"))
      },
      findings: input.findings
    })}\n`

  const writeTestTypecheckPackage = Effect.fn("writeTestTypecheckPackage")(function* (input: {
    readonly directory: string
    readonly name: string
    readonly scripts: Readonly<Record<string, string>>
    readonly tsconfigs: ReadonlyArray<{ readonly fileName: string; readonly include: ReadonlyArray<string> }>
  }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    yield* fs.makeDirectory(path.join(input.directory, "src"), { recursive: true })
    yield* fs.makeDirectory(path.join(input.directory, "test"), { recursive: true })
    yield* fs.writeFileString(
      path.join(input.directory, "package.json"),
      `${encodeJson({ name: input.name, version: "0.0.0", type: "module", scripts: input.scripts })}\n`
    )
    yield* fs.writeFileString(path.join(input.directory, "src", "index.ts"), "export const example = 1;\n")
    yield* fs.writeFileString(
      path.join(input.directory, "test", "Example.test.ts"),
      'import { example } from "@beep/example";\nvoid example;\n'
    )

    yield* Effect.forEach(
      input.tsconfigs,
      Effect.fnUntraced(function* (config) {
        yield* fs.writeFileString(
          path.join(input.directory, config.fileName),
          `${encodeJson({ include: config.include })}\n`
        )
      }),
      { concurrency: 1 }
    )
  })

  describe("package test-typecheck lint command", { concurrent: false }, () => {
    it.effect(
      "identifies uncovered tests by manifest path when package metadata is invalid or unnamed",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem
            for (const [directory, manifest] of [
              ["apps/malformed", "{"],
              ["packages/unnamed", "{}"],
              ["packages/scripts", '{"name":"@beep/scripts","scripts":{"check":42}}']
            ] as const) {
              yield* fs.makeDirectory(`${directory}/test`, { recursive: true })
              yield* fs.writeFileString(`${directory}/package.json`, manifest)
              yield* fs.writeFileString(`${directory}/test/example.ts`, "export {}")
            }
            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck"]))
            expectReportedExit(exit)
            const errorLines = yield* TestConsole.errorLines
            const errors = A.join(A.map(errorLines, String), "\n")
            expect(errors).toContain("apps/malformed/package.json")
            expect(errors).toContain("packages/unnamed/package.json")
            expect(errors).toContain("packages/scripts/package.json")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "reports a package whose check script never typechecks its test sources",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: { check: "bun run beep:check", "beep:check": "tsgo -b tsconfig.json" },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }]
            })
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]))

            const errorLines = yield* TestConsole.errorLines
            expectReportedExit(exit)
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            )
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "accepts a package whose check script transitively runs a test-covering project",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] }
              ]
            })

            yield* runLintCommand(["package-test-typecheck"])

            const logLines = yield* TestConsole.logLines
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0"])
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "reports a test-covering project the check script never runs",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] }
              ]
            })
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]))

            const errorLines = yield* TestConsole.errorLines
            expectReportedExit(exit)
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [unwired-test-tsconfig]"
            )
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "does not treat compiler names echoed as script text as test typechecking",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": 'echo "tsgo -p tsconfig.test.json --noEmit" && tsgo -b tsconfig.json'
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] }
              ]
            })
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]))

            const errorLines = yield* TestConsole.errorLines
            expectReportedExit(exit)
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [unwired-test-tsconfig]"
            )
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "rejects an uncovered package even when a previous report lists it",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: { check: "bun run beep:check", "beep:check": "tsgo -b tsconfig.json" },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }]
            })
            yield* fs.writeFileString(
              BASELINE_FILE,
              blindSpotBaselineText({
                findings: [{ package: "@beep/example", directory: "packages/example", kind: "missing-test-tsconfig" }]
              })
            )

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]))
            expectReportedExit(exit)
            const errors = yield* TestConsole.errorLines
            expect(A.join(A.map(errors, String), "\n")).toContain(
              "@beep/example (packages/example) [missing-test-tsconfig]"
            )
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "reports a tail-filtered include that leaves a sibling helper unselected",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem
            const path = yield* Path.Path

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test/**/*.test.ts"] }
              ]
            })
            yield* fs.makeDirectory(path.join("packages", "example", "test", "support"), { recursive: true })
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "support", "Helper.ts"),
              "export const helper = 1;\n"
            )
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]))

            const errorLines = yield* TestConsole.errorLines
            expectReportedExit(exit)
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            )
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "accepts a tail-filtered include when it selects every test source",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test/**/*.test.ts"] }
              ]
            })
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE])

            const logLines = yield* TestConsole.logLines
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0"])
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "reports a one-level include because nested sources stay unselected",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem
            const path = yield* Path.Path

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test/*.ts"] }
              ]
            })
            yield* fs.makeDirectory(path.join("packages", "example", "test", "unit"), { recursive: true })
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "unit", "Nested.test.ts"),
              "export const nested = 1;\n"
            )
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]))

            const errorLines = yield* TestConsole.errorLines
            expectReportedExit(exit)
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            )
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "accepts a bare test directory include as a recursive subtree",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem
            const path = yield* Path.Path

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] }
              ]
            })
            yield* fs.makeDirectory(path.join("packages", "example", "test", "unit"), { recursive: true })
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "unit", "Nested.test.ts"),
              "export const nested = 1;\n"
            )
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "Helper.ts"),
              "export const helper = 1;\n"
            )
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE])

            const logLines = yield* TestConsole.logLines
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0"])
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "honors exclude when deciding which test sources a project selects",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem
            const path = yield* Path.Path

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }]
            })
            yield* fs.writeFileString(
              path.join("packages", "example", "test", "Helper.ts"),
              "export const helper = 1;\n"
            )
            yield* fs.writeFileString(
              path.join("packages", "example", "tsconfig.test.json"),
              `${encodeJson({ include: ["src", "test"], exclude: ["test/Helper.ts"] })}\n`
            )
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            const exit = yield* Effect.exit(runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE]))

            const errorLines = yield* TestConsole.errorLines
            expectReportedExit(exit)
            expect(A.join(A.map(errorLines, String), "\n")).toContain(
              "  - @beep/example (packages/example) [missing-test-tsconfig]"
            )
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "follows check-script delegation through bun run flags",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: {
                check: "bun run --silent beep:check",
                "beep:check": "tsgo -b tsconfig.json && bun run --cwd . --filter=@beep/example beep:check:tests",
                "beep:check:tests": "tsgo -p tsconfig.test.json --noEmit"
              },
              tsconfigs: [
                { fileName: "tsconfig.json", include: ["src"] },
                { fileName: "tsconfig.test.json", include: ["src", "test"] }
              ]
            })
            yield* fs.writeFileString(BASELINE_FILE, blindSpotBaselineText({ findings: [] }))

            yield* runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE])

            const logLines = yield* TestConsole.logLines
            expect(logLines).toEqual(["[package-test-typecheck] ok: current=0"])
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )

    it.effect(
      "preserves hand-authored notes when rewriting the baseline",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem

            yield* writeTestTypecheckPackage({
              directory: "packages/example",
              name: "@beep/example",
              scripts: { check: "bun run beep:check", "beep:check": "tsgo -b tsconfig.json" },
              tsconfigs: [{ fileName: "tsconfig.json", include: ["src"] }]
            })
            yield* fs.writeFileString(
              BASELINE_FILE,
              blindSpotBaselineText({ findings: [], notes: { "@beep/example": "Deferred deliberately." } })
            )

            const exit = yield* Effect.exit(
              runLintCommand(["package-test-typecheck", "--baseline", BASELINE_FILE, "--write-baseline"])
            )
            expectReportedExit(exit)

            const rewritten = yield* fs.readFileString(BASELINE_FILE)
            expect(rewritten).toContain('"@beep/example": "Deferred deliberately."')
            expect(rewritten).toContain('"kind": "missing-test-tsconfig"')
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      15_000
    )
  })
})
