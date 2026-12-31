import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as TestClock from "effect/testing/TestClock"

import { BatchLocked, Judgment, LockBatch, RecordVerdict, ReviewMemory } from "@beep/review-domain"
import {
  openVerdictWriter,
  readSealedVerdictExport,
  readVerdictSnapshot,
  resumeVerdictImport,
  sealVerdictJournal
} from "@beep/review-host"
import { ReplayDrain } from "@beep/review-host/VerdictJournal.host"
import { replayVerdictJournal } from "@beep/review-host/VerdictWriter.host"

const first = '{"batchId":"A","itemId":"x","verdict":"right","revision":7,"recordedAt":200}'
const second = '{"batchId":"B","itemId":"x","verdict":"withdrawn","revision":1,"recordedAt":200}'
const bytes = new TextEncoder().encode(`${first}\n${second}\n${first}\n`)
const setup = Effect.fn("test.setup")(function* (filename = ":memory:", input = bytes, readOnly = false) {
  const driver = yield* P.isUndefined(process.versions.bun)
    ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
    : Effect.promise(() => import("@beep/sqlite"))
  const sql = yield* driver.make({ filename, readonly: readOnly })
  const digest = yield* Digest.Digest
  const source = { identity: "fixture", size: input.length, sha256: yield* digest.digestHex(Digest.sha256, input) }
  const resume = (limit: number, identity = source.identity) =>
    resumeVerdictImport({ source: { ...source, identity }, bytes: input, limit }).pipe(
      Effect.provideService(SqlClient.SqlClient, sql)
    )
  const open = openVerdictWriter({ source, bytes: input }).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  const inspect = readSealedVerdictExport({ source, bytes: input }).pipe(
    Effect.provideService(SqlClient.SqlClient, sql)
  )
  const seal = sealVerdictJournal({ source, bytes: input }).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  const read = readVerdictSnapshot({
    source,
    bytes: input,
    items: [
      { itemId: "x", kind: "drawing" },
      { itemId: "q", kind: "question" }
    ]
  }).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  const replay = replayVerdictJournal({ source, bytes: input }).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  return { sql, resume, open, seal, inspect, read, replay }
})

const journalFile = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "review-host-" })
  return path.join(dir, "history.sqlite")
})

const journal = it.layer(Layer.mergeAll(ReviewMemory, NodeServices.layer, Reactivity.layer, Digest.layerWebCrypto))
journal("SQLite journal recovery", (it) => {
  it.effect("rejects a judgment after a lock before importing even the first chunk or claiming ownership", () =>
    Effect.gen(function* () {
      const locked = '{"batchId":"A","itemId":"x","verdict":"right","revision":8,"recordedAt":200,"lockedAt":300}'
      const history = new TextEncoder().encode(`${first}\n${locked}\n${second}\n${first}\n`)
      const { sql, resume, open } = yield* setup(":memory:", history)
      const mismatch = { ordinal: 4, batchId: "A", problem: { _tag: "VerdictAfterLock", ordinal: 3 } }
      const refused = yield* Effect.flip(resume(1))
      expect(refused).toMatchObject(mismatch)
      const blocked = yield* Effect.flip(open)
      expect(blocked).toMatchObject(mismatch)
      const tables = yield* sql`SELECT name FROM sqlite_schema WHERE name GLOB 'review_*'`
      expect(tables).toEqual([])
    })
  )

  it.effect("binds even an empty destination to its original source", () =>
    Effect.gen(function* () {
      const { resume } = yield* setup(":memory:", new Uint8Array())
      const receipt = yield* resume(1)
      expect(receipt).toEqual({ committed: 0, total: 0 })
      const changed = yield* Effect.flip(resume(1, "another"))
      expect(changed).toMatchObject({ reason: "CheckpointChanged" })
    })
  )
  it.effect("never rebinds an empty journal after losing its source checkpoint", () =>
    Effect.gen(function* () {
      const { sql, resume, open } = yield* setup(":memory:", new Uint8Array())
      yield* resume(1)
      const writer = yield* open
      yield* sql`DELETE FROM review_import`
      const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
      const refused = yield* Effect.flip(writer.send("close", lock))
      expect(refused).toMatchObject({ reason: "Damaged" })
      const actions = yield* sql`SELECT * FROM review_actions`
      expect(actions).toEqual([])
      const changed = yield* Effect.flip(resume(1, "another"))
      expect(changed).toMatchObject({ reason: "CheckpointChanged" })
      const rows = yield* sql`SELECT * FROM review_import`
      expect(rows).toEqual([])
      yield* sql`DROP TABLE review_import`
      const missing = yield* Effect.flip(resume(1))
      expect(missing).toMatchObject({ reason: "CheckpointChanged" })
      yield* sql`DROP TABLE review_history`
      const orphaned = yield* Effect.flip(resume(1))
      expect(orphaned).toMatchObject({ reason: "CheckpointChanged" })
      const tables = yield* sql`SELECT name FROM sqlite_schema WHERE name IN ('review_import','review_history')`
      expect(tables).toEqual([])
    })
  )
  it.effect("rebuilds each committed prefix and never duplicates a retried import", () =>
    Effect.gen(function* () {
      const { sql, resume } = yield* setup()
      for (const committed of [1, 2, 3, 3]) {
        const receipt = yield* resume(1)
        expect(receipt).toEqual({ committed, total: 3 })
      }
      const rows = yield* sql`SELECT action FROM review_history ORDER BY position`
      expect(rows).toEqual([
        { action: "review-import:1" },
        { action: "review-import:2" },
        { action: "review-import:3" }
      ])
      const changed = yield* Effect.flip(resume(1, "replacement"))
      expect(changed).toMatchObject({ reason: "CheckpointChanged" })
      const nested = yield* Effect.flip(sql.withTransaction(resume(1)))
      expect(nested).toMatchObject({ reason: "NestedTransaction" })
    })
  )
  it.effect("opens a fresh connection and model for each file-backed checkpoint", () =>
    Effect.gen(function* () {
      const filename = yield* journalFile
      for (const committed of [2, 3, 3]) {
        const result = yield* Effect.scoped(Effect.flatMap(setup(filename), ({ resume }) => resume(2)))
        expect(result).toEqual({ committed, total: 3 })
      }
    })
  )
})
journal("SQLite journal integrity", (it) => {
  it.effect("rolls back the entire chunk on a failed insert", () =>
    Effect.gen(function* () {
      const { sql, resume } = yield* setup()
      yield* resume(1)
      yield* sql`CREATE TRIGGER stop BEFORE INSERT ON review_history WHEN NEW.position=3 BEGIN SELECT RAISE(ABORT,'stop'); END`
      yield* Effect.flip(resume(2))
      const rows = yield* sql`SELECT committed, (SELECT COUNT(*) FROM review_history) AS facts FROM review_import`
      expect(rows).toEqual([{ committed: 1, facts: 1 }])
      yield* sql`DROP TRIGGER stop`
      yield* sql`CREATE TRIGGER skip BEFORE INSERT ON review_history BEGIN SELECT RAISE(IGNORE); END`
      const skipped = yield* Effect.flip(resume(1))
      expect(skipped).toMatchObject({ reason: "CheckpointChanged" })
      yield* sql`DROP TRIGGER skip`
      yield* sql`CREATE TRIGGER alter_row AFTER INSERT ON review_history BEGIN UPDATE review_history SET segment='{}' WHERE position=NEW.position; END`
      const altered = yield* Effect.flip(resume(1))
      expect(altered).toMatchObject({ reason: "CheckpointChanged", ordinal: 2 })
      yield* sql`DROP TRIGGER alter_row`
      yield* sql`CREATE TRIGGER extra AFTER UPDATE ON review_import WHEN NEW.committed=2 BEGIN
          INSERT INTO review_history VALUES(3, 'unexpected', '{}');
          UPDATE review_import SET committed=3;
        END`
      const extra = yield* Effect.flip(resume(1))
      expect(extra).toMatchObject({ reason: "CheckpointChanged", ordinal: 3 })
      yield* sql`DROP TRIGGER extra`
      const result = yield* resume(2)
      expect(result).toEqual({ committed: 3, total: 3 })
    })
  )
  it.effect("refuses missing metadata, missing facts, changed actions, positions and bytes", () =>
    Effect.gen(function* () {
      for (const change of [
        (sql: SqlClient.SqlClient) => sql`UPDATE review_history SET segment='{}' WHERE position=2`,
        (sql: SqlClient.SqlClient) => sql`UPDATE review_history SET action='other' WHERE position=2`,
        (sql: SqlClient.SqlClient) => sql`UPDATE review_history SET position=4 WHERE position=2`,
        (sql: SqlClient.SqlClient) => sql`DELETE FROM review_history WHERE position=2`,
        (sql: SqlClient.SqlClient) => sql`DELETE FROM review_import`
      ]) {
        const { sql, resume } = yield* setup()
        yield* resume(2)
        yield* change(sql)
        const failure = yield* Effect.flip(resume(1))
        expect(failure).toMatchObject({ reason: "CheckpointChanged" })
      }
    })
  )
})

journal("SQLite writer recovery", (it) => {
  const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
  const empty = LockBatch.make({ batchId: "C", lockedAt: 500 })
  it.effect("rolls back a mismatched event and verifies the original event on retries", () =>
    Effect.gen(function* () {
      const { resume, open, sql } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      const judgment = Judgment.make({ batchId: "A", itemId: "x", verdict: "right", recordedAt: 200, note: O.none() })
      const expected = BatchLocked.make({ judgment, revision: 8, lockedAt: 400 })
      const stale = BatchLocked.make({ judgment, revision: 9, lockedAt: 400 })
      const mismatch = yield* Effect.flip(writer.send("close", lock, stale))
      expect(mismatch).toMatchObject({ reason: "EventMismatch" })
      const head = yield* sql`SELECT attempts,position FROM review_writer`
      expect(head).toEqual([{ attempts: 0, position: 3 }])
      const closed = yield* Effect.flip(writer.send("close", lock, expected))
      expect(closed).toMatchObject({ reason: "Fenced" })
      const recovered = yield* open
      const saved = yield* recovered.send("close", lock, expected)
      expect(saved).toMatchObject({ _tag: "Accepted", event: expected })
      const retry = yield* Effect.flip(recovered.send("close", lock, stale))
      expect(retry).toMatchObject({ reason: "EventMismatch" })
      const reopened = yield* open
      const original = yield* reopened.send("close", lock, expected)
      expect(original).toEqual(saved)
      const final = yield* sql`SELECT attempts,position FROM review_writer`
      expect(final).toEqual([{ attempts: 1, position: 4 }])
    })
  )
  it.effect("replays accepted and rejected attempts and fences the previous writer", () =>
    Effect.gen(function* () {
      const { resume, open, sql } = yield* setup()
      yield* resume(1)
      const incomplete = yield* Effect.flip(open)
      expect(incomplete).toMatchObject({ reason: "CheckpointChanged" })
      yield* resume(3)
      const first = yield* open
      const refused = yield* first.send("empty", empty)
      expect(refused).toMatchObject({ _tag: "Rejected", error: { _tag: "BatchEmpty" } })
      const changed = yield* Effect.flip(first.send("empty", lock))
      expect(changed).toMatchObject({ reason: "ActionChanged" })
      const accepted = yield* first.send("close", lock)
      expect(accepted).toMatchObject({ _tag: "Accepted", position: 4, event: { revision: 8 } })
      const next = yield* open
      const stale = yield* Effect.flip(first.send("late", lock))
      expect(stale).toMatchObject({ reason: "Fenced" })
      const retried = yield* next.send("close", lock)
      expect(retried).toEqual(accepted)
      const retryFailure = yield* next.send("empty", empty)
      expect(retryFailure).toEqual(refused)
      const counts = yield* sql`SELECT attempts,position FROM review_writer`
      expect(counts).toEqual([{ attempts: 2, position: 4 }])
    })
  )
  it.effect("transfers ownership across file connections and serializes concurrent retries", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "review-writer-" })
      const filename = path.join(dir, "journal.sqlite")
      const original = yield* setup(filename)
      yield* original.resume(3)
      const first = yield* original.open
      const successor = yield* setup(filename)
      const writer = yield* successor.open
      const stale = yield* Effect.flip(first.send("close", lock))
      expect(stale).toMatchObject({ reason: "Fenced" })
      const [left, right] = yield* Effect.all([writer.send("close", lock), writer.send("close", lock)], {
        concurrency: 2
      })
      expect(left).toEqual(right)
      const counts = yield* original.sql`SELECT attempts,position FROM review_writer`
      expect(counts).toEqual([{ attempts: 1, position: 4 }])
    })
  )
  for (const lockFirst of [true, false]) {
    it.effect(`recovers a concurrent verdict and lock with the ${lockFirst ? "lock" : "verdict"} submitted first`, () =>
      Effect.gen(function* () {
        const filename = yield* journalFile
        const judgment = Judgment.make({ batchId: "A", itemId: "x", verdict: "wrong", recordedAt: 300, note: O.none() })
        const verdict = RecordVerdict.make({ judgment })
        const [closed, recorded] = yield* Effect.gen(function* () {
          const connection = yield* setup(filename)
          yield* connection.resume(3)
          const writer = yield* connection.open
          const close = writer.send("close", lock)
          const record = writer.send("record", verdict)
          const leading = yield* Effect.forkChild(lockFirst ? close : record, { startImmediately: true })
          const trailing = yield* Effect.forkChild(lockFirst ? record : close, { startImmediately: true })
          return yield* Fiber.joinAll(lockFirst ? [leading, trailing] : [trailing, leading])
        }).pipe(Effect.scoped)
        expect(closed).toMatchObject({
          _tag: "Accepted",
          event: {
            _tag: "BatchLocked",
            revision: lockFirst ? 8 : 9,
            judgment: { verdict: lockFirst ? "right" : "wrong" }
          }
        })
        expect(recorded).toMatchObject(
          lockFirst
            ? { _tag: "Rejected", error: { _tag: "BatchAlreadyLocked" } }
            : { _tag: "Accepted", event: { _tag: "VerdictRecorded", judgment, revision: 8 } }
        )
        const recovered = yield* setup(filename)
        const writer = yield* recovered.open
        const retryVerdict = yield* writer.send("record", verdict)
        const retryLock = yield* writer.send("close", lock)
        const late = yield* writer.send("late", verdict)
        expect(retryVerdict).toEqual(recorded)
        expect(retryLock).toEqual(closed)
        expect(late).toMatchObject({
          _tag: "Rejected",
          error: { _tag: "BatchAlreadyLocked" }
        })
        const counts = yield* recovered.sql`SELECT attempts,position FROM review_writer`
        expect(counts).toEqual([{ attempts: 3, position: lockFirst ? 4 : 5 }])
      })
    )
  }
  it.effect("detects a valid request substituted under a stored outcome", () =>
    Effect.gen(function* () {
      const { resume, open, sql } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      yield* writer.send("close", lock)
      yield* writer.send("empty", empty)
      yield* sql`UPDATE review_actions SET request=json_set(request,'$.command.batchId','C') WHERE attempt=1`
      const damaged = yield* Effect.flip(open)
      expect(damaged).toMatchObject({ reason: "Damaged" })
    })
  )
  it.effect("discards the advanced model when the write rolls back", () =>
    Effect.gen(function* () {
      const { resume, open, sql } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      yield* sql`CREATE TRIGGER stop_write BEFORE INSERT ON review_actions BEGIN SELECT RAISE(ABORT,'fault'); END`
      yield* Effect.flip(writer.send("close", lock))
      yield* sql`DROP TRIGGER stop_write`
      const fenced = yield* Effect.flip(writer.send("close", lock))
      expect(fenced).toMatchObject({ reason: "Fenced" })
      const next = yield* open
      const recovered = yield* next.send("close", lock)
      expect(recovered).toMatchObject({ _tag: "Accepted", position: 4 })
    })
  )
})

journal("legacy rollback", (it) => {
  it.effect("reads an unversioned journal without changing it and upgrades it on the next claim", () =>
    Effect.gen(function* () {
      const { resume, open, read, sql, seal } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
      const accepted = yield* writer.send("close", lock)
      yield* sql`DROP TABLE review_writer_format`
      const snapshot = yield* read
      expect(snapshot.log).toHaveLength(4)
      const before = yield* sql`SELECT name FROM sqlite_schema WHERE name='review_writer_format'`
      expect(before).toEqual([])
      const next = yield* open
      const retry = yield* next.send("close", lock)
      expect(retry).toEqual(accepted)
      const format = yield* sql`SELECT version FROM review_writer_format`
      expect(format).toEqual([{ version: 1 }])
      const exported = yield* seal
      yield* sql`DROP TABLE review_writer_format`
      const refused = yield* Effect.flip(open)
      expect(refused).toMatchObject({ reason: "Fenced" })
      const repeated = yield* seal
      expect(repeated).toEqual(exported)
    })
  )
  it.effect("rejects unknown, ambiguous and empty writer formats without changing the journal", () =>
    Effect.gen(function* () {
      const { resume, open, read, sql, seal } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      const before = yield* sql`SELECT * FROM review_writer`
      yield* sql`DROP TABLE review_writer_format`
      yield* sql`CREATE TABLE review_writer_format (version INTEGER) STRICT`
      yield* sql`INSERT INTO review_writer_format VALUES(2)`
      const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
      const send = yield* Effect.flip(writer.send("close", lock))
      expect(send).toMatchObject({ reason: "Damaged" })
      const snapshot = yield* Effect.flip(read)
      expect(snapshot).toMatchObject({ reason: "Damaged" })
      const claim = yield* Effect.flip(open)
      expect(claim).toMatchObject({ reason: "Damaged" })
      yield* sql`INSERT INTO review_writer_format VALUES(1)`
      const ambiguous = yield* Effect.flip(seal)
      expect(ambiguous).toMatchObject({ reason: "Damaged" })
      yield* sql`DELETE FROM review_writer_format`
      const missing = yield* Effect.flip(open)
      expect(missing).toMatchObject({ reason: "Damaged" })
      const after = yield* sql`SELECT * FROM review_writer`
      expect(after).toEqual(before)
      const actions = yield* sql`SELECT * FROM review_actions`
      expect(actions).toEqual([])
    })
  )
  it.effect("never reactivates a sealed journal whose writer record disappeared before any new action", () =>
    Effect.gen(function* () {
      const { resume, open, seal, sql } = yield* setup()
      yield* resume(3)
      const exported = yield* seal
      expect(exported).toEqual(bytes)
      yield* sql`DELETE FROM review_writer`
      const refused = yield* Effect.flip(open)
      expect(refused).toMatchObject({ reason: "Damaged" })
      const retry = yield* Effect.flip(seal)
      expect(retry).toMatchObject({ reason: "Damaged" })
      const rows = yield* sql`SELECT id FROM review_writer`
      expect(rows).toEqual([])
    })
  )
  it.effect("refuses to recreate either missing writer table", () =>
    Effect.gen(function* () {
      const { resume, open, seal, sql } = yield* setup()
      yield* resume(3)
      yield* seal
      yield* sql`DROP TABLE review_writer`
      const missingWriter = yield* Effect.flip(open)
      expect(missingWriter).toMatchObject({ reason: "Damaged" })
      yield* sql`DROP TABLE review_actions`
      const missingBoth = yield* Effect.flip(open)
      expect(missingBoth).toMatchObject({ reason: "Damaged" })
      const other = yield* setup()
      yield* other.resume(3)
      yield* other.seal
      yield* other.sql`DROP TABLE review_actions`
      const missingActions = yield* Effect.flip(other.seal)
      expect(missingActions).toMatchObject({ reason: "Damaged" })
    })
  )
  it.effect("refuses a lost seal and leaves the old owner active after rollback", () =>
    Effect.gen(function* () {
      const { resume, open, seal, sql } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      yield* sql`CREATE TRIGGER undo_seal AFTER UPDATE ON review_writer WHEN NEW.sealed=1
         BEGIN UPDATE review_writer SET sealed=0; END`
      const failed = yield* Effect.flip(seal)
      expect(failed).toMatchObject({ reason: "Damaged" })
      const accepted = yield* writer.send("close", LockBatch.make({ batchId: "A", lockedAt: 400 }))
      expect(accepted).toMatchObject({ _tag: "Accepted", position: 4 })
      yield* sql`UPDATE review_actions SET action='changed'`
      const corrupted = yield* Effect.flip(open)
      expect(corrupted).toMatchObject({ reason: "Damaged" })
    })
  )
  it.effect("refuses nested transactions and expires the handle with its scope", () =>
    Effect.gen(function* () {
      const { resume, open, seal, sql } = yield* setup()
      yield* resume(3)
      const nested = yield* Effect.flip(sql.withTransaction(seal))
      expect(nested).toMatchObject({ reason: "NestedTransaction" })
      const writer = yield* Effect.scoped(open)
      const command = LockBatch.make({ batchId: "A", lockedAt: 400 })
      const invalid = yield* Effect.flip(writer.send(" ", command))
      expect(invalid).toMatchObject({ reason: "InvalidAction" })
      const expired = yield* Effect.flip(writer.send("closed", command))
      expect(expired).toMatchObject({ reason: "Fenced" })
      const output = yield* seal
      expect(output).toEqual(bytes)
    })
  )
  it.effect("distinguishes a sealed empty journal from a missing or active writer", () =>
    Effect.gen(function* () {
      const filename = yield* journalFile
      const empty = new Uint8Array()
      const { sql, resume, open, seal } = yield* setup(filename, empty)
      const inspect = Effect.scoped(Effect.flatMap(setup(filename, empty, true), (connection) => connection.inspect))
      yield* resume(1)
      const unclaimed = yield* Effect.flip(inspect)
      expect(unclaimed).toMatchObject({ _tag: "VerdictWriterError", reason: "Damaged" })
      yield* open
      const active = yield* inspect
      expect(active).toEqual(O.none())
      yield* seal
      const recovered = yield* inspect
      expect(recovered).toEqual(O.some({ position: 0, bytes: empty }))
      yield* sql`DELETE FROM review_writer`
      const missing = yield* Effect.flip(inspect)
      expect(missing).toMatchObject({ _tag: "VerdictWriterError", reason: "Damaged" })
      const remaining = yield* sql`SELECT id FROM review_writer`
      expect(remaining).toEqual([])
    })
  )
  it.effect("inspects a seal without claiming an active writer or changing a sealed owner", () =>
    Effect.gen(function* () {
      const filename = yield* journalFile
      const { sql, resume, open, seal } = yield* setup(filename)
      const inspect = Effect.scoped(Effect.flatMap(setup(filename, bytes, true), (connection) => connection.inspect))
      yield* resume(3)
      const writer = yield* open
      const active = yield* inspect
      expect(active).toEqual(O.none())
      const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
      const accepted = yield* writer.send("first", lock)
      expect(accepted).toMatchObject({ _tag: "Accepted", position: 4 })
      const denied = yield* writer.send("second", lock)
      expect(denied).toMatchObject({ _tag: "Rejected" })
      const output = yield* seal
      const before = yield* sql`SELECT * FROM review_writer`
      const recovered = yield* inspect
      expect(recovered).toEqual(O.some({ position: 4, bytes: output }))
      const after = yield* sql`SELECT * FROM review_writer`
      expect(after).toStrictEqual(before)
      yield* sql`UPDATE review_actions SET outcome='{}' WHERE attempt=2`
      const damaged = yield* Effect.flip(inspect)
      expect(damaged).toMatchObject({ _tag: "VerdictWriterError", reason: "Damaged" })
    })
  )

  it.effect("seals a verified journal, preserves original bytes and exports only accepted writes", () =>
    Effect.gen(function* () {
      const { resume, open, seal } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
      const withdrawal = RecordVerdict.make({
        judgment: Judgment.make({
          batchId: "B",
          itemId: "x",
          verdict: "withdrawn",
          recordedAt: 100,
          note: O.some("café\nnext")
        })
      })
      yield* writer.send("lock", lock)
      yield* writer.send("duplicate-lock", lock)
      yield* writer.send("withdraw", withdrawal)
      const output = yield* seal
      expect(output.slice(0, bytes.length)).toEqual(bytes)
      const suffix = new TextDecoder().decode(output.slice(bytes.length))
      expect(suffix).toBe(
        '{"itemId":"x","batchId":"A","verdict":"right","recordedAt":200,"revision":8,"lockedAt":400}\n{"itemId":"x","batchId":"B","verdict":"withdrawn","note":"café\\nnext","recordedAt":100,"revision":2}\n'
      )
      const stale = yield* Effect.flip(writer.send("late", withdrawal))
      expect(stale).toMatchObject({ reason: "Fenced" })
      const restart = yield* Effect.flip(open)
      expect(restart).toMatchObject({ reason: "Fenced" })
      const repeated = yield* seal
      expect(repeated).toEqual(output)
    })
  )
})

journal("offline read parity", (it) => {
  it.effect("keeps append order through a late judgment, a cross-batch tie and a copied lock", () =>
    Effect.gen(function* () {
      const rows = [
        '{"batchId":"A","itemId":"x","verdict":"right","revision":1,"recordedAt":300}',
        '{"batchId":"A","itemId":"x","verdict":"wrong","revision":2,"recordedAt":200}',
        '{"batchId":"B","itemId":"x","verdict":"partly","revision":1,"recordedAt":300}',
        '{"batchId":"A","itemId":"x","verdict":"right","revision":3,"recordedAt":300,"lockedAt":400}'
      ]
      const right = { batchId: "A", itemId: "x", verdict: "right", recordedAt: 300 }
      const partly = { ...right, batchId: "B", verdict: "partly" }
      const events = [
        { _tag: "VerdictRecorded", revision: 1, judgment: right },
        { _tag: "VerdictRecorded", revision: 2, judgment: { ...right, verdict: "wrong", recordedAt: 200 } },
        { _tag: "VerdictRecorded", revision: 1, judgment: partly },
        { _tag: "BatchLocked", revision: 3, judgment: right, lockedAt: 400 }
      ]
      for (const size of [1, 2, 3, 4]) {
        const input = new TextEncoder().encode(`${A.join(A.take(rows, size), "\n")}\n`)
        const { resume, open, read, seal } = yield* setup(":memory:", input)
        yield* resume(size)
        const model = yield* Layer.build(Layer.fresh(ReviewMemory))
        yield* Effect.provide(open, model)
        const snapshot = yield* read
        expect(snapshot.log).toMatchObject(A.take(events, size))
        expect(HashMap.get(snapshot.latest, "x")).toMatchObject(
          O.some(size < 3 ? { position: 1, judgment: right } : { position: 3, judgment: partly })
        )
        expect(snapshot.open).toEqual(size < 3 ? [] : [{ itemId: "x", kind: "drawing" }])
        const batch = A.findFirst(snapshot.batches, ({ batchId }) => batchId === "A")
        expect(O.getOrThrow(batch).state.lockedAt).toEqual(size === 4 ? O.some(400) : O.none())
        const exported = yield* seal
        expect(exported).toEqual(input)
      }
    })
  )

  it.effect("rebuilds the same log with background delivery and a manually drained snapshot", () =>
    Effect.gen(function* () {
      const { resume, open, read, replay } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      yield* writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 500 }))
      const model = yield* Layer.build(Layer.fresh(ReviewMemory))
      const background = yield* Effect.provide(replay, model)
      const snapshot = yield* read
      expect(snapshot.log).toStrictEqual(background)
      expect(snapshot.open).toEqual([])
      expect(HashMap.get(snapshot.latest, "x")).toMatchObject(O.some({ position: 3, revision: 7 }))
    })
  )
  it.effect("projects every tied pair in append order across imported and newly written streams", () =>
    Effect.gen(function* () {
      const { resume, open, read } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      for (const batchId of ["C", "D", "E", "F"]) {
        const judgment = Judgment.make({ batchId, itemId: "x", recordedAt: 200, verdict: "right", note: O.none() })
        yield* writer.send(batchId, RecordVerdict.make({ judgment }))
        const withdrawal = Judgment.make({ ...judgment, batchId: "B", verdict: "withdrawn" })
        yield* writer.send(`withdraw-${batchId}`, RecordVerdict.make({ judgment: withdrawal }))
        const snapshot = yield* read
        expect(snapshot.open).toEqual([{ itemId: "x", kind: "drawing" }])
        expect(HashMap.get(snapshot.latest, "x")).toMatchObject(
          O.some({ judgment: withdrawal, position: snapshot.log.length })
        )
      }
    })
  )
  it.effect("waits for the last projected judgment when a lock ends the only stream", () =>
    Effect.gen(function* () {
      const filename = yield* journalFile
      const connect = setup(filename, new TextEncoder().encode(`${first}\n`))
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { resume, open } = yield* connect
          yield* resume(1)
          const writer = yield* open
          yield* writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 500 }))
        })
      )
      const reopen = Effect.scoped(Effect.flatMap(connect, ({ read }) => read))
      const snapshot = yield* reopen
      expect(snapshot.batches).toMatchObject([{ batchId: "A", judgmentReceipt: { version: 1 } }])
      expect(snapshot.open).toEqual([])
      expect(HashMap.get(snapshot.latest, "x")).toMatchObject(O.some({ revision: 7 }))
      yield* Effect.scoped(Effect.flatMap(connect, ({ seal }) => seal))
      const sealed = yield* reopen
      expect(sealed).toEqual(snapshot)
      yield* Effect.scoped(Effect.flatMap(connect, ({ sql }) => sql`UPDATE review_actions SET outcome='{}'`))
      const damaged = yield* Effect.flip(reopen)
      expect(damaged).toMatchObject({ reason: "Damaged" })
    })
  )
  it.effect("waits for tied judgments across batches without changing ownership or promoting locks", () =>
    Effect.gen(function* () {
      const { resume, open, read, seal } = yield* setup()
      yield* resume(3)
      const writer = yield* open
      const before = yield* read
      expect(before.log).toHaveLength(3)
      expect(before.open).toEqual([])
      expect(HashMap.get(before.latest, "x")).toMatchObject(O.some({ judgment: { batchId: "A" }, revision: 7 }))
      const judgment = Judgment.make({
        itemId: "x",
        batchId: "B",
        recordedAt: 200,
        verdict: "withdrawn",
        note: O.none()
      })
      yield* writer.send("withdraw", RecordVerdict.make({ judgment }))
      const after = yield* read
      expect(after.open).toEqual([{ itemId: "x", kind: "drawing" }])
      expect(HashMap.get(after.latest, "x")).toMatchObject(O.some({ judgment, revision: 2 }))
      const lock = LockBatch.make({ batchId: "A", lockedAt: 500 })
      yield* writer.send("lock", lock)
      yield* writer.send("retry-lock", lock)
      const closed = yield* read
      expect(closed.open).toEqual(after.open)
      expect(closed.latest).toEqual(after.latest)
      expect(closed.log).toHaveLength(5)
      expect(closed.batches).toContainEqual(
        expect.objectContaining({
          batchId: "A",
          state: expect.objectContaining({ lockedAt: O.some(500), revisions: [{ itemId: "x", revision: 8 }] })
        })
      )
      yield* seal
      const sealed = yield* read
      expect(sealed).toEqual(closed)
    })
  )
})

for (const { input, position, phase } of [
  { input: bytes, position: 4, phase: "import" },
  { input: new Uint8Array(), position: 1, phase: "new write" }
]) {
  journal(`stalled projection during ${phase}`, (it) => {
    it.effect("times out and recovers the complete snapshot", () =>
      Effect.gen(function* () {
        const { resume, open, replay, read } = yield* setup(":memory:", input)
        yield* resume(3)
        const writer = yield* open
        const judgment = Judgment.make({
          batchId: "C",
          itemId: "x",
          recordedAt: 200,
          verdict: "withdrawn",
          note: O.none()
        })
        const command = RecordVerdict.make({ judgment })
        if (phase === "new write") yield* writer.send("withdraw", command)
        const reached = yield* Deferred.make<void>()
        const drain = Deferred.succeed(reached, undefined).pipe(Effect.andThen(Effect.never))
        const model = yield* Layer.build(Layer.fresh(ReviewMemory))
        const stalled = replay.pipe(Effect.provide(model), Effect.provideService(ReplayDrain, drain))
        const pending = yield* Effect.forkChild(Effect.flip(stalled))
        yield* Deferred.await(reached)
        yield* TestClock.adjust("6 seconds")
        const failure = yield* Fiber.join(pending)
        expect(failure).toMatchObject({ _tag: "TimeoutError" })
        const receipt = yield* writer.send("withdraw", command)
        expect(receipt).toMatchObject({ _tag: "Accepted", position })
        const retry = yield* writer.send("withdraw", command)
        expect(retry).toEqual(receipt)
        const snapshot = yield* read
        expect(snapshot.log).toHaveLength(position)
        expect(snapshot.open).toEqual([{ itemId: "x", kind: "drawing" }])
        expect(HashMap.get(snapshot.latest, "x")).toMatchObject(O.some({ judgment, position, revision: 1 }))
      })
    )
  })
}
