import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"

import { resumeVerdictImport } from "@beep/review-host"

const first = '{"batchId":"A","itemId":"x","verdict":"right","revision":7,"recordedAt":200}'
const second = '{"batchId":"B","itemId":"x","verdict":"withdrawn","revision":1,"recordedAt":200}'
const bytes = new TextEncoder().encode(`${first}\n${second}\n${first}\n`)
const setup = Effect.fn("test.setup")(function* (filename = ":memory:", input = bytes) {
  const driver = yield* P.isUndefined(process.versions.bun)
    ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
    : Effect.promise(() => import("@beep/sqlite"))
  const sql = yield* driver.make({ filename })
  const digest = yield* Digest.Digest
  const source = { identity: "fixture", size: input.length, sha256: yield* digest.digestHex(Digest.sha256, input) }
  const resume = (limit: number, identity = source.identity) =>
    resumeVerdictImport({ source: { ...source, identity }, bytes: input, limit }).pipe(
      Effect.provideService(SqlClient.SqlClient, sql)
    )
  return { sql, resume }
})

const journal = it.layer(Layer.mergeAll(NodeServices.layer, Reactivity.layer, Digest.layerWebCrypto))
journal("SQLite journal recovery", (it) => {
  it.effect("binds even an empty destination to its original source", () =>
    Effect.gen(function* () {
      const { resume } = yield* setup(":memory:", new Uint8Array())
      const receipt = yield* resume(1)
      expect(receipt).toEqual({ committed: 0, total: 0 })
      const changed = yield* Effect.flip(resume(1, "another"))
      expect(changed).toMatchObject({ reason: "CheckpointChanged" })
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
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "review-host-" })
      const filename = path.join(dir, "history.sqlite")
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
