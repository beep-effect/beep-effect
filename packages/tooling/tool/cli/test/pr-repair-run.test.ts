import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import { repairVerdicts } from "@beep/repo-cli/commands/Pr/internal/RepairRun"

import { provideBuilt, restRoutes } from "./support/RestRoutes.ts"

const base = Str.repeat("a", 40)
const head = Str.repeat("b", 40)
const revision = Str.repeat("c", 40)
const finding = { number: 7, revision }
const success = {
  id: 10,
  path: ".github/workflows/review-lock-repair.yml",
  event: "workflow_dispatch",
  head_branch: "main",
  head_sha: base,
  display_title: `Review repair #7 ${revision} ${head}`,
  status: "completed",
  conclusion: "success"
}

it.effect("binds each repair to the workflow, finding, failing revision, base and prospective head", () =>
  Effect.gen(function* () {
    const transport = restRoutes(() => ({ json: { workflow_runs: [success] } }))
    const read = (candidate: string) => repairVerdicts(base, candidate).pipe(provideBuilt(transport.layer))
    const verified = yield* read(head)
    expect(verified(finding)).toBe(true)
    expect(verified({ ...finding, number: 8 })).toBe(false)
    expect(verified({ ...finding, revision: base })).toBe(false)
    const moved = yield* read(revision)
    expect(moved(finding)).toBe(false)
    for (const url of transport.calls) {
      expect(url.pathname).toContain("/actions/workflows/review-lock-repair.yml/runs")
      expect(url.searchParams.get("head_sha")).toBe(base)
      expect(url.searchParams.get("branch")).toBe("main")
      expect(url.searchParams.get("event")).toBe("workflow_dispatch")
    }
  })
)

it.effect("refuses foreign runs and superseded passes regardless of response order", () =>
  Effect.gen(function* () {
    const failed = { ...success, id: 11, conclusion: "failure" }
    for (const workflow_runs of [
      [],
      [{ ...success, path: "other.yml" }],
      [{ ...success, display_title: `Review landed #7 ${revision} ${head}` }],
      [{ ...success, event: "pull_request" }],
      [{ ...success, head_branch: "feature" }],
      [{ ...success, head_sha: revision }],
      [success, failed],
      [failed, success],
      [success, { ...failed, status: "in_progress", conclusion: null }]
    ]) {
      const transport = restRoutes(() => ({ json: { workflow_runs } }))
      const verified = yield* repairVerdicts(base, head).pipe(provideBuilt(transport.layer))
      expect(verified(finding)).toBe(false)
    }
    const malformed = restRoutes(() => ({ json: { workflow_runs: [{}] } }))
    const refused = yield* repairVerdicts(base, head).pipe(provideBuilt(malformed.layer), Effect.flip)
    expect(refused.message).toContain("Cannot read Review repair runs")
  })
)
