import * as NodeURL from "node:url"

import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as Digest from "effect/crypto/Digest"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"

import { Judgment, LockBatch, RecordVerdict } from "@beep/review-domain"
import { openVerdictWriter, readVerdictSnapshot, resumeVerdictImport, sealVerdictJournal } from "@beep/review-host"

import { action, frozen, twoRows } from "./Writer.fixture.ts"

const childFile = NodeURL.fileURLToPath(new URL("./Writer.child.ts", import.meta.url))
const startWriter = Effect.fn("test.startWriter")(function* (cwd: string, phase: string, ready: string) {
  const child = yield* ChildProcess.make("bun", [childFile, phase], {
    cwd,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit"
  })
  const marker = yield* child.stdout.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.filter((line) => line === ready),
    Stream.runHead
  )
  expect(marker).toEqual(O.some(ready))
  return child
})

const stopWriter = Effect.fn("test.stopWriter")(function* (cwd: string, phase: string) {
  const child = yield* startWriter(cwd, phase, phase)
  yield* child.kill({ killSignal: "SIGKILL" })
  const status = yield* child.exitStatus
  expect(status).toEqual({ _tag: "Signaled", signal: "SIGKILL" })
})

const connect = Effect.fn("test.connect")(function* (filename: string) {
  const driver = yield* P.isUndefined(process.versions.bun)
    ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
    : Effect.promise(() => import("@beep/sqlite"))
  return yield* driver.make({ filename })
})

const destination = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "review-recovery-" })
  const filename = path.join(dir, "synthetic.sqlite")
  return { dir, filename }
})

const prepare = Effect.fn("test.prepare")(function* () {
  const { dir, filename } = yield* destination
  const input = yield* frozen
  const original = yield* connect(filename)
  yield* resumeVerdictImport({ ...input, limit: 1 }).pipe(Effect.provideService(SqlClient.SqlClient, original))
  const open = openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, original))
  return { dir, filename, input, original, open }
})

const commitChild = Effect.fn("test.commitChild")(function* (child: Effect.Success<ReturnType<typeof startWriter>>) {
  yield* Stream.run(Stream.make(new TextEncoder().encode("commit\n")), child.stdin)
  const status = yield* child.exitCode
  expect(status).toBe(0)
})

const busy = { _tag: "SqlError", reason: { _tag: "LockTimeoutError" } }
const withdrawalRow = '{"itemId":"x","batchId":"A","verdict":"withdrawn","recordedAt":200,"revision":8}\n'

const compete = Effect.fn("test.compete")(function* (phase: string) {
  const { dir, filename, input, open, original } = yield* prepare()
  yield* original`PRAGMA busy_timeout = 0`
  const previous = yield* open
  const child = yield* startWriter(dir, phase, "holding")
  const blocked = yield* Effect.flip(open)
  expect(blocked).toMatchObject(busy)
  const blockedSeal = yield* sealVerdictJournal(input).pipe(
    Effect.provideService(SqlClient.SqlClient, original),
    Effect.flip
  )
  expect(blockedSeal).toMatchObject(busy)
  yield* commitChild(child)
  const resumed = yield* Effect.flip(previous.send("stale", action))
  expect(resumed).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
  const writer = yield* open
  return { filename, input, writer, original }
})

const pendingWrites = [
  {
    phase: "hold-lock",
    id: "lock",
    command: LockBatch.make({ batchId: "A", lockedAt: 300 }),
    event: { _tag: "BatchLocked", judgment: { ...action.judgment, verdict: "right" }, lockedAt: 300, revision: 8 }
  },
  {
    phase: "hold-withdraw",
    id: "withdraw",
    command: action,
    event: { _tag: "VerdictRecorded", judgment: action.judgment, revision: 8 }
  }
]

it.layer(Layer.mergeAll(NodeServices.layer, Reactivity.layer, Digest.layerWebCrypto))("process recovery", (it) => {
  for (const phase of ["during-import", "after-import"]) {
    it.effect(
      `resumes from the last atomic checkpoint after a ${phase} crash`,
      () =>
        Effect.gen(function* () {
          const { dir, filename } = yield* destination
          const source = yield* twoRows
          const resume = resumeVerdictImport({ ...source, limit: 1 })
          const first = yield* Effect.scoped(
            Effect.provideServiceEffect(resume, SqlClient.SqlClient, connect(filename))
          )
          expect(first).toEqual({ committed: 1, total: 2 })
          yield* stopWriter(dir, phase)
          const sql = yield* connect(filename)
          const checkpoint =
            yield* sql`SELECT committed, (SELECT count(*) FROM review_history) AS facts FROM review_import`
          const committed = phase === "during-import" ? 1 : 2
          expect(checkpoint).toEqual([{ committed, facts: committed }])
          const result = yield* Effect.provideService(resume, SqlClient.SqlClient, sql)
          expect(result).toEqual({ committed: 2, total: 2 })
          const actions = yield* sql`SELECT action FROM review_history ORDER BY position`
          expect(actions).toEqual([{ action: "review-import:1" }, { action: "review-import:2" }])
          const exported = yield* Effect.provideService(sealVerdictJournal(source), SqlClient.SqlClient, sql)
          expect(exported).toEqual(source.bytes)
        }),
      30000
    )
  }

  for (const { phase, id, command, event } of pendingWrites) {
    const competingLock = LockBatch.make({ batchId: "A", lockedAt: 301 })
    for (const attempt of [
      { name: "judgment", key: "concurrent", value: action },
      { name: "lock", key: "other", value: competingLock },
      { name: "duplicate", key: id, value: command }
    ]) {
      it.effect(
        `blocks a competing ${attempt.name} during ${phase} and preserves the child's receipt`,
        () =>
          Effect.gen(function* () {
            const { dir, open, original } = yield* prepare()
            yield* original`PRAGMA busy_timeout = 0`
            const previous = yield* open
            const child = yield* startWriter(dir, phase, "holding")
            const send = previous.send(attempt.key, attempt.value)
            const blocked = yield* Effect.flip(send)
            expect(blocked).toMatchObject(busy)
            yield* commitChild(child)
            const stale = yield* Effect.flip(send)
            expect(stale).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
            const successor = yield* open
            const receipt = yield* successor.send(id, command)
            expect(receipt).toEqual({ _tag: "Accepted", position: 2, version: 2, event })
            const changed = yield* Effect.flip(successor.send(id, competingLock))
            expect(changed).toMatchObject({ _tag: "VerdictWriterError", reason: "ActionChanged" })
            const retry = yield* successor.send(id, command)
            expect(retry).toEqual(receipt)
            const counts = yield* original`SELECT attempts, position FROM review_writer`
            expect(counts).toEqual([{ attempts: 1, position: 2 }])
          }),
        30000
      )
    }
  }

  it.effect(
    "serializes two judgments and reuses a duplicate receipt across processes",
    () =>
      Effect.gen(function* () {
        const { writer, original } = yield* compete("hold-withdraw")
        const retry = yield* writer.send("withdraw", action)
        expect(retry).toMatchObject({ _tag: "Accepted", position: 2, event: { revision: 8 } })
        const next = yield* writer.send("second", action)
        expect(next).toMatchObject({ _tag: "Accepted", position: 3, event: { revision: 9 } })
        const lock = yield* writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 300 }))
        expect(lock).toMatchObject({ _tag: "Accepted", position: 4, event: { revision: 10 } })
        const counts = yield* original`SELECT attempts, position FROM review_writer`
        expect(counts).toEqual([{ attempts: 3, position: 4 }])
      }),
    30000
  )

  it.effect(
    "locks the competing process's withdrawal and reuses the lock receipt after reopening",
    () =>
      Effect.gen(function* () {
        const { filename, input, writer } = yield* compete("hold-withdraw")
        const lock = LockBatch.make({ batchId: "A", lockedAt: 300 })
        const accepted = yield* writer.send("lock", lock)
        expect(accepted).toMatchObject({
          _tag: "Accepted",
          position: 3,
          event: { judgment: action.judgment, revision: 9, lockedAt: 300 }
        })
        const sql = yield* connect(filename)
        const reopened = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
        const retry = yield* reopened.send("lock", lock)
        expect(retry).toEqual(accepted)
        const late = yield* reopened.send("late", action)
        expect(late).toMatchObject({ _tag: "Rejected", error: { _tag: "BatchAlreadyLocked", lockedAt: 300 } })
        const counts = yield* sql`SELECT attempts, position FROM review_writer`
        expect(counts).toEqual([{ attempts: 3, position: 3 }])
      }),
    30000
  )

  it.effect(
    "refuses a competing lock and judgment when the other process commits the lock first",
    () =>
      Effect.gen(function* () {
        const { writer, original } = yield* compete("hold-lock")
        const late = yield* writer.send("withdraw", action)
        const other = yield* writer.send("other", LockBatch.make({ batchId: "A", lockedAt: 301 }))
        const refusal = { _tag: "Rejected", error: { _tag: "BatchAlreadyLocked", lockedAt: 300 } }
        expect(late).toMatchObject(refusal)
        expect(other).toMatchObject(refusal)
        const counts = yield* original`SELECT attempts, position FROM review_writer`
        expect(counts).toEqual([{ attempts: 3, position: 2 }])
      }),
    30000
  )

  it.effect(
    "includes the competing withdrawal exactly once when sealing retries after contention",
    () =>
      Effect.gen(function* () {
        const { input, original, writer } = yield* compete("hold-withdraw")
        const output = yield* sealVerdictJournal(input).pipe(Effect.provideService(SqlClient.SqlClient, original))
        expect(output.slice(0, input.bytes.length)).toEqual(input.bytes)
        expect(new TextDecoder().decode(output.slice(input.bytes.length))).toBe(withdrawalRow)
        const late = yield* Effect.flip(writer.send("late", action))
        expect(late).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
      }),
    30000
  )

  it.effect(
    "blocks a judgment during a competing seal and refuses a fresh writer after commit",
    () =>
      Effect.gen(function* () {
        const { dir, filename, input, original, open } = yield* prepare()
        yield* original`PRAGMA busy_timeout = 0`
        const writer = yield* open
        const child = yield* startWriter(dir, "hold-seal", "holding")
        const send = writer.send("withdraw", action)
        const blocked = yield* Effect.flip(send)
        expect(blocked).toMatchObject(busy)
        yield* commitChild(child)
        const retry = yield* Effect.flip(send)
        expect(retry).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
        const fresh = yield* connect(filename)
        const restart = yield* openVerdictWriter(input).pipe(
          Effect.provideService(SqlClient.SqlClient, fresh),
          Effect.flip
        )
        expect(restart).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
        const output = yield* sealVerdictJournal(input).pipe(Effect.provideService(SqlClient.SqlClient, original))
        expect(output).toEqual(input.bytes)
      }),
    30000
  )

  for (const phase of ["during-seal", "after-seal"]) {
    it.effect(
      `preserves the committed history and correct writer authority after a ${phase} crash`,
      () =>
        Effect.gen(function* () {
          const { dir, filename, input, open } = yield* prepare()
          const writer = yield* open
          const withdrawal = yield* writer.send("withdraw", action)
          expect(withdrawal).toMatchObject({ _tag: "Accepted", position: 2 })
          yield* stopWriter(dir, phase)
          const lock = writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 300 }))
          if (phase === "during-seal") {
            const accepted = yield* lock
            expect(accepted).toMatchObject({ _tag: "Accepted", position: 3 })
          } else {
            const refused = yield* Effect.flip(lock)
            expect(refused).toMatchObject({ reason: "Fenced" })
          }
          const sql = yield* connect(filename)
          const seal = sealVerdictJournal(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
          const output = yield* seal
          expect(output.slice(0, input.bytes.length)).toEqual(input.bytes)
          const suffix = new TextDecoder().decode(output.slice(input.bytes.length))
          const locked =
            '{"itemId":"x","batchId":"A","verdict":"withdrawn","recordedAt":200,"revision":9,"lockedAt":300}\n'
          expect(suffix).toBe(phase === "during-seal" ? withdrawalRow + locked : withdrawalRow)
          const restart = yield* Effect.flip(open)
          expect(restart).toMatchObject({ reason: "Fenced" })
          const repeated = yield* seal
          expect(repeated).toEqual(output)
        }),
      30000
    )
  }

  it.effect(
    "replays a lost empty-batch rejection after the batch gains a judgment",
    () =>
      Effect.gen(function* () {
        const { dir, filename, input } = yield* prepare()
        yield* stopWriter(dir, "after-rejection")
        const sql = yield* connect(filename)
        const open = openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
        const writer = yield* open
        const before = yield* sql`SELECT attempts, position FROM review_writer`
        expect(before).toEqual([{ attempts: 1, position: 1 }])
        const command = RecordVerdict.make({
          judgment: Judgment.make({ ...action.judgment, batchId: "B", itemId: "y", verdict: "right" })
        })
        const recorded = yield* writer.send("populate", command)
        expect(recorded).toMatchObject({ _tag: "Accepted", position: 2 })
        const restarted = yield* open
        const lock = LockBatch.make({ batchId: "B", lockedAt: 300 })
        const replayed = yield* restarted.send("empty", lock)
        expect(replayed).toMatchObject({ _tag: "Rejected", error: { _tag: "BatchEmpty" } })
        const fresh = yield* restarted.send("fresh", lock)
        expect(fresh).toMatchObject({ _tag: "Accepted", position: 3, event: { _tag: "BatchLocked", lockedAt: 300 } })
        const after = yield* sql`SELECT attempts, position FROM review_writer`
        expect(after).toEqual([{ attempts: 3, position: 3 }])
      }),
    30000
  )

  for (const phase of ["before-lock", "after-lock"]) {
    it.effect(
      `recovers one batch lock after a ${phase} crash without changing the current judgment`,
      () =>
        Effect.gen(function* () {
          const { dir, filename, input, open } = yield* prepare()
          const previous = yield* open
          yield* stopWriter(dir, phase)
          const stale = yield* Effect.flip(previous.send("stale", action))
          expect(stale).toMatchObject({ reason: "Fenced" })
          const sql = yield* connect(filename)
          const read = readVerdictSnapshot({ ...input, items: [{ itemId: "x", kind: "drawing" }] }).pipe(
            Effect.provideService(SqlClient.SqlClient, sql)
          )
          const initial = yield* read
          const committed = phase === "after-lock"
          expect(initial.log).toHaveLength(committed ? 2 : 1)
          const writer = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
          const refusal = { _tag: "Rejected", error: { _tag: "BatchAlreadyLocked", lockedAt: 300 } }
          const late = writer.send("late", action)
          if (committed) {
            const denied = yield* late
            expect(denied).toMatchObject(refusal)
          }
          const lock = writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 300 }))
          const receipt = yield* lock
          expect(receipt).toMatchObject({
            _tag: "Accepted",
            position: 2,
            event: { _tag: "BatchLocked", revision: 8, lockedAt: 300 }
          })
          const duplicate = yield* lock
          expect(duplicate).toEqual(receipt)
          const rejected = yield* late
          expect(rejected).toMatchObject(refusal)
          const recovered = yield* read
          expect(recovered.log).toHaveLength(2)
          expect(recovered.open).toEqual([])
          expect(HashMap.get(recovered.latest, "x")).toMatchObject(
            O.some({ revision: 7, judgment: { verdict: "right", recordedAt: 200 } })
          )
          if (committed) expect(recovered).toEqual(initial)
          const counts = yield* sql`SELECT attempts, position FROM review_writer`
          expect(counts).toEqual([{ attempts: 2, position: 2 }])
        }),
      30000
    )
  }

  for (const phase of ["before-commit", "after-commit", "during-projection"]) {
    it.effect(
      `recovers exactly one withdrawal after a ${phase} crash`,
      () =>
        Effect.gen(function* () {
          const { dir, filename, input, open } = yield* prepare()
          const previous = yield* open
          yield* stopWriter(dir, phase)
          const stale = yield* Effect.flip(previous.send("stale", action))
          expect(stale).toMatchObject({ reason: "Fenced" })
          const sql = yield* connect(filename)
          const read = readVerdictSnapshot({ ...input, items: [{ itemId: "x", kind: "drawing" }] }).pipe(
            Effect.provideService(SqlClient.SqlClient, sql)
          )
          const initial = yield* read
          const committed = phase !== "before-commit"
          expect(HashMap.get(initial.latest, "x")).toMatchObject(
            O.some({
              revision: committed ? 8 : 7,
              judgment: { verdict: committed ? "withdrawn" : "right", recordedAt: 200 }
            })
          )
          expect(initial.log).toHaveLength(phase === "before-commit" ? 1 : 2)
          expect(initial.open).toEqual(phase === "before-commit" ? [] : [{ itemId: "x", kind: "drawing" }])
          const writer = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
          const lock = LockBatch.make({ batchId: "A", lockedAt: 300 })
          if (committed) {
            const changed = yield* Effect.flip(writer.send("withdraw", lock))
            expect(changed).toMatchObject({ _tag: "VerdictWriterError", reason: "ActionChanged" })
            const unchanged = yield* read
            expect(unchanged).toEqual(initial)
          }
          const receipt = yield* writer.send("withdraw", action)
          expect(receipt).toMatchObject({ _tag: "Accepted", position: 2, event: { revision: 8 } })
          const retry = yield* writer.send("withdraw", action)
          expect(retry).toEqual(receipt)
          const recovered = yield* read
          expect(recovered.log).toHaveLength(2)
          expect(HashMap.get(recovered.latest, "x")).toMatchObject(O.some({ revision: 8, judgment: action.judgment }))
          if (committed) expect(recovered).toEqual(initial)
          expect(recovered.open).toEqual([{ itemId: "x", kind: "drawing" }])
          const counters = yield* sql`SELECT attempts, position FROM review_writer`
          expect(counters).toEqual([{ attempts: 1, position: 2 }])
          const accepted = yield* writer.send("lock", lock)
          expect(accepted).toMatchObject({ _tag: "Accepted", position: 3, event: { revision: 9 } })
          const late = yield* writer.send("late", action)
          expect(late).toMatchObject({
            _tag: "Rejected",
            error: { _tag: "BatchAlreadyLocked" }
          })
          const final = yield* read
          expect(final.log).toHaveLength(3)
        }),
      30000
    )
  }
})
