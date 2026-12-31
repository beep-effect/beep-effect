import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Path from "effect/Path"
import * as Str from "effect/String"

import * as ImportGraph from "@beep/test-runner/ImportGraph"

import { cliIdentitySource } from "./support/CliImportGraph.ts"
import { NodeTestLayer } from "./support/CommandTest.ts"

const MOST_SOURCE_LINES = 8000

const sourcesIn = Effect.fnUntraced(function* (folder: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.resolve(import.meta.dirname, "../src", folder)
  const names = yield* fs.readDirectory(root, { recursive: true })
  return yield* Effect.forEach(
    A.filter(names, Str.endsWith(".ts")),
    (name) => Effect.map(fs.readFileString(path.join(root, name)), (text) => [path.join(folder, name), text] as const),
    { concurrency: 1 }
  )
})

it.layer(NodeTestLayer, { timeout: "30 seconds" })("the commands/Pr folder", (it) => {
  it.effect(
    "reaches only PR modules, GitHub support and the private CLI identity",
    Effect.fnUntraced(function* () {
      const identity = yield* cliIdentitySource
      const own = yield* sourcesIn("commands/Pr")
      const github = yield* sourcesIn("internal/github")
      const sources = HashMap.fromIterable([...own, ...github, identity])
      const closures = yield* Effect.forEach(own, ([entry]) => ImportGraph.closure({ sources, entry }), {
        concurrency: 1
      })
      const packages = A.flatMap(closures, (closure) => closure.packages)
      expect(packages).toContain("@beep/git/Git")
      expect(packages).toContain("@beep/identity/Root")
      expect(packages).not.toContain("@beep/identity/packages")
      expect(packages).not.toContain("@beep/identity")
      expect(A.filter(packages, (name) => /^@beep\/repo-cli(?:\/|$)/u.test(name))).toEqual([])
    })
  )

  it.effect(
    "stays within its size limit",
    Effect.fnUntraced(function* () {
      const sources = yield* sourcesIn("commands/Pr")
      const lines = A.flatMap(sources, ([, text]) => Str.split(text, "\n"))
      expect(lines.length).toBeLessThanOrEqual(MOST_SOURCE_LINES)
    })
  )
})
