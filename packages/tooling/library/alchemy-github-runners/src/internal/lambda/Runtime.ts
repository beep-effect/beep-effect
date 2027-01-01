/**
 * The Lambda boundary shared by every fleet handler: runtime-config decode,
 * the live service runtime and the AWS event envelopes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Match from "effect/Match"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as AST from "effect/SchemaAST"
import * as SchemaIssue from "effect/SchemaIssue"
import * as FetchHttpClient from "effect/http/FetchHttpClient"

import * as AwsCredentials from "@distilled.cloud/aws/Credentials"

import { ec2FleetLive, messageQueueLive, runnerBinariesLive, ssmStoreLive } from "../../Aws.layer.ts"
import { GitHubLiveOptions, gitHubAppAuthLive, gitHubRunnersLive } from "../../GitHubApp.layer.ts"
import { AwsApiError, GitHubApiError, GitHubAppAuthError, RuntimeConfigError } from "../../RunnerFleet.errors.ts"
import type { PoolRuntimeConfig, TerminationWatcherRuntimeConfig } from "../../RunnerRuntime.models.ts"
import { runtimeConfigEnvName } from "../../RunnerRuntime.models.ts"
import { $AlchemyGithubRunnersId } from "../AlchemyGithubRunnersId.ts"
import { providerFields } from "../ProviderFailure.ts"

const $I = $AlchemyGithubRunnersId.create("internal/lambda/Runtime")

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1({ leafHook: () => "invalid" })

const invalidConfig = (ast: AST.AST, error: S.SchemaError) => {
  const field = formatIssue(error.issue).issues[0]?.path?.[0]
  const label = `${runtimeConfigEnvName} is invalid`
  return RuntimeConfigError.make({
    message:
      typeof field === "string" &&
      AST.isObjects(ast) &&
      A.some(ast.propertySignatures, (property) => property.name === field)
        ? `${label}: ${field}`
        : label
  })
}

const failureAnnotations = (cause: Cause.Cause<unknown>) =>
  O.match(Cause.findErrorOption(cause), {
    onNone: () => ({ tag: Cause.hasDies(cause) ? "defect" : "interrupted" }),
    onSome: (error) =>
      Match.value(error).pipe(
        Match.when(S.is(AwsApiError), (aws) => ({ tag: aws._tag, ...providerFields(aws), service: aws.service })),
        Match.when(S.is(GitHubApiError), (github) => ({ tag: github._tag, ...providerFields(github) })),
        Match.when(S.is(GitHubAppAuthError), ({ _tag }) => ({ tag: _tag })),
        Match.when(S.is(RuntimeConfigError), ({ _tag }) => ({ tag: _tag })),
        Match.when(S.isSchemaError, () => ({ tag: "SchemaError" })),
        Match.orElse(() => ({ tag: "unknown" }))
      )
  })

/**
 * Decodes the Lambda's runtime config from its environment.
 *
 * @category configuration
 */
export const loadRuntimeConfig = Effect.fn("LambdaRuntime.loadRuntimeConfig")(function* <
  SC extends S.Codec<unknown, unknown, never, never>
>(schema: SC) {
  const raw = yield* Config.String(runtimeConfigEnvName).pipe(
    Effect.mapError(() => RuntimeConfigError.make({ message: `${runtimeConfigEnvName} is not set` }))
  )
  return yield* S.decodeEffect(S.fromJsonString(schema))(raw).pipe(
    Effect.mapError((error) => invalidConfig(schema.ast, error))
  )
})

const platform = Layer.mergeAll(FetchHttpClient.layer, AwsCredentials.fromEnv())

/**
 * AWS services backed by distilled, with Lambda credentials from the environment.
 *
 * @category layers
 */
export const awsLive = Layer.mergeAll(ec2FleetLive, ssmStoreLive, messageQueueLive, runnerBinariesLive).pipe(
  Layer.provideMerge(platform)
)

/**
 * Every service a GitHub-facing Lambda needs.
 *
 * @category layers
 */
export const fleetLive = ({ app, ghesApiUrl }: PoolRuntimeConfig | TerminationWatcherRuntimeConfig) => {
  const options = GitHubLiveOptions.make({
    app,
    apiBaseUrl: O.getOrElse(ghesApiUrl, () => "https://api.github.com"),
    userAgent: "beep-alchemy-github-runners"
  })
  return Layer.mergeAll(gitHubAppAuthLive(options), gitHubRunnersLive(options)).pipe(Layer.provideMerge(awsLive))
}

/**
 * An SQS event as Lambda delivers it.
 *
 * @category models
 */
export class SqsEvent extends S.Opaque<SqsEvent, { readonly brand: unique symbol }>()(
  S.Struct({
    Records: S.Array(S.Struct({ messageId: S.String, body: S.String, eventSource: S.optionalKey(S.String) }))
  }).pipe($I.annoteSchema("SqsEvent", { description: "An SQS event as Lambda delivers it." }))
) {}

/**
 * A function-URL (payload 2.0) request as Lambda delivers it.
 *
 * @category models
 */
export class FunctionUrlEvent extends S.Opaque<FunctionUrlEvent, { readonly brand: unique symbol }>()(
  S.Struct({
    headers: S.optionalKey(S.Record(S.String, S.UndefinedOr(S.String))),
    body: S.optionalKey(S.String),
    isBase64Encoded: S.optionalKey(S.Boolean)
  }).pipe($I.annoteSchema("FunctionUrlEvent", { description: "A function-URL (payload 2.0) request." }))
) {}

/**
 * A Lambda: its runtime-config schema, live layer, per-event program and the
 * answer it gives when the config is unusable or the program fails.
 *
 * @category type-level
 */
export interface LambdaDefinition<SC extends S.Codec<unknown, unknown, never, never>, ROut, Out, E> {
  readonly config: SC
  /** Where the runtime config is read from; the process environment unless set (tests). */
  readonly configProvider?: ConfigProvider.ConfigProvider | undefined
  readonly fallback: (event: unknown) => Out
  readonly layer: (config: SC["Type"]) => Layer.Layer<ROut>
  readonly run: (config: SC["Type"], event: unknown) => Effect.Effect<Out, E, ROut>
}

/**
 * Types a Lambda definition so its `run` can be tested apart from its live layer.
 *
 * @category constructors
 */
export const defineLambda = <SC extends S.Codec<unknown, unknown, never, never>, ROut, Out, E>(
  definition: LambdaDefinition<SC, ROut, Out, E>
): LambdaDefinition<SC, ROut, Out, E> => definition

/**
 * Builds the Lambda handler from a definition.
 *
 * @category constructors
 */
export const lambdaHandler = <SC extends S.Codec<unknown, unknown, never, never>, ROut, Out, E>(
  options: LambdaDefinition<SC, ROut, Out, E>
): ((event: unknown) => Promise<Out>) => {
  const loaded = loadRuntimeConfig(options.config).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, options.configProvider ?? ConfigProvider.fromEnv()),
    Effect.result,
    Effect.runSync
  )
  if (loaded._tag === "Failure") {
    const failure = loaded.failure
    return (event) =>
      Effect.runPromise(
        Effect.logError("runtime config unusable", failure.message).pipe(Effect.as(options.fallback(event)))
      )
  }
  const config = loaded.success
  const runtime = ManagedRuntime.make(options.layer(config))
  return (event) =>
    runtime.runPromise(
      Effect.suspend(() => options.run(config, event)).pipe(
        Effect.catchCause((cause) =>
          Effect.logError("handler failed").pipe(
            Effect.annotateLogs(failureAnnotations(cause)),
            Effect.as(options.fallback(event))
          )
        )
      )
    )
}

/**
 * An SQS partial batch response: the records SQS must redeliver.
 *
 * @category utilities
 */
export const batchItemFailures = (messageIds: ReadonlyArray<string>) => ({
  batchItemFailures: A.map(messageIds, (itemIdentifier) => ({ itemIdentifier }))
})

/**
 * Runs `handle` on each record and reports the records that failed, so SQS
 * redelivers them and their dead-letter queue takes them after
 * `maxReceiveCount` attempts.
 *
 * @category use-cases
 */
export const processRecords = Effect.fn("LambdaRuntime.processRecords")(function* <E, R>(
  event: SqsEvent,
  handle: (body: string) => Effect.Effect<unknown, E, R>
) {
  const failed = yield* Effect.forEach(
    event.Records,
    (record) =>
      Effect.suspend(() => handle(record.body)).pipe(
        Effect.as(O.none<string>()),
        Effect.catchCause((cause) =>
          Effect.logWarning("record failed; SQS will redeliver it").pipe(
            Effect.annotateLogs({ messageId: record.messageId, ...failureAnnotations(cause) }),
            Effect.as(O.some(record.messageId))
          )
        )
      ),
    { concurrency: 1 }
  )
  return batchItemFailures(A.getSomes(failed))
})

const hasRecords = S.is(S.Struct({ Records: S.Array(S.Unknown) }))
const hasMessageId = S.is(S.Struct({ messageId: S.NonEmptyString }))

/**
 * Returns the nonempty message IDs in batch order even if a body or event source
 * prevented the handler from decoding the batch.
 *
 * @category utilities
 */
export const allMessageIds = (raw: unknown): ReadonlyArray<string> =>
  hasRecords(raw) ? A.map(A.filter(raw.Records, hasMessageId), (record) => record.messageId) : []
