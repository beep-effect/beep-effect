import { assert, it } from "@effect/vitest"
import { assertDefined } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"

import type { Counter } from "@beep/cli-kit/Doc"
import { Block, Doc, Inline } from "@beep/cli-kit/Doc"
import { Status } from "@beep/cli-kit/Status"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"
import { fixtureDefect } from "@beep/test-runner/Fixture"

const blockAst = SchemaAST.isSuspend(Block.ast) ? Block.ast.thunk() : Block.ast
const overflowField = O.getOrUndefined(
  SchemaAST.isUnion(blockAst)
    ? A.findFirst(
        A.flatMap(blockAst.types, (member) => (SchemaAST.isObjects(member) ? member.propertySignatures : [])),
        (property) => property.name === "overflow"
      )
    : O.none()
)
assertDefined(overflowField)
const overflowSchema = S.make<S.Codec<(hidden: number) => ReadonlyArray<Inline>>>(overflowField.type)
const InlineContent = S.Array(Inline)

it.effect.prop(
  "overflow callbacks, generated past union-member selection, keep valid inline content through a Block round trip",
  [Arbitrary.schema(overflowSchema)],
  ([overflow]) =>
    Effect.gen(function* () {
      const block = Doc.list([], { overflow })
      const argument = S.decodeEffect(Block)
      const value1 = yield* S.encodeEffect(Block)(block)
      const decoded = yield* argument(value1)
      if (decoded._tag !== "List") {
        return yield* fixtureDefect("List must retain its tag")
      }
      assertDefined(decoded.overflow)
      for (const hidden of [0, 3]) {
        const expected = overflow(hidden)
        yield* S.decodeEffect(InlineContent)(expected)
        assert.deepStrictEqual(decoded.overflow(hidden), expected)
      }
    }),
  { arbitrary: fcRuns(50) }
)

it.effect("an absent link target preserves an existing inline label", () =>
  Effect.sync(() => {
    const label = Doc.code("a.ts")
    assert.strictEqual(Doc.link(undefined, label), label)
  })
)

it.effect("overflow callbacks normalize strings and retain structured inline content", () =>
  Effect.sync(() => {
    const list = Doc.list([], { overflow: (hidden) => [String(hidden), Doc.code("hidden")] })
    assert.deepStrictEqual(list.overflow?.(3), [Doc.text("3"), Doc.code("hidden")])
    const table = Doc.table([], [], { overflow: (hidden) => `${hidden} more` })
    assert.deepStrictEqual(table.overflow?.(2), [Doc.text("2 more")])
  })
)

it.effect("strong and emphasis flatten array inputs without losing inline order", () =>
  Effect.sync(() => {
    const code = Doc.code("count")
    const content = [Doc.text("total "), code, Doc.text(" items")]
    assert.deepStrictEqual(Doc.strong(["total ", code], " items"), { _tag: "Strong", content })
    assert.deepStrictEqual(Doc.em("total ", [code, " items"]), { _tag: "Emphasis", content })
  })
)

it.effect("Block's total callback, generated past union-member selection, survives encoding and sets the total", () =>
  Effect.gen(function* () {
    const ast = SchemaAST.isSuspend(Block.ast) ? Block.ast.thunk() : Block.ast
    const field = SchemaAST.isUnion(ast)
      ? A.findFirst(
          A.flatMap(ast.types, (member) => (SchemaAST.isObjects(member) ? member.propertySignatures : [])),
          (property) => property.name === "total"
        )
      : O.none()
    if (O.isNone(field)) {
      return yield* fixtureDefect("Block must declare its total callback")
    }
    const schema = S.make<S.Codec<(counters: ReadonlyArray<Counter.Encoded>) => number>>(field.value.type)
    const [total] = yield* Arbitrary.sampleEffect(Arbitrary.schema(schema), { count: 1, seed: 0 })
    assertDefined(total)
    const expected = total([])
    const counter = Doc.counter(Status.core, "success", { key: "ok", label: "items", n: 2 })
    const block = Doc.counts({ counters: [counter], total, layout: "inline" })
    const argument1 = S.decodeEffect(Block)
    const value2 = yield* S.encodeEffect(Block)(block)
    const decoded = yield* argument1(value2)
    if (decoded._tag !== "Counts") {
      return yield* fixtureDefect("Counts must retain its tag")
    }
    assert.strictEqual(Doc.total(block), expected)
    assert.strictEqual(Doc.total(decoded), expected)
    assert.notStrictEqual(expected, 2)
  })
)
