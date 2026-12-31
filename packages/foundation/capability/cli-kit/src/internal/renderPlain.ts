import * as A from "effect/Array"
import { dual, pipe } from "effect/Function"

import type { Document, Inline } from "../Doc.ts"
import type { RenderContext } from "../Render.ts"
import { inlineSpans } from "./inlineSpans.ts"
import type { Span } from "./layout.ts"
import type { Flavour, Line } from "./renderDoc.ts"
import { renderDocLines } from "./renderDoc.ts"

/**
 * Inline content as spans of plain text: code in backticks, and a link as its label followed by its target in
 * parentheses unless the label already is the target. Tokens and links are dropped, as plain text has neither.
 *
 * **Example** (Flatten text to unstyled spans)
 *
 * ```ts import.meta.vitest name="Flatten text to unstyled spans"
 * import { plainInline } from "./renderPlain.ts"
 * import { Doc } from "@beep/cli-kit/Doc"
 * import { Render } from "@beep/cli-kit/Render"
 * const ctx = Render.contextOf({ audience: "human", color: "none" })
 * plainInline([Doc.text("Ready")], ctx) // => [{"text":"Ready"}]
 * ```
 *
 * @category formatting
 */
export const plainInline: {
  (ctx: RenderContext.Encoded): (inlines: ReadonlyArray<Inline>) => ReadonlyArray<Span.Encoded>
  (inlines: ReadonlyArray<Inline>, ctx: RenderContext.Encoded): ReadonlyArray<Span.Encoded>
} = dual(2, (inlines: ReadonlyArray<Inline>, ctx: RenderContext.Encoded): ReadonlyArray<Span.Encoded> =>
  inlineSpans(
    inlines,
    ctx,
    (span) => ({ text: span.code === true ? `\`${span.text}\`` : span.text }),
    () => true,
    (target) => ({ text: ` (${target})` })
  )
)

const plain: Flavour = {
  inline: plainInline,
  finish: dual(2, (line: Line, _ctx: RenderContext.Encoded): string =>
    pipe(
      line,
      A.map((span) => span.text),
      A.join("")
    )
  )
}

/**
 * {@link renderPlain}'s finished lines, one entry per line: a block that draws nothing contributes none.
 *
 * **Example** (Inspect individual output lines)
 *
 * ```ts import.meta.vitest name="Inspect individual output lines"
 * import { renderPlainLines } from "./renderPlain.ts"
 * import { Doc } from "@beep/cli-kit/Doc"
 * import { Render } from "@beep/cli-kit/Render"
 * const ctx = Render.contextOf({ audience: "human", color: "none" })
 * renderPlainLines([Doc.paragraph("Ready")], ctx) // => ["Ready"]
 * ```
 *
 * @category formatting
 */
export const renderPlainLines: {
  (ctx: RenderContext.Encoded): (doc: Document) => ReadonlyArray<string>
  (doc: Document, ctx: RenderContext.Encoded): ReadonlyArray<string>
} = dual(2, (doc: Document, ctx: RenderContext.Encoded): ReadonlyArray<string> =>
  renderDocLines(doc, { ...ctx, audience: "agent" }, plain)
)

/**
 * Render a document as plain text for an agent: no escape sequences, no decoration.
 *
 * **Example** (Render a paragraph)
 *
 * ```ts import.meta.vitest name="Render a paragraph"
 * import { renderPlain } from "./renderPlain.ts"
 * import { Doc } from "@beep/cli-kit/Doc"
 * import { Render } from "@beep/cli-kit/Render"
 * const ctx = Render.contextOf({ audience: "human", color: "none" })
 * renderPlain([Doc.paragraph("Ready")], ctx) // => "Ready"
 * ```
 *
 * @category formatting
 */
export const renderPlain: {
  (ctx: RenderContext.Encoded): (doc: Document) => string
  (doc: Document, ctx: RenderContext.Encoded): string
} = dual(2, (doc: Document, ctx: RenderContext.Encoded): string => A.join(renderPlainLines(doc, ctx), "\n"))
