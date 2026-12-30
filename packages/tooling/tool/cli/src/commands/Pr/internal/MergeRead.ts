/**
 * The GitHub reads behind `beep pr merge` and `beep pr list`, handed to the merge decision.
 *
 * @internal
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
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as FetchHttpClient from "effect/http/FetchHttpClient"

import { GitHubClient } from "@beep/github/GitHubClient"
import type { GitHubError } from "@beep/github/GitHubError"
import { PullRequest } from "@beep/github/PullRequest"
import { Repo } from "@beep/github/Repo"
import { ReviewThread, outstanding } from "@beep/github/ReviewThread"

import type { GithubPullRequestRecord } from "../../../internal/github/GithubRest.ts"
import { GithubRest, layerGithubRest } from "../../../internal/github/GithubRest.ts"
import { gh } from "../Gh.ts"
import { PrError } from "../Pr.errors.ts"
import { provideYeetHeadMoveClassifier } from "./HeadMove.ts"
import type { MergeGateTolerance } from "./MergeDecision.ts"
import {
  MergeGateHold,
  MergeGateInput,
  MergeGateOptions,
  MergeGateRead,
  mergeGateHolds,
  toMergeGateCheckRun
} from "./MergeDecision.ts"
import { readMergeText } from "./MergeText.ts"
import { checkNightly } from "./NightlyGate.ts"
import { YEET_REVIEW_WINDOW_DEFAULT, YEET_REVIEW_WINDOW_ENV, readYeetReviewWindow } from "./ReviewWindow.ts"
import { lintSquashCommitMessage, squashTitleDrift } from "./SquashCommitlint.ts"
import { headWorkflowSuites } from "./SuiteShadow.ts"

const BASE = "main"
const REVIEWER_CHECK = "beep-reviewer"

const askAgain = ({ retryAfterMillis }: { readonly retryAfterMillis?: number }): string =>
  O.fromUndefinedOr(retryAfterMillis).pipe(
    O.map((wait) => ` Ask again in ${Duration.format(Duration.millis(wait))}.`),
    O.getOrElse(() => "")
  )

/**
 * GitHub as the `gh` login sees it, for the repository of a checkout.
 *
 * **Example** (Build the layer of the current checkout)
 *
 * ```ts import.meta.vitest name="Build the layer of the current checkout"
 * import { layerPrGithub } from "@beep/repo-cli/commands/Pr/internal/MergeRead"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(layerPrGithub(process.cwd())) // => true
 * ```
 *
 * @param cwd - The checkout that names the repository.
 * @returns The GitHub services the pull request commands read and merge with.
 * @category layers
 * @since 0.0.0
 */
export const layerPrGithub = (cwd: string) =>
  Layer.mergeAll(layerGithubRest, ReviewThread.layer, PullRequest.layer).pipe(
    Layer.provideMerge(
      Layer.unwrap(
        Effect.gen(function* () {
          const token = yield* gh(cwd, ["auth", "token"], "")
          const slug = yield* gh(cwd, ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], "")
          const fetch = yield* FetchHttpClient.Fetch
          return Layer.merge(
            GitHubClient.layerFromToken({ fetch, token: Redacted.make(token) }),
            Repo.layerFromSlug(slug)
          )
        })
      )
    )
  )

/**
 * Turns a failed GitHub call into a refusal that says when to ask again, if GitHub said so.
 *
 * **Example** (Refuse on a failed read)
 *
 * ```ts import.meta.vitest name="Refuse on a failed read"
 * import { orRefuse } from "@beep/repo-cli/commands/Pr/internal/MergeRead"
 *
 * typeof orRefuse("#7:") // => "function"
 * ```
 *
 * @param what - The start of the message.
 * @returns A function that maps the error of a GitHub call.
 * @category errors
 * @since 0.0.0
 */
export const orRefuse = (what: string) =>
  Effect.mapError((error: GitHubError) => PrError.make({ message: `${what} ${error.message}${askAgain(error)}` }))

const known = <A, E extends { readonly message: string; readonly retryAfterMillis?: number }, R>(
  read: Effect.Effect<A, E, R>
) =>
  read.pipe(
    Effect.tapError((error) => Console.error(`${error.message}${askAgain(error)}`)),
    Effect.option
  )

const readThreads = Effect.fnUntraced(function* (prNumber: number) {
  const threads = yield* ReviewThread
  return yield* known(Effect.map(threads.list(prNumber), outstanding))
})

const readHead = Effect.fnUntraced(function* (cwd: string, pull: GithubPullRequestRecord, headSha: string) {
  const rest = yield* GithubRest
  const rules = yield* known(rest.branchAdmission(BASE))
  const queued = O.exists(rules, (rule) => rule.queued)
  const review = readYeetReviewWindow({ prNumber: pull.number, headSha, pull })
  const { checkRuns, window, workflowRuns } = yield* Effect.all(
    {
      checkRuns: rest.checkRuns(headSha),
      window: queued ? review : review.pipe(provideYeetHeadMoveClassifier(cwd)),
      workflowRuns: rest.workflowRunsForSha(headSha)
    },
    { concurrency: "unbounded" }
  )
  const reviewed = queued && window._tag === "open" && (yield* rest.greptileReviewed(pull.number, headSha))
  return {
    queue: queued ? { reviewedHead: reviewed ? O.some(headSha) : O.none<string>() } : undefined,
    requiredContexts: O.map(rules, (rule) => rule.contexts),
    checkRuns: A.map(checkRuns, toMergeGateCheckRun),
    window,
    workflowSuites: headWorkflowSuites(workflowRuns, headSha)
  }
})

const mergeability = (pull: GithubPullRequestRecord): string => O.getOrElse(pull.mergeableState, () => "unknown")

/**
 * Reads one open pull request, again a few times while GitHub has not said whether it merges.
 *
 * **Example** (Reference the reader)
 *
 * ```ts import.meta.vitest name="Reference the reader"
 * import { readPull } from "@beep/repo-cli/commands/Pr/internal/MergeRead"
 *
 * typeof readPull // => "function"
 * ```
 *
 * @param prNumber - The number of the pull request.
 * @returns The pull request. A closed or merged one is refused.
 * @category services
 * @since 0.0.0
 */
export const readPull = Effect.fn("Pr.readPull")(function* (prNumber: number) {
  const rest = yield* GithubRest
  const pull = yield* rest.pullRequest(prNumber).pipe(
    Effect.repeat({
      while: (read: GithubPullRequestRecord) => read.state === "open" && mergeability(read) === "unknown",
      schedule: Schedule.spaced("3 seconds"),
      times: 5
    }),
    orRefuse(`#${prNumber}:`)
  )
  if (pull.state !== "open") {
    return yield* PrError.make({ message: `#${prNumber} is already ${pull.merged ? "merged" : "closed"}.` })
  }
  return pull
})

const holdsOf = (input: MergeGateInput, { baseRef, stack }: GithubPullRequestRecord): ReadonlyArray<MergeGateHold> => {
  const { mergeableState, prNumber, requiredContexts, squashCommitlint, title } = input.read
  return [
    ...mergeGateHolds(input),
    ...A.getSomes([
      O.map(
        O.liftPredicate(mergeableState, (state) => state === "unknown"),
        () =>
          MergeGateHold.make({
            prNumber,
            reason: "mergeable-unknown",
            detail: "GitHub has not said whether it merges; ask again"
          })
      ),
      O.map(
        O.liftPredicate(baseRef, (ref) => ref !== BASE),
        (ref) =>
          MergeGateHold.make({
            prNumber,
            reason: "base-not-main",
            detail: `the base is ${ref}, and this command merges into ${BASE} only`
          })
      ),
      O.map(stack, ({ number, position, size }) =>
        MergeGateHold.make({
          prNumber,
          reason: "stacked",
          detail: `layer ${position} of ${size} in stack #${number}; stacks have ended, open it again against ${BASE}`
        })
      ),
      O.map(O.filter(requiredContexts, A.contains(REVIEWER_CHECK)), () =>
        MergeGateHold.make({
          prNumber,
          reason: "reviewer-required",
          detail: `${BASE} requires ${REVIEWER_CHECK}, and this command cannot tell which app posted it; the owner decides on the GitHub page`
        })
      ),
      O.map(squashTitleDrift(squashCommitlint.message, prNumber, title), (detail) =>
        MergeGateHold.make({ prNumber, reason: "title-changed", detail })
      )
    ])
  ]
}

/**
 * Reads everything the merge decision needs about one pull request and decides.
 *
 * **Details**
 *
 * The review threads are read last. A read that fails is a hold of its own (threads,
 * required checks, review window, commitlint) or fails the whole call.
 *
 * **Example** (Reference the reader)
 *
 * ```ts import.meta.vitest name="Reference the reader"
 * import { judgePull } from "@beep/repo-cli/commands/Pr/internal/MergeRead"
 *
 * typeof judgePull // => "function"
 * ```
 *
 * @param cwd - The checkout whose commitlint rules and history are used.
 * @param pull - The pull request.
 * @param wantSha - The commit the caller wants to merge.
 * @param tolerate - The checks that are not required and may stay red, each with its reason.
 * @returns The question put to the decision, and every hold. No hold means that it may merge.
 * @category services
 * @since 0.0.0
 */
export const judgePull = Effect.fn("Pr.judgePull")(function* (
  cwd: string,
  pull: GithubPullRequestRecord,
  wantSha: string,
  tolerate: ReadonlyArray<MergeGateTolerance>
) {
  const prNumber = pull.number
  const { head, text } = yield* Effect.all(
    {
      head: readHead(cwd, pull, pull.headSha),
      text: readMergeText(pull)
    },
    { concurrency: "unbounded" }
  ).pipe(orRefuse(`#${prNumber}:`))
  const { window } = head
  if (window._tag === "elapsed" && window.windowMs < Duration.toMillis(YEET_REVIEW_WINDOW_DEFAULT)) {
    return yield* PrError.make({
      message: `${YEET_REVIEW_WINDOW_ENV} shortens the review window. Unset it, then run the command again.`
    })
  }
  const squashCommitlint = yield* lintSquashCommitMessage({ repoRoot: cwd }, text)
  const unresolvedThreads = yield* readThreads(prNumber)
  const now = yield* DateTime.now
  const input = MergeGateInput.make({
    read: MergeGateRead.make({
      prNumber,
      title: pull.title,
      headSha: pull.headSha,
      draft: pull.draft,
      mergeableState: mergeability(pull),
      labels: pull.labels,
      ...head,
      unresolvedThreads,
      squashCommitlint,
      readAt: now
    }),
    options: MergeGateOptions.make({ wantSha, now, tolerate })
  })
  return { input, baseSha: pull.baseSha, holds: holdsOf(input, pull) }
})

/**
 * Reads the pull request, its checks and review window, and then its threads once more, right before the merge call.
 *
 * **Details**
 *
 * A pull request that went back to draft and was marked ready again since the first
 * decision has the same head but a new review window.
 *
 * **Example** (Reference the reader)
 *
 * ```ts import.meta.vitest name="Reference the reader"
 * import { judgeAgain } from "@beep/repo-cli/commands/Pr/internal/MergeRead"
 *
 * typeof judgeAgain // => "function"
 * ```
 *
 * @param cwd - The checkout whose history is used.
 * @param input - The question the first decision was made from.
 * @returns Every hold that has come up since.
 * @category services
 * @since 0.0.0
 */
export const judgeAgain = Effect.fn("Pr.judgeAgain")(function* (cwd: string, { options, read }: MergeGateInput) {
  const pull = yield* readPull(read.prNumber)
  const head = yield* readHead(cwd, pull, read.headSha).pipe(orRefuse(`#${read.prNumber}:`))
  if ((read.queue !== undefined) !== (head.queue !== undefined)) {
    return yield* PrError.make({ message: "The merge queue policy changed during admission. Run the gate again." })
  }
  yield* checkNightly(cwd, pull.baseSha, pull.headSha)
  const unresolvedThreads = yield* readThreads(read.prNumber)
  return holdsOf(
    MergeGateInput.make({
      read: MergeGateRead.make({
        ...read,
        ...head,
        title: pull.title,
        headSha: pull.headSha,
        draft: pull.draft,
        mergeableState: mergeability(pull),
        labels: pull.labels,
        unresolvedThreads
      }),
      options
    }),
    pull
  )
})
