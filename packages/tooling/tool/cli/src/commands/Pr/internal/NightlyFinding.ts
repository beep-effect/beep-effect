import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as MutableHashSet from "effect/MutableHashSet"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { GitHubClient } from "@beep/github/GitHubClient"
import { Repo } from "@beep/github/Repo"

import { ForbiddenWrite } from "../../../internal/github/LockReplay.schema.ts"
import { PrError } from "../Pr.errors.ts"

const issue = S.Struct({
  number: S.Int.check(S.isGreaterThan(0)),
  state: S.Literals(["open", "closed"]),
  user: S.Struct({ login: S.String }),
  title: S.String,
  body: S.NullOr(S.String),
  pull_request: S.optionalKey(S.Unknown)
})
const issuePage = S.Array(issue)
const decodeIssues = S.decodeUnknownEffect(issuePage)
const revision = S.String.check(S.isPattern(/^[0-9a-f]{40}$/u))
const finding = S.Struct({
  model: S.Literal("ReviewBatch"),
  rule: S.Literal("ReviewBatch.NoWritesAfterLock"),
  original: ForbiddenWrite,
  replay: ForbiddenWrite,
  revision,
  inputs: S.Tuple([revision, revision, revision])
})
const decodeRecord = S.decodeUnknownOption(S.fromJsonString(finding), { onExcessProperty: "error" })
const prefix = "Nightly model violation:"
const recordIn = (body: string) => {
  const parts = Str.split(body, "```")
  if (!P.isTupleOf(parts, 3) || Str.trim(parts[2]) !== "") return O.none()
  const lines = Str.split(parts[1], "\n")
  if (!P.isTupleOf(lines, 3) || lines[0] !== "json" || lines[2] !== "") return O.none()
  return decodeRecord(lines[1])
}

const findingsOnPage = Effect.fn("Pr.findingsOnPage")(function* (issues: typeof issuePage.Type) {
  const candidates = A.filter(
    issues,
    (entry) =>
      entry.user.login === "github-actions[bot]" &&
      entry.state === "open" &&
      !P.hasProperty(entry, "pull_request") &&
      (Str.startsWith(entry.title, prefix) || Str.includes(entry.body ?? "", '"ReviewBatch.NoWritesAfterLock"'))
  )
  return yield* Effect.forEach(
    candidates,
    Effect.fnUntraced(function* (entry) {
      const record = recordIn(entry.body ?? "")
      if (O.isNone(record) || entry.title !== `${prefix} ${record.value.rule} at ${record.value.revision}`) {
        return yield* PrError.make({
          message: `Cannot verify nightly model finding #${entry.number}. Check the recorded revision and replay evidence.`
        })
      }
      return { number: entry.number, ...record.value }
    }),
    { concurrency: 1 }
  )
})

/**
 * Read open nightly records from a GitHub issues response and refuse malformed bot findings.
 *
 * **Details**
 *
 * The caller must obtain all pages from the target repository. This checks the
 * recorded schedule and revision. A repair still needs a replay against both revisions.
 *
 * **Example** (Read an empty page)
 *
 * ```ts
 * import { nightlyFindings } from "@beep/repo-cli/commands/Pr/internal/NightlyFinding"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.runSync(nightlyFindings([]))) // []
 * ```
 *
 * @category queries
 */
export const nightlyFindings = Effect.fn("Pr.nightlyFindings")(function* (response: unknown) {
  const issues = yield* decodeIssues(response).pipe(
    Effect.mapError(() => PrError.make({ message: "Cannot determine open nightly findings from the GitHub response." }))
  )
  return yield* findingsOnPage(issues)
})

/**
 * Read the repository's nightly findings afresh for each merge decision.
 *
 * **Details**
 *
 * Including closed issues keeps page offsets stable when a repair closes a
 * finding during the read. Only open records participate in the decision.
 *
 * **Example** (Prepare a fresh read)
 *
 * ```ts
 * import { readNightlyFindings } from "@beep/repo-cli/commands/Pr/internal/NightlyFinding"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readNightlyFindings())) // true
 * ```
 *
 * @category queries
 */
export const readNightlyFindings = Effect.fn("Pr.readNightlyFindings")(function* () {
  const client = yield* GitHubClient
  const { owner, repo } = yield* Repo
  const seen = MutableHashSet.empty<number>()
  const records = A.empty<typeof finding.Type & { readonly number: number }>()
  const perPage = 100
  for (let page = 1; ; page++) {
    const rows = yield* client
      .requestDecoded(
        "GET /repos/{owner}/{repo}/issues",
        {
          owner,
          repo,
          creator: "github-actions[bot]",
          state: "all",
          sort: "created",
          direction: "asc",
          per_page: perPage,
          page
        },
        issuePage
      )
      .pipe(
        Effect.mapError((error) =>
          PrError.make({ message: `Cannot read nightly findings page ${page}: ${error.message}` })
        )
      )
    for (const row of rows) {
      if (MutableHashSet.has(seen, row.number)) {
        return yield* PrError.make({ message: `Repeated issue #${row.number} while reading nightly findings.` })
      }
      MutableHashSet.add(seen, row.number)
    }
    const findings = yield* findingsOnPage(rows)
    records.push(...findings)
    if (rows.length < perPage) return records
  }
})
