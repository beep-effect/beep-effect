/**
 * SSM housekeeper Lambda entry (EventBridge schedule).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"

import { HousekeeperRuntimeConfig } from "../../RunnerRuntime.models.ts"
import { handleSsmHousekeeping } from "../../SsmHousekeeper.program.ts"
import { awsLive, defineLambda, lambdaHandler } from "./Runtime.ts"

/**
 * Lambda handler: delete stale runner tokens.
 *
 * @category configuration
 */
export const definition = defineLambda({
  config: HousekeeperRuntimeConfig,
  layer: () => awsLive,
  run: (config) =>
    handleSsmHousekeeping(config).pipe(
      Effect.tap((names) =>
        Effect.logInfo("stale tokens").pipe(Effect.annotateLogs({ staleCount: names.length, dryRun: config.dryRun }))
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
