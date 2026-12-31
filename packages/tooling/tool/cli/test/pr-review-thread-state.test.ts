import { describe, expect, it } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import {
  ThreadResolvedAcknowledged,
  ThreadResolvedAnswered,
  ThreadResolvedFollowUp,
  ThreadUnresolved,
  YeetReviewCommentAuthorKind,
  YeetReviewThreadNewestComment,
  YeetReviewThreadState,
  YeetReviewThreadStateCounts,
  YeetReviewThreadStateInput,
  YeetReviewThreadStateTag,
  deriveYeetReviewThreadState,
  summarizeYeetReviewThreadStates,
  yeetReviewCommentAuthorKind,
  yeetReviewThreadStateOutstanding
} from "@beep/repo-cli/commands/Pr/internal/ReviewThreadState"

const AUTHOR = "kriegcloud"

const comment = (authorLogin: string, authorKind: YeetReviewCommentAuthorKind, createdAt?: string) =>
  YeetReviewThreadNewestComment.makeOption({
    authorLogin,
    authorKind,
    createdAt: createdAt === undefined ? O.none() : O.some(createdAt)
  })

const input = (overrides: Partial<Parameters<typeof YeetReviewThreadStateInput.make>[0]>) =>
  YeetReviewThreadStateInput.make({
    threadId: "PRRT_1",
    isResolved: true,
    isOutdated: false,
    path: O.some("packages/tooling/tool/cli/src/commands/Pr/internal/ReviewThreadState.ts"),
    line: O.some(412),
    pullRequestAuthor: O.some(AUTHOR),
    resolvedBy: O.some(AUTHOR),
    ...overrides
  })

describe("review thread state derivation", () => {
  it("classifies an open thread as unresolved", () => {
    const state = deriveYeetReviewThreadState(input({ isResolved: false, newestComment: comment("reviewer", "user") }))

    expect(state.state).toBe("unresolved")
    expect(yeetReviewThreadStateOutstanding(state)).toBe(true)
  })

  it("carries the thread's location onto every state", () => {
    const state = deriveYeetReviewThreadState(input({ isOutdated: true, newestComment: comment("reviewer", "user") }))

    expect(state.threadId).toBe("PRRT_1")
    expect(state.isOutdated).toBe(true)
    expect(O.getOrNull(state.path)).toBe("packages/tooling/tool/cli/src/commands/Pr/internal/ReviewThreadState.ts")
    expect(O.getOrNull(state.line)).toBe(412)
  })

  it("answers a resolved thread whose pull request author is unknown", () => {
    const state = deriveYeetReviewThreadState(
      input({ pullRequestAuthor: O.none(), newestComment: comment("reviewer", "user") })
    )

    expect(state.state).toBe("resolved-answered")
    expect(yeetReviewThreadStateOutstanding(state)).toBe(false)
  })

  it("answers a resolved thread whose resolver is unknown", () => {
    const state = deriveYeetReviewThreadState(
      input({ resolvedBy: O.none(), newestComment: comment("reviewer", "user") })
    )

    expect(state.state).toBe("resolved-answered")
  })

  it("answers a thread a reviewer resolved themselves", () => {
    const state = deriveYeetReviewThreadState(
      input({ resolvedBy: O.some("reviewer"), newestComment: comment("reviewer", "user") })
    )

    expect(state.state).toBe("resolved-answered")
    expect(yeetReviewThreadStateOutstanding(state)).toBe(false)
  })

  it("answers a thread the author resolved with no comments read", () => {
    const state = deriveYeetReviewThreadState(input({ newestComment: O.none() }))

    expect(state.state).toBe("resolved-answered")
  })

  it("answers a thread the author resolved after replying last", () => {
    const state = deriveYeetReviewThreadState(input({ newestComment: comment(AUTHOR, "user") }))

    expect(state.state).toBe("resolved-answered")
  })

  it("acknowledges a thread a review bot spoke on after the author resolved it", () => {
    const state = deriveYeetReviewThreadState(
      input({ newestComment: comment("coderabbitai", "bot", "2026-09-22T10:00:00Z") })
    )

    expect(state.state).toBe("resolved-acknowledged")
    expect(yeetReviewThreadStateOutstanding(state)).toBe(false)
    expect(state.state === "resolved-acknowledged" ? state.followUpAuthor : "").toBe("coderabbitai")
    expect(state.state === "resolved-acknowledged" ? O.getOrNull(state.followUpAt) : null).toBe("2026-09-22T10:00:00Z")
  })

  it("gates a thread a human reviewer spoke on after the author resolved it", () => {
    const state = deriveYeetReviewThreadState(
      input({ newestComment: comment("reviewer", "user", "2026-09-22T11:00:00Z") })
    )

    expect(state.state).toBe("resolved-follow-up")
    expect(yeetReviewThreadStateOutstanding(state)).toBe(true)
    expect(state.state === "resolved-follow-up" ? state.followUpAuthor : "").toBe("reviewer")
    expect(state.state === "resolved-follow-up" ? O.getOrNull(state.followUpAt) : null).toBe("2026-09-22T11:00:00Z")
  })

  it("keeps a follow-up without a timestamp", () => {
    const state = deriveYeetReviewThreadState(input({ newestComment: comment("reviewer", "user") }))

    expect(state.state).toBe("resolved-follow-up")
    assertTrue(state.state === "resolved-follow-up" && O.isNone(state.followUpAt))
  })

  it("compares the bot resolver suffix against the author's plain login", () => {
    const state = deriveYeetReviewThreadState(
      input({ resolvedBy: O.some("coderabbitai[bot]"), newestComment: comment("reviewer", "user") })
    )

    expect(state.state).toBe("resolved-answered")
  })
})

describe("review comment author kind", () => {
  it("reads Bot as a bot and everything else as a person", () => {
    expect(S.is(YeetReviewCommentAuthorKind)("Bot")).toBe(false)
    expect(yeetReviewCommentAuthorKind(O.some("Bot"))).toBe("bot")
    expect(yeetReviewCommentAuthorKind(O.some("User"))).toBe("user")
    expect(yeetReviewCommentAuthorKind(O.some("Organization"))).toBe("user")
    expect(yeetReviewCommentAuthorKind(O.none())).toBe("user")
  })
})

describe("review thread state tallies", () => {
  it("counts every state and leaves nothing uncounted", () => {
    const states = [
      deriveYeetReviewThreadState(input({ threadId: "a", isResolved: false })),
      deriveYeetReviewThreadState(input({ threadId: "b", newestComment: comment("reviewer", "user") })),
      deriveYeetReviewThreadState(input({ threadId: "c", newestComment: comment("coderabbitai", "bot") })),
      deriveYeetReviewThreadState(input({ threadId: "d", newestComment: comment(AUTHOR, "user") })),
      deriveYeetReviewThreadState(input({ threadId: "e", newestComment: O.none() }))
    ]
    const counts = summarizeYeetReviewThreadStates(states)
    assertTrue(S.is(YeetReviewThreadStateCounts)(counts))
    assertTrue(S.is(ThreadUnresolved)(states[0]))
    assertTrue(S.is(ThreadResolvedFollowUp)(states[1]))
    assertTrue(S.is(ThreadResolvedAcknowledged)(states[2]))
    assertTrue(S.is(ThreadResolvedAnswered)(states[3]))
    const tags: ReadonlyArray<YeetReviewThreadStateTag> = [
      "unresolved",
      "resolved-follow-up",
      "resolved-acknowledged",
      "resolved-answered",
      "resolved-answered"
    ]
    expect(A.map(states, (state) => state.state)).toEqual(tags)
    for (const state of states) {
      assertTrue(S.is(YeetReviewThreadState)(state))
      assertTrue(S.is(YeetReviewThreadStateTag)(state.state))
    }

    expect(counts.unresolved).toBe(1)
    expect(counts.followUp).toBe(1)
    expect(counts.acknowledged).toBe(1)
    expect(counts.answered).toBe(2)
  })

  it("tallies an empty pull request at zero", () => {
    const counts = summarizeYeetReviewThreadStates([])

    expect(counts.unresolved).toBe(0)
    expect(counts.followUp).toBe(0)
    expect(counts.acknowledged).toBe(0)
    expect(counts.answered).toBe(0)
  })
})

describe("review thread wire format", () => {
  const decode = S.decodeUnknownEffect(YeetReviewThreadState)
  const encode = S.encodeEffect(YeetReviewThreadState)
  const thread = { threadId: "PRRT_1", isOutdated: true }

  it.effect(
    "round-trips all four states with and without locations",
    Effect.fnUntraced(function* () {
      for (const state of ["unresolved", "resolved-answered", "resolved-follow-up", "resolved-acknowledged"]) {
        const actor =
          state === "resolved-follow-up" || state === "resolved-acknowledged" ? { followUpAuthor: "reviewer" } : {}
        const bare = { state, ...thread, ...actor }
        const located = { ...bare, path: "src/file.ts", line: 12 }
        const bareResult = yield* Effect.flatMap(decode(bare), encode)
        expect(bareResult).toEqual(bare)
        const locatedResult = yield* Effect.flatMap(decode(located), encode)
        expect(locatedResult).toEqual(located)
      }
    })
  )

  it.effect(
    "requires the follow-up author for both kinds of later comment",
    Effect.fnUntraced(function* () {
      for (const state of ["resolved-follow-up", "resolved-acknowledged"]) {
        const rejected = yield* Effect.isFailure(decode({ state, ...thread }))
        expect(rejected).toBe(true)
        const dated = { state, ...thread, followUpAuthor: "reviewer", followUpAt: "2026-09-22T11:00:00Z" }
        const datedResult = yield* Effect.flatMap(decode(dated), encode)
        expect(datedResult).toEqual(dated)
      }
    })
  )
})
