import * as A from "effect/Array"
import * as Bytes from "effect/Bytes"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as R from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"

import { Line } from "@beep/jsonl/Line"
import type { LineSlice } from "@beep/jsonl/LineSlice"
import { ByteCount } from "@beep/jsonl/LineSlice"
import { VerdictRow } from "@beep/law-practice-domain"

const Source = S.Struct({ identity: S.NonEmptyString, size: ByteCount, sha256: S.NonEmptyString })
const sameSource = S.toEquivalence(Source)
const position = { line: S.Int.check(S.isGreaterThan(0)), offset: ByteCount, end: ByteCount }
const Frame = S.TaggedUnion({
  Blank: position,
  Verdict: { ...position, row: VerdictRow },
  Malformed: position,
  Incomplete: position
})
const Issue = S.Union([Frame.cases.Malformed, Frame.cases.Incomplete])
const Entry = S.Union([Frame.cases.Blank, Frame.cases.Verdict])
const Snapshot = S.TaggedUnion({
  ChangedSource: { source: Source },
  InvalidUtf8: { source: Source },
  Rejected: { source: Source, issues: S.NonEmptyArray(Issue) },
  Decoded: { source: Source, frames: S.Array(Entry) }
})

const decodeText = O.liftThrowable((bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
)
const decodeIdentity = S.decodeEffect(S.NonEmptyString)
const decodeVerdict = S.decodeResult(S.fromJsonString(VerdictRow))

const inspectLine = (slice: LineSlice, index: number): R.Result<typeof Entry.Type, typeof Issue.Type> => {
  const at = { line: index + 1, offset: slice.offset, end: slice.end }
  if (!slice.terminated) return R.fail(Frame.cases.Incomplete.make(at))
  if (Line.isBlank(slice)) return R.succeed(Frame.cases.Blank.make(at))
  // hazard: Removing the initial BOM before splitting shifts every physical offset by three bytes.
  const content = index === 0 ? Str.replace(slice.text, /^\uFEFF/u, "") : slice.text
  return R.mapBoth(decodeVerdict(content), {
    onFailure: () => Frame.cases.Malformed.make(at),
    onSuccess: (row) => Frame.cases.Verdict.make({ ...at, row })
  })
}

const inspectText = (source: typeof Source.Type, text: string): typeof Snapshot.Type => {
  const [frames, issues] = A.partition(Line.split(text), inspectLine)
  return A.match(issues, {
    onEmpty: () => Snapshot.cases.Decoded.make({ source, frames }),
    onNonEmpty: (failures) => Snapshot.cases.Rejected.make({ source, issues: failures })
  })
}

/**
 * Inspect frozen verdict bytes without opening a writer or returning a partial history.
 *
 * **Details**
 *
 * Offsets start at zero and end just past the terminator. Physical lines start
 * at one. The digest covers the original bytes including blanks and any tail.
 * Supply the prior source on retry. Any change to its identity, byte length
 * or digest prevents decoding.
 *
 * **Gotchas**
 *
 * A decoded snapshot still needs business reconciliation before activation.
 * Invalid UTF-8 blocks the whole snapshot. Diagnostics never include a row.
 *
 * **Example** (Inspect an empty snapshot)
 *
 * ```ts
 * import { inspectVerdictSnapshot } from "./VerdictSnapshot.ts"
 *
 * const inspection = inspectVerdictSnapshot("synthetic", new Uint8Array())
 * ```
 *
 * @category migration
 */
export const inspectVerdictSnapshot = Effect.fn("ReviewFiles.inspectVerdictSnapshot")(function* (
  identity: string,
  input: Uint8Array,
  previous: O.Option<typeof Source.Type> = O.none()
) {
  const bytes = new Uint8Array(input)
  const key = yield* decodeIdentity(identity)
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, bytes)
  const source = Source.make({ identity: key, size: bytes.byteLength, sha256 })
  if (O.exists(previous, (expected) => !sameSource(expected, source))) {
    return Snapshot.cases.ChangedSource.make({ source })
  }
  return O.match(decodeText(bytes), {
    onNone: () => Snapshot.cases.InvalidUtf8.make({ source }),
    onSome: (text) => inspectText(source, text)
  })
})

const History = S.Struct({
  source: Source,
  committed: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  entries: S.Array(S.Struct({ ordinal: S.Int.check(S.isGreaterThan(0)), row: VerdictRow }))
})
const sameRows = S.toEquivalence(S.Array(VerdictRow))
const encodeVerdict = S.encodeEffect(S.fromJsonString(VerdictRow))
const Export = S.TaggedUnion({
  InvalidBackup: {},
  IncompleteHistory: {},
  PrefixMismatch: {},
  Prepared: { bytes: S.Uint8Array }
})

/**
 * Prepare legacy JSONL from a frozen backup and a quiesced global verdict history.
 *
 * **Details**
 *
 * The committed count comes from the writer at quiescence. Ordinals start at one,
 * count verdicts rather than blank lines and continue across batch boundaries.
 * Original bytes are retained and only subsequent facts are encoded.
 *
 * **Gotchas**
 *
 * The caller must reopen the candidate with the legacy reader and compare its
 * answers before permitting a writer. This operation never writes a file.
 *
 * **Example** (Prepare an empty history)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { inspectVerdictSnapshot, prepareVerdictExport } from "./VerdictSnapshot.ts"
 *
 * const candidate = Effect.gen(function* () {
 *   const bytes = new Uint8Array()
 *   const { source } = yield* inspectVerdictSnapshot("synthetic", bytes)
 *   return yield* prepareVerdictExport("synthetic", bytes, { source, committed: 0, entries: [] })
 * })
 * ```
 *
 * @category migration
 */
export const prepareVerdictExport = Effect.fn("ReviewFiles.prepareVerdictExport")(function* (
  identity: string,
  backup: Uint8Array,
  history: typeof History.Type
) {
  const frozen = new Uint8Array(backup)
  const entries = A.map(history.entries, ({ ordinal, row }) => ({ ordinal, row }))
  if (entries.length !== history.committed || !A.every(entries, (entry, index) => entry.ordinal === index + 1)) {
    return Export.cases.IncompleteHistory.make({})
  }
  const snapshot = yield* inspectVerdictSnapshot(identity, frozen, O.some(history.source))
  if (snapshot._tag !== "Decoded") return Export.cases.InvalidBackup.make({})
  const prefix = A.flatMap(snapshot.frames, (frame) => (frame._tag === "Verdict" ? [frame.row] : []))
  const rows = A.map(entries, (entry) => entry.row)
  if (!sameRows(prefix, A.take(rows, prefix.length))) return Export.cases.PrefixMismatch.make({})
  const suffix = yield* Effect.forEach(A.drop(rows, prefix.length), (row) => encodeVerdict(row), { concurrency: 1 })
  return Export.cases.Prepared.make({ bytes: Bytes.concat([frozen, new TextEncoder().encode(Line.frame(suffix))]) })
})
