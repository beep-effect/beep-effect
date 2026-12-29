import { assert, describe, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { fcRuns } from "@beep/test-runner/FastCheckRuns"
import { EngineOptions, makeInspectableWith } from "@beep/test-runner/internal/volume"

const runs = { arbitrary: fcRuns(100) }
const Name = S.String.check(S.isPattern(/^[a-z]{1,12}$/))

describe("volume path and byte fidelity", () => {
  it.effect.prop(
    "realPath normalization is idempotent and canonical paths retain file bytes",
    [Arbitrary.schema(Name), Arbitrary.schema(S.Uint8Array)],
    ([name, bytes]) =>
      Effect.gen(function* () {
        const engine = yield* makeInspectableWith(EngineOptions.make({ caseSensitive: true }))
        const fs = engine.fileSystem
        yield* fs.makeDirectory("/tree/navigation-dir", { recursive: true })
        yield* fs.writeFile(`/tree/${name}`, bytes)
        const parsed = yield* fs.realPath(`/tree/navigation-dir/.././${name}`)
        const realPath1 = yield* fs.realPath(parsed)
        assert.strictEqual(realPath1, parsed)
        const realPath2 = yield* fs.realPath(`/${parsed}`)
        assert.strictEqual(realPath2, parsed)
        const readFile3 = yield* fs.readFile(parsed)
        assert.deepStrictEqual(readFile3, bytes)
        yield* fs.makeDirectory("/lexical")
        yield* fs.symlink("/tree/navigation-dir", "/lexical/link")
        const throughLink = `/lexical/link/../${name}`
        const nestedBytes = yield* fs.readFile(throughLink)
        assert.deepStrictEqual(nestedBytes, bytes)
        yield* fs.writeFile(`/lexical/${name}`, bytes)
        const lexical = yield* fs.realPath(throughLink)
        assert.strictEqual(lexical, `/lexical/${name}`)
        assert.strictEqual(engine.lookup(`/lexical/link/${name}`), undefined)
      }),
    runs
  )

  it.effect.prop(
    "glob looks literals and their brace alternatives up folded in the pattern's spelling and keeps wildcards case-sensitive",
    [Arbitrary.schema(Name), Arbitrary.schema(S.String).pipe(Arbitrary.filter((value) => value.isWellFormed()))],
    ([name, text]) =>
      Effect.gen(function* () {
        const engine = yield* makeInspectableWith(EngineOptions.make({ caseSensitive: false }))
        const fs = engine.fileSystem
        const filename = `file-${name}`
        const stored = Str.toUpperCase(filename)
        yield* fs.writeFileString(`/${stored}`, text)
        const parsed = yield* fs.glob(filename)
        assert.deepStrictEqual(parsed, [filename])
        const braceAlternatives = yield* fs.glob(`{${filename},${filename}}`)
        assert.deepStrictEqual(braceAlternatives, parsed)
        const wildcardInStoredCase = yield* fs.glob("FILE-*")
        assert.deepStrictEqual(wildcardInStoredCase, [stored])
        const wildcardInOtherCase = yield* fs.glob("file-*")
        assert.deepStrictEqual(wildcardInOtherCase, [])
        for (const path of parsed) {
          const readFileString7 = yield* fs.readFileString(path)
          assert.strictEqual(readFileString7, text)
          const copy = `/copy-${filename}`
          yield* fs.copyFile(path, copy)
          const readFileString8 = yield* fs.readFileString(copy)
          assert.strictEqual(readFileString8, text)
          yield* fs.link(path, `/alias-${filename}`)
          yield* fs.writeFileString(`/alias-${filename}`, "changed")
          const readFileString9 = yield* fs.readFileString(path)
          assert.strictEqual(readFileString9, "changed")
          const readFileString10 = yield* fs.readFileString(copy)
          assert.strictEqual(readFileString10, text)
        }
      }),
    runs
  )
})
