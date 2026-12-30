import { NodeServices } from "@effect/platform-node"
import { expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as S from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

import { it } from "@beep/test-runner"

import manifest from "../package.json" with { type: "json" }

const JsonText = S.fromJsonString(S.Unknown)
const encode = S.encodeEffect(JsonText)

const consumer = `import { SheetLabelFaces } from "@beep/technical-drawing/Sheet.schemas"
const face = SheetLabelFaces.make({}).figure
if (face._tag === "Some") {
  const height: number = face.value.capHeight
  const typed: 0 extends 1 & typeof face.value ? false : true = true
  console.log(height, typed)
}
`

it.layer(NodeServices.layer)((it) => {
  it.effect("preserves typed label faces in stripped sheets and rejects private font imports", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const root = path.resolve(import.meta.dirname, "..")
      const compiler = path.resolve(root, "../../../../node_modules/.bin/tsrs")
      const directory = yield* fs.makeTempDirectoryScoped({ directory: root, prefix: ".sheet-types-" })
      const compile = Effect.fn("SheetDeclarations.compile")(function* (cwd: string, args: ReadonlyArray<string>) {
        const handle = yield* spawner.spawn(ChildProcess.make(compiler, ["--pretty", "false", ...args], { cwd }))
        const output = yield* handle.all.pipe(Stream.decodeText, Stream.mkString)
        return { output, code: yield* handle.exitCode }
      })
      const emit = yield* compile(root, [
        "-p",
        "tsconfig.json",
        "--emitDeclarationOnly",
        "--stripInternal",
        "--noCheck",
        "--outDir",
        path.join(directory, "dist"),
        "--tsBuildInfoFile",
        path.join(directory, "emit.tsbuildinfo")
      ])
      expect(emit.code, emit.output).toBe(0)
      const packageJson = yield* encode({
        name: manifest.name,
        type: "module",
        exports: manifest.publishConfig.exports
      })
      yield* fs.writeFileString(path.join(directory, "package.json"), packageJson)
      const config = yield* encode({
        compilerOptions: {
          module: "NodeNext",
          allowImportingTsExtensions: true,
          target: "ESNext",
          strict: true,
          skipLibCheck: false,
          noEmit: true,
          types: ["node"]
        },
        files: ["consumer.ts"]
      })
      yield* fs.writeFileString(path.join(directory, "tsconfig.json"), config)
      const file = path.join(directory, "consumer.ts")
      yield* fs.writeFileString(file, consumer)
      const check = yield* compile(directory, ["-p", "."])
      expect(check.code, check.output).toBe(0)
      yield* fs.writeFileString(
        file,
        `import * as outline from "@beep/technical-drawing/internal/LabelOutline"
import * as glyphs from "@beep/technical-drawing/internal/LabelGlyphs"
console.log(outline, glyphs)
`
      )
      const denied = yield* compile(directory, ["-p", "."])
      expect(denied.code).not.toBe(0)
      expect(Str.trim(denied.output)).toMatch(
        /^consumer\.ts\(1,\d+\): error TS2307: .*\/LabelOutline.*\r?\nconsumer\.ts\(2,\d+\): error TS2307: .*\/LabelGlyphs.*$/
      )
    })
  )
})
