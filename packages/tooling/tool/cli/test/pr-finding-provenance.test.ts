import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"

import { Git } from "@beep/git/Git"
import { verifyFindingSource } from "@beep/repo-cli/commands/Pr/internal/FindingProvenance"

import { commit, git, init } from "./support/YeetHeadMove.ts"

const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer))
it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer))("nightly finding provenance", (it) => {
  it.effect("checks the publisher's ordered inputs on the failing ancestor even after all three change", () =>
    Effect.gen(function* () {
      const root = yield* init()
      const files = (version: string) => ({
        "packages/review/model.ts": O.some(version),
        "bun.lock": O.some(version),
        "vendor/alchemy/domain.ts": O.some(version)
      })
      const revision = yield* commit(root, [], files("old"), "failure")
      const base = yield* commit(root, [revision], files("new"), "base")
      const sibling = yield* commit(root, [revision], files("new"), "sibling")
      const [packages, lock, alchemy] = yield* Effect.all(
        [
          git(root, ["rev-parse", `${revision}:packages`]),
          git(root, ["rev-parse", `${revision}:bun.lock`]),
          git(root, ["rev-parse", `${revision}:vendor/alchemy`])
        ],
        { concurrency: 1 }
      )
      const verify = (rev: string, a: string, b: string, c: string) =>
        verifyFindingSource(root, base, { revision: rev, inputs: [a, b, c] })
      yield* verify(revision, packages, lock, alchemy)
      yield* git(root, [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "tag",
        "-a",
        "failure",
        "-m",
        "failure",
        revision
      ])
      const tag = yield* git(root, ["rev-parse", "refs/tags/failure"])
      const tagged = yield* Effect.flip(verify(tag, packages, lock, alchemy))
      expect(tagged.message).toContain("commit object")
      const taggedBase = yield* Effect.flip(
        verifyFindingSource(root, tag, { revision, inputs: [packages, lock, alchemy] })
      )
      expect(taggedBase.message).toContain("commit object")
      for (const check of [
        verify(revision, base, lock, alchemy),
        verify(revision, packages, base, alchemy),
        verify(revision, packages, lock, base),
        verify(revision, alchemy, lock, packages)
      ]) {
        const error = yield* Effect.flip(check)
        expect(error).toMatchObject({ message: expect.stringContaining("inputs disagree") })
      }
      const unrelated = yield* Effect.flip(verify(sibling, packages, lock, alchemy))
      expect(unrelated).toMatchObject({ message: expect.stringContaining("outside the history") })
      for (const check of [
        verify("HEAD", packages, lock, alchemy),
        verify(revision, packages, "bun.lock", alchemy),
        verifyFindingSource(root, "main", { revision, inputs: [packages, lock, alchemy] })
      ]) {
        const error = yield* Effect.flip(check)
        expect(error).toMatchObject({ message: expect.stringContaining("pinned revisions") })
      }
    })
  )
})
