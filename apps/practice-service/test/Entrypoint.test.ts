import * as NodeURL from "node:url"

import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as ChildProcess from "effect/process/ChildProcess"

const entry = NodeURL.fileURLToPath(new URL("../src/bin.ts", import.meta.url))

it.layer(NodeServices.layer)("practice-service entry point", (it) => {
  for (const { hub, code, diagnostic } of [
    { hub: "false", code: 2, diagnostic: "every loop is switched off" },
    { hub: "true", code: 4, diagnostic: "every loop that is switched on has stopped" },
    { hub: "invalid", code: 1, diagnostic: "PRACTICE_SERVICE_REVIEW_HUB" }
  ]) {
    it.effect(`keeps stdout empty when serve exits with ${code}`, () =>
      Effect.gen(function* () {
        const child = yield* ChildProcess.make("bun", ["--no-env-file", "run", entry, "serve"], {
          env: {
            PATH: yield* Config.String("PATH"),
            PRACTICE_SERVICE_DOCKET_INTAKE: "false",
            PRACTICE_SERVICE_NOTICE: "false",
            PRACTICE_SERVICE_REVIEW_HUB: hub
          },
          stdout: "pipe",
          stderr: "pipe"
        })
        const [status, stdout, stderr] = yield* Effect.all(
          [
            child.exitCode,
            child.stdout.pipe(Stream.decodeText(), Stream.mkString),
            child.stderr.pipe(Stream.decodeText(), Stream.mkString)
          ],
          { concurrency: "unbounded" }
        )
        expect(status).toBe(code)
        expect(stdout).toBe("")
        expect(stderr).toContain(diagnostic)
      }).pipe(Effect.scoped)
    )
  }
})
