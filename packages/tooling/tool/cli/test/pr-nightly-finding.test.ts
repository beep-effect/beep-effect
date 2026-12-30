import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { Git } from "@beep/git/Git"
import { judgeAgain, judgePull, layerPrGithub, readPull } from "@beep/repo-cli/commands/Pr/internal/MergeRead"
import { nightlyFindings, readNightlyFindings } from "@beep/repo-cli/commands/Pr/internal/NightlyFinding"
import { checkNightly, requiredReplays } from "@beep/repo-cli/commands/Pr/internal/NightlyGate"

import { PULL, PUSHED_AT, TIMELINE, checks, pull, runOnScene, suitesAt } from "./support/PrGithub.ts"
import type { RestReply } from "./support/RestRoutes.ts"
import { provideBuilt, restRoutes } from "./support/RestRoutes.ts"
import { commit, git, init } from "./support/YeetHeadMove.ts"

const revision = Str.repeat("a", 40)
const verdict = (recordedAt: number) => ({
  _tag: "RecordVerdict",
  judgment: { batchId: "A", itemId: "x", verdict: "right", note: "x", recordedAt }
})
const lock = { _tag: "LockBatch", batchId: "A", lockedAt: 400 }
const original = { trace: [verdict(300), lock, verdict(500)], outcome: ["VerdictRecorded"] }
const finding = {
  model: "ReviewBatch",
  rule: "ReviewBatch.NoWritesAfterLock",
  revision,
  inputs: [revision, Str.repeat("b", 40), Str.repeat("c", 40)],
  original,
  replay: original
}
const encode = S.encodeEffect(S.fromJsonString(S.Unknown))
const body = (value: unknown) =>
  Effect.map(encode(value), (json) => `Replay instructions\n\n\`\`\`json\n${json}\n\`\`\``)
const makeIssue = Effect.gen(function* () {
  return {
    number: 7,
    state: "open",
    user: { login: "github-actions[bot]" },
    title: `Nightly model violation: ${finding.rule} at ${revision}`,
    body: yield* body(finding)
  }
})

it.effect("keeps each open bot finding and ignores unrelated issues, imitations, closed records and PRs", () =>
  Effect.gen(function* () {
    const issue = yield* makeIssue
    const records = yield* nightlyFindings([
      issue,
      { ...issue, number: 8 },
      { ...issue, title: "Runner failure", body: null },
      { ...issue, user: { login: "other" } },
      { ...issue, state: "closed" },
      { ...issue, pull_request: {} }
    ])
    expect(records).toEqual([
      { number: 7, ...finding },
      { number: 8, ...finding }
    ])
  })
)

it.effect("refuses incomplete pages, missing evidence and mismatched or ambiguous records", () =>
  Effect.gen(function* () {
    const issue = yield* makeIssue
    for (const invalid of [
      null,
      {},
      [{}],
      [{ ...issue, user: null }],
      [{ ...issue, body: null }],
      [{ ...issue, body: Str.replace(issue.body, "json", "text") }],
      [{ ...issue, body: Str.replace(issue.body, "json", "json\n") }],
      [{ ...issue, body: Str.replace(issue.body, "}\n", "}\ntrailing") }],
      [{ ...issue, body: Str.repeat(issue.body, 2) }],
      [{ ...issue, title: "Renamed finding" }],
      [{ ...issue, title: `${issue.title} edited` }]
    ]) {
      const error = yield* Effect.flip(nightlyFindings(invalid))
      expect(error._tag).toBe("PrError")
    }
  })
)

it.effect("fails the entire read if either trace or the input identities are invalid", () =>
  Effect.gen(function* () {
    const issue = yield* makeIssue
    for (const change of [
      { inputs: [revision] },
      { inputs: [revision, revision, "HEAD"] },
      { original: { ...original, trace: [verdict(300), lock] } },
      { replay: { ...original, outcome: "BatchAlreadyLocked" } },
      { replay: { ...original, trace: [verdict(300), lock, verdict(501)] } },
      { extra: true }
    ]) {
      const error = yield* Effect.flip(
        nightlyFindings([issue, { ...issue, number: 9, body: yield* body({ ...finding, ...change }) }])
      )
      expect(error.message).toContain("#9")
    }
  })
)

const closedPage = (issue: Effect.Success<typeof makeIssue>) =>
  A.makeBy(100, (index) => ({ ...issue, number: index + 100, state: "closed" }))

it.effect("reads beyond a full page and observes a new finding on the second decision", () =>
  Effect.gen(function* () {
    const issue = yield* makeIssue
    const firstPage = closedPage(issue)
    const transport = restRoutes((url): RestReply => {
      if (url.searchParams.get("page") === "1") return { json: firstPage, next: true }
      return { json: transport.calls.length === 2 ? [] : [issue] }
    })
    const read = readNightlyFindings().pipe(provideBuilt(transport.layer))
    const before = yield* read
    const after = yield* read
    expect(before).toEqual([])
    expect(after).toEqual([{ number: 7, ...finding }])
    expect(A.map(transport.calls, (url) => url.searchParams.get("page"))).toEqual(["1", "2", "1", "2"])
    for (const url of transport.calls) {
      expect(url.pathname).toBe("/repos/example/repo/issues")
      expect(url.searchParams.get("creator")).toBe("github-actions[bot]")
      expect(url.searchParams.get("state")).toBe("all")
      expect(url.searchParams.get("direction")).toBe("asc")
      expect(url.searchParams.get("sort")).toBe("created")
      expect(url.searchParams.get("per_page")).toBe("100")
    }
  })
)

it.effect("refuses a failed, malformed or repeated second page instead of clearing the first", () =>
  Effect.gen(function* () {
    const issue = yield* makeIssue
    const firstPage = closedPage(issue)
    for (const reply of [{ json: { message: "Unavailable" }, status: 503 }, { json: {} }, { json: firstPage }]) {
      const transport = restRoutes((url) =>
        url.searchParams.get("page") === "1" ? { json: firstPage, next: true } : reply
      )
      const error = yield* readNightlyFindings().pipe(provideBuilt(transport.layer), Effect.flip)
      expect(error._tag).toBe("PrError")
      expect(transport.calls).toHaveLength(2)
    }
  })
)

const nightlyRepo = Effect.gen(function* () {
  const root = yield* init()
  const base = yield* commit(
    root,
    [],
    {
      "package.json": O.some('{"workspaces":["packages/*","apps/*"]}'),
      "packages/review/package.json": O.some('{"name":"@beep/review-domain"}'),
      "packages/host/package.json": O.some(
        '{"name":"@beep/review-host","dependencies":{"@beep/review-domain":"workspace:*"}}'
      ),
      "apps/practice/package.json": O.some('{"name":"practice","dependencies":{"@beep/review-host":"workspace:*"}}'),
      "apps/oip/package.json": O.some('{"name":"oip"}'),
      "bun.lock": O.some("lock"),
      "vendor/alchemy/domain.ts": O.some("model")
    },
    "nightly"
  )
  const inputs = yield* Effect.forEach(
    ["packages", "bun.lock", "vendor/alchemy"],
    (path) => git(root, ["rev-parse", `${base}:${path}`]),
    { concurrency: 1 }
  )
  const issue = yield* makeIssue
  const open = {
    ...issue,
    title: `Nightly model violation: ${finding.rule} at ${base}`,
    body: yield* body({ ...finding, revision: base, inputs })
  }
  return { root, base, open }
})
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer))
it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer))("nightly merge scope", (it) => {
  it.effect("blocks a green pull when a verified finding arrives between merge decisions", () =>
    Effect.gen(function* () {
      const { root, base, open } = yield* nightlyRepo
      const head = yield* commit(root, [base], { "apps/practice/write.ts": O.some("change") }, "candidate")
      const command = Effect.gen(function* () {
        const pr = yield* readPull(7)
        const first = yield* judgePull(root, pr, head, [])
        expect(first.holds).toEqual([])
        yield* checkNightly(root, first.baseSha, head)
        yield* judgeAgain(root, first.input).pipe(provideBuilt(NodeServices.layer))
      })
      const scenario = Layer.build(layerPrGithub(root)).pipe(
        Effect.flatMap((context) => Effect.provideContext(command, context)),
        Effect.scoped
      )
      const result = yield* runOnScene(scenario, {
        answers: {
          [PULL]: [{ body: pull({ head: { ref: "feat/change", sha: head }, base: { ref: "main", sha: base } }) }],
          [TIMELINE]: [
            {
              body: [
                { event: "committed", sha: head, parents: [{ sha: base }] },
                { event: "ready_for_review", created_at: "2026-12-25T10:00:00Z" }
              ]
            }
          ],
          [`GET {repo}/commits/${head}/check-runs`]: [checks({ Lint: "success" })],
          [`GET {repo}/commits/${head}/check-suites`]: [suitesAt(PUSHED_AT)],
          "GET {repo}/issues": [{ body: [] }, { body: [open] }],
          "GET {repo}/actions/workflows/review-lock-repair.yml/runs": [{ body: { workflow_runs: [] } }]
        }
      })
      expect(result.refusal).toContain("practice -> @beep/review-host -> @beep/review-domain")
    })
  )
  it.effect("rereads open findings, explains indirect impact and clears only independent edits", () =>
    Effect.gen(function* () {
      const { root, base, open } = yield* nightlyRepo
      const transport = restRoutes((url): RestReply => ({
        json: Str.endsWith(url.pathname, "/runs")
          ? { workflow_runs: [] }
          : transport.calls.length === 1
            ? []
            : [open, { ...open, number: 8 }]
      }))
      const check = (head: string) => requiredReplays(root, base, head).pipe(provideBuilt(transport.layer))
      const edit = (file: string) => commit(root, [base], { [file]: O.some("change") }, "candidate")
      const head = yield* edit("apps/practice/write.ts")
      const earlier = yield* check(head)
      expect(earlier).toEqual([])
      const later = yield* check(head)
      const refusal = yield* checkNightly(root, base, head).pipe(provideBuilt(transport.layer), Effect.flip)
      expect(refusal.message).toContain("#7 ReviewBatch.NoWritesAfterLock")
      expect(refusal.message).toContain("#8 ReviewBatch.NoWritesAfterLock")
      expect(refusal.message).toContain("practice -> @beep/review-host -> @beep/review-domain")
      const replay = (numbers: ReadonlyArray<number>) => {
        const workflow_runs = A.map(numbers, (number) => ({
          id: number,
          path: ".github/workflows/review-lock-repair.yml",
          event: "workflow_dispatch",
          head_branch: "main",
          head_sha: base,
          display_title: `Review repair #${number} ${base} ${head}`,
          status: "completed",
          conclusion: "success"
        }))
        const reports = restRoutes((url) => ({
          json: Str.endsWith(url.pathname, "/runs") ? { workflow_runs } : [open, { ...open, number: 8 }]
        }))
        return checkNightly(root, base, head).pipe(provideBuilt(reports.layer))
      }
      const partial = yield* Effect.flip(replay([7]))
      expect(partial.message).not.toContain("#7 ")
      expect(partial.message).toContain("#8 ")
      yield* replay([7, 8])
      const unavailable = restRoutes(() => ({ json: [{}] }))
      const unknown = yield* checkNightly(root, base, head).pipe(provideBuilt(unavailable.layer), Effect.flip)
      expect(unknown.message).toContain("Cannot establish nightly scope")
      expect(A.map(later, (row) => row.finding.number)).toEqual([7, 8])
      expect(later[0]).toMatchObject({
        base,
        head,
        reason: "apps/practice/write.ts: practice -> @beep/review-host -> @beep/review-domain"
      })
      const command = yield* edit("packages/review/RecordVerdict.command.ts")
      const domainBlock = yield* checkNightly(root, base, command).pipe(provideBuilt(transport.layer), Effect.flip)
      expect(domainBlock.message).toContain("packages/review/RecordVerdict.command.ts: @beep/review-domain")
      const host = yield* edit("packages/host/write.ts")
      const hostBlock = yield* checkNightly(root, base, host).pipe(provideBuilt(transport.layer), Effect.flip)
      expect(hostBlock.message).toContain("packages/host/write.ts: @beep/review-host -> @beep/review-domain")
      const typography = yield* edit("apps/oip/font.css")
      const independent = yield* check(typography)
      expect(independent).toEqual([])
      yield* checkNightly(root, base, typography).pipe(provideBuilt(transport.layer))
      const shared = yield* edit("bun.lock")
      const uncertain = yield* check(shared)
      expect(uncertain).toHaveLength(2)
      expect(uncertain[0]?.reason).toContain("Uncertain model impact")
    })
  )
})
