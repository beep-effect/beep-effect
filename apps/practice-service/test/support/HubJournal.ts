import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"
import * as SqlClient from "effect/sql/SqlClient"

import { VerdictRow } from "@beep/law-practice-domain"
import { VerdictLog, VerdictLogError } from "@beep/law-practice-use-cases/ReviewQueue"
import { Judgment, LockBatch, RecordVerdict } from "@beep/review-domain"
import { encodeLegacyVerdict, openVerdictWriter, readVerdictSnapshot } from "@beep/review-host"

const actionId = S.encodeEffect(S.fromJsonString(S.Tuple([S.String, S.String, S.Int])))
const sameRow = S.toEquivalence(VerdictRow)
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
      const { itemId, batchId, verdict, note, recordedAt, lockedAt } = row
      const command = O.match(lockedAt, {
        onNone: () =>
          RecordVerdict.make({
            judgment: Judgment.make({ itemId, batchId, verdict, note, recordedAt: DateTime.toEpochMillis(recordedAt) })
          }),
        onSome: (time) => LockBatch.make({ batchId, lockedAt: DateTime.toEpochMillis(time) })
      })
      const action = yield* actionId([batchId, itemId, row.revision])
      const outcome = yield* writer.send(action, command)
      if (outcome._tag !== "Accepted") return yield* unavailable("append")()
      const saved = yield* Effect.flatMap(encodeLegacyVerdict(outcome.event), decodeRow)
      if (!sameRow(row, saved)) return yield* unavailable("append")()
    },
    Effect.mapError(unavailable("append"))
  )
  return VerdictLog.of({ rows, append })
})
