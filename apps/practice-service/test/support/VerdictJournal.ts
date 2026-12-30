import * as Effect from "effect/Effect"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"
import * as SqlClient from "effect/sql/SqlClient"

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
