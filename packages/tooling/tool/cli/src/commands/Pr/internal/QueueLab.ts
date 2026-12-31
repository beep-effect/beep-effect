/**
 * Admission checks for isolated queue rehearsals.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Flag from "effect/cli/Flag"

import type { GithubPullRequestRecord } from "../../../internal/github/GithubRest.ts"
import { gh } from "../Gh.ts"
import { PrError } from "../Pr.errors.ts"

/**
 * Selects a remote queue-lab marker by its short name.
 *
 * **Example** (Identify the option)
 *
 * ```ts import.meta.vitest name="Identify the option"
 * import { labEntryFlag } from "./QueueLab.ts"
 *
 * typeof labEntryFlag // => "object"
 * ```
 *
 * @category cli-options
 */
export const labEntryFlag = Flag.String("queue-lab-entry").pipe(
  Flag.withSchema(S.String.check(S.isPattern(/^[a-z0-9][a-z0-9-]{0,47}$/u))),
  Flag.optional,
  Flag.withDescription("Target a single remote marker on the isolated queue-lab branch")
)

const repository = "beep-effect/beep-effect"
const workflow = ".github/workflows/queue-owner-hold.yml"
const isLabWorkflow = S.is(S.Literal("9f4ce7299f0a4f31f832c93424f37486024cdb15"))

/**
 * Checks the lab marker and main withdrawal workflow against the current remote tip and optionally a reviewed pull request.
 *
 * **Example** (Identify the marker reader)
 *
 * ```ts import.meta.vitest name="Identify the marker reader"
 * import { labSource } from "./QueueLab.ts"
 *
 * typeof labSource // => "function"
 * ```
 *
 * @category queries
 */
export const labSource = Effect.fn("Pr.labSource")(function* (
  cwd: string,
  entry: string,
  pull?: GithubPullRequestRecord
) {
  const branch = `queue-lab-entry-${entry}`
  if (
    pull !== undefined &&
    (pull.baseRef !== "queue-lab" ||
      pull.headRef !== branch ||
      !O.contains(pull.headRepository, repository) ||
      pull.htmlUrl !== `https://github.com/${repository}/pull/${pull.number}`)
  ) {
    return yield* PrError.make({ message: "The pull request does not match the isolated queue-lab entry." })
  }
  const blob = yield* gh(cwd, ["api", `repos/${repository}/contents/${workflow}?ref=main`, "--jq", ".sha"], "")
  if (!isLabWorkflow(blob))
    return yield* PrError.make({ message: "Expected the reviewed queue-lab withdrawal workflow from main." })
  const hold = S.Struct({ status: S.Literal("added"), filename: S.Literal(workflow), sha: S.Literal(blob) })
  const file = S.Struct({ status: S.Literal("added"), filename: S.Literal(`.queue-lab/entries/${entry}.txt`) })
  const comparison = yield* gh(cwd, ["api", `repos/${repository}/compare/queue-lab...${branch}`], "")
  const marker = S.fromJsonString(
    S.Struct({
      status: S.Literal("ahead"),
      ahead_by: S.Literal(1),
      behind_by: S.Literal(0),
      commits: S.Tuple([
        S.Struct({
          sha: pull !== undefined ? S.Literal(pull.headSha) : S.NonEmptyString,
          parents: S.Tuple([S.Struct({ sha: pull !== undefined ? S.Literal(pull.baseSha) : S.NonEmptyString })])
        })
      ]),
      files: S.Union([S.Tuple([hold, file]), S.Tuple([file, hold])])
    })
  )
  if (O.isNone(S.decodeOption(marker)(comparison))) {
    return yield* PrError.make({
      message: `${branch} must add only its marker and the withdrawal workflow from main in one commit on queue-lab.`
    })
  }
  return { branch, target: ["--repo", repository, "--base", "queue-lab"] }
})
