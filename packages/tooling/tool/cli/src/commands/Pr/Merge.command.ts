/**
 * The command that decides whether one pull request may merge, and merges it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Schedule from "effect/Schedule"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"

import { Git } from "@beep/git/Git"
import { PullRequest } from "@beep/github/PullRequest"

import { GithubAsyncMergeRequest } from "../../internal/github/GithubRest.ts"
import { PrError } from "./Pr.errors.ts"
import { YeetMergeSettlement, renderYeetMergeSettlement, settleYeetMerge } from "./internal/AsyncMerge.ts"
import type { MergeGateHold } from "./internal/MergeDecision.ts"
import { decideMergeGate, parseMergeGateTolerance, renderMergeGateDecision } from "./internal/MergeDecision.ts"
import { judgeAgain, judgePull, layerPrGithub, orRefuse, readPull } from "./internal/MergeRead.ts"
import { requireMergeReservation } from "./internal/MergeReservation.ts"
import { checkNightly } from "./internal/NightlyGate.ts"
import { labEntryFlag } from "./internal/QueueLab.ts"
import { renderSquashCommitMessage } from "./internal/SquashCommitlint.ts"

const WAIT_AT_MOST = Duration.hours(2)
const WAIT_BETWEEN = Duration.minutes(2)

const passesWithTime = S.is(
  S.Literals(["required-pending", "pending", "review-window-open", "review-window-unknown", "mergeable-unknown"])
)

const reasonsOf = (holds: ReadonlyArray<MergeGateHold>): string =>
  A.join(
    A.map(holds, ({ reason }) => reason),
    ", "
  )

const refuseHeld = Effect.fn("Pr.refuseHeld")(function* (prNumber: number, holds: ReadonlyArray<MergeGateHold>) {
  if (A.isReadonlyArrayNonEmpty(holds)) {
    yield* Console.log(A.join(A.map(holds, renderMergeGateDecision), "\n"))
    return yield* PrError.make({ message: `#${prNumber} does not merge: ${reasonsOf(holds)}.` })
  }
})

/**
 * Merges into main by default. With `--queue-lab-entry`, only the named marker can enter the lab queue.
 *
 * **Details**
 *
 * It names the exact commit, so a later push is never merged. It prints one line for
 * each reason that holds the merge and exits 1. The commit on main gets the title of
 * the pull request with its number, and the co-authors. `--dry-run` decides and
 * prints, and never merges. `--wait` asks again every two minutes, for two hours at
 * most, while only running checks, the review window or an unknown mergeability hold.
 *
 * **Gotchas**
 *
 * `--allow-red` names a check that is not required. No flag merges over a red required
 * check or skips the review window. Stacks and a required reviewer app hold the merge.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { mergeCommand } from "@beep/repo-cli/commands/Pr/Merge.command"
 *
 * mergeCommand.name // => "merge"
 * ```
 *
 * @category cli-commands
 */
export const mergeCommand = Command.make(
  "merge",
  {
    pr: Argument.Int("pr").pipe(Argument.withDescription("Number of the pull request")),
    head: Flag.String("head").pipe(
      Flag.withDescription("The commit to merge, all 40 characters"),
      Flag.filter(
        (sha) => /^[0-9a-f]{40}$/u.test(sha),
        (sha) => `Give all 40 characters of the commit, not "${sha}"`
      )
    ),
    allowRed: Flag.String("allow-red").pipe(
      Flag.withDescription('Merge over a check that is not required, as "<check>=<reason>"; may be repeated'),
      Flag.filterMap(parseMergeGateTolerance, (value) => `Write it as "<check>=<reason>", not "${value}"`),
      Flag.atMost(16)
    ),
    labEntry: labEntryFlag,
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDescription("Decide and print, but do not merge"),
      Flag.withDefault(false)
    ),
    wait: Flag.Boolean("wait").pipe(
      Flag.withDescription("Wait up to two hours for running checks and the review window"),
      Flag.withDefault(false)
    )
  },
  Effect.fn("Pr.merge")(function* ({ allowRed, dryRun, head, labEntry, pr, wait }) {
    const startedAt = yield* DateTime.now
    const lastStart = DateTime.addDuration(startedAt, WAIT_AT_MOST)
    const { holds, input, baseSha } = yield* readPull(pr).pipe(
      Effect.flatMap((pull) => judgePull(process.cwd(), pull, head, allowRed, labEntry)),
      Effect.repeat({
        while: Effect.fnUntraced(function* (judged: { readonly holds: ReadonlyArray<MergeGateHold> }) {
          const now = yield* DateTime.now
          const goesOn =
            wait &&
            DateTime.isLessThanOrEqualTo(DateTime.addDuration(now, WAIT_BETWEEN), lastStart) &&
            A.isReadonlyArrayNonEmpty(judged.holds) &&
            A.every(judged.holds, ({ reason }) => passesWithTime(reason))
          if (goesOn) yield* Console.error(`#${pr} waits: ${reasonsOf(judged.holds)}`)
          return goesOn
        }),
        schedule: Schedule.spaced(WAIT_BETWEEN)
      })
    )
    yield* refuseHeld(pr, holds)
    if (O.isNone(labEntry)) yield* checkNightly(process.cwd(), baseSha, head)
    const { message } = input.read.squashCommitlint
    yield* Console.log(renderMergeGateDecision(decideMergeGate(input)))
    if (dryRun) return yield* Console.log(renderSquashCommitMessage(message))
    yield* requireMergeReservation(pr, head)
    const pulls = yield* PullRequest
    const candidate =
      input.read.queue === undefined
        ? O.none()
        : yield* pulls.get(pr).pipe(orRefuse("Cannot identify queue candidate:"), Effect.asSome)
    const holdsNow = yield* judgeAgain(process.cwd(), input, labEntry)
    yield* refuseHeld(pr, holdsNow)
    if (O.isSome(candidate)) {
      const entry = yield* pulls
        .enqueuePullRequest(candidate.value, { expectedHeadOid: head })
        .pipe(
          Effect.mapError((error) =>
            PrError.make({ message: `#${pr}: check queue membership before retrying: ${error.message}` })
          )
        )
      if (O.isNone(entry)) {
        return yield* PrError.make({
          message: `#${pr}: GitHub returned no queue entry. Check membership before retrying.`
        })
      }
      return yield* Console.log(`ENQUEUED #${pr} at ${head} (position ${entry.value.position})`)
    }
    const settlement = yield* settleYeetMerge(
      pr,
      GithubAsyncMergeRequest.make({
        action: "direct_merge",
        method: "squash",
        sha: head,
        commitTitle: message.header,
        commitMessage: message.body
      })
    ).pipe(orRefuse(`#${pr} may or may not have merged, so read it before you try again:`))
    if (!YeetMergeSettlement.guards.Merged(settlement)) {
      return yield* PrError.make({ message: `#${pr}: ${renderYeetMergeSettlement(settlement)}` })
    }
    return yield* Console.log(`MERGED #${pr} -> ${Str.takeLeft(10)(settlement.sha)} "${message.header}"`)
  })
).pipe(
  Command.withDescription("Merge one pull request at an exact commit, or print every reason that holds it."),
  Command.provide(() => Layer.merge(layerPrGithub(process.cwd()), Git.layer))
)
