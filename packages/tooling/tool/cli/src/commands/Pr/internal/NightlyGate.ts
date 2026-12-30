import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import { PrError } from "../Pr.errors.ts"
import { verifyFindingSource } from "./FindingProvenance.ts"
import { prospectivePaths } from "./HeadMove.ts"
import { modelGraph } from "./ModelGraph.ts"
import { modelImpact } from "./ModelImpact.ts"
import { readNightlyFindings } from "./NightlyFinding.ts"
import { repairVerdicts } from "./RepairRun.ts"

/**
 * Identify the open Review counterexamples a prospective merge must replay.
 *
 * **Details**
 *
 * Read findings on every decision. Only verified records and a complete base graph
 * can establish that a change is independent. A failed query must stop the merge.
 *
 * **Example** (Prepare the merge query)
 *
 * ```ts
 * import { requiredReplays } from "@beep/repo-cli/commands/Pr/internal/NightlyGate"
 * import * as Effect from "effect/Effect"
 * import * as Str from "effect/String"
 *
 * const read = requiredReplays("/repo", Str.repeat(40)("a"), Str.repeat(40)("b"))
 * console.log(Effect.isEffect(read)) // true
 * ```
 *
 * @category queries
 */
export const requiredReplays = Effect.fn("Pr.requiredReplays")(function* (root: string, base: string, head: string) {
  const findings = yield* readNightlyFindings()
  if (A.isReadonlyArrayEmpty(findings)) return []
  const paths = yield* prospectivePaths(root, base, head)
  yield* Effect.forEach(findings, (record) => verifyFindingSource(root, base, record), {
    concurrency: 1,
    discard: true
  })
  const graph = yield* modelGraph(root, base)
  const impact = yield* modelImpact(graph, ["@beep/review-domain", "@beep/review-host"], paths)
  if (O.isNone(impact)) return []
  return A.map(findings, (finding) => ({ finding, base, head, reason: impact.value }))
})

/**
 * Refuse a merge when an affected nightly finding still needs replay evidence.
 *
 * **Example** (Prepare a fresh check)
 *
 * ```ts
 * import { checkNightly } from "@beep/repo-cli/commands/Pr/internal/NightlyGate"
 * import * as Effect from "effect/Effect"
 * import * as Str from "effect/String"
 *
 * const check = checkNightly("/repo", Str.repeat(40)("a"), Str.repeat(40)("b"))
 * console.log(Effect.isEffect(check)) // true
 * ```
 *
 * @category queries
 */
export const checkNightly = Effect.fn("Pr.checkNightly")(function* (root: string, base: string, head: string) {
  const needed = yield* requiredReplays(root, base, head).pipe(
    Effect.mapError((error) => PrError.make({ message: `Cannot establish nightly scope: ${error.message}` }))
  )
  if (A.isReadonlyArrayNonEmpty(needed)) {
    const repaired = yield* repairVerdicts(base, head)
    const outstanding = A.filter(needed, ({ finding }) => !repaired(finding))
    if (A.isReadonlyArrayEmpty(outstanding)) return
    const reasons = A.map(
      outstanding,
      ({ finding, reason }) => `#${finding.number} ${finding.rule} at ${finding.revision}: ${reason}`
    )
    return yield* PrError.make({ message: `Nightly replay required for ${head}: ${A.join(reasons, ", ")}` })
  }
})
