import * as BunCrypto from "@effect/platform-bun/BunCrypto"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import { serve } from "@/Serve"
import { liveWiring } from "@/Wiring"

import { endpoint, hubEnv, hubOnTestServer, testServer } from "./HubServer.ts"

const program = Effect.gen(function* () {
  const url = yield* endpoint
  yield* Console.log(url)
  return yield* serve({ intervalMinutes: 5, since: O.none(), wiring: { ...liveWiring, hub: hubOnTestServer } })
})

BunRuntime.runMain(
  program.pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({
        ...hubEnv,
        PRACTICE_REVIEW_HUB_DATA_DIR: process.cwd(),
        PRACTICE_SERVICE_DOCKET_INTAKE: "false",
        PRACTICE_SERVICE_NOTICE: "false",
        PRACTICE_SERVICE_REVIEW_HUB: "true"
      })
    ),
    Effect.provide([BunServices.layer, BunCrypto.layer, testServer])
  )
)
