import * as A from "effect/Array"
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
