import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { constant, flow } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { Unowned, adopt } from "alchemy/AdoptPolicy"

import * as Vercel from "@beep/alchemy-vercel"

import { FakeVercel, TEAM_ID } from "./harness/FakeVercel.ts"
import { failureTag, makeHarness, typed } from "./harness/Harness.ts"
import { projectRead } from "./harness/Readers.ts"

const { test } = makeHarness()

const webProps = (name: string) =>
  ({
    name,
    teamId: TEAM_ID,
    framework: "nextjs",
    buildCommand: "cd ../.. && bun run --cwd apps/oip-web build:pwa",
    installCommand: "cd ../.. && bun install",
    rootDirectory: "apps/oip-web",
    gitRepository: { type: "github", repo: "acme/oip" },
    deploymentProtection: "none",
    nodeVersion: "22.x",
    autoExposeSystemEnvs: true
  }) as const

const Mismatch = S.Struct({ projectId: S.String, declared: S.String, linked: S.String })
const MismatchFailure = S.TaggedStruct("ProjectRepositoryMismatch", Mismatch.fields)

const mismatchOf = <Out, Err>(exit: Exit.Exit<Out, Err>) =>
  Exit.match(exit, {
    onSuccess: constant(O.none<typeof Mismatch.Type>()),
    onFailure: flow(
      Cause.squash,
      S.decodeUnknownOption(MismatchFailure),
      O.map(({ projectId, declared, linked }) => ({ projectId, declared, linked }))
    )
  })

describe("Vercel.Project", () => {
  test.provider("creates, updates and deletes a project", (scratch) =>
    Effect.gen(function* () {
      const stack = typed(scratch)
      yield* stack.destroy()
      const created = yield* stack.deploy(Vercel.Project("Web", webProps("vt-project-crud")))
      expect(created.name).toBe("vt-project-crud")
      expect(created.accountId).toBe(TEAM_ID)
      expect(created.deploymentProtection).toBe("none")
      expect(created.link).toEqual({ type: "github", repo: "acme/oip", productionBranch: "main" })
      const record = O.getOrThrow(FakeVercel.project(created.projectId))
      expect(record.ssoProtection).toBeNull()
      expect(record.nodeVersion).toBe("22.x")
      expect(record.autoExposeSystemEnvs).toBe(true)

      const updated = yield* stack.deploy(
        Vercel.Project("Web", {
          ...webProps("vt-project-crud"),
          buildCommand: "bun run build",
          nodeVersion: "24.x",
          deploymentProtection: "preview"
        })
      )
      expect(updated.projectId).toBe(created.projectId)
      expect(updated.buildCommand).toBe("bun run build")
      expect(updated.nodeVersion).toBe("24.x")
      expect(updated.deploymentProtection).toBe("preview")

      yield* stack.destroy()
      expect(O.isNone(FakeVercel.project(created.projectId))).toBe(true)
    })
  )

  test.provider("replaces the project when its git repository changes", (scratch) =>
    Effect.gen(function* () {
      const stack = typed(scratch)
      yield* stack.destroy()
      const first = yield* stack.deploy(Vercel.Project("Web", webProps("vt-project-replace")))
      const second = yield* stack.deploy(
        Vercel.Project("Web", {
          ...webProps("vt-project-replace"),
          gitRepository: { type: "github", repo: "acme/other" }
        })
      )
      expect(second.projectId).not.toBe(first.projectId)
      expect(O.isNone(FakeVercel.project(first.projectId))).toBe(true)
      expect(second.link?.repo).toBe("acme/other")
      yield* stack.destroy()
    })
  )

  test.provider("reads an owned project plainly and a foreign one as unowned", (scratch) =>
    Effect.gen(function* () {
      const stack = typed(scratch)
      yield* stack.destroy()
      const props = webProps("vt-project-read")
      const deployed = yield* stack.deploy(Vercel.Project("Web", props))
      const read = yield* projectRead
      const input = { id: "Web", fqn: "Web", instanceId: "00", olds: props }

      const owned = yield* read({ ...input, output: deployed })
      expect(owned?.projectId).toBe(deployed.projectId)
      expect(Unowned.is(owned)).toBe(false)

      const foreign = yield* read({ ...input, output: undefined })
      expect(foreign?.projectId).toBe(deployed.projectId)
      expect(Unowned.is(foreign)).toBe(true)

      const missing = yield* read({ ...input, olds: { ...props, name: "vt-project-absent" }, output: undefined })
      expect(missing).toBeUndefined()
      yield* stack.destroy()
    })
  )

  test.provider("adopts an existing project only under adopt(true)", (scratch) =>
    Effect.gen(function* () {
      const stack = typed(scratch)
      yield* stack.destroy()
      const seeded = FakeVercel.seedProject("vt-project-adopt", "acme/oip")

      const refused = yield* Effect.exit(stack.deploy(Vercel.Project("Web", webProps("vt-project-adopt"))))
      expect(failureTag(refused)).toEqual(O.some("OwnedBySomeoneElse"))

      const adopted = yield* stack.deploy(Vercel.Project("Web", webProps("vt-project-adopt")).pipe(adopt(true)))
      expect(adopted.projectId).toBe(seeded.id)
      expect(adopted.framework).toBe("nextjs")
      expect(adopted.rootDirectory).toBe("apps/oip-web")
      yield* stack.destroy()
      expect(O.isNone(FakeVercel.project(seeded.id))).toBe(true)
    })
  )
  test.provider("refuses to adopt a project linked to another repository", (scratch) =>
    Effect.gen(function* () {
      const stack = typed(scratch)
      yield* stack.destroy()
      const seeded = FakeVercel.seedProject("vt-project-relink", "acme/legacy")
      const refused = yield* Effect.exit(
        stack.deploy(Vercel.Project("Web", webProps("vt-project-relink")).pipe(adopt(true)))
      )
      expect(failureTag(refused)).toEqual(O.some("ProjectRepositoryMismatch"))
      expect(O.getOrThrow(FakeVercel.project(seeded.id)).framework).toBeUndefined()
      yield* stack.destroy()
    })
  )
  test.provider("refuses to adopt a project linked to the same path on another provider", (scratch) =>
    Effect.gen(function* () {
      const stack = typed(scratch)
      yield* stack.destroy()
      FakeVercel.seedProject("vt-project-provider", "acme/oip", "gitlab")
      const refused = yield* Effect.exit(
        stack.deploy(Vercel.Project("Web", webProps("vt-project-provider")).pipe(adopt(true)))
      )
      expect(failureTag(refused)).toEqual(O.some("ProjectRepositoryMismatch"))
      yield* stack.destroy()
    })
  )

  A.forEach(["github-limited", "github-custom-host"], (type) =>
    test.provider(`adopts a project linked through ${type} as its GitHub repository`, (scratch) =>
      Effect.gen(function* () {
        const stack = typed(scratch)
        yield* stack.destroy()
        const seeded = FakeVercel.seedProject(`vt-project-${type}`, "acme/oip", type)
        const adopted = yield* stack.deploy(Vercel.Project("Web", webProps(`vt-project-${type}`)).pipe(adopt(true)))
        expect(adopted.projectId).toBe(seeded.id)
        expect(adopted.link).toEqual({ type, repo: "acme/oip", productionBranch: "main" })
        yield* stack.destroy()
      })
    )
  )

  A.forEach(
    [
      { type: "bitbucket", linked: "bitbucket:acme/oip" },
      { type: "vercel", linked: "vercel:" },
      { type: "v0", linked: "v0:" },
      { type: "cursor-origin", linked: "cursor-origin:" },
      { type: "entire", linked: "entire:" }
    ],
    ({ type, linked }) =>
      test.provider(`refuses to adopt a project linked through ${type}`, (scratch) =>
        Effect.gen(function* () {
          const stack = typed(scratch)
          yield* stack.destroy()
          const seeded = FakeVercel.seedProject(`vt-project-${type}`, "acme/oip", type)
          const refused = yield* Effect.exit(
            stack.deploy(Vercel.Project("Web", webProps(`vt-project-${type}`)).pipe(adopt(true)))
          )
          expect(mismatchOf(refused)).toEqual(O.some({ projectId: seeded.id, declared: "github:acme/oip", linked }))
          yield* stack.destroy()
        })
      )
  )

  test.provider("refuses to adopt a project with no linked repository", (scratch) =>
    Effect.gen(function* () {
      const stack = typed(scratch)
      yield* stack.destroy()
      const seeded = FakeVercel.seedProject("vt-project-unlinked")
      const refused = yield* Effect.exit(
        stack.deploy(Vercel.Project("Web", webProps("vt-project-unlinked")).pipe(adopt(true)))
      )
      expect(mismatchOf(refused)).toEqual(O.some({ projectId: seeded.id, declared: "github:acme/oip", linked: "" }))
      yield* stack.destroy()
    })
  )
})
