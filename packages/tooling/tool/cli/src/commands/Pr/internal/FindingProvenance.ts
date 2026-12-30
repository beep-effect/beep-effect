import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { Git } from "@beep/git/Git"

import { PrError } from "../Pr.errors.ts"

const objectId = S.String.check(S.isPattern(/^[0-9a-f]{40}$/u))
const inputs = S.Tuple([objectId, objectId, objectId])
const sameInputs = S.toEquivalence(inputs)
const source = S.Struct({ revision: objectId, inputs })
const pinned = S.is(objectId)
const validSource = S.is(source)

/**
 * Verify the nightly publisher's input IDs against the recorded ancestor of the merge base.
 *
 * **Details**
 *
 * Compare the packages tree, lockfile and vendored Alchemy tree in publication order.
 * Missing history fails the read. The caller still checks the publisher and replay outcome.
 *
 * **Example** (Prepare a provenance check)
 *
 * ```ts
 * import { verifyFindingSource } from "@beep/repo-cli/commands/Pr/internal/FindingProvenance"
 * import * as Effect from "effect/Effect"
 * import * as Str from "effect/String"
 *
 * const revision = Str.repeat(40)("a")
 * const check = verifyFindingSource("/repo", revision, { revision, inputs: [revision, revision, revision] })
 * console.log(Effect.isEffect(check)) // true
 * ```
 *
 * @category queries
 */
export const verifyFindingSource = Effect.fn("Pr.verifyFindingSource")(function* (
  root: string,
  base: string,
  record: typeof source.Type
) {
  if (!pinned(base) || !validSource(record)) {
    return yield* PrError.make({ message: "Nightly provenance requires pinned revisions and input IDs." })
  }
  const git = yield* Git
  const { revision } = record
  for (const id of [revision, base]) {
    const commit = yield* git.revParse(root, id, { peel: "commit" })
    if (commit !== id) return yield* PrError.make({ message: `Nightly provenance requires a commit object at ${id}.` })
  }
  if (!(yield* git.isAncestor(root, revision, base))) {
    return yield* PrError.make({ message: `Nightly revision ${revision} is outside the history of ${base}.` })
  }
  const actual = yield* Effect.all(
    [
      git.revParse(root, `${revision}:packages`),
      git.revParse(root, `${revision}:bun.lock`),
      git.revParse(root, `${revision}:vendor/alchemy`)
    ],
    { concurrency: 1 }
  )
  if (!sameInputs(actual, record.inputs)) {
    return yield* PrError.make({
      message: `Nightly inputs disagree with ${revision}. Check packages, bun.lock and vendor/alchemy.`
    })
  }
})
