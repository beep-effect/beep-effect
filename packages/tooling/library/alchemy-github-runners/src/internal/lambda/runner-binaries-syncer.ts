/**
 * Runner-binaries syncer Lambda entry (EventBridge schedule).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"

import { handleRunnerBinariesSync } from "../../RunnerBinariesSyncer.program.ts"
import { SyncerRuntimeConfig } from "../../RunnerRuntime.models.ts"
import { awsLive, defineLambda, lambdaHandler } from "./Runtime.ts"

/**
 * Lambda handler: refresh the S3 mirror of the runner tarball.
 *
 * @category configuration
 */
export const definition = defineLambda({
  config: SyncerRuntimeConfig,
  layer: () => awsLive,
  run: (config) =>
    handleRunnerBinariesSync(config).pipe(
      Effect.tap((uploaded) => Effect.logInfo("runner binaries").pipe(Effect.annotateLogs({ uploaded }))),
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
