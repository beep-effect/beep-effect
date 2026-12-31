import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as PlatformError from "effect/PlatformError"
import * as Str from "effect/String"

import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner"
import { requireMergeReservation } from "@beep/repo-cli/commands/Pr/internal/MergeReservation"

import { NodeTestLayer } from "./support/CommandTest.ts"
import type { PrAnswers, PrScene } from "./support/PrGithub.ts"
import {
  CHECKS,
  COMMITS,
  HEAD,
  MAIN,
  MERGE,
  MERGED,
  PARENT,
  PULL,
  PUSHED_AT,
  RULES,
  SUITES,
  THREADS,
  TIMELINE,
  checks,
  openThreads,
  pull,
  rateLimited,
  runPr,
  suitesAt,
  timeline
} from "./support/PrGithub.ts"

const WORKFLOW_RUNS = "GET {repo}/actions/runs"
const NAMED = ["merge", "7", "--head", HEAD]
const SOON_AFTER_READY = "2026-12-25T10:19:00Z"
const MERGED_MAIN_AT = "2026-12-25T10:30:00Z"
const LONG_TITLE = `feat: ${Str.repeat(100)("x")}`
const CLOSED_WINDOW = "(window 2400s)"

const READY_AGAIN = {
  body: [
    { event: "committed", sha: HEAD, parents: [{ sha: PARENT }] },
    { event: "ready_for_review", created_at: MERGED_MAIN_AT }
  ]
}

const pullIs = (...reads: ReadonlyArray<Readonly<Record<string, unknown>>>): PrAnswers => ({
  [PULL]: A.map(reads, (overrides) => ({ body: pull(overrides) }))
})

const HELD: ReadonlyArray<{
  readonly when: string
  readonly scene: PrScene
  readonly reasons: string
  readonly says: string
}> = [
  {
    when: "a required check is red",
    scene: { answers: { [CHECKS]: [checks({ Lint: "failure" })] } },
    reasons: "required-red",
    says: "#7 HOLD required-red: required red: Lint"
  },
  {
    when: "a check that is not required is red",
    scene: { answers: { [CHECKS]: [checks({ Lint: "success", Docs: "failure" })] } },
    reasons: "red",
    says: "#7 HOLD red: red, attribute it before tolerating: Docs"
  },
  {
    when: "the review window is open",
    scene: { now: SOON_AFTER_READY },
    reasons: "review-window-open",
    says: "#7 HOLD review-window-open: review window open: 1 min left"
  },
  {
    when: "commits of its own were pushed inside the window",
    scene: { answers: { [SUITES]: [suitesAt(MERGED_MAIN_AT)] } },
    reasons: "review-window-open",
    says: "review window open: 10 min left (20 min after the last push at 2026-12-25T10:30:00.000Z)"
  },
  {
    when: "a review thread waits for an answer",
    scene: { answers: { [THREADS]: [openThreads(2)] } },
    reasons: "threads-unresolved",
    says: "#7 HOLD threads-unresolved: 2 unresolved thread(s)"
  },
  {
    when: "it conflicts with main",
    scene: { answers: pullIs({ mergeable_state: "dirty" }) },
    reasons: "conflicting",
    says: "#7 HOLD conflicting: conflicts with the base"
  },
  {
    when: "it is a draft",
    scene: { answers: pullIs({ draft: true }) },
    reasons: "draft",
    says: "#7 HOLD draft: still draft"
  },
  {
    when: "its owner keeps the merge",
    scene: { answers: pullIs({ labels: [{ name: "owner-merge-hold" }] }) },
    reasons: "owner-hold",
    says: "#7 HOLD owner-hold: labelled owner-merge-hold"
  },
  {
    when: "its title is too long",
    scene: {
      answers: pullIs({ title: LONG_TITLE }),
      commitlint: { exit: 1, stdout: "✖   header must not be longer than 100 characters [header-max-length]\n" }
    },
    reasons: "squash-commitlint",
    says: "shorten or reword the PR title"
  },
  {
    when: "its head is another commit",
    scene: { answers: pullIs({ head: { ref: "feat/a-change", sha: PARENT } }) },
    reasons: "head-moved",
    says: "#7 HOLD head-moved: head is bbbbbbbbbb, caller saw aaaaaaaaaa"
  },
  {
    when: "its base is another branch",
    scene: { answers: pullIs({ base: { ref: "release", sha: MAIN } }) },
    reasons: "base-not-main",
    says: "#7 HOLD base-not-main: the base is release, and this command merges into main only"
  },
  {
    when: "it is the lowest layer of a stack",
    scene: { answers: pullIs({ stack: { number: 12, position: 1, size: 2, base: { ref: "main" } } }) },
    reasons: "stacked",
    says: "#7 HOLD stacked: layer 1 of 2 in stack #12; stacks have ended, open it again against main"
  },
  {
    when: "main requires the check of the reviewer app",
    scene: {
      answers: {
        [CHECKS]: [checks({ "beep-reviewer": "success" })],
        [RULES]: [
          {
            body: [
              {
                type: "required_status_checks",
                parameters: { required_status_checks: [{ context: "beep-reviewer", integration_id: 4 }] }
              }
            ]
          }
        ]
      }
    },
    reasons: "reviewer-required",
    says: "#7 HOLD reviewer-required: main requires beep-reviewer"
  },
  {
    when: "several things are wrong at once",
    scene: {
      now: SOON_AFTER_READY,
      answers: { ...pullIs({ draft: true }), [CHECKS]: [checks({ Lint: "failure", Docs: null })] }
    },
    reasons: "draft, required-red, pending, review-window-open",
    says: "#7 HOLD pending: still running"
  }
]

const FAILED_READS: ReadonlyArray<{
  readonly of: string
  readonly line: string
  readonly reason: string
  readonly says: string
}> = [
  { of: "required checks", line: RULES, reason: "required-contexts-unknown", says: "Ask again in 2m." },
  { of: "review threads", line: THREADS, reason: "threads-unknown", says: "Ask again in 2m." },
  {
    of: "timeline",
    line: TIMELINE,
    reason: "review-window-unknown",
    says: "the timeline of pull request #7 could not be read"
  }
]

const REFUSED: ReadonlyArray<{ readonly when: string; readonly scene: PrScene; readonly says: string }> = [
  {
    when: "GitHub limits the rate of a read",
    scene: { answers: { [CHECKS]: [rateLimited] } },
    says: "Ask again in 2m."
  },
  {
    when: "it is merged",
    scene: { answers: pullIs({ state: "closed", merged: true }) },
    says: "#7 is already merged."
  },
  { when: "it is closed", scene: { answers: pullIs({ state: "closed" }) }, says: "#7 is already closed." },
  {
    when: "its commits come in another shape",
    scene: { answers: { [COMMITS]: [{ body: [{ author: null }] }] } },
    says: "the commit list did not match its schema"
  },
  {
    when: "the environment shortens the window",
    scene: { env: { BEEP_YEET_REVIEW_WINDOW: "1 minute" } },
    says: "BEEP_YEET_REVIEW_WINDOW shortens the review window."
  }
]

const CHANGED_SINCE: ReadonlyArray<{ readonly what: string; readonly answers: PrAnswers; readonly reason: string }> = [
  { what: "a review thread", answers: { [THREADS]: [openThreads(0), openThreads(1)] }, reason: "threads-unresolved" },
  { what: "another title", answers: pullIs({}, { title: "feat: another change" }), reason: "title-changed" },
  { what: "a push", answers: pullIs({}, { head: { ref: "feat/a-change", sha: PARENT } }), reason: "head-moved" },
  { what: "the hold label", answers: pullIs({}, { labels: [{ name: "owner-merge-hold" }] }), reason: "owner-hold" },
  { what: "a return to draft", answers: pullIs({}, { draft: true }), reason: "draft" },
  {
    what: "a second time marked ready",
    answers: { [TIMELINE]: [timeline(PARENT), READY_AGAIN] },
    reason: "review-window-open"
  },
  {
    what: "a new run of a required check",
    answers: { [CHECKS]: [checks({ Lint: "success" }), checks({ Lint: null })] },
    reason: "required-pending"
  },
  {
    what: "a rate limit on the timeline",
    answers: { [TIMELINE]: [timeline(PARENT), rateLimited] },
    reason: "review-window-unknown"
  },
  { what: "another base", answers: pullIs({}, { base: { ref: "release", sha: MAIN } }), reason: "base-not-main" }
]

const HELPER_REFUSES: ReadonlyArray<{ readonly when: string; readonly scene: PrScene }> = [
  { when: "says that another session reserved the merge", scene: { reservations: { exit: 73 } } },
  { when: "exits with an error", scene: { reservations: { exit: 2 } } },
  { when: "is missing", scene: { reservations: ScriptedSpawner.notFound("python3") } }
]

const NOT_SETTLED: ReadonlyArray<{ readonly when: string; readonly answer: PrAnswers[string]; readonly says: string }> =
  [
    {
      when: "GitHub refuses the merge",
      answer: [{ status: 400, body: { status: "failed", details: { message: "Head branch was modified." } } }],
      says: "#7: merge-async failed: Head branch was modified."
    },
    {
      when: "the merge call has no usable answer",
      answer: [rateLimited],
      says: "#7 may or may not have merged, so read it before you try again:"
    }
  ]

const commit = (author: string | null, name: string, message = "feat: a change") => ({
  author: author === null ? null : { login: author },
  commit: { author: { name, email: `${Str.toLowerCase(name)}@example.com` }, message }
})

const MESSAGES: ReadonlyArray<{
  readonly when: string
  readonly commits: ReadonlyArray<unknown>
  readonly body: ReadonlyArray<string>
}> = [
  { when: "the author wrote every commit", commits: [commit("octocat", "Octo")], body: [] },
  {
    when: "others wrote commits or are named in one",
    commits: [
      commit("octocat", "Octo", "feat: a change\n\nThe reason.\n\nCo-Authored-By: Helper <helper@example.com>"),
      commit("hubber", "Hubber"),
      commit(null, "Stranger"),
      commit("hubber", "Hubber"),
      { ...commit("octocat", "Octo"), author: {} },
      { author: null, commit: { author: null, message: "fix: it\n\nco-authored-by: OCTO <Octo@example.com>" } }
    ],
    body: [
      "Co-authored-by: Helper <helper@example.com>",
      "Co-authored-by: Hubber <hubber@example.com>",
      "Co-authored-by: Stranger <stranger@example.com>"
    ]
  }
]

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep pr merge", (it) => {
  it.effect("holds when the reservation marker cannot be read", () =>
    Effect.gen(function* () {
      const failure = yield* requireMergeReservation(7, HEAD).pipe(
        Effect.provideService(
          FileSystem.FileSystem,
          FileSystem.makeNoop({
            exists: () =>
              Effect.fail(
                PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method: "exists" })
              )
          })
        ),
        Effect.flip
      )
      expect(failure.message).toContain("Merge reservation held")
    })
  )

  const queueRules = {
    body: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: { required_status_checks: [{ context: "Lint" }] } }
    ]
  }
  const reviewOf = (sha: string, login = "greptile-apps[bot]") => ({
    body: [
      {
        user: { login, type: "Bot" },
        body: `<!-- greptile_summary -->
<sub>Reviews (1) · Last reviewed commit: [title](https://github.com/beep-effect/beep-effect/commit/${sha}) · [Reviewed by Greptile v5](https://www.greptile.com/)</sub>`
      }
    ]
  })
  const comments = "GET {repo}/issues/7/comments"
  const queued = {
    [RULES]: [queueRules],
    [comments]: [reviewOf(HEAD)],
    "graphql query": [
      {
        body: {
          data: {
            enqueuePullRequest: {
              mergeQueueEntry: {
                id: "entry",
                position: 2,
                state: "QUEUED",
                enqueuedAt: SOON_AFTER_READY,
                jump: false,
                solo: false,
                estimatedTimeToMerge: null,
                enqueuer: null,
                headCommit: null,
                baseCommit: null
              }
            }
          }
        }
      }
    ]
  }

  const labArgs = [...NAMED, "--queue-lab-entry", "proof"]
  const labRules = "GET {repo}/rules/branches/queue-lab"
  const labPolicy = {
    body: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: { required_status_checks: [{ context: "queue-lab-gate" }] } }
    ]
  }
  const marker = {
    base: { ref: "queue-lab", sha: MAIN },
    head: { ref: "queue-lab-entry-proof", sha: HEAD, repo: { full_name: "beep-effect/beep-effect" } }
  }
  const fork = { ...marker, head: { ...marker.head, repo: { full_name: "other/beep-effect" } } }
  const missing = { ...marker, head: { ref: marker.head.ref, sha: HEAD } }
  const labAnswers = {
    ...queued,
    ...pullIs(marker),
    [labRules]: [labPolicy],
    [CHECKS]: [checks({ "queue-lab-gate": "success" })]
  }
  const compare = "gh api repos/beep-effect/beep-effect/compare/queue-lab...queue-lab-entry-proof"
  const workflow =
    "gh api repos/beep-effect/beep-effect/contents/.github/workflows/queue-owner-hold.yml?ref=main --jq .sha"
  const programs = (line: string) => {
    if (line === workflow) return { stdout: "5c84b7cb67cb80dcf47ac32158dc5ec02f034c99" }
    return line === compare
      ? {
          stdout: `{"status":"ahead","ahead_by":1,"behind_by":0,"commits":[{"sha":"${HEAD}","parents":[{"sha":"${MAIN}"}]}],"files":[{"status":"added","filename":".queue-lab/entries/proof.txt"},{"status":"added","filename":".github/workflows/queue-owner-hold.yml","sha":"5c84b7cb67cb80dcf47ac32158dc5ec02f034c99"}]}`
        }
      : undefined
  }

  it.effect("refuses a different main workflow on the last lab read", () =>
    Effect.gen(function* () {
      let reads = 0
      const run = yield* runPr(labArgs, {
        answers: labAnswers,
        programs: (line) => {
          if (line === workflow && ++reads === 2) return { stdout: HEAD }
          return programs(line)
        }
      })
      expect(run.refusal).toContain("withdrawal workflow from main")
      expect(run.mutations).toEqual([])
      expect(run.merges).toEqual([])
    })
  )

  it.effect("isolates verified lab admission from main nightly findings on both reads", () =>
    Effect.gen(function* () {
      const run = yield* runPr(labArgs, {
        answers: { ...labAnswers, "GET {repo}/issues": [{ body: {} }] },
        programs
      })
      expect(run.calls).not.toContain("GET {repo}/issues")
      expect(run.refusal).toBe("")
      expect(run.mutations).toMatchObject([{ variables: { expectedHeadOid: HEAD } }])
      expect(run.merges).toEqual([])
    })
  )

  it.effect("validates the lab marker twice and only enqueues the reviewed head", () =>
    Effect.gen(function* () {
      const run = yield* runPr(labArgs, { answers: labAnswers, programs })
      expect(run.refusal).toBe("")
      expect(A.filter(run.calls, (call) => call === labRules)).toHaveLength(2)
      expect(A.filter(run.spawns, (spawn) => A.join([spawn.command, ...spawn.args], " ") === compare)).toHaveLength(2)
      expect(run.mutations).toMatchObject([{ variables: { expectedHeadOid: HEAD } }])
      expect(run.merges).toEqual([])
    })
  )

  it.effect.each([
    { when: "queue removed", answers: { [labRules]: [labPolicy, { body: [] }] } },
    { when: "wrong required context", answers: { [labRules]: [queueRules] } },
    { when: "base retargeted", answers: pullIs(marker, marker, { ...marker, base: { ref: "main", sha: MAIN } }) },
    { when: "base moved", answers: pullIs(marker, marker, { ...marker, base: { ref: "queue-lab", sha: PARENT } }) },
    { when: "head moved", answers: pullIs(marker, marker, { ...marker, head: { ...marker.head, sha: PARENT } }) },
    { when: "fork on first read", answers: pullIs(fork) },
    { when: "fork on final read", answers: pullIs(marker, marker, fork) },
    { when: "missing repository on first read", answers: pullIs(missing) },
    { when: "missing repository on final read", answers: pullIs(marker, marker, missing) },
    { when: "deleted repository", answers: pullIs({ ...marker, head: { ...marker.head, repo: null } }) },
    { when: "wrong branch", answers: pullIs({ ...marker, head: { ...marker.head, ref: "other" } }) },
    { when: "wrong repository", answers: pullIs({ ...marker, html_url: "https://github.com/other/repo/pull/7" }) },
    { when: "window open", answers: {}, now: SOON_AFTER_READY }
  ])("refuses the lab without a write when $when", ({ answers, now }) =>
    Effect.gen(function* () {
      const run = yield* runPr(labArgs, {
        answers: { ...labAnswers, ...answers },
        programs,
        ...(now !== undefined ? { now } : {})
      })
      expect(run.refusal).not.toBe("")
      expect(run.mutations).toEqual([])
      expect(run.merges).toEqual([])
    })
  )

  it.effect("enqueues the reviewed head before timeout without reporting a merge", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { now: SOON_AFTER_READY, answers: queued })
      expect(run.refusal).toBe("")
      expect(run.stdout).toContain(`ENQUEUED #7 at ${HEAD} (position 2)`)
      expect(run.merges).toEqual([])
      expect(run.mutations).toMatchObject([
        { variables: { expectedHeadOid: HEAD, pullRequestId: "PR_kw7", jump: false } }
      ])
      expect(A.takeRight(run.calls, 2)).toEqual([THREADS, "graphql query"])
    })
  )

  it.effect("keeps the queue window open for a stale review, an impersonator or missing evidence", () =>
    Effect.gen(function* () {
      for (const answer of [reviewOf(PARENT), reviewOf(HEAD, "other[bot]"), { body: [] }]) {
        const run = yield* runPr(NAMED, { now: SOON_AFTER_READY, answers: { ...queued, [comments]: [answer] } })
        expect(run.refusal).toContain("review-window-open")
        expect(run.calls).not.toContain("graphql query")
        expect(run.merges).toEqual([])
      }
    })
  )

  it.effect("enqueues after the full window without requiring a bot comment", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { answers: queued })
      expect(run.refusal).toBe("")
      expect(run.calls).not.toContain(comments)
      expect(run.mutations).toHaveLength(1)
    })
  )

  it.effect("asks for a membership check when GitHub rejects the enqueue mutation", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, {
        answers: { ...queued, "graphql query": [{ body: { errors: [{ message: "Queue unavailable" }] } }] }
      })
      expect(run.refusal).toContain("#7: check queue membership before retrying:")
      expect(run.refusal).toContain("Queue unavailable")
      expect(run.mutations).toHaveLength(1)
      expect(run.merges).toEqual([])
      expect(run.stdout).not.toContain("ENQUEUED")
    })
  )

  it.effect("never falls back to a direct merge when queue admission returns no entry", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, {
        answers: { ...queued, "graphql query": [{ body: { data: { enqueuePullRequest: { mergeQueueEntry: null } } } }] }
      })
      expect(run.refusal).toContain("Check membership before retrying")
      expect(run.mutations).toHaveLength(1)
      expect(run.merges).toEqual([])
      expect(run.stdout).not.toContain("ENQUEUED")
    })
  )

  it.effect("refuses queue policy changes, late holds and unresolved threads before enqueueing", () =>
    Effect.gen(function* () {
      const held = { labels: [{ name: "Owner-Merge-Hold" }] }
      for (const answers of [
        { ...queued, [RULES]: [queueRules, { body: [] }] },
        { ...queued, ...pullIs({}, {}, held) },
        { ...queued, [THREADS]: [openThreads(0), openThreads(1)] },
        { ...queued, [comments]: [reviewOf(HEAD), reviewOf(PARENT)] }
      ]) {
        const run = yield* runPr(NAMED, { now: SOON_AFTER_READY, answers })
        expect(run.refusal).not.toBe("")
        expect(run.mutations).toEqual([])
        expect(run.merges).toEqual([])
      }
    })
  )

  it.effect("merges the named commit with the title and the number", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED)
      expect(run.refusal).toBe("")
      expect(run.stdout).toBe(
        `#7 GATE-MET at aaaaaaaaaa ${CLOSED_WINDOW}\nMERGED #7 -> ${Str.takeLeft(10)(MERGED)} "feat: a change (#7)"`
      )
      expect(run.merges).toEqual([
        {
          merge_action: "direct_merge",
          merge_method: "squash",
          sha: HEAD,
          bypass_rules: false,
          commit_title: "feat: a change (#7)",
          commit_message: ""
        }
      ])
      const lastLook = A.takeRight(run.calls, 9)
      expect(lastLook[6]).toBe("GET {repo}/issues")
      expect(lastLook[1]).toBe(RULES)
      expect(lastLook[0]).toBe(PULL)
      expect(A.sort(A.take(A.drop(lastLook, 2), 4), Order.String)).toEqual(
        A.sort([CHECKS, SUITES, TIMELINE, WORKFLOW_RUNS], Order.String)
      )
      expect(A.takeRight(run.calls, 2)).toEqual([THREADS, MERGE])
    })
  )

  it.effect("refuses a new unreadable nightly finding at the final check", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, {
        answers: {
          "GET {repo}/issues": [
            { body: [] },
            {
              body: [
                {
                  number: 9,
                  state: "open",
                  user: { login: "github-actions[bot]" },
                  title: "Nightly model violation: missing evidence",
                  body: null
                }
              ]
            }
          ]
        }
      })
      expect(run.refusal).toContain("Cannot verify nightly model finding #9")
      expect(run.merges).toEqual([])
    })
  )
  it.effect("refuses a dry run when the nightly issue page is unavailable", () =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--dry-run"], { answers: { "GET {repo}/issues": [{ body: {} }] } })
      expect(run.refusal).toContain("Cannot read nightly findings page 1")
      expect(run.merges).toEqual([])
    })
  )

  it.effect.each(HELD)("does not merge when $when", ({ reasons, says, scene }) =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, scene)
      expect(run.refusal).toBe(`#7 does not merge: ${reasons}.`)
      expect(run.stdout).toContain(says)
      expect(run.merges).toEqual([])
    })
  )

  it.effect("prints one line for each reason", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, {
        answers: { ...pullIs({ draft: true, mergeable_state: "dirty" }), [THREADS]: [openThreads(1)] }
      })
      expect(A.map(Str.split(run.stdout, "\n"), (line) => Str.split(line, ":")[0])).toEqual([
        "#7 HOLD draft",
        "#7 HOLD conflicting",
        "#7 HOLD threads-unresolved"
      ])
    })
  )

  it.effect.each(FAILED_READS)("does not merge when the $of cannot be read", ({ line, reason, says }) =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { answers: { [line]: [rateLimited] } })
      expect(run.refusal).toBe(`#7 does not merge: ${reason}.`)
      expect(`${run.stdout}\n${run.stderr}`).toContain(says)
      expect(run.merges).toEqual([])
    })
  )

  it.effect("asks a few times whether it merges, then does not", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { answers: pullIs({ mergeable_state: null }) })
      expect(run.refusal).toBe("#7 does not merge: mergeable-unknown.")
      expect(run.waited).toBe("15s")
      expect(run.merges).toEqual([])
    })
  )

  it.effect("goes on once GitHub says that it merges", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { answers: pullIs({ mergeable_state: "unknown" }, {}) })
      expect(run.refusal).toBe("")
      expect(run.waited).toBe("3s")
      expect(run.merges).toHaveLength(1)
    })
  )

  it.effect.each(REFUSED)("refuses when $when", ({ says, scene }) =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, scene)
      expect(run.refusal).toContain(says)
      expect(run.merges).toEqual([])
    })
  )

  it.effect.each(CHANGED_SINCE)("does not merge when $what came after the first read", ({ answers, reason }) =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { answers })
      expect(run.stdout).toContain("#7 GATE-MET")
      expect(run.refusal).toBe(`#7 does not merge: ${reason}.`)
      expect(run.merges).toEqual([])
    })
  )

  it.effect.each(HELPER_REFUSES)("does not merge when the reservation helper $when", ({ scene }) =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, scene)
      expect(run.refusal).toContain("Merge reservation held")
      expect(run.merges).toEqual([])
    })
  )

  it.effect("asks the reservation helper about the commit it merges", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { reservations: { exit: 0 } })
      const asked = A.filter(run.spawns, ({ command }) => command === "python3")
      expect(A.map(asked, ({ args }) => A.drop(args, 1))).toEqual([
        ["check", "--repo", "beep-effect/beep-effect", "--pr", "7", "--head", HEAD]
      ])
      expect(run.merges).toHaveLength(1)
    })
  )

  it.effect.each(NOT_SETTLED)("fails when $when", ({ answer, says }) =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, { answers: { [MERGE]: answer } })
      expect(run.refusal).toContain(says)
      expect(run.stdout).not.toContain("MERGED")
      expect(run.merges).toHaveLength(1)
    })
  )

  it.effect("merges over a red check that is not required when it is named with a reason", () =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--allow-red", "Docs=broken on main"], {
        answers: { [CHECKS]: [checks({ Lint: "success", Docs: "failure" })] }
      })
      expect(run.stdout).toContain("tolerated: Docs [broken on main]")
      expect(run.merges).toHaveLength(1)
    })
  )

  it.effect("does not merge over a red required check, named or not", () =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--allow-red", "Lint=broken on main"], {
        answers: { [CHECKS]: [checks({ Lint: "failure" })] }
      })
      expect(run.refusal).toBe("#7 does not merge: required-red.")
      expect(run.merges).toEqual([])
    })
  )

  it.effect("keeps the earlier window when the last push only merged main", () =>
    Effect.gen(function* () {
      const run = yield* runPr(NAMED, {
        answers: {
          [SUITES]: [suitesAt(MERGED_MAIN_AT)],
          [TIMELINE]: [timeline(PARENT, MAIN)],
          "GET {repo}/activity": [
            {
              body: [
                { activity_type: "push", before: PARENT, after: HEAD, timestamp: MERGED_MAIN_AT },
                {
                  activity_type: "branch_creation",
                  before: Str.repeat(40)("0"),
                  after: PARENT,
                  timestamp: PUSHED_AT
                }
              ]
            }
          ]
        }
      })
      expect(run.refusal).toBe("")
      expect(run.stdout).toContain(CLOSED_WINDOW)
      expect(run.merges).toHaveLength(1)
    })
  )

  it.effect.each(MESSAGES)("with --dry-run prints the message and merges nothing when $when", ({ body, commits }) =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--dry-run"], { answers: { [COMMITS]: [{ body: commits }] } })
      expect(Str.split(run.stdout, "\n")).toEqual([
        `#7 GATE-MET at aaaaaaaaaa ${CLOSED_WINDOW}`,
        "feat: a change (#7)",
        ...A.flatMap(body, (line, index) => (index === 0 ? ["", line] : [line]))
      ])
      expect(A.filter(run.calls, (line) => !Str.startsWith("GET ")(line) && line !== THREADS)).toEqual([])
    })
  )

  it.effect("with --wait merges once the window has elapsed", () =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--wait"], { now: SOON_AFTER_READY })
      expect(run.stderr).toBe("#7 waits: review-window-open")
      expect(run.waited).toBe("2m")
      expect(run.merges).toHaveLength(1)
    })
  )

  it.effect("with --wait gives up after two hours", () =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--wait"], { answers: { [CHECKS]: [checks({ Lint: null })] } })
      expect(run.refusal).toBe("#7 does not merge: required-pending.")
      expect(run.waited).toBe("2h")
      expect(run.merges).toEqual([])
    })
  )

  it.effect("with --wait counts the time of slow reads against the two hours", () =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--wait"], { answers: pullIs({ mergeable_state: "unknown" }) })
      expect(run.refusal).toBe("#7 does not merge: mergeable-unknown.")
      expect(run.waited).toBe("1h 59m 30s")
      expect(run.merges).toEqual([])
    })
  )

  it.effect("with --wait does not wait for what time does not mend", () =>
    Effect.gen(function* () {
      const run = yield* runPr([...NAMED, "--wait"], {
        answers: pullIs({ draft: true }),
        now: SOON_AFTER_READY
      })
      expect(run.refusal).toBe("#7 does not merge: draft, review-window-open.")
      expect(run.waited).toBe("0")
    })
  )

  it.effect.each([
    { args: ["merge", "7"], says: "head" },
    { args: ["merge", "7", "--head", "aaaaaaaaaa"], says: 'Give all 40 characters of the commit, not "aaaaaaaaaa"' },
    { args: [...NAMED, "--allow-red", "Docs"], says: 'Write it as "<check>=<reason>", not "Docs"' },
    { args: [...NAMED, "--relaxed"], says: "relaxed" },
    { args: [...NAMED, "--force-window"], says: "force-window" }
  ])("asks GitHub nothing when it is given $args", ({ args, says }) =>
    Effect.gen(function* () {
      const run = yield* runPr(args)
      expect(run.stderr).toContain(says)
      expect(run.calls).toEqual([])
      expect(run.spawns).toEqual([])
    })
  )
})
