import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { GitHubClient } from "@beep/github/GitHubClient"
import { Repo } from "@beep/github/Repo"

import { PrError } from "../Pr.errors.ts"

const workflow = "review-lock-repair.yml"
const runs = S.Struct({
  workflow_runs: S.Array(
    S.Struct({
      id: S.Int.check(S.isGreaterThan(0)),
      path: S.String,
      event: S.String,
      head_branch: S.NullOr(S.String),
      head_sha: S.String,
      display_title: S.String,
      status: S.String,
      conclusion: S.NullOr(S.String)
    })
  )
})

/**
 * Read the latest matching repair verdict for each finding on a pinned merge candidate.
 *
 * **Details**
 *
 * The workflow runs on main and checks out the candidate separately. Its run name binds
 * the finding number, failing revision and candidate. Missing evidence in the latest
 * hundred dispatches requires a fresh replay.
 *
 * **Example** (Prepare a query for one candidate)
 *
 * ```ts
 * import { repairVerdicts } from "@beep/repo-cli/commands/Pr/internal/RepairRun"
 * import * as Effect from "effect/Effect"
 * import * as Str from "effect/String"
 *
 * const query = repairVerdicts(Str.repeat(40)("a"), Str.repeat(40)("b"))
 * console.log(Effect.isEffect(query)) // true
 * ```
 *
 * @category queries
 */
export const repairVerdicts = Effect.fn("Pr.repairVerdicts")(function* (base: string, head: string) {
  const client = yield* GitHubClient
  const { owner, repo } = yield* Repo
  const page = yield* client
    .requestDecoded(
      "GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs",
      { owner, repo, workflow_id: workflow, event: "workflow_dispatch", branch: "main", head_sha: base, per_page: 100 },
      runs
    )
    .pipe(Effect.mapError((error) => PrError.make({ message: `Cannot read Review repair runs: ${error.message}` })))
  const eligible = A.filter(
    page.workflow_runs,
    (run) =>
      run.path === `.github/workflows/${workflow}` &&
      run.event === "workflow_dispatch" &&
      run.head_branch === "main" &&
      run.head_sha === base
  )
  return (finding: { readonly number: number; readonly revision: string }) => {
    const title = `Review repair #${finding.number} ${finding.revision} ${head}`
    const latest = A.reduce(eligible, O.none<(typeof eligible)[number]>(), (previous, run) =>
      run.display_title === title && (O.isNone(previous) || run.id > previous.value.id) ? O.some(run) : previous
    )
    return O.isSome(latest) && latest.value.status === "completed" && latest.value.conclusion === "success"
  }
})
