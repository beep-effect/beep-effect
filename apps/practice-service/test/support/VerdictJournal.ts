import * as Bytes from "effect/Bytes"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"
import * as SqlClient from "effect/sql/SqlClient"

import { VerdictRow } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { VerdictLog } from "@beep/law-practice-use-cases/ReviewQueue"
import { readSealedVerdictExport } from "@beep/review-host"

import { journalRows } from "./HubJournal.ts"

const sameRows = S.toEquivalence(S.Array(VerdictRow))

const provideJournal = (readOnly: boolean) => (filename: string) =>
  Effect.provideServiceEffect(
    SqlClient.SqlClient,
    Effect.gen(function* () {
      const driver = yield* P.isUndefined(process.versions.bun)
        ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
        : Effect.promise(() => import("@beep/sqlite"))
      return yield* driver.make({ filename, readonly: readOnly })
    })
  )

/** Provide a writable synthetic journal. */
export const journal = provideJournal(false)

/** Reopen a synthetic journal for inspection only. */
export const inspectJournal = provideJournal(true)

/** Bind synthetic journal input to the exact backup bytes. */
export const snapshot = Effect.fn("test.snapshot")(function* (bytes: Uint8Array) {
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, bytes)
  return { source: { identity: "synthetic", size: bytes.length, sha256 }, bytes }
})

/** File states at which the parent stops the synthetic replacement process. */
export const Checkpoint = S.Literals(["partial", "before", "after"])

/** Release the synthetic claim only after the old reader and the sealed journal agree. */
export const releaseVerifiedHistory = Effect.fn("test.releaseVerifiedHistory")(function* (
  dir: string,
  expectedPosition: number
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(dir, "verdicts.jsonl")
  const claim = `${file}.lock`
  const backup = yield* fs.readFile(path.join(dir, "frozen.jsonl"))
  const input = yield* snapshot(new Uint8Array(backup))
  const inspect = inspectJournal(path.join(dir, "candidate.sqlite"))
  const sealed = yield* readSealedVerdictExport(input).pipe(inspect, Effect.scoped)
  if (O.isNone(sealed)) return yield* Effect.fail("Active")
  const { bytes, position } = sealed.value
  if (position !== expectedPosition) return yield* Effect.fail("Position")
  const installed = yield* fs.readFile(file)
  if (!Bytes.Equivalence(installed, bytes)) return yield* Effect.fail("History")
  const stores = makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory: dir }))
  const context = yield* Layer.build(stores)
  const rows = yield* Context.get(context, VerdictLog).rows
  if (rows.length !== position) return yield* Effect.fail("Count")
  const expected = yield* journalRows(input).pipe(inspect, Effect.scoped)
  if (!sameRows(rows, expected)) return yield* Effect.fail("Rows")
  const owner = yield* fs.readFileString(claim)
  if (owner !== "synthetic handover") return yield* Effect.fail("Owner")
  yield* fs.remove(claim)
})
