import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { Doc } from "@beep/cli-kit/Doc"
import { Render } from "@beep/cli-kit/Render"
import { flatten, paintSpans, truncateSpans, wrapSpans } from "@beep/cli-kit/internal/layout"

it.effect("numeric edge widths and forced line endings preserve layout progress", () =>
  Effect.sync(() => {
    assert.deepStrictEqual(truncateSpans([{ text: "abc" }], Number.NaN, "…"), [])
    assert.deepStrictEqual(wrapSpans([{ text: "ab" }], Number.NaN), [[{ text: "a" }], [{ text: "b" }]])
    assert.deepStrictEqual(wrapSpans([{ text: "a\rb\r\nc\n d" }], 10), [
      [{ text: "a" }],
      [{ text: "b" }],
      [{ text: "c" }],
      [{ text: " d" }]
    ])
    assert.deepStrictEqual(wrapSpans([{ text: "abc def" }], 2, { hardBreak: false }), [
      [{ text: "abc" }],
      [{ text: "def" }]
    ])
    assert.deepStrictEqual(wrapSpans([{ text: "abc def" }], 2), [
      [{ text: "ab" }],
      [{ text: "c" }],
      [{ text: "de" }],
      [{ text: "f" }]
    ])
    assert.deepStrictEqual(wrapSpans([{ text: "a\n" }], 10), [[{ text: "a" }]])
    assert.deepStrictEqual(wrapSpans([{ text: "a   " }], 10), [[{ text: "a" }]])
    const ctx = Render.contextOf({ audience: "human", color: "none" })
    assert.deepStrictEqual<unknown>(flatten([Doc.link({ file: "a\nb" }, "x", { suffix: false })], ctx), [
      { text: "x", link: { file: "ab" }, suffix: false }
    ])
    assert.strictEqual(
      paintSpans(
        [
          { text: "a", strong: true, em: true },
          { text: "b", link: { url: "/b" } }
        ],
        ctx
      ),
      "ab"
    )
  })
)
