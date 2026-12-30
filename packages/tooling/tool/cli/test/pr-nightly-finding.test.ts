import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { nightlyFindings, readNightlyFindings } from "@beep/repo-cli/commands/Pr/internal/NightlyFinding"

import type { RestReply } from "./support/RestRoutes.ts"
import { provideBuilt, restRoutes } from "./support/RestRoutes.ts"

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
