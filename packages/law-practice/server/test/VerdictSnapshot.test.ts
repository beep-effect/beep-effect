import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as Digest from "effect/crypto/Digest"

import { inspectVerdictSnapshot } from "@beep/law-practice-server/internal/VerdictSnapshot"
import { it } from "@beep/test-runner"

const encoder = new TextEncoder()
const row = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","note":"café","revision":2,"recordedAt":300}'
const history = `${row}\r\n \t\n${row}\n`
const source = "synthetic-review"

it.layer(Digest.layerWebCrypto)("verdict snapshot", (it) => {
  it.effect("accepts only complete physical prefixes at every possible byte cut", () => {
    const bytes = encoder.encode(history)
    return Effect.forEach(
      A.range(0, bytes.byteLength),
      (end) =>
        Effect.gen(function* () {
          const prefix = yield* inspectVerdictSnapshot(source, bytes.subarray(0, end))
          expect(prefix.source.size).toBe(end)
          expect(prefix._tag === "Decoded", `cut at byte ${end}`).toBe(A.contains([0, 103, 106, 208], end))
        }),
      { concurrency: 1, discard: true }
    )
  })

  it.effect("preserves the byte position of each duplicate and whitespace line without normalizing CRLF", () =>
    Effect.gen(function* () {
      const snapshot = yield* inspectVerdictSnapshot(source, encoder.encode(history))
      const expected = { itemId: "kg-answer:1", batchId: "A", verdict: "right", revision: 2 }
      expect(snapshot).toMatchObject({
        _tag: "Decoded",
        source: {
          identity: source,
          size: 208,
          sha256: "e447556755b62a66ede6ba61e7171f428236f60590ed99f12bd1cead97d37450"
        },
        frames: [
          { _tag: "Verdict", line: 1, offset: 0, end: 103, row: expected },
          { _tag: "Blank", line: 2, offset: 103, end: 106 },
          { _tag: "Verdict", line: 3, offset: 106, end: 208, row: expected }
        ]
      })
    })
  )

  it.effect("reports all malformed ranges and refuses even a parseable final row without LF", () =>
    Effect.gen(function* () {
      const input = encoder.encode(`${history}{}\nno\r\n${row}`)
      const rejected = yield* inspectVerdictSnapshot(source, input)
      expect(rejected).toStrictEqual({
        _tag: "Rejected",
        source: { identity: source, size: 316, sha256: expect.any(String) },
        issues: [
          { _tag: "Malformed", line: 4, offset: 208, end: 211 },
          { _tag: "Malformed", line: 5, offset: 211, end: 215 },
          { _tag: "Incomplete", line: 6, offset: 215, end: 316 }
        ]
      })
    })
  )

  it.effect("rejects a torn UTF-8 sequence without decoding replacement characters", () =>
    Effect.gen(function* () {
      const invalid = yield* inspectVerdictSnapshot(source, new Uint8Array([0x20, 0x0a, 0xc3]))
      expect(invalid).toStrictEqual({
        _tag: "InvalidUtf8",
        source: { identity: source, size: 3, sha256: expect.any(String) }
      })
    })
  )

  it.effect("binds a retry to the source and exact bytes even when the decoded rows agree", () =>
    Effect.gen(function* () {
      const original = yield* inspectVerdictSnapshot(source, encoder.encode(" \n"))
      const previous = O.some(original.source)
      const repeated = yield* inspectVerdictSnapshot(source, encoder.encode(" \n"), previous)
      const renamed = yield* inspectVerdictSnapshot("other", encoder.encode(" \n"), previous)
      const changed = yield* inspectVerdictSnapshot(source, encoder.encode("\t\n"), previous)
      const resized = yield* inspectVerdictSnapshot(
        source,
        encoder.encode(" \n"),
        O.some({ ...original.source, size: 1 })
      )
      expect(repeated).toStrictEqual(original)
      expect(renamed._tag).toBe("ChangedSource")
      expect(changed._tag).toBe("ChangedSource")
      expect(resized._tag).toBe("ChangedSource")
      expect(renamed.source.identity).not.toBe(original.source.identity)
      expect(renamed.source.sha256).toBe(original.source.sha256)
      expect(changed.source.size).toBe(original.source.size)
      expect(changed.source.sha256).not.toBe(original.source.sha256)
    })
  )

  it.effect("distinguishes a named empty source from missing identity and whitespace without LF", () =>
    Effect.gen(function* () {
      const empty = yield* inspectVerdictSnapshot(source, new Uint8Array())
      const missing = yield* Effect.flip(inspectVerdictSnapshot("", new Uint8Array()))
      const tail = yield* inspectVerdictSnapshot(source, encoder.encode(" "))
      expect(empty).toMatchObject({ _tag: "Decoded", frames: [], source: { size: 0 } })
      expect(missing._tag).toBe("SchemaError")
      expect(tail).toMatchObject({ _tag: "Rejected", issues: [{ _tag: "Incomplete", line: 1, offset: 0, end: 1 }] })
    })
  )
})
