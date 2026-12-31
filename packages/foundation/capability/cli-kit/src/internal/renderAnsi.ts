import { dual } from "effect/Function"

import type { Document, Inline } from "../Doc.ts"
import type { RenderContext } from "../Render.ts"
import { inlineSpans } from "./inlineSpans.ts"
import type { Span } from "./layout.ts"
import { paintSpans } from "./layout.ts"
import type { Flavour } from "./renderDoc.ts"
import { renderDoc } from "./renderDoc.ts"

const inline: {
  (inlines: ReadonlyArray<Inline>, ctx: RenderContext.Encoded): ReadonlyArray<Span.Encoded>
  (ctx: RenderContext.Encoded): (inlines: ReadonlyArray<Inline>) => ReadonlyArray<Span.Encoded>
} = dual(2, (inlines: ReadonlyArray<Inline>, ctx: RenderContext.Encoded): ReadonlyArray<Span.Encoded> =>
  inlineSpans(
    inlines,
    ctx,
    (span) => (span.code === true && span.token === undefined ? { ...span, token: "accent" } : span),
    (link, label) => ctx.link(link, label) === label,
    (target) => ({ text: ` (${target})`, token: "muted" })
  )
)

const ansi: Flavour = {
  inline,
  finish: paintSpans
}

/**
 * Render a document for a person: the layout of plain text, painted with the context's tokens and linked through its
 * `link` function.
 *
 * **Example** (Render a paragraph)
 *
 * ```ts import.meta.vitest name="Render a paragraph"
 * import { renderAnsi } from "./renderAnsi.ts"
 * import { Doc } from "@beep/cli-kit/Doc"
 * import { Render } from "@beep/cli-kit/Render"
 * const ctx = Render.contextOf({ audience: "human", color: "none" })
 * renderAnsi([Doc.paragraph("Ready")], ctx) // => "Ready"
 * ```
 *
 * @category formatting
 */
export const renderAnsi: {
  (ctx: RenderContext.Encoded): (doc: Document) => string
  (doc: Document, ctx: RenderContext.Encoded): string
} = dual(2, (doc: Document, ctx: RenderContext.Encoded): string => renderDoc(doc, ctx, ansi))
