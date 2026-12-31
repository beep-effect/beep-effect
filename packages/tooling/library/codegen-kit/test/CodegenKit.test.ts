import { NodeServices } from "@effect/platform-node"
import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as MutableHashSet from "effect/MutableHashSet"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as P from "effect/Predicate"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as TestConsole from "effect/testing/TestConsole"

import { CodegenKit, GeneratedModule } from "@beep/codegen-kit"
import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

const readonlyCheckFileSystem = Layer.effect(
  FileSystem.FileSystem,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const staged = MutableHashSet.empty<string>()
    return FileSystem.make({
      ...fs,
      makeTempFileScoped: (options) =>
        fs
          .makeTempFileScoped(options)
          .pipe(Effect.tap((temporaryPath) => Effect.sync(() => MutableHashSet.add(staged, temporaryPath)))),
      writeFile: (path, data, options) =>
        MutableHashSet.has(staged, path)
          ? fs.writeFile(path, data, options)
          : fixtureDefect(`A generated-file check attempted to write bytes to ${path}`),
      makeDirectory: (path) => fixtureDefect(`A generated-file check attempted to create the directory ${path}`)
    })
  })
)
const readonlyCheckPlatform = Layer.merge(
  NodeServices.layer,
  readonlyCheckFileSystem.pipe(Layer.provide(NodeServices.layer))
)
const CodegenKitTestLayer = Layer.mergeAll(
  NodeServices.layer,
  TestConsole.layer,
  CodegenKit.layer().pipe(Layer.provide(readonlyCheckPlatform))
)

it.layer(CodegenKitTestLayer, { timeout: "10 seconds" })("@beep/codegen-kit", (it) => {
  it.effect("checks project-formatted modules without rewriting an existing target", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const kit = yield* CodegenKit
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dirname,
        prefix: "codegen-kit-test-"
      })
      const target = path.join(directory, "Current.ts")
      const fits120ColumnsNot80 =
        'export const palette = { alpha: "aaaaaaaaaaaa", beta: "bbbbbbbbbbbb", gamma: "cccccccccccc" }\n'
      yield* fs.writeFileString(target, fits120ColumnsNot80)
      const reports = yield* kit.checkModules([GeneratedModule.make({ path: target, content: fits120ColumnsNot80 })])
      expect(A.map(reports, (report) => report.status)).toEqual(["clean"])
      const actual = yield* fs.readFileString(target)
      expect(actual).toBe(fits120ColumnsNot80)
    })
  )

  it.effect("reports dirty and missing generated modules while preserving source and directories", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const kit = yield* CodegenKit
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dirname,
        prefix: "codegen-kit-test-"
      })
      const target = path.join(directory, "Dirty.ts")
      const missingDirectory = path.join(directory, "absent")
      const missing = path.join(missingDirectory, "Missing.ts")
      const dirty = "unfinished user edits that are not valid TypeScript\n"
      yield* fs.writeFileString(target, dirty)
      const failure = yield* kit
        .checkModules([
          GeneratedModule.make({ path: target, content: "export const answer = 42\n" }),
          GeneratedModule.make({ path: missing, content: "export const missing = true\n" })
        ])
        .pipe(Effect.flip)
      expect(failure._tag).toBe("CodegenDriftError")
      const reports = failure._tag === "CodegenDriftError" ? failure.reports : []
      expect(A.map(reports, (report) => [report.path, report.status])).toEqual([
        [target, "changed"],
        [missing, "missing"]
      ])
      const errorLines = yield* TestConsole.errorLines
      const printed = pipe(errorLines, A.filter(P.isString), A.join("\n"))
      expect(printed).toContain(`--- ${target}`)
      expect(printed).toContain(`--- ${missing}`)
      expect(printed).toContain("+++ generated")
      expect(printed).toContain("-unfinished user edits that are not valid TypeScript")
      expect(printed).toContain("+export const answer = 42")
      const actual = yield* fs.readFileString(target)
      expect(actual).toBe(dirty)
      const present = yield* fs.exists(missingDirectory)
      expect(present).toBe(false)
    })
  )

  it.effect("refuses formatter failures without replacing a generated target", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dirname,
        prefix: "codegen-kit-test-"
      })
      const target = path.join(directory, "Invalid.ts")
      const current = "export const retained = true\n"
      yield* fs.writeFileString(target, current)
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const exitSevenFormatter = ChildProcessSpawner.make(() =>
        spawner.spawn(
          ChildProcess.make(
            process.execPath,
            ["--eval", 'process.stdout.write("export const generated = true;\\n"); process.exitCode = 7;'],
            { stdin: "ignore", stdout: "pipe", stderr: "ignore" }
          )
        )
      )
      const context = yield* Layer.build(CodegenKit.layer().pipe(Layer.provide(readonlyCheckFileSystem))).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, exitSevenFormatter)
      )
      const failure = yield* Context.get(context, CodegenKit)
        .checkModules([GeneratedModule.make({ path: target, content: "export const generated = true\n" })])
        .pipe(Effect.flip)
      expect(failure._tag).toBe("CodegenFormatError")
      expect(failure.message, "a nonzero exit with nonempty stdout is rejected on its status alone").toContain(
        "exit code 7"
      )
      const actual = yield* fs.readFileString(target)
      expect(actual).toBe(current)
    })
  )

  it.effect("counts the differing lines of longer, shorter and missing modules beside a clean one", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const kit = yield* CodegenKit
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dirname,
        prefix: "codegen-kit-test-"
      })
      const oneLine = "export const value = 1\n"
      const twoLines = `${oneLine}export const extra = 2\n`
      const clean = path.join(directory, "Clean.ts")
      const longer = path.join(directory, "Longer.ts")
      const shorter = path.join(directory, "Shorter.ts")
      const missing = path.join(directory, "Missing.ts")
      yield* fs.writeFileString(clean, oneLine)
      yield* fs.writeFileString(longer, oneLine)
      yield* fs.writeFileString(shorter, twoLines)
      const failure = yield* kit
        .checkModules([
          GeneratedModule.make({ path: clean, content: oneLine }),
          GeneratedModule.make({ path: longer, content: twoLines }),
          GeneratedModule.make({ path: shorter, content: oneLine }),
          GeneratedModule.make({ path: missing, content: oneLine })
        ])
        .pipe(Effect.flip)
      expect(failure._tag).toBe("CodegenDriftError")
      const reports = failure._tag === "CodegenDriftError" ? failure.reports : []
      expect(A.map(reports, (report) => [report.path, report.status, report.diffLines])).toEqual([
        [clean, "clean", 0],
        [longer, "changed", 2],
        [shorter, "changed", 2],
        [missing, "missing", 2]
      ])
      const errorLines = yield* TestConsole.errorLines
      const printed = pipe(errorLines, A.filter(P.isString), A.join("\n"))
      expect(printed, "a clean module prints no diff").not.toContain(`--- ${clean}`)
    })
  )

  it.effect("distinguishes denied target inspection from denied diff staging and preserves each cause", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped()
      const target = path.join(directory, "Missing.ts")
      const module = GeneratedModule.make({ path: target, content: "export const value = 1\n" })
      const check = Effect.fn(function* (fileSystem: FileSystem.FileSystem) {
        const context = yield* Layer.build(CodegenKit.layer()).pipe(
          Effect.provideService(FileSystem.FileSystem, fileSystem)
        )
        return yield* Context.get(context, CodegenKit).checkModules([module]).pipe(Effect.flip)
      })
      const denied = (method: string, pathOrDescriptor: string) =>
        PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor })
      const inspection = denied("exists", target)
      const read = yield* check({ ...fs, exists: () => Effect.fail(inspection) })
      expect(read._tag).toBe("CodegenReadError")
      expect(read.message).toContain(target)
      if (read._tag === "CodegenReadError") expect(read.cause).toBe(inspection)

      const staging = denied("makeTempFileScoped", directory)
      const format = yield* check({ ...fs, makeTempFileScoped: () => Effect.fail(staging) })
      expect(format._tag).toBe("CodegenFormatError")
      expect(format.message).toContain(target)
      if (format._tag === "CodegenFormatError") expect(format.cause).toBe(staging)
      const present = yield* fs.exists(target)
      expect(present).toBe(false)
    })
  )

  it.effect("fails with a read error when the generated target is a directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const kit = yield* CodegenKit
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dirname,
        prefix: "codegen-kit-test-"
      })
      const target = path.join(directory, "Folder.ts")
      yield* fs.makeDirectory(target)
      const failure = yield* kit
        .checkModules([GeneratedModule.make({ path: target, content: "export const generated = true\n" })])
        .pipe(Effect.flip)
      expect(failure._tag).toBe("CodegenReadError")
      expect(failure.message).toContain(target)
    })
  )
})
