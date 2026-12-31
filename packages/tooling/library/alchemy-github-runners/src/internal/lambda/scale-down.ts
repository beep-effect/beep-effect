/**
 * Scale-down Lambda entry (EventBridge schedule).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"

import { PoolRuntimeConfig } from "../../RunnerRuntime.models.ts"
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
      Effect.tap((decisions) => Effect.logInfo("scale-down decisions", decisions)),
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
