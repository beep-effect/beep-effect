/**
 * Reaper Lambda entry (EventBridge schedule). Alchemy bundles this file.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import * as FetchHttpClient from "effect/http/FetchHttpClient"

import * as AwsCredentials from "@distilled.cloud/aws/Credentials"

import { ec2FleetLive } from "@beep/alchemy-github-runners/Aws.layer"
import { runtimeConfigEnvName } from "@beep/alchemy-github-runners/RunnerRuntime.models"

import { ReaperRuntimeConfig, reapExpiredRunners } from "../../Reaper.ts"
import { $InfraCiRunnersId } from "../InfraCiRunnersId.ts"

const $I = $InfraCiRunnersId.create("ReaperLambda")

const runtime = ManagedRuntime.make(
  ec2FleetLive.pipe(Layer.provide(Layer.mergeAll(FetchHttpClient.layer, AwsCredentials.fromEnv())))
)

class ReaperFailure extends S.TaggedError<ReaperFailure, { readonly brand: unique symbol }>($I`ReaperFailure`)(
  "ReaperFailure",
  { message: S.String },
  $I.annoteError<ReaperFailure>("ReaperFailure", { description: "A reaper invocation failed." })
) {}

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1({ leafHook: () => "invalid" })

const runtimeConfig = Config.String(runtimeConfigEnvName).pipe(
  Effect.mapError(() => ReaperFailure.make({ message: `${runtimeConfigEnvName} is not set` })),
  Effect.flatMap(S.decodeEffect(S.fromJsonString(ReaperRuntimeConfig))),
  Effect.catchTag("SchemaError", (error) => {
    const field = formatIssue(error.issue).issues[0]?.path?.[0]
    const label = `${runtimeConfigEnvName} is invalid`
    return ReaperFailure.make({
      message: field === "environments" || field === "ttlMinutes" ? `${label}: ${field}` : label
    })
  })
)

/**
 * One reaper pass from the environment: read the runtime configuration, reap
 * and log the report. Exported for tests, which provide a fake `Ec2Fleet`.
 *
 * @category use-cases
 */
export const reaperPass = Effect.gen(function* () {
  const config = yield* runtimeConfig
  const report = yield* reapExpiredRunners(config)
  yield* Effect.logInfo("reaper pass", report)
  return { inspected: report.inspected, reaped: report.reaped }
}).pipe(
  Effect.catchCause((cause) => {
    const error = O.getOrUndefined(Cause.findErrorOption(cause))
    if (S.is(ReaperFailure)(error)) return error
    const annotations =
      error === undefined
        ? { tag: Cause.hasDies(cause) ? "defect" : "interrupted" }
        : {
            tag: error._tag,
            service: error.service,
            operation: error.operation,
            code: O.getOrNull(error.code),
            status: O.getOrNull(error.status)
          }
    return Effect.logError("reaper pass failed").pipe(
      Effect.annotateLogs(annotations),
      Effect.andThen(ReaperFailure.make({ message: "reaper pass failed" }))
    )
  })
)

/**
 * The Lambda entry point: one reaper pass. A pass that cannot read its
 * configuration or list instances fails the invocation, so the failure shows
 * as a Lambda error metric instead of a silent success.
 *
 * @category use-cases
 */
export const handler = (): Promise<{ readonly inspected: number; readonly reaped: ReadonlyArray<string> }> =>
  runtime.runPromise(reaperPass)
