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

const MOST_SOURCE_LINES = 300

const sourcesOf = Effect.fnUntraced(function* (group: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const folder = path.resolve(import.meta.dirname, "../src", group)
  const names = yield* fs.readDirectory(folder, { recursive: true })
  const texts = yield* Effect.forEach(
    A.filter(names, Str.endsWith(".ts")),
    (name) => Effect.map(fs.readFileString(path.join(folder, name)), (text) => [`${group}/${name}`, text] as const),
    { concurrency: 1 }
  )
  return HashMap.fromIterable(texts)
})

it.layer(NodeTestLayer, { timeout: "30 seconds" })("the commands/Orchestrator folder", (it) => {
  it.effect(
    "reaches only its own modules, workstation state and the private CLI identity within its size limit",
    Effect.fnUntraced(function* () {
      const identity = yield* cliIdentitySource
      const group = yield* sourcesOf("commands/Orchestrator")
      const state = yield* sourcesOf("internal/state")
      const { modules, packages } = yield* ImportGraph.closure({
        sources: HashMap.set(HashMap.union(group, state), identity[0], identity[1]),
        entry: "commands/Orchestrator/index.ts"
      })
      expect(modules).toContain("internal/state/WorkstationState.ts")
      expect(packages).toContain("@beep/identity/Root")
      expect(packages).not.toContain("@beep/identity/packages")
      expect(packages).not.toContain("@beep/identity")
      expect(A.filter(packages, Str.startsWith("@beep/repo-cli"))).toEqual([])
      const lines = A.flatMap(A.fromIterable(HashMap.values(group)), Str.split("\n"))
      expect(lines.length).toBeLessThanOrEqual(MOST_SOURCE_LINES)
    })
  )
})
