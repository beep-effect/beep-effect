/**
 * The SSM housekeeper Lambda's program: delete runner tokens nobody consumed.
 *
 * **Details**
 *
 * Ported from `lambdas/functions/control-plane/src/scale-runners/ssm-housekeeper.ts`
 * of github-aws-runners/terraform-aws-github-runner v7.10.1 (MIT); see the
 * package README for the license notice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import type { HousekeeperRuntimeConfig } from "./RunnerRuntime.models.ts"
import { SsmStore } from "./SsmStore.service.ts"

const dayMillis = 86_400_000

/**
 * Returns the names of token parameters older than `minimumDaysOld` days
 * and attempts to delete each one unless this is a dry run.
 *
 * **Details**
 *
 * A runner deletes its own token as it boots, so a token that survives a day
 * belongs to an instance that never started. A parameter without a
 * modification time is kept. One failed delete does not stop the others.
 *
 * - `config` — Token paths, age threshold and dry-run switch.
 * - Result — The stale parameter names.
 *
 * **Example** (Wire the program)
 *
 * ```ts
 * import { handleSsmHousekeeping } from "@beep/alchemy-github-runners/SsmHousekeeper.program"
 *
 * console.log(typeof handleSsmHousekeeping)
 * ```
 *
 * @category use-cases
 */
export const handleSsmHousekeeping = Effect.fn("SsmHousekeeper.handle")(function* (config: HousekeeperRuntimeConfig) {
  const ssm = yield* SsmStore
  const cutoff = (yield* Clock.currentTimeMillis) - config.minimumDaysOld * dayMillis
  const listed = yield* Effect.forEach(config.tokenPaths, ssm.listByPath, { concurrency: 1 })
  const stale = A.map(
    A.filter(A.flatten(listed), (entry) => O.exists(entry.lastModified, (modified) => modified < cutoff)),
    (entry) => entry.name
  )
  if (!config.dryRun) {
    yield* Effect.forEach(
      stale,
      (name) =>
        ssm.delete(name).pipe(
          Effect.catch((error) =>
            Effect.logWarning("housekeeper: stale token deletion failed").pipe(
              Effect.annotateLogs({
                operation: error.operation,
                code: O.getOrNull(error.code),
                status: O.getOrNull(error.status),
                retryable: error.retryable
              })
            )
          )
        ),
      { concurrency: 1, discard: true }
    )
  }
  return stale
})
