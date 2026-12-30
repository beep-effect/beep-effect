import * as BunHttpServer from "@effect/platform-bun/BunHttpServer"
import * as Effect from "effect/Effect"
import * as Match from "effect/Match"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"

import type { ReviewHubConfig } from "@/hub/Config"
import { makeReviewHubLayer } from "@/hub/Layer"

export const API_TOKEN = "synthetic-test-token-with-32-characters"
export const ATTORNEY = "attorney@example.test"

export const dataDirectoryEnv = { PRACTICE_REVIEW_HUB_DATA_DIR: "/fixture/review-hub" }

export const hubEnv = {
  ...dataDirectoryEnv,
  PRACTICE_REVIEW_HUB_ALLOWED_LOGINS: ATTORNEY,
  PRACTICE_REVIEW_HUB_API_TOKEN: API_TOKEN
}

export const testServer = BunHttpServer.layerServer({ disablePreemptiveShutdown: true, hostname: "127.0.0.1", port: 0 })

export const hubOnTestServer = (config: ReviewHubConfig) =>
  HttpRouter.serve(makeReviewHubLayer(config.allowedLogins, config.apiToken), {
    disableListenLog: true,
    disableLogger: true
  })

export const endpoint = Effect.map(HttpServer.HttpServer, (server) =>
  Match.value(server.address).pipe(
    Match.tag("InetAddressV4", "InetAddressV6", ({ port }) => `http://127.0.0.1:${port}/mcp`),
    Match.orElse(() => "http://127.0.0.1:0/mcp")
  )
)
