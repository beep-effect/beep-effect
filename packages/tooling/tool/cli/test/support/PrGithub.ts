/**
 * One pull request on a recorded GitHub, and `beep pr` run against it.
 *
 * Without overrides, #7 is ready and nothing holds it. A suite replaces the answers
 * it is about, each named by the call it answers (`githubCallLine`). The n-th call of
 * a line takes the n-th answer, and the last answer repeats.
 */

import * as A from "effect/Array"
import * as Clock from "effect/Clock"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as TestClock from "effect/testing/TestClock"
import * as TestConsole from "effect/testing/TestConsole"

import type { ScriptResult } from "@beep/commands/ScriptedSpawner"
import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner"
import { prCommand } from "@beep/repo-cli/commands/Pr/Pr.command"
import { layerYeetBaseMergeClassifierTest } from "@beep/repo-cli/commands/Pr/internal/HeadMove"
import { YeetBaseMergeUnchanged } from "@beep/repo-cli/commands/Pr/internal/HeadMove.schemas"

import { provideSpawner } from "./ScriptedProcess.ts"
import { provideBuilt } from "./YeetBaseMergeReplay.ts"
import type { GithubAnswer, GithubCall, RecordedGithub } from "./YeetGithub.ts"
import { githubCallLine, recordedGithub, restPullRequest } from "./YeetGithub.ts"

/** The head of #7, the commit before it, the tip of main and the commit a merge makes. */
export const HEAD = Str.repeat(40)("a")
export const PARENT = Str.repeat(40)("b")
export const MAIN = Str.repeat(40)("c")
export const MERGED = Str.repeat(40)("d")

export const PUSHED_AT = "2026-12-25T09:50:00Z"
const READY_AT = "2026-12-25T10:00:00Z"
const WINDOW_ELAPSED_AT = "2026-12-25T10:40:00Z"

export const PULLS = "GET {repo}/pulls"
export const PULL = "GET {repo}/pulls/7"
export const COMMITS = "GET {repo}/pulls/7/commits"
export const CHECKS = `GET {repo}/commits/${HEAD}/check-runs`
export const SUITES = `GET {repo}/commits/${HEAD}/check-suites`
export const TIMELINE = "GET {repo}/issues/7/timeline"
export const RULES = "GET {repo}/rules/branches/main"
export const THREADS = "graphql reviewThreads"
export const MERGE = "PUT {repo}/pulls/7/merge-async"

export type PrAnswers = Readonly<Record<string, ReadonlyArray<GithubAnswer>>>

export interface PrScene {
  readonly answers?: PrAnswers
  readonly commitlint?: ScriptResult.Encoded
  readonly env?: Readonly<Record<string, string>>
  readonly now?: string
  readonly programs?: (line: string) => ScriptResult.Encoded | undefined
  readonly reservations?: ScriptResult.Encoded
}

/** GitHub's answer once a rate limit is used up. */
export const rateLimited: GithubAnswer = {
  status: 403,
  headers: { "retry-after": "120" },
  body: { message: "You have exceeded a secondary rate limit." }
}

export const pull = (overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> =>
  restPullRequest({
    head: { ref: "feat/a-change", sha: HEAD },
    base: { ref: "main", sha: MAIN },
    user: { login: "octocat" },
    created_at: "2026-12-23T08:00:00Z",
    ...overrides
  })

export const checks = (conclusions: Readonly<Record<string, string | null>>): GithubAnswer => {
  const runs = A.map(R.toEntries(conclusions), ([name, conclusion], index) => ({
    id: index + 1,
    name,
    status: conclusion === null ? "in_progress" : "completed",
    conclusion
  }))
  return { body: { total_count: A.length(runs), check_runs: runs } }
}

export const suitesAt = (instant: string): GithubAnswer => ({
  body: { total_count: 1, check_suites: [{ created_at: instant }] }
})

export const timeline = (...parents: ReadonlyArray<string>): GithubAnswer => ({
  body: [
    { event: "committed", sha: HEAD, parents: A.map(parents, (sha) => ({ sha })) },
    { event: "ready_for_review", created_at: READY_AT }
  ]
})

export const openThreads = (count: number): GithubAnswer => ({
  body: {
    data: {
      repository: {
        pullRequest: {
          author: { login: "octocat" },
          reviewThreads: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: A.take(
              A.makeBy(count, (index) => ({
                id: `PRRT_${index}`,
                isResolved: false,
                isOutdated: false,
                isCollapsed: false,
                path: "src/a.ts",
                line: null,
                startLine: null,
                diffSide: "RIGHT",
                resolvedBy: null,
                comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
                latest: { nodes: [] }
              })),
              count
            )
          }
        }
      }
    }
  }
})

const READY: PrAnswers = {
  [PULLS]: [{ body: [pull()] }],
  [PULL]: [{ body: pull() }],
  [COMMITS]: [{ body: [] }],
  [CHECKS]: [checks({ Lint: "success" })],
  [SUITES]: [suitesAt(PUSHED_AT)],
  [`GET {repo}/commits/${PARENT}/check-runs`]: [checks({ Lint: "success" })],
  [`GET {repo}/commits/${PARENT}/check-suites`]: [suitesAt(PUSHED_AT)],
  "GET {repo}/actions/runs": [{ body: { total_count: 0, workflow_runs: [] } }],
  [RULES]: [
    { body: [{ type: "required_status_checks", parameters: { required_status_checks: [{ context: "Lint" }] } }] }
  ],
  "GET {repo}/issues": [{ body: [] }],
  [TIMELINE]: [timeline(PARENT)],
  [THREADS]: [openThreads(0)],
  [MERGE]: [{ body: { status: "merged", details: { message: "Pull request was merged.", sha: MERGED } } }]
}

const answerTo = (answers: PrAnswers, served: ReadonlyArray<GithubCall>, line: string): GithubAnswer | undefined => {
  const nth = A.length(A.filter(served, (call) => githubCallLine(call) === line))
  return pipe(
    R.get(answers, line),
    O.flatMap((given) => O.orElse(A.get(given, nth - 1), () => A.last(given))),
    O.getOrUndefined
  )
}

const COMMAND_WAITS: ReadonlyArray<number> = [
  Duration.toMillis(Duration.seconds(3)),
  Duration.toMillis(Duration.minutes(2))
]

const clockMovedByWaitsAfterACall = (clock: TestClock.TestClock, github: RecordedGithub): Clock.Clock => ({
  ...clock,
  sleep: Effect.fn("PrGithub.sleep")(function* (duration: Duration.Duration) {
    const commandWaits =
      A.isReadonlyArrayNonEmpty(github.calls) && A.contains(COMMAND_WAITS, Duration.toMillis(duration))
    yield* commandWaits ? clock.adjust(duration) : clock.sleep(duration)
  })
})

const printed = Effect.map(TestConsole.logLines, (lines) => A.join(A.map(lines, String), "\n"))
const complained = Effect.map(TestConsole.errorLines, (lines) => A.join(A.map(lines, String), "\n"))

const withReservations = (active: boolean) =>
  Effect.map(FileSystem.FileSystem, (fs) =>
    FileSystem.FileSystem.of({
      ...fs,
      exists: Effect.fn("PrGithub.exists")(function* (path: string) {
        return Str.endsWith("/merge-reservations/active")(path) ? active : yield* fs.exists(path)
      })
    })
  )

/** Runs a command on a scene, and tells what it said, asked GitHub, started and waited. */
export const runOnScene = Effect.fn("PrGithub.runOnScene")(function* <
  Output,
  E extends { readonly message: string },
  R
>(command: Effect.Effect<Output, E, R>, scene: PrScene = {}) {
  const startedAt = DateTime.toEpochMillis(DateTime.makeUnsafe(scene.now ?? WINDOW_ELAPSED_AT))
  yield* TestClock.setTime(startedAt)
  const clock = yield* TestClock.testClockWith(Effect.succeed)
  const answers: PrAnswers = { ...READY, ...scene.answers }
  const github: RecordedGithub = recordedGithub((call) => answerTo(answers, github.calls, githubCallLine(call)))
  const processes = ScriptedSpawner.make((program, args) => {
    const given = scene.programs?.(A.join([program, ...args], " "))
    if (given !== undefined) return given
    return program === "gh"
      ? { stdout: args[0] === "auth" ? "ghs_fixture\n" : "beep-effect/beep-effect\n" }
      : ((program === "python3" ? scene.reservations : scene.commitlint) ?? {})
  })
  return yield* Effect.gen(function* () {
    const result = yield* Effect.result(command)
    const stdout = yield* printed
    const stderr = yield* complained
    const endedAt = yield* Clock.currentTimeMillis
    return {
      calls: A.map(github.calls, githubCallLine),
      mutations: A.map(
        A.filter(github.calls, (call) => O.exists(call.graphql, Str.includes("enqueuePullRequest"))),
        (call) => call.body
      ),
      merges: A.map(
        A.filter(github.calls, (call) => call.method === "PUT"),
        (call) => call.body
      ),
      refusal: Result.match(result, { onFailure: (error) => error.message, onSuccess: () => "" }),
      spawns: processes.spawns,
      stderr,
      stdout,
      waited: Duration.format(Duration.millis(endedAt - startedAt))
    }
  }).pipe(
    Effect.provideService(FetchHttpClient.Fetch, github.fetch),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(scene.env ?? {})),
    Effect.provideService(Clock.Clock, clockMovedByWaitsAfterACall(clock, github)),
    Effect.provideServiceEffect(Console.Console, TestConsole.make),
    Effect.provideServiceEffect(FileSystem.FileSystem, withReservations(scene.reservations !== undefined)),
    provideBuilt(
      layerYeetBaseMergeClassifierTest((request) => YeetBaseMergeUnchanged.make({ ...request, merged: request.base }))
    ),
    provideSpawner(processes)
  )
})

/** Runs `beep pr <args>` on a scene. */
export const runPr = Effect.fn("PrGithub.runPr")(function* (args: ReadonlyArray<string>, scene: PrScene = {}) {
  return yield* runOnScene(Command.runWith(prCommand, { version: "test" })(args), scene)
})
