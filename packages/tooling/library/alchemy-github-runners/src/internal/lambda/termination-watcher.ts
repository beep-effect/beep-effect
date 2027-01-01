/**
 * Termination watcher Lambda entry: EventBridge events, plus SQS batches from
 * the deregister-retry queue.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { TerminationEvent } from "../../Ec2Events.models.ts"
import { DeregisterRetryMessage } from "../../RunnerMessages.models.ts"
import { TerminationWatcherRuntimeConfig } from "../../RunnerRuntime.models.ts"
import type { DeregisterOutcome } from "../../TerminationWatcher.program.ts"
import { handleDeregisterRetry, handleTerminationEvent } from "../../TerminationWatcher.program.ts"
import {
  SqsEvent,
  allMessageIds,
  batchItemFailures,
  defineLambda,
  fleetLive,
  lambdaHandler,
  processRecords
} from "./Runtime.ts"

const decodeSqs = S.decodeUnknownOption(SqsEvent)
const decodeEvent = S.decodeUnknownEffect(TerminationEvent)
const decodeRetry = S.decodeEffect(S.fromJsonString(DeregisterRetryMessage))

const logOutcome =
  (instanceId: string, detailType: TerminationEvent["detail-type"] | "deregister-retry") =>
  (outcome: DeregisterOutcome | "no-instance" | "failed") =>
    (outcome === "failed" ? Effect.logWarning("termination watcher") : Effect.logInfo("termination watcher")).pipe(
      Effect.annotateLogs({ instanceId, detailType, outcome })
    )

/**
 * Lambda handler: deregister runners of reclaimed or stopping instances. For a
 * deregister-retry batch it reports each record that failed as a batch item
 * failure, so SQS redelivers it and the retry queue's DLQ takes it after
 * `maxReceiveCount`; if the whole invocation fails, every record is reported.
 *
 * @category configuration
 */
export const definition = defineLambda({
  config: TerminationWatcherRuntimeConfig,
  layer: fleetLive,
  run: Effect.fn("TerminationWatcherLambda.run")(function* (config, raw) {
    const sqs = decodeSqs(raw)
    if (sqs._tag === "Some") {
      return yield* processRecords(sqs.value, (body) =>
        decodeRetry(body).pipe(
          Effect.flatMap((message) => {
            const log = logOutcome(message.instanceId, "deregister-retry")
            return handleDeregisterRetry({ config, message }).pipe(
              Effect.tap(log),
              Effect.tapError(() => log("failed"))
            )
          })
        )
      )
    }
    const event = yield* decodeEvent(raw)
    const log = logOutcome(event.detail["instance-id"], event["detail-type"])
    const outcomes = yield* handleTerminationEvent({ config, event }).pipe(Effect.tapError(() => log("failed")))
    if (A.isReadonlyArrayEmpty(outcomes)) {
      yield* log("no-instance")
    } else {
      yield* Effect.forEach(outcomes, log, { discard: true, concurrency: 1 })
    }
    return batchItemFailures([])
  }),
  fallback: (raw) => batchItemFailures(allMessageIds(raw))
})

/**
 * The Lambda entry point.
 *
 * @category use-cases
 */
export const handler = lambdaHandler(definition)
