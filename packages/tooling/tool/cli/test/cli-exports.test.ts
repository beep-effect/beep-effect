import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow } from "effect/Function"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as R from "effect/Record"
import * as Str from "effect/String"

import manifest from "../package.json" with { type: "json" }
import { NodeTestLayer } from "./support/CommandTest.ts"
import tests from "./tsconfig.json" with { type: "json" }

const source: Readonly<Record<string, string | null>> = manifest.exports
const published: Readonly<Record<string, string | null>> = manifest.publishConfig.exports
const sourceOf = flow(Str.replace("./dist/", "./src/"), Str.replace(/\.js$/u, ".ts"))

it("keeps private command files and wildcard grants out of both CLI maps", () => {
  for (const entries of [source, published]) {
    expect(entries["./package.json"]).toBe("./package.json")
    for (const [key, target] of R.toEntries(entries)) {
      if (target === null) continue
      expect(key).not.toContain("*")
      expect(target).not.toContain("*")
      expect(key).not.toContain("/internal/")
      expect(target).not.toContain("/internal/")
    }
  }
})

it("publishes only named command entry points alongside the CLI root and manifest", () => {
  expect(published["."]).toBe("./dist/index.js")
  expect(published["./commands/Root"]).toBe("./dist/commands/Root.js")
  expect(published["./test/*"]).toBeNull()
  for (const [key, target] of R.toEntries(published)) {
    if (target === null || key === "./package.json") continue
    if (key !== "." && key !== "./commands/Root") {
      expect(key).toMatch(/^\.\/commands\/[^/]+$/u)
      expect(target).toBe(`./dist/${Str.slice(2)(key)}/index.js`)
    }
    expect(source[key]).toBe(sourceOf(target))
  }
})

it("maps each source-only command to its own module", () => {
  for (const [key, target] of R.toEntries(source)) {
    if (target === null || !Str.startsWith("./commands/")(key) || !P.isNullish(published[key])) continue
    const suffix = key === "./commands/Holds" ? "/index.ts" : ".ts"
    expect(target, key).toBe(`./src/${Str.slice(2)(key)}${suffix}`)
  }
})

it.layer(NodeTestLayer)("CLI source paths", (it) => {
  it.effect("resolves every target and names every source-only test kit", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = path.resolve(import.meta.dirname, "..")
      const kits = yield* fs.readDirectory(path.join(root, "src/test"))
      for (const name of A.filter(kits, Str.endsWith(".test-kit.ts"))) {
        const key = `./test/${Str.replace(/\.test-kit\.ts$/u, "")(name)}`
        expect(source[key]).toBe(`./src/test/${name}`)
      }
      for (const [key, target] of R.toEntries(source)) {
        if (target === null) continue
        const info = yield* fs.stat(path.resolve(root, target))
        expect(info.type, key).toBe("File")
      }
    })
  )
})

it("limits test aliases to exact private modules at their own paths", () => {
  for (const [key, targets] of R.toEntries(tests.compilerOptions.paths)) {
    expect(key).toMatch(/^@beep\/repo-cli\/(commands|internal)\//u)
    expect(key).not.toContain("*")
    const relative = Str.slice("@beep/repo-cli/".length)(key)
    expect(P.isNullish(source[`./${relative}`])).toBe(true)
    expect(targets).toEqual([`../src/${relative}.ts`])
  }
})
