import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { nightlyFindings } from "@beep/repo-cli/commands/Pr/internal/NightlyFinding"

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
const encode = S.encodeSync(S.fromJsonString(S.Unknown))
const body = (value: unknown) => `Replay instructions\n\n\`\`\`json\n${encode(value)}\n\`\`\``
const issue = {
  number: 7,
  state: "open",
  user: { login: "github-actions[bot]" },
  title: `Nightly model violation: ${finding.rule} at ${revision}`,
  body: body(finding)
}

it.effect("keeps each open bot finding and ignores unrelated issues, imitations, closed records and PRs", () =>
  Effect.gen(function* () {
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
    for (const invalid of [
      null,
      {},
      [{}],
      [{ ...issue, user: null }],
      [{ ...issue, body: null }],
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
    for (const change of [
      { inputs: [revision] },
      { inputs: [revision, revision, "HEAD"] },
      { original: { ...original, trace: [verdict(300), lock] } },
      { replay: { ...original, outcome: "BatchAlreadyLocked" } },
      { replay: { ...original, trace: [verdict(300), lock, verdict(501)] } },
      { extra: true }
    ]) {
      const error = yield* Effect.flip(
        nightlyFindings([issue, { ...issue, number: 9, body: body({ ...finding, ...change }) }])
      )
      expect(error.message).toContain("#9")
    }
  })
)
