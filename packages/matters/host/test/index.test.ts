import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { DuckDb, DuckDbConnectionOptions } from "@beep/duckdb"
import { PracticeKgMatterLookupRequest } from "@beep/matters-contract"
import { documentMentions } from "@beep/matters-host"

const request = PracticeKgMatterLookupRequest.make({ reference: "12/345,678" })

it.layer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" })))((it) => {
  it.effect(
    "orders distinct known docket families across names, paths and text",
    Effect.fnUntraced(function* () {
      const db = yield* DuckDb
      const unavailable = yield* Effect.flip(documentMentions(db)(request))
      expect(unavailable._tag).toBe("PracticeKgMatterLookupError")
      expect(unavailable.cause).toBeDefined()
      yield* db.run(`CREATE TABLE documents AS SELECT * FROM (VALUES
      ('a', NULL, 'Z', '12/345678', 'doc', 'docket'),
      ('b', 'C', 'A', 'doc', 'US 9,999,999 B2', 'docket'),
      ('c', NULL, 'other', '12/345678', 'doc', 'archive'),
      ('d', NULL, 'unknown', '12/345678', 'doc', 'docket')
    ) t(digest, client, docket_family, effective_name, source_relative_path, category)`)
      yield* db.run(
        "CREATE TABLE document_text AS SELECT * FROM (VALUES ('a', '12/345,678'), ('b', '12/345678')) t(digest, text)"
      )
      yield* db.run("CREATE TABLE matters AS SELECT * FROM (VALUES ('Z'), ('C.A'), ('other')) t(family_key)")
      const mentions = documentMentions(db)
      const application = yield* mentions(request)
      const patent = yield* mentions(PracticeKgMatterLookupRequest.make({ reference: "9999999" }))
      const missing = yield* mentions(PracticeKgMatterLookupRequest.make({ reference: "unmatched" }))
      expect(application).toEqual(["C.A", "Z"])
      expect(patent).toEqual(["C.A"])
      expect(missing).toEqual([])
    })
  )
})

it.effect(
  "rejects the entire result on an empty key or an unexpected column",
  Effect.fnUntraced(function* () {
    for (const row of [{ familyKey: "" }, { familyKey: "A", extra: "unexpected" }]) {
      const query = () => Effect.succeed([{ familyKey: "Z" }, row])
      const failure = yield* Effect.flip(documentMentions({ query })(request))
      expect(failure._tag).toBe("PracticeKgMatterLookupError")
      expect(failure.cause).toBeDefined()
    }
  })
)
