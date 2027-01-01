import { describe, expect, it } from "@effect/vitest"
import { assertInstanceOf } from "@effect/vitest/utils"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"

import { Ec2Fleet } from "@beep/alchemy-github-runners/Ec2Fleet.service"
import { AwsApiError } from "@beep/alchemy-github-runners/RunnerFleet.errors"
import { RunnerInstance } from "@beep/alchemy-github-runners/RunnerInstance.models"
import { runtimeConfigEnvName } from "@beep/alchemy-github-runners/RunnerRuntime.models"
import { ReaperRuntimeConfig } from "@beep/infra-ci-runners/Reaper"
import { handler, reaperPass } from "@beep/infra-ci-runners/internal/lambda/reaper"
import { fixtureDefect } from "@beep/test-runner/Fixture"

const unusedCall = () => fixtureDefect("unused in the reaper Lambda tests")

const terminated: Array<string> = []
const fleet = Ec2Fleet.of({
  createFleet: unusedCall,
  describeInstances: unusedCall,
  tag: unusedCall,
  untag: unusedCall,
  listRunners: Effect.fn("FakeEc2Fleet.listRunners")(function* () {
    return [
      RunnerInstance.make({
        instanceId: "i-old",
        launchTime: O.some(0),
        owner: O.none(),
        type: O.none(),
        githubRunnerId: O.none()
      })
    ]
  }),
  terminate: Effect.fn("FakeEc2Fleet.terminate")(function* (instanceId) {
    terminated.push(instanceId)
  })
})

const encodeConfig = S.encodeEffect(S.fromJsonString(ReaperRuntimeConfig))
const config = ReaperRuntimeConfig.make({ environments: ["beep-fleet-prod-heavy"], ttlMinutes: 90 })

describe("CiRunners reaper Lambda", () => {
  it.effect("rejects failed invocations without exposing configuration, provider text or defects", () =>
    Effect.gen(function* () {
      const sentinel = "private-reaper-sentinel"
      const valid = yield* encodeConfig(config)
      const lines: Array<unknown> = []
      const capture = Logger.map(Logger.formatStructured, ({ level, message, annotations, cause }) => {
        lines.push({ level, message, annotations, cause })
      })
      const loggers = yield* Layer.build(Logger.layer([capture]))
      const aws = AwsApiError.make({
        service: "ec2",
        operation: "describeInstances",
        code: O.some("Throttling"),
        status: O.some(429),
        message: sentinel
      })
      const cases = [
        [sentinel, Effect.fail(aws), `${runtimeConfigEnvName} is invalid`],
        [
          `{"environments":["prod"],"ttlMinutes":"${sentinel}"}`,
          Effect.fail(aws),
          `${runtimeConfigEnvName} is invalid: ttlMinutes`
        ],
        [
          `{"environments":"${sentinel}","ttlMinutes":90}`,
          Effect.fail(aws),
          `${runtimeConfigEnvName} is invalid: environments`
        ],
        [valid, Effect.fail(aws), "reaper pass failed"],
        [valid, Effect.die(new Error(sentinel)), "reaper pass failed"],
        [valid, Effect.interrupt, "reaper pass failed"]
      ] as const
      for (const [raw, failure, expected] of cases) {
        const pass = reaperPass.pipe(
          Effect.provideService(
            Ec2Fleet,
            Ec2Fleet.of({ ...fleet, listRunners: Effect.fn("FakeEc2Fleet.listRunners")(() => failure) })
          ),
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnvRecord({ [runtimeConfigEnvName]: raw })
          )
        )
        const rejected = yield* pass.pipe(Effect.provideContext(loggers), Effect.flip)
        assertInstanceOf(rejected, Error)
        expect(rejected).toMatchObject({ _tag: "ReaperFailure", message: expected })
        expect(rejected.stack).not.toContain(sentinel)
        expect(rejected.cause).toBeUndefined()
      }
      expect(lines).toStrictEqual([
        {
          level: "ERROR",
          message: "reaper pass failed",
          annotations: {
            tag: "AwsApiError",
            service: "ec2",
            operation: "describeInstances",
            code: "Throttling",
            status: 429
          },
          cause: undefined
        },
        { level: "ERROR", message: "reaper pass failed", annotations: { tag: "defect" }, cause: undefined },
        { level: "ERROR", message: "reaper pass failed", annotations: { tag: "interrupted" }, cause: undefined }
      ])
    })
  )
  it.effect("reads its runtime config from the environment and reaps", () =>
    Effect.gen(function* () {
      const configJson = yield* encodeConfig(config)
      yield* TestClock.adjust(Duration.minutes(120))
      const report = yield* reaperPass.pipe(
        Effect.provideService(Ec2Fleet, fleet),
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown({ [runtimeConfigEnvName]: configJson })
        )
      )
      expect(report).toEqual({ inspected: 1, reaped: ["i-old"] })
      expect(terminated).toEqual(["i-old"])
    })
  )

  it.effect("fails the invocation when its runtime config is missing", () =>
    Effect.gen(function* () {
      const { failure } = yield* Effect.tryPromise({ try: () => handler(), catch: (failure) => ({ failure }) }).pipe(
        Effect.flip
      )
      assertInstanceOf(failure, Error)
      expect(failure).toMatchObject({ _tag: "ReaperFailure", message: `${runtimeConfigEnvName} is not set` })
      expect(failure.cause).toBeUndefined()
    })
  )
})
