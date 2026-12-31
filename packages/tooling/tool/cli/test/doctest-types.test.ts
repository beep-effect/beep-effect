import { expect, it } from "@effect/vitest"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Command from "effect/cli/Command"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as TestConsole from "effect/testing/TestConsole"

import { Git } from "@beep/git/Git"
import { docgenCommand } from "@beep/repo-cli/commands/Docgen"
import { checkExampleTypes, exampleTypeFaults } from "@beep/repo-cli/test/Docgen"
import { FsUtilsLive, TSMorphServiceLive, findRepoRoot } from "@beep/repo-utils"
import { A } from "@beep/utils"

import { NodeTestLayer } from "./support/CommandTest.ts"

const PlatformLayer = Layer.mergeAll(FsUtilsLive, TSMorphServiceLive, FetchHttpClient.layer, Git.layer).pipe(
  Layer.provideMerge(NodeTestLayer)
)
const runDocgenCommand = Command.runWith(docgenCommand, { version: "0.0.0" })

const documented = (code: ReadonlyArray<string>, name: string) =>
  A.join(
    ["/**", " * ```ts", ...A.map(code, (line) => ` * ${line}`), " * ```", " */", `export const ${name} = 1;`, ""],
    "\n"
  )

const exampleRepo = Effect.fn("DoctestTypesTest.exampleRepo")(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const checkout = yield* findRepoRoot()
  const made = yield* fs.makeTempDirectoryScoped({ prefix: "doctest-types-" })
  const root = yield* fs.realPath(made)
  yield* fs.symlink(path.join(checkout, "node_modules"), path.join(root, "node_modules"))
  const all = {
    "package.json":
      '{ "name": "root", "private": true, "workspaces": ["packages/*", "packages/tooling/tool/*", "apps/*"] }',
    "packages/one/package.json": '{ "name": "@beep/one" }',
    ...files
  }
  yield* Effect.forEach(
    R.toEntries(all),
    Effect.fnUntraced(function* ([file, content]) {
      yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
      yield* fs.writeFileString(path.join(root, file), content)
    }),
    { concurrency: 1, discard: true }
  )
  return root
})

it.layer(PlatformLayer, { timeout: "30 seconds" })("documentation example types", (it) => {
  it.effect("names the line of an example that does not compile and leaves a sound one alone", () =>
    Effect.gen(function* () {
      const root = yield* exampleRepo({
        "packages/one/src/Sound.ts": documented(
          ['import { sound } from "./Sound.ts"', "const unused = sound"],
          "sound"
        ),
        "packages/one/src/Broken.ts": documented(["const count: number = 1", 'const text: number = "1"'], "broken"),
        "packages/one/src/internal/Hidden.ts": documented(['const hidden: number = "1"'], "hidden"),
        "packages/tooling/tool/cli/package.json": '{ "name": "@beep/repo-cli" }',
        "packages/tooling/tool/cli/src/Open.ts": documented(['const open: string = "1"'], "open"),
        "packages/tooling/tool/cli/src/commands/internal/Shut.ts": documented(['const shut: number = "1"'], "shut"),
        "apps/web/package.json": '{ "name": "@beep/web" }',
        "apps/web/src/index.ts": documented(['import { app } from "@/index"', "const text: string = app"], "app")
      })

      const report = yield* checkExampleTypes(root, O.none())

      expect(report).toMatchObject({ packages: 3, examples: 6 })
      expect(report.faults).toEqual([
        {
          file: "apps/web/src/index.ts",
          line: 4,
          code: "TS2322",
          message: "Type 'number' is not assignable to type 'string'."
        },
        {
          file: "packages/one/src/Broken.ts",
          line: 4,
          code: "TS2322",
          message: "Type 'string' is not assignable to type 'number'."
        },
        {
          file: "packages/one/src/internal/Hidden.ts",
          line: 3,
          code: "TS2322",
          message: "Type 'string' is not assignable to type 'number'."
        },
        {
          file: "packages/tooling/tool/cli/src/commands/internal/Shut.ts",
          line: 3,
          code: "TS2322",
          message: "Type 'string' is not assignable to type 'number'."
        }
      ])
      const fs = yield* FileSystem.FileSystem
      const left = yield* fs.readDirectory(`${root}/packages/one/.beep`)
      expect(left).toEqual([])
    })
  )

  it.effect("names an imported source file by its path in the repository", () =>
    Effect.gen(function* () {
      const root = yield* exampleRepo({
        "packages/one/src/Faulty.ts": 'export const faulty: number = "1";\n',
        "packages/one/src/Sound.ts": documented(
          ['import { faulty } from "./Faulty.ts"', "console.log(faulty)"],
          "sound"
        )
      })

      const report = yield* checkExampleTypes(root, O.none())

      expect(report.faults).toMatchObject([{ file: "packages/one/src/Faulty.ts", line: 1, code: "TS2322" }])
    })
  )

  it.effect("checks one named package and refuses a name no workspace has", () =>
    Effect.gen(function* () {
      const root = yield* exampleRepo({
        "packages/two/package.json": '{ "name": "@beep/two" }',
        "packages/two/src/Broken.ts": documented(['const text: number = "1"'], "broken")
      })

      const one = yield* checkExampleTypes(root, O.some("@beep/one"))
      expect(one).toMatchObject({ packages: 0, examples: 0, faults: [] })

      const error = yield* checkExampleTypes(root, O.some("@beep/absent")).pipe(Effect.flip)
      expect(error.message).toBe("Unknown workspace filter '@beep/absent'.")
    })
  )

  it.effect("fails when a comment cannot be read, a compiler is missing or the compiler ends without a fault", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const unread = yield* exampleRepo({
        "packages/one/src/Open.ts": "/**\n * ```ts\n * const open = 1\n */\nexport const open = 1;\n"
      })
      const unreadError = yield* checkExampleTypes(unread, O.none()).pipe(Effect.flip)
      expect(unreadError).toMatchObject({ file: "packages/one/src/Open.ts" })

      const missing = yield* exampleRepo({ "packages/one/src/Sound.ts": documented(["const a = 1"], "sound") })
      yield* fs.remove(`${missing}/node_modules`)
      const missingError = yield* checkExampleTypes(missing, O.none()).pipe(Effect.flip)
      expect(missingError.message).toContain("Could not compile the examples of packages/one")

      yield* fs.makeDirectory(`${missing}/node_modules/.bin`, { recursive: true })
      yield* fs.writeFileString(`${missing}/node_modules/.bin/tsrs`, "#!/bin/sh\necho crashed\nexit 3\n", {
        mode: 0o755
      })
      const crashed = yield* checkExampleTypes(missing, O.none()).pipe(Effect.flip)
      expect(crashed.message).toBe("The compiler failed on the examples of packages/one: crashed\n")
    })
  )

  it.effect("fails the command on a broken example, as text and as JSON, and passes a sound package", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* exampleRepo({
        "packages/one/src/Broken.ts": documented(['const text: number = "1"'], "broken"),
        "packages/two/package.json": '{ "name": "@beep/two" }',
        "packages/two/src/Sound.ts": documented(["const count: number = 1"], "sound")
      })
      yield* fs.makeDirectory(`${root}/.git`)
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const previous = process.cwd()
          process.chdir(root)
          return previous
        }),
        (previous) => Effect.sync(() => process.chdir(previous))
      )

      const asText = yield* runDocgenCommand(["doctest", "types"]).pipe(Effect.flip)
      expect(asText).toMatchObject({ exitCode: 1 })
      const asJson = yield* runDocgenCommand(["doctest", "types", "--json"]).pipe(Effect.flip)
      expect(asJson).toMatchObject({ exitCode: 1 })
      yield* runDocgenCommand(["doctest", "types", "--filter", "@beep/two"])

      const lines = yield* TestConsole.logLines
      const output = A.join(A.map(lines, String), "\n")
      expect(output).toContain("doctest types: 2 example(s) in 2 package(s), 1 fault(s)")
      expect(output).toContain("packages/one/src/Broken.ts:3 TS2322: Type 'string' is not assignable")
      expect(output).toContain('"schemaVersion": "example-types-report/v1"')
      expect(output).toContain("doctest types: 1 example(s) in 1 package(s), 0 fault(s)")
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  )

  it("keeps a fault the compiler reports outside every example, with its continuation lines", () => {
    const output = "../a.ts(3,1): error TS2769: No overload.\n  The last one failed.\n"
    expect(exampleTypeFaults(output, [], (file) => `located ${file}`)).toEqual([
      { file: "located ../a.ts", line: 3, code: "TS2769", message: "No overload. The last one failed." }
    ])
  })
})
