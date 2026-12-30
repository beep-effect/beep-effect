import { assert, describe, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as R from "effect/Record"
import * as Str from "effect/String"

import manifest from "../package.json" with { type: "json" }
import { builtinsOf, runtimeClosure, runtimeEdgesOf, sourceModules, sourceOf } from "./support/sourceGraph.ts"

const MODULES = [
  "ActionEnvironment.ts",
  "ActionOutputs.ts",
  "index.ts",
  "internal/GithubActionsId.ts",
  "internal/messageText.ts",
  "internal/runner.ts",
  "internal/runnerFile.ts"
]

const names = (pkg: string) => (specifier: string) => specifier === pkg || Str.startsWith(`${pkg}/`)(specifier)

const packagesOf = (entry: string) => Effect.map(runtimeClosure(entry), (closure) => closure.packages)

describe("the source scan", () => {
  it("reads every src module", () => {
    assert.deepStrictEqual(
      sourceModules,
      MODULES,
      "MODULES lists every src module, so a new module is a deliberate edit"
    )
  })

  it("counts literal builtin loads in code and not in prose", () => {
    const fixture = A.join(
      [
        '// process.getBuiltinModule("node:os") is how a comment would say it.',
        'const { createHash } = process.getBuiltinModule("node:crypto");',
        'import * as Effect from "effect/Effect";',
        'import type { Stream } from "effect/Stream";'
      ],
      "\n"
    )
    assert.deepStrictEqual(builtinsOf(fixture), ["node:crypto"])
    assert.deepStrictEqual(
      runtimeEdgesOf(fixture),
      ["effect/Effect", "node:crypto"],
      "the walk follows the runtime import graph, so a type-only edge is erased and skipped"
    )
  })
})

describe("bundle reachability", () => {
  it("keeps runner helpers private in both source and published exports", () => {
    for (const exportsMap of [manifest.exports, manifest.publishConfig.exports]) {
      assert.isNull(exportsMap["./internal/*"])
      assert.isString(exportsMap["."])
      assert.notProperty(exportsMap, "./*")
      assert.isString(exportsMap["./ActionEnvironment"])
      assert.isString(exportsMap["./ActionOutputs"])
      assert.deepStrictEqual(A.filter(R.keys(exportsMap), Str.startsWith("./internal/")), ["./internal/*"])
    }
  })

  it.effect("each pinned module reaches exactly the packages it is expected to", () =>
    Effect.gen(function* () {
      const actual = yield* Effect.forEach(
        R.keys(EXPECTED_PACKAGES),
        (module) => Effect.map(packagesOf(module), (packages) => [module, packages] as const),
        { concurrency: 1 }
      )
      assert.deepStrictEqual(
        R.fromEntries(actual),
        EXPECTED_PACKAGES,
        "exact edge sets, so a stray value import fails here rather than in a consumer's bundle"
      )
    })
  )

  it("no module loads a node builtin", () => {
    assert.deepStrictEqual(
      A.filter(MODULES, (module) => A.some(runtimeEdgesOf(sourceOf(module)), Str.startsWith("node:"))),
      []
    )
  })

  it("the package declares itself side-effect free", () => {
    assert.deepStrictEqual(
      manifest.sideEffects,
      [],
      "without it a bundler keeps any module whose evaluation might matter; the scan proves only that no edge exists"
    )
  })

  it.effect("every runtime dependency is declared", () =>
    Effect.gen(function* () {
      const declared = R.keys(manifest.dependencies)
      const packagesOf6 = yield* packagesOf("index.ts")
      const undeclared = A.filter(
        packagesOf6,
        (specifier) => !Str.startsWith("node:")(specifier) && !A.some(declared, (pkg) => names(pkg)(specifier))
      )
      assert.deepStrictEqual(undeclared, [])
    })
  )
})

const EXPECTED_PACKAGES: Readonly<Record<string, ReadonlyArray<string>>> = {
  "ActionOutputs.ts": [
    "@beep/github-commands/CommandNeutralizer",
    "@beep/github-commands/WorkflowCommand",
    "@beep/identity/Root",
    "@beep/utils/Option",
    "@beep/utils/TestDouble",
    "effect/Array",
    "effect/Boolean",
    "effect/Console",
    "effect/Context",
    "effect/Effect",
    "effect/FileSystem",
    "effect/Function",
    "effect/Layer",
    "effect/Option",
    "effect/Record",
    "effect/Schema",
    "effect/String"
  ],
  "internal/GithubActionsId.ts": ["@beep/identity/Root"],
  "internal/messageText.ts": ["@beep/identity/Root", "effect/Schema"],
  "internal/runner.ts": ["effect/Effect", "effect/Option", "effect/String"],
  "internal/runnerFile.ts": ["effect/Array", "effect/String"]
}
