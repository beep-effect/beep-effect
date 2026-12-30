import { NodeServices } from "@effect/platform-node"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"

import { Git } from "@beep/git/Git"
import { modelGraph } from "@beep/repo-cli/commands/Pr/internal/ModelGraph"
import { modelImpact } from "@beep/repo-cli/commands/Pr/internal/ModelImpact"

import { commit, init } from "./support/YeetHeadMove.ts"

const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer))
it.layer(Layer.merge(NodeServices.layer, gitLayer))("pinned model graph", (it) => {
  it.effect("preserves transitive consumers despite checkout and candidate edits", () =>
    Effect.gen(function* () {
      const root = yield* init()
      const fs = yield* FileSystem.FileSystem
      const base = yield* commit(
        root,
        [],
        {
          "package.json": O.some('{"workspaces":["packages/*","apps/site"]}'),
          "packages/review/package.json": O.some('{"name":"review"}'),
          "packages/host/package.json": O.some('{"name":"host","peerDependencies":{"review":"workspace:*"}}'),
          "packages/host/test/package.json": O.some("ignored"),
          "apps/site/package.json": O.some('{"name":"site","optionalDependencies":{"host":"workspace:*"}}')
        },
        "base"
      )
      const candidate = yield* commit(
        root,
        [base],
        { "apps/site/package.json": O.some('{"name":"site"}') },
        "remove edge"
      )
      yield* fs.writeFileString(`${root}/package.json`, "invalid checkout")
      const graph = yield* modelGraph(root, base)
      expect(graph.packages).toHaveLength(3)
      expect(yield* modelImpact(graph, ["review"], ["apps/site/index.ts"])).toEqual(
        O.some("apps/site/index.ts: site -> host -> review")
      )
      expect(yield* modelImpact(yield* modelGraph(root, candidate), ["review"], ["apps/site/index.ts"])).toEqual(
        O.none()
      )
    })
  )
  it.effect("rejects a partial glob and competing workspace sources", () =>
    Effect.gen(function* () {
      const root = yield* init()
      const base = yield* commit(
        root,
        [],
        {
          "package.json": O.some('{"workspaces":["packages/*"]}'),
          "packages/review/package.json": O.some('{"name":"review"}'),
          "packages/host/index.ts": O.some("")
        },
        "missing host manifest"
      )
      expect(yield* Effect.flip(modelGraph(root, base))).toMatchObject({
        message: expect.stringContaining("packages/host/package.json")
      })
      const competing = yield* commit(
        root,
        [base],
        { "pnpm-workspace.yaml": O.some("packages: []") },
        "competing source"
      )
      expect(yield* Effect.flip(modelGraph(root, competing))).toMatchObject({
        message: expect.stringContaining("only workspace source")
      })
    })
  )
  it.effect("refuses unpinned, missing, unsupported and malformed inputs", () =>
    Effect.gen(function* () {
      const root = yield* init()
      yield* Effect.flip(modelGraph(root, "HEAD"))
      for (const pattern of ["missing", "absent/*", "packages/**", "packages/bad"]) {
        const base = yield* commit(
          root,
          [],
          {
            "package.json": O.some(`{"workspaces":["${pattern}"]}`),
            "packages/bad/package.json": O.some('{"name":"bad","devDependencies":{"review":42}}')
          },
          "invalid"
        )
        yield* Effect.flip(modelGraph(root, base))
      }
    })
  )
})
