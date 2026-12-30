import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { ForbiddenWrite } from "../../../internal/quality/LockReplay.schema.ts"
import { PrError } from "../Pr.errors.ts"

const issue = S.Struct({
  number: S.Int.check(S.isGreaterThan(0)),
  state: S.Literals(["open", "closed"]),
  user: S.Struct({ login: S.String }),
  title: S.String,
  body: S.NullOr(S.String),
  pull_request: S.optionalKey(S.Unknown)
})
const decodeIssues = S.decodeUnknownEffect(S.Array(issue))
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
    })
  )
})
