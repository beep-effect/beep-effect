import * as NodeURL from "node:url"

import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as Digest from "effect/crypto/Digest"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"

import { LockBatch } from "@beep/review-domain"
import { openVerdictWriter, readVerdictSnapshot, resumeVerdictImport } from "@beep/review-host"

import { action, frozen } from "./Writer.fixture.ts"

const childFile = NodeURL.fileURLToPath(new URL("./Writer.child.ts", import.meta.url))
const stopWriter = Effect.fn("test.stopWriter")(function* (cwd: string, phase: string) {
  const child = yield* ChildProcess.make("bun", [childFile, phase], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit"
  })
  const marker = yield* child.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
  expect(marker).toEqual(O.some(phase))
  yield* child.kill({ killSignal: "SIGKILL" })
  yield* Effect.flip(child.exitCode)
})

const connect = Effect.fn("test.connect")(function* (filename: string) {
  const driver = yield* P.isUndefined(process.versions.bun)
    ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
    : Effect.promise(() => import("@beep/sqlite"))
  return yield* driver.make({ filename })
})

it.layer(Layer.mergeAll(NodeServices.layer, Reactivity.layer, Digest.layerWebCrypto))("process recovery", (it) => {
  for (const phase of ["before-commit", "after-commit"]) {
    it.effect(
      `recovers exactly one withdrawal after a ${phase} crash`,
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const dir = yield* fs.makeTempDirectoryScoped({ prefix: "review-recovery-" })
          const filename = path.join(dir, "synthetic.sqlite")
          const input = yield* frozen
          const original = yield* connect(filename)
          yield* resumeVerdictImport({ ...input, limit: 1 }).pipe(Effect.provideService(SqlClient.SqlClient, original))
          const previous = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, original))
          yield* stopWriter(dir, phase)
          const stale = yield* Effect.flip(previous.send("stale", action))
          expect(stale).toMatchObject({ reason: "Fenced" })
          const sql = yield* connect(filename)
          const read = readVerdictSnapshot({ ...input, items: [{ itemId: "x", kind: "drawing" }] }).pipe(
            Effect.provideService(SqlClient.SqlClient, sql)
          )
          const initial = yield* read
          expect(initial.log).toHaveLength(phase === "before-commit" ? 1 : 2)
          expect(initial.open).toEqual(phase === "before-commit" ? [] : [{ itemId: "x", kind: "drawing" }])
          const writer = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
          const receipt = yield* writer.send("withdraw", action)
          expect(receipt).toMatchObject({ _tag: "Accepted", position: 2, event: { revision: 8 } })
          expect(yield* writer.send("withdraw", action)).toEqual(receipt)
          const recovered = yield* read
          expect(recovered.log).toHaveLength(2)
          expect(recovered.open).toEqual([{ itemId: "x", kind: "drawing" }])
          expect(yield* sql`SELECT attempts, position FROM review_writer`).toEqual([{ attempts: 1, position: 2 }])
          yield* writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 300 }))
          expect(yield* writer.send("late", action)).toMatchObject({
            _tag: "Rejected",
            error: { _tag: "BatchAlreadyLocked" }
          })
          expect((yield* read).log).toHaveLength(3)
        }),
      30000
    )
  }
})
