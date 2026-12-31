import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"
import * as SqlClient from "effect/sql/SqlClient"

import { VerdictRow } from "@beep/law-practice-domain"
import { VerdictLog, VerdictLogError } from "@beep/law-practice-use-cases/ReviewQueue"
import { BatchLocked, Judgment, LockBatch, RecordVerdict, VerdictRecorded } from "@beep/review-domain"
import { encodeLegacyVerdict, openVerdictWriter, readVerdictSnapshot } from "@beep/review-host"

const actionId = S.encodeEffect(S.fromJsonString(S.Tuple([S.String, S.String, S.Int])))
const decodeRow = S.decodeEffect(S.fromJsonString(VerdictRow))
const unavailable = (operation: "read" | "append") => () =>
  VerdictLogError.make({ operation, reason: "Synthetic journal unavailable" })

/** Decode the replayed journal in commit order using the legacy row schema. */
export const journalRows = (input: { readonly source: unknown; readonly bytes: Uint8Array }) =>
  readVerdictSnapshot({ ...input, items: [] }).pipe(
    Effect.flatMap(({ log }) =>
      Effect.forEach(log, (event) => Effect.flatMap(encodeLegacyVerdict(event), decodeRow), { concurrency: 1 })
    )
  )

/** Share the scoped candidate writer across the synthetic service. */
export const hubJournal = Effect.fn("test.hubJournal")(function* (input: {
  readonly source: unknown
  readonly bytes: Uint8Array
}) {
  const writer = yield* openVerdictWriter(input)
  const sql = yield* SqlClient.SqlClient
  const digest = yield* Digest.Digest
  const rows = journalRows(input).pipe(
    Effect.provideService(SqlClient.SqlClient, sql),
    Effect.provideService(Digest.Digest, digest),
    Effect.mapError(unavailable("read"))
  )
  const append = Effect.fn("test.append")(
    function* (row: VerdictRow) {
      const { itemId, batchId, verdict, note, recordedAt, lockedAt, revision } = row
      const judgment = Judgment.make({ itemId, batchId, verdict, note, recordedAt: DateTime.toEpochMillis(recordedAt) })
      const action = yield* actionId([batchId, itemId, revision])
      const outcome = yield* O.match(lockedAt, {
        onNone: () =>
          writer.send(action, RecordVerdict.make({ judgment }), VerdictRecorded.make({ judgment, revision })),
        onSome: (time) => {
          const lock = LockBatch.make({ batchId, lockedAt: DateTime.toEpochMillis(time) })
          return writer.send(action, lock, BatchLocked.make({ judgment, revision, lockedAt: lock.lockedAt }))
        }
      })
      if (outcome._tag !== "Accepted") return yield* unavailable("append")()
    },
    Effect.mapError(unavailable("append"))
  )
  return VerdictLog.of({ rows, append })
})
