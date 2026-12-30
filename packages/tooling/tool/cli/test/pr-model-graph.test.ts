import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Str from "effect/String"

import { Git, LsTreeEntry } from "@beep/git/Git"
import { modelGraph } from "@beep/repo-cli/commands/Pr/internal/ModelGraph"
import { modelImpact } from "@beep/repo-cli/commands/Pr/internal/ModelImpact"

import { commit, git, init } from "./support/YeetHeadMove.ts"

const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer))
it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer))("pinned model graph", (it) => {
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
      const tree = yield* git(root, ["rev-parse", `${base}^{tree}`])
      yield* Effect.flip(modelGraph(root, tree))
      yield* git(root, [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "tag",
        "-a",
        "model",
        "-m",
        "model",
        base
      ])
      const tag = yield* git(root, ["rev-parse", "refs/tags/model"])
      const error = yield* Effect.flip(modelGraph(root, tag))
      expect(error).toMatchObject({ message: expect.stringContaining("tag object") })
      const impact = yield* modelImpact(graph, ["review"], ["apps/site/index.ts"])
      expect(impact).toEqual(O.some("apps/site/index.ts: site -> host -> review"))
      const later = yield* modelGraph(root, candidate)
      const independent = yield* modelImpact(later, ["review"], ["apps/site/index.ts"])
      expect(independent).toEqual(O.none())
    })
  )
  it.effect("refuses a listed manifest that Git cannot return", () =>
    Effect.gen(function* () {
      const oid = Str.repeat("a", 40)
      const missing = Git.makeTest({
        revParse: () => Effect.succeed(oid),
        lsTree: () => Effect.succeed([LsTreeEntry.make({ mode: "100644", type: "blob", oid, path: "package.json" })]),
        show: () => Effect.succeedNone
      })
      const error = yield* modelGraph("/repo", oid).pipe(Effect.provideService(Git, missing), Effect.flip)
      expect(error).toMatchObject({ message: expect.stringContaining("Missing package.json") })
    })
  )
  it.effect("refuses a gitlink beside a regular glob member even with a semver consumer", () =>
    Effect.gen(function* () {
      const root = yield* init()
      const parent = yield* commit(
        root,
        [],
        {
          "package.json": O.some('{"workspaces":["packages/*","apps/site"]}'),
          "packages/review/package.json": O.some('{"name":"review"}'),
          "apps/site/package.json": O.some('{"name":"site","dependencies":{"host":"^1.0.0"}}')
        },
        "regular members"
      )
      yield* git(root, ["update-index", "--add", "--cacheinfo", `160000,${parent},packages/host`])
      const tree = yield* git(root, ["write-tree"])
      const base = yield* git(root, ["commit-tree", tree, "-p", parent, "-m", "add host gitlink"], {
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.invalid",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.invalid"
      })
      const error = yield* Effect.flip(modelGraph(root, base))
      expect(error).toMatchObject({ message: expect.stringContaining("packages/host/package.json") })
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
      const baseError = yield* Effect.flip(modelGraph(root, base))
      expect(baseError).toMatchObject({
        message: expect.stringContaining("packages/host/package.json")
      })
      const competing = yield* commit(
        root,
        [base],
        { "pnpm-workspace.yaml": O.some("packages: []") },
        "competing source"
      )
      const competingError = yield* Effect.flip(modelGraph(root, competing))
      expect(competingError).toMatchObject({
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
