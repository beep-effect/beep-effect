/**
 * Scale-down Lambda entry (EventBridge schedule).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as R from "effect/Record"

import { PoolRuntimeConfig } from "../../RunnerRuntime.models.ts"
import type { ScaleDownAction } from "../../ScaleDown.program.ts"
import { handleScaleDown } from "../../ScaleDown.program.ts"
import { defineLambda, fleetLive, lambdaHandler } from "./Runtime.ts"

/**
 * Lambda handler: one scale-down pass over the pool.
 *
 * @category configuration
 */
export const definition = defineLambda({
  config: PoolRuntimeConfig,
  layer: fleetLive,
  run: (config) =>
    handleScaleDown(config).pipe(
      Effect.tap((decisions) =>
        Effect.logInfo("scale-down decisions").pipe(
          Effect.annotateLogs({
            decisionCount: decisions.length,
            terminatedInstanceIds: A.map(
              A.filter(decisions, ({ action }) => action === "terminated"),
              ({ instanceId }) => instanceId
            ),
            actionCounts: A.reduce(decisions, R.empty<ScaleDownAction, number>(), (counts, { action }) =>
              R.set(counts, action, (counts[action] ?? 0) + 1)
            )
          })
        )
      ),
      Effect.asVoid
    ),
  fallback: (): void => undefined
})

/**
 * The Lambda entry point.
 *
 * @category use-cases
 */
export const handler = lambdaHandler(definition)
