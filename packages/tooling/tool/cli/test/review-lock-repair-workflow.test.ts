import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { expect, it } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as P from "effect/Predicate"

import { runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun"
import { findRepoRoot } from "@beep/repo-utils"

import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts"
import { commit, git, init } from "./support/YeetHeadMove.ts"

it.layer(Layer.merge(NodeServices.layer, NodeCrypto.layer))("Review repair workflow", (it) => {
  it.effect("pins both checkouts, restores the failing schedule and refuses stale heads and non-main dispatches", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const repo = yield* findRepoRoot()
      const source = yield* fs.readFileString(`${repo}/.github/actions/replay-review-lock/action.yml`)
      const action = parseWorkflowYaml(source)
      const script = yamlAt(action, ["runs", "steps", 0, "run"])
      assertTrue(P.isString(script))
      const root = yield* init()
      const test = "packages/review/domain/test/ReviewBatch.test.ts"
      const revision = yield* commit(root, [], { [test]: O.some("schedule") }, "failure")
      const base = yield* commit(root, [revision], { other: O.some("base") }, "main")
      const candidate = yield* commit(root, [base], { model: O.some("fix") }, "repair")
      const changed = yield* commit(root, [candidate], { [test]: O.some("other") }, "edited test")
      yield* git(root, ["update-ref", "HEAD", base])
      const check = (env: Record<string, string>) =>
        runRepoCommandCapture("bash", ["-c", script], root, {
          GITHUB_REF: "refs/heads/main",
          FINDING: "7",
          PHASE: "repair",
          GITHUB_SHA: base,
          REVISION: revision,
          CANDIDATE: candidate,
          ...env
        })
      const repair = yield* check({})
      expect(repair.exitCode, repair.output).toBe(0)
      const landed = yield* check({ PHASE: "landed", CANDIDATE: base })
      expect(landed.exitCode).toBe(0)
      for (const change of [
        { PHASE: "unknown" },
        { PHASE: "landed" },
        { PHASE: "landed", CANDIDATE: revision },
        { CANDIDATE: revision },
        { CANDIDATE: "HEAD" },
        { REVISION: candidate },
        { GITHUB_REF: "refs/tags/main" },
        { GITHUB_SHA: revision },
        { FINDING: "7 8" }
      ]) {
        const rejected = yield* check(change)
        expect(rejected.exitCode).not.toBe(0)
      }
      const restore = yamlAt(action, ["runs", "steps", 4, "run"])
      assertTrue(P.isString(restore))
      yield* git(root, ["update-ref", "HEAD", changed])
      const closing = yield* check({ PHASE: "landed", GITHUB_SHA: changed })
      expect(closing.exitCode, closing.output).toBe(0)
      const stale = yield* check({ GITHUB_SHA: changed })
      expect(stale.exitCode).not.toBe(0)
      const earlier = yield* check({ PHASE: "landed", GITHUB_SHA: changed, REVISION: candidate, CANDIDATE: base })
      expect(earlier.exitCode).not.toBe(0)
      yield* git(root, ["read-tree", "--reset", "-u", changed])
      const pin = () => runRepoCommandCapture("bash", ["-c", restore], root, { TARGET: changed, REVISION: revision })
      const restored = yield* pin()
      expect(restored.exitCode, restored.output).toBe(0)
      const schedule = yield* fs.readFileString(`${root}/${test}`)
      expect(schedule).toBe("schedule")
      const model = yield* fs.readFileString(`${root}/model`)
      expect(model).toBe("fix")
      yield* git(root, ["restore", "--worktree", "--", test])
      yield* fs.writeFileString(`${root}/model`, "unexpected change")
      const dirty = yield* pin()
      expect(dirty.exitCode).not.toBe(0)
    })
  )
  it.effect("keeps the paired verifier on main and separates the two read-only test jobs", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const repo = yield* findRepoRoot()
      const source = yield* fs.readFileString(`${repo}/.github/workflows/review-lock-repair.yml`)
      const workflow = parseWorkflowYaml(source)
      expect(yamlAt(workflow, ["run-name"])).toBe(
        "Review ${{ inputs.phase }} #${{ inputs.finding }} ${{ inputs.revision }} ${{ inputs.candidate }}"
      )
      expect(yamlAt(workflow, ["env", "PHASE"])).toBe("${{ inputs.phase }}")
      expect(yamlAt(workflow, ["on", "workflow_dispatch", "inputs", "phase", "default"])).toBe("repair")
      expect(yamlAt(workflow, ["permissions"])).toEqual({ contents: "read" })
      for (const job of ["reproduce", "candidate", "verify"]) {
        expect(yamlAt(workflow, ["jobs", job, "permissions"])).toBeUndefined()
        expect(yamlAt(workflow, ["jobs", job, "steps", 0, "with", "persist-credentials"])).toBe(false)
        expect(yamlAt(workflow, ["jobs", job, "steps", 0, "with", "ref"])).toBeUndefined()
      }
      expect(yamlAt(workflow, ["jobs", "reproduce", "env"])).toEqual({
        TARGET: "${{ inputs.revision }}",
        EXPECTED: "1"
      })
      expect(yamlAt(workflow, ["jobs", "candidate", "env"])).toEqual({
        TARGET: "${{ inputs.candidate }}",
        EXPECTED: "0"
      })
      expect(yamlAt(workflow, ["jobs", "verify", "needs"])).toEqual(["reproduce", "candidate"])
      expect(yamlAt(workflow, ["jobs", "verify", "steps", 2, "run"])).toContain(
        "bun run beep quality verify-lock-repair"
      )
    })
  )
})
