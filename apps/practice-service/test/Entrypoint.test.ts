import * as NodeURL from "node:url"

import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Stream from "effect/Stream"
import * as ChildProcess from "effect/process/ChildProcess"

import { fixtureEnv } from "./docket/support/Config.ts"

const entry = NodeURL.fileURLToPath(new URL("../src/bin.ts", import.meta.url))

const runCommand = Effect.fn("test.runCommand")(function* (
  command: "serve" | "runs",
  settings: Readonly<Record<string, string>>
) {
  const child = yield* ChildProcess.make("bun", ["--no-env-file", "run", entry, command], {
    env: {
      PATH: yield* Config.String("PATH"),
      PRACTICE_SERVICE_DOCKET_INTAKE: "false",
      PRACTICE_SERVICE_NOTICE: "false",
      ...settings
    },
    stdout: "pipe",
    stderr: "pipe"
  })
  return yield* Effect.all(
    {
      status: child.exitCode,
      stdout: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: child.stderr.pipe(Stream.decodeText(), Stream.mkString)
    },
    { concurrency: "unbounded" }
  )
}, Effect.scoped)

it.layer(NodeServices.layer)("practice-service entry point", (it) => {
  for (const { hub, code, diagnostic } of [
    { hub: "false", code: 2, diagnostic: "every loop is switched off" },
    { hub: "true", code: 4, diagnostic: "every loop that is switched on has stopped" },
    { hub: "invalid", code: 1, diagnostic: "PRACTICE_SERVICE_REVIEW_HUB" }
  ]) {
    it.effect(`keeps stdout empty when serve exits with ${code}`, () =>
      Effect.gen(function* () {
        const { status, stdout, stderr } = yield* runCommand("serve", { PRACTICE_SERVICE_REVIEW_HUB: hub })
        expect(status).toBe(code)
        expect(stdout).toBe("")
        expect(stderr).toContain(diagnostic)
      })
    )
  }

  it.effect("runs skips an unfinished tail and refuses a completed malformed row without printing its contents", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped()
      const journal = path.join(directory, "journal.jsonl")
      const settings = { ...fixtureEnv, DOCKET_INTAKE_STATE_DIR: directory }
      const row =
        '{"runId":"run-20300109T100000123Z","at":"2030-01-09T10:00:00.123Z","kind":"event-created","eventId":"fixture-event"}'
      const tail = "synthetic-bad-frame"
      const partial = `${row}\n${tail}`
      yield* fs.writeFileString(journal, partial)
      const listed = yield* runCommand("runs", settings)
      expect(listed.status).toBe(0)
      expect(listed.stderr).toBe("")
      expect(listed.stdout).toBe(
        '{"runId":"run-20300109T100000123Z","startedAt":"2030-01-09T10:00:00.123Z","eventsCreated":1,"messagesMarked":0,"eventsDeleted":0,"eventsKept":0,"eventsGone":0,"messagesUnmarked":0,"messagesGone":0,"eventsAdopted":0}\n'
      )
      const afterList = yield* fs.readFileString(journal)
      expect(afterList).toBe(partial)

      const complete = `${partial}\n`
      yield* fs.writeFileString(journal, complete)
      const refused = yield* runCommand("runs", settings)
      expect(refused.status).toBe(1)
      expect(refused.stdout).toBe("")
      expect(refused.stderr).toContain("stage store: journal-decode")
      expect(refused.stderr).not.toContain(tail)
      expect(refused.stderr).not.toContain(fixtureEnv.DOCKET_INTAKE_CERT_PRIVATE_KEY)
      const afterRefusal = yield* fs.readFileString(journal)
      expect(afterRefusal).toBe(complete)
    }).pipe(Effect.scoped)
  )
})
