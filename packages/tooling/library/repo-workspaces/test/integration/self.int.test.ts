import { assert, describe, layer } from "@effect/vitest"
import { assertSome } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { DependencyGraph, WorkspaceDiscovery, WorkspaceRoot } from "@beep/repo-workspaces"

import { nodeHost } from "./utils/nodeFixture.ts"

const PublishedRoot = S.Struct({ publishConfig: S.Struct({ exports: S.Struct({ ".": S.String }) }) })
const hasPublishedRoot = S.is(PublishedRoot)

const cwd = A.join(A.dropRight(Str.split(import.meta.dirname, "/"), 2), "/")

const Live = WorkspaceDiscovery.layer({ cwd }).pipe(Layer.provide(WorkspaceRoot.layer), Layer.provide(nodeHost))

describe("the lab Bun workspace on the real disk through @effect/platform-node, discovered by the package that lives in it", () => {
  layer(Live, { timeout: "30 seconds" })((it) => {
    it.effect("finds the workspace root and its bun workspace patterns", () =>
      Effect.gen(function* () {
        const discovery = yield* WorkspaceDiscovery
        const info = yield* discovery.info
        assert.isTrue(Str.startsWith(info.root)(cwd), "the root must be an ancestor of this package")
        assert.isAbove(info.patterns.length, 0)
      })
    )

    it.effect("discovers itself, and its siblings", () =>
      Effect.gen(function* () {
        const discovery = yield* WorkspaceDiscovery
        const listPackages1 = yield* discovery.listPackages
        const names = A.map(listPackages1, (pkg) => pkg.name)
        assert.include(names, "@beep/repo-workspaces")
        assert.include(names, "@beep/schema")
        assert.include(names, "@beep/utils")
        assert.include(names, "@beep/identity")
      })
    )

    it.effect("keeps published roots off TypeScript source paths in declaration-only builds", () =>
      Effect.gen(function* () {
        const discovery = yield* WorkspaceDiscovery
        const packages = yield* discovery.listPackages
        const roots = A.flatMap(packages, ({ name, manifestRecord }) =>
          hasPublishedRoot(manifestRecord) ? [{ name, target: manifestRecord.publishConfig.exports["."] }] : []
        )
        assert.isAbove(roots.length, 0)
        assert.deepStrictEqual(
          A.filter(roots, ({ target }) => /^\.\/dist\/.*(?<!\.d)\.tsx?$/u.test(target)),
          []
        )
      })
    )

    it.effect("attributes this very test file to this package", () =>
      Effect.gen(function* () {
        const discovery = yield* WorkspaceDiscovery
        const owner = yield* discovery.resolveFile(import.meta.filename)
        assertSome(
          O.map(owner, () => undefined),
          undefined
        )
        assert.strictEqual(O.getOrThrow(owner).name, "@beep/repo-workspaces")
      })
    )

    it.effect("builds an acyclic graph and orders workspaces before their dependents", () =>
      Effect.gen(function* () {
        const discovery = yield* WorkspaceDiscovery
        const graph = DependencyGraph.make({ packages: yield* discovery.listPackages })
        assert.isFalse(graph.hasCycle, "the lab workspace graph must stay acyclic")

        const order = yield* graph.sort()
        assert.include(order, "@beep/repo-workspaces")
        const self = order.indexOf("@beep/repo-workspaces")
        for (const dependency of ["@beep/schema", "@beep/utils", "@beep/identity"]) {
          assert.include(order, dependency)
          assert.isBelow(order.indexOf(dependency), self, `${dependency} must build before workspaces`)
        }
      })
    )
  })
})
