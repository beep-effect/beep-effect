import * as A from "effect/Array"
import { dual, pipe } from "effect/Function"
import * as Match from "effect/Match"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Str from "effect/String"

import type { Block, Document, Inline } from "../Doc.ts"
import { Fmt, sanitize } from "../Fmt.ts"
import type { LinkTargetInput } from "../LinkTarget.ts"
import type { RenderContext } from "../Render.ts"
import { counterLabel, countsTableOf, totalOf, visibleCountersOf } from "./counts.ts"
import type { Span } from "./layout.ts"
import { flatten } from "./layout.ts"
import { isAllowedLinkUrl } from "./linkScheme.ts"
import { DRIVE, encodePath, fileUrlPath } from "./linkTarget.ts"
import { capOf, isAnnotation, showsSuffix, tableWindow, targetText, textLines, textWindow } from "./renderDoc.ts"

type Lines = ReadonlyArray<string>

/** How a line break inside text is written: a hard break in flowing text, `<br>` in a table cell, a space in a line. */
type Mode = "flow" | "cell" | "line"
type Overflow = ((hidden: number) => ReadonlyArray<Inline>) | undefined
type Aligns = ReadonlyArray<"left" | "right" | "center" | undefined>
type Rows = ReadonlyArray<ReadonlyArray<string>>
type CountsBlock = Extract<Block, { readonly _tag: "Counts" }>

/** Marks a line break inside flowing text until the paragraph is split into lines. Sanitized text never holds NUL. */
const BREAK = "\u0000"

/**
 * Escape what markdown would read as syntax: backslash, backtick, `!`, `*`, `_`, brackets, angle brackets, `&`, `~` and
 * `|` (so text can never form a table), and the start of an autolink literal (any scheme before `://`, or `www.`), which a GFM
 * reader would otherwise turn into a link. An email address is left alone: the `mailto:` link a reader makes of it
 * is harmless, and escaping its `@` does not stop every reader.
 */
const escapeText = (text: string): string =>
  pipe(
    text,
    Str.replace(/[\\`!*_[\]<>&~|]/g, "\\$&"),
    Str.replace(/(?<=[a-z0-9+.-]):(?=\/\/)/gi, "\\:"),
    Str.replace(/\b(www)\./gi, "$1\\.")
  )

/**
 * Escape a block marker at the start of a line: a heading or an ordered item, and always a leading `-`, `+` or `=`,
 * which would make a bullet, a setext underline or (with spaces between dashes) a thematic break.
 */
const escapeLineStart = (line: string): string => {
  if (/^[-+=]/.test(line)) return `\\${line}`
  if (/^#{1,6}(?:\s|$)/.test(line)) return `\\${line}`
  const ordered = /^(\d{1,9})([.)])(?:\s|$)/.exec(line)
  if (ordered !== null) return `${ordered[1]}\\${Str.slice(A.getUnsafe(ordered, 1).length)(line)}`
  return line
}

const htmlEscape = (text: string): string =>
  pipe(
    text,
    Str.replace(/&/g, "&amp;"),
    Str.replace(/</g, "&lt;"),
    Str.replace(/>/g, "&gt;"),
    Str.replace(/"/g, "&quot;")
  )

/** Whether some `|` in the text has an odd run of backslashes straight before it. */
const pipeAfterOddBackslashes = (text: string): boolean => {
  let run = 0
  for (const ch of text) {
    if (ch === "|" && run % 2 === 1) return true
    run = ch === "\\" ? run + 1 : 0
  }
  return false
}

/**
 * Inline code: a backtick fence longer than any run inside, padded where a reader would strip or merge a space.
 *
 * **Details**
 *
 * In a table cell a `|` is written `\|`, which GFM unescapes before it reads the code span. GFM's row scanner reads a
 * backslash and the character after it as a pair, so a `|` survives the scanner only after an odd run of backslashes,
 * and the unescape then leaves an even run: a code span in a cell cannot hold a `|` after an odd run of backslashes at
 * all. That text is written as `<code>` around escaped text instead, which reads the same; every other `|` follows an
 * even run, which `\|` keeps.
 */
const codeSpan: {
  (text: string, mode: Mode): string
  (mode: Mode): (text: string) => string
} = dual(2, (text: string, mode: Mode): string => {
  const flat = Str.replace(/\r\n|\r|\n/g, " ")(text)
  if (mode === "cell" && pipeAfterOddBackslashes(flat)) return `<code>${escapeText(flat)}</code>`
  const longest = Math.max(0, ...A.map([...Str.matchAll(/`+/g)(flat)], (run) => run[0].length))
  const fence = Str.repeat(longest + 1)("`")
  const padded = /^`|`$/.test(flat) || (/^ .* $/.test(flat) && Str.trim(flat) !== "") || flat === ""
  // Backslashes in a code span are literal, so they are not escaped: every `|` here follows an even run of them.
  // Escaping them too would change the code a reader sees; the markdown oracle tests pin this.
  const body = mode === "cell" ? A.join(Str.split(flat, "|"), "\\|") : flat
  const pad = padded ? " " : ""
  return `${fence}${pad}${body === "" ? " " : body}${pad}${fence}`
})

const textPiece: {
  (text: string, mode: Mode): string
  (mode: Mode): (text: string) => string
} = dual(2, (text: string, mode: Mode): string =>
  pipe(
    Str.split(text, /\r\n|\r|\n/),
    A.map(escapeText),
    A.join(mode === "cell" ? "<br>" : mode === "line" ? " " : BREAK)
  )
)

/**
 * A link's URL when it has a form a reader can follow: an allowed scheme, a relative URL, or an absolute file path.
 *
 * **Details**
 *
 * The scheme is read from a normalised copy, with whitespace and control characters removed and the case folded,
 * because a browser ignores them inside a scheme (`java<tab>script:`). An entity cannot hide one either: the
 * destination escapes `&`, so what a reader decodes is the text that was checked here.
 */
const repositoryUrl = (
  target: Extract<LinkTargetInput, { readonly file: string }>,
  ctx: RenderContext.Encoded,
  base: string
): string | undefined => {
  // A repository URL in place of `file://`: the display path under the base, with the line as GitHub's anchor. A
  // display path that is absolute or climbs out with `..` is not under the base, so it has no URL form.
  const display = Str.replace(/\\/g, "/")(sanitize(ctx.displayPath(target.file)))
  if (Str.startsWith("/")(display) || DRIVE.test(display) || A.contains(Str.split(display, "/"), "..")) return undefined
  const url = `${base}${encodePath(display)}${target.line === undefined ? "" : `#L${target.line}`}`
  return isAllowedLinkUrl(url) ? url : undefined
}

const linkUrl: {
  (target: LinkTargetInput, ctx: RenderContext.Encoded): string | undefined
  (ctx: RenderContext.Encoded): (target: LinkTargetInput) => string | undefined
} = dual(2, (target: LinkTargetInput, ctx: RenderContext.Encoded): string | undefined => {
  if ("url" in target) {
    const url = Str.trim(target.url)
    return isAllowedLinkUrl(url) ? url : undefined
  }
  if (ctx.linkBase !== undefined) {
    return repositoryUrl(target, ctx, ctx.linkBase)
  }
  // The same builder as `CliLinks`, so a drive path links the same way here; a UNC or relative path has no link.
  if (!Str.startsWith("/")(target.file) && !DRIVE.test(target.file)) return undefined
  const path = fileUrlPath(target.file)
  return O.getOrUndefined(O.map(path, (value) => `file://${value}`))
})

/**
 * A link destination. `&` is escaped so a reader does not decode an entity into something other than what was written.
 * `|` and the backtick are percent-encoded, which is the same URL: GFM splits a table row into cells before it reads
 * inlines, so a raw `|` would split the row however the destination is written, and a backtick can open a code span.
 */
const destination = (raw: string): string => {
  const url = pipe(raw, Str.replace(/&/g, "&amp;"), Str.replace(/\|/g, "%7C"), Str.replace(/`/g, "%60"))
  return /^[^\s()<>\\]*$/.test(url)
    ? url
    : `<${pipe(url, Str.replace(/[\r\n]/g, ""), Str.replace(/\\/g, "\\\\"), Str.replace(/</g, "%3C"), Str.replace(/>/g, "%3E"))}>`
}

/**
 * Spans as markdown: each piece escaped, or fenced as code, and `**` or `_` around each stretch of strong or emphasised
 * spans. The spaces at a stretch's edges stay outside its markers, where a reader would otherwise not see emphasis.
 */
const emphasizeBody = (body: string, strong: boolean, em: boolean): string => {
  const lead = Str.slice(0, body.length - Str.trimStart(body).length)(body)
  const core = pipe(body, Str.slice(lead.length), Str.trimEnd)
  const trail = Str.slice(lead.length + core.length)(body)
  if ((!strong && !em) || core === "") {
    return body
  }
  // `*` for emphasis, not `_`: GFM opens and closes `*` inside a word, where `_` reads as literal text.
  return `${lead}${strong ? "**" : ""}${em ? "*" : ""}${core}${em ? "*" : ""}${strong ? "**" : ""}${trail}`
}

const sameEmphasis = (spans: ReadonlyArray<Span.Encoded>, i: number, strong: boolean, em: boolean): boolean =>
  i < spans.length && (A.getUnsafe(spans, i).strong === true) === strong && (A.getUnsafe(spans, i).em === true) === em

const emphasized: {
  (spans: ReadonlyArray<Span.Encoded>, mode: Mode): string
  (mode: Mode): (spans: ReadonlyArray<Span.Encoded>) => string
} = dual(2, (spans: ReadonlyArray<Span.Encoded>, mode: Mode): string => {
  let out = ""
  let i = 0
  while (i < spans.length) {
    const strong = A.getUnsafe(spans, i).strong === true
    const em = A.getUnsafe(spans, i).em === true
    let body = ""
    do {
      const span = A.getUnsafe(spans, i)
      body += span.code === true ? codeSpan(span.text, mode) : textPiece(span.text, mode)
      i++
    } while (sameEmphasis(spans, i, strong, em))
    out += emphasizeBody(body, strong, em)
  }
  return out
})

/** Inline nodes as markdown: text escaped, code fenced, a link as `[label](url)` or, with no URL form, label and path. */
const linkedMarkdown = (
  run: ReadonlyArray<Span.Encoded>,
  link: LinkTargetInput,
  label: string,
  ctx: RenderContext.Encoded,
  mode: Mode
): string => {
  const raw = pipe(
    run,
    A.map((span) => span.text),
    A.join("")
  )
  const url = linkUrl(link, ctx)
  const target = targetText(link, ctx)
  if (url !== undefined) return `[${label}](${destination(url)})`
  return showsSuffix(A.getUnsafe(run, run.length - 1).suffix, raw, target)
    ? `${label} (${codeSpan(target, mode)})`
    : label
}

const inlineMd: {
  (inlines: ReadonlyArray<Inline>, ctx: RenderContext.Encoded, mode: Mode): string
  (ctx: RenderContext.Encoded, mode: Mode): (inlines: ReadonlyArray<Inline>) => string
} = dual(3, (inlines: ReadonlyArray<Inline>, ctx: RenderContext.Encoded, mode: Mode): string => {
  const flat = flatten(inlines, ctx)
  let out = ""
  let i = 0
  while (i < flat.length) {
    // A run of spans sharing one link (or none): its label is marked up as a whole, so emphasis spans the run.
    const link = A.getUnsafe(flat, i).link
    const start = i
    do i++
    while (i < flat.length && A.getUnsafe(flat, i).link === link)
    const run = A.take(A.drop(flat, start), i - start)
    const label = emphasized(run, mode)
    if (link === undefined) {
      out += label
      continue
    }
    out += linkedMarkdown(run, link, label, ctx, mode)
  }
  return out
})

/** Flowing text as lines: blank lines dropped, each line cleared of indentation and of block markers, hard breaks between. */
const flowLines = (markdown: string): Lines => {
  const lines = pipe(
    Str.split(markdown, BREAK),
    A.map((line) => Str.trimStart(line)),
    A.filter((line) => Str.trim(line) !== ""),
    A.map(escapeLineStart)
  )
  return A.map(lines, (line, index) => (index < lines.length - 1 ? `${line}\\` : Str.trimEnd(line)))
}

const joinBlocks = (blocks: ReadonlyArray<Lines>): Lines =>
  pipe(
    blocks,
    A.filter((block) => block.length > 0),
    A.flatMap((block, index) => (index === 0 ? block : ["", ...block]))
  )

/** A line a paragraph ends on: text, rather than a heading, fence, table, quote, list item or HTML. */
const endsText = (line: string): boolean =>
  line !== "" && !/^(?:#{1,6}(?:\s|$)|`{3,}|~{3,}|\||>|[-+*] |\d+[.)] |<)/.test(line)

/**
 * Blocks joined with no blank line between them, for a compact list item. Where one block's text runs straight into
 * the next block's text they would merge into one paragraph, so a hard break keeps them apart.
 */
const joinTight = (blocks: ReadonlyArray<Lines>): Lines => {
  const joined: Array<string> = []
  for (const block of blocks) {
    if (block.length === 0) continue
    const last = joined[joined.length - 1]
    if (last !== undefined && endsText(last) && endsText(A.getUnsafe(block, 0))) joined[joined.length - 1] = `${last}\\`
    joined.push(...block)
  }
  return joined
}

const hang: {
  (lines: Lines, first: string, rest: string): Lines
  (first: string, rest: string): (lines: Lines) => Lines
} = dual(3, (lines: Lines, first: string, rest: string): Lines =>
  lines.length === 0
    ? [Str.trimEnd(first)]
    : A.map(lines, (line, index) => Str.trimEnd(`${index === 0 ? first : rest}${line}`))
)

const overflowMd: {
  (overflow: Overflow, hidden: number, ctx: RenderContext.Encoded): Lines
  (hidden: number, ctx: RenderContext.Encoded): (overflow: Overflow) => Lines
} = dual(
  3,
  (
    overflow: ((hidden: number) => ReadonlyArray<Inline>) | undefined,
    hidden: number,
    ctx: RenderContext.Encoded
  ): Lines =>
    flowLines(
      overflow === undefined
        ? escapeText(`${ctx.glyphs.ellipsis} ${hidden} more`)
        : inlineMd(overflow(hidden), ctx, "flow")
    )
)

const fenced: {
  (lines: Lines, info: string): Lines
  (info: string): (lines: Lines) => Lines
} = dual(2, (lines: Lines, info: string): Lines => {
  const longest = Math.max(
    0,
    ...A.flatMap(lines, (line) => A.map([...Str.matchAll(/`+/g)(line)], (run) => run[0].length))
  )
  const fence = Str.repeat(Math.max(3, longest + 1))("`")
  return [`${fence}${info}`, ...lines, fence]
})

const align = { left: ":--", right: "--:", center: ":-:" } as const

const tableMd: {
  (header: ReadonlyArray<string>, aligns: Aligns, rows: Rows): Lines
  (aligns: Aligns, rows: Rows): (header: ReadonlyArray<string>) => Lines
} = dual(
  3,
  (
    header: ReadonlyArray<string>,
    aligns: ReadonlyArray<"left" | "right" | "center" | undefined>,
    rows: ReadonlyArray<ReadonlyArray<string>>
  ): Lines => {
    const row = (cells: ReadonlyArray<string>): string => Str.replace(/ {2}\|/g, " |")(`| ${A.join(cells, " | ")} |`)
    return [row(header), row(A.map(aligns, (a) => (a === undefined ? "---" : align[a]))), ...A.map(rows, row)]
  }
)

interface Walk {
  readonly ctx: RenderContext.Encoded
}

type CountsParts = {
  readonly block: CountsBlock
  readonly visible: ReturnType<typeof visibleCountersOf>
  readonly total: number
  readonly label: string
  readonly qualifier: string
  readonly duration: string
  readonly suffix: string
  readonly name: (counter: ReturnType<typeof visibleCountersOf>[number], count?: number) => string
  readonly headlineName: (counter: ReturnType<typeof visibleCountersOf>[number], index: number) => string
}

const countsRow = (parts: CountsParts): ReadonlyArray<Lines> => {
  const { block, visible, total, label, qualifier, duration, suffix, headlineName } = parts
  // Every column of the table is named: the counters by their labels and the duration as `duration`. The label,
  // which names the row rather than a column, goes above it, and the qualifier and suffix below.
  const header = [
    ...A.map(visible, (counter, index) => headlineName(counter, index)),
    ...(duration === "" ? [] : ["duration"])
  ]
  const cells = [
    ...A.map(visible, (counter, index) =>
      index === 0 && block.share !== false ? `${counter.n}/${total}` : String(counter.n)
    ),
    ...(duration === "" ? [] : [duration])
  ]
  const after = pipe(
    [qualifier, suffix],
    A.filter((part) => part !== ""),
    A.join(" ")
  )
  return [
    ...(label === "" ? [] : [flowLines(label)]),
    ...(header.length === 0
      ? []
      : [
          tableMd(
            header,
            A.map(header, () => undefined),
            [cells]
          )
        ]),
    ...(after === "" ? [] : [flowLines(after)])
  ]
}

const countsColumns = (parts: CountsParts): ReadonlyArray<Lines> => {
  const { visible, label, qualifier, duration, suffix, name } = parts
  return [
    ...(label === "" ? [] : [flowLines(label)]),
    ...(visible.length === 0
      ? []
      : // The name starts a list item, so it is cleared of indentation and of a block marker like any line start.
        [
          A.flatMap(visible, (counter) =>
            hang([`${escapeLineStart(Str.trimStart(name(counter)))}: ${counter.n}`], "- ", "  ")
          )
        ]),
    ...(qualifier === "" ? [] : [flowLines(qualifier)]),
    ...(duration === "" ? [] : [[duration]]),
    ...(suffix === "" ? [] : [flowLines(suffix)])
  ]
}

const countsInline = (parts: CountsParts): ReadonlyArray<Lines> => {
  const { block, visible, total, label, qualifier, duration, suffix, name, headlineName } = parts
  const tally = pipe(
    visible,
    A.map((counter, index) =>
      index === 0 && block.share !== false
        ? `${counter.n}/${total} ${headlineName(counter, index)}`
        : `${counter.n} ${name(counter)}`
    ),
    A.join(", ")
  )
  const head = pipe(
    [label === "" ? "" : `${label}:`, tally],
    A.filter((part) => part !== ""),
    A.join(" ")
  )
  const line = pipe(
    [head, qualifier, duration === "" ? "" : `(${duration})`, suffix],
    A.filter((part) => part !== ""),
    A.join(" ")
  )
  return line === "" ? [] : [flowLines(line)]
}

const countsMd: {
  (walk: Walk, block: CountsBlock): ReadonlyArray<Lines>
  (block: CountsBlock): (walk: Walk) => ReadonlyArray<Lines>
} = dual(2, (walk: Walk, block: Extract<Block, { readonly _tag: "Counts" }>): ReadonlyArray<Lines> => {
  const { ctx } = walk
  const visible = visibleCountersOf(block)
  const total = totalOf(block)
  const label = block.label === undefined ? "" : Str.trim(inlineMd(block.label, ctx, "line"))
  const qualifier = block.qualifier === undefined ? "" : Str.trim(inlineMd(block.qualifier, ctx, "line"))
  const duration = block.durationMs === undefined ? "" : Fmt.duration(block.durationMs)
  const suffix = block.suffix === undefined ? "" : Str.trim(inlineMd(block.suffix, ctx, "line"))
  const name: {
    (counter: (typeof visible)[number], count?: number): string
    (count?: number): (counter: (typeof visible)[number]) => string
  } = dual(
    (args) => P.isObjectKeyword(args[0]),
    (counter: (typeof visible)[number], count?: number): string =>
      escapeText(Str.replace(/\r\n|\r|\n/g, " ")(sanitize(counterLabel(counter, count))))
  )
  // A share headline's label reads by the total it is a share of: "1/3 repos".
  const headlineName: {
    (counter: (typeof visible)[number], index: number): string
    (index: number): (counter: (typeof visible)[number]) => string
  } = dual(2, (counter: (typeof visible)[number], index: number): string =>
    index === 0 && block.share !== false ? name(counter, total) : name(counter)
  )

  const parts = { block, visible, total, label, qualifier, duration, suffix, name, headlineName }
  return Match.value(block.layout).pipe(
    Match.when("row", () => countsRow(parts)),
    Match.when("columns", () => countsColumns(parts)),
    Match.orElse(() => countsInline(parts))
  )
})

/**
 * A heading's text with any closing run of `#` escaped, so a reader does not take it for the optional closing sequence.
 *
 * **Details**
 *
 * The text is already markdown: every backslash that came from the document was escaped as text, so a backslash can
 * never sit unescaped in front of the run.
 */
const headingText = (markdown: string): string => {
  const text = Str.trim(markdown)
  let start = text.length
  while (start > 0 && text[start - 1] === "#") start--
  return `${Str.slice(0, start)(text)}${Str.repeat(text.length - start)("\\#")}`
}

const WHITESPACE = /\s/

/**
 * A cell's text without the whitespace and `<br>` breaks at either edge, scanned from each end. A regex alternation
 * anchored only at the end retries from every position of an interior run, which is quadratic on a long one.
 */
const leadingCellSpace = (text: string, start: number, end: number): number => {
  if (start < end && WHITESPACE.test(Str.slice(start, start + 1)(text))) return 1
  return start + 4 <= end && Str.startsWith("<br>", start)(text) ? 4 : 0
}

const trailingCellSpace = (text: string, start: number, end: number): number => {
  if (end > start && WHITESPACE.test(Str.slice(end - 1, end)(text))) return 1
  return end - 4 >= start && Str.startsWith("<br>", end - 4)(text) ? 4 : 0
}

const trimCellEdges = (text: string): string => {
  let start = 0
  let end = text.length
  let step = leadingCellSpace(text, start, end)
  while (step > 0) {
    start += step
    step = leadingCellSpace(text, start, end)
  }
  step = trailingCellSpace(text, start, end)
  while (step > 0) {
    end -= step
    step = trailingCellSpace(text, start, end)
  }
  return Str.slice(start, end)(text)
}

/** A block as markdown. `compact` is set on a compact list's item: a section there joins its parts with no blank lines. */
const blockMd: {
  (walk: Walk, block: Block, depth: number, compact?: boolean): Lines
  (block: Block, depth: number, compact?: boolean): (walk: Walk) => Lines
} = dual(
  (args) => P.hasProperty(args[0], "ctx"),
  (walk: Walk, block: Block, depth: number, compact?: boolean): Lines => {
    const { ctx } = walk
    return Match.valueTags(block, {
      Heading: (block): Lines => [
        Str.trimEnd(`${Str.repeat(block.level)("#")} ${headingText(inlineMd(block.content, ctx, "line"))}`)
      ],
      Paragraph: (block): Lines => flowLines(inlineMd(block.content, ctx, "flow")),
      List: (block): Lines => {
        const cap = O.getOrUndefined(capOf(block.cap))
        // Annotations are skipped before the cap, so it counts what is shown, as in the other renderers.
        const listed = A.filter(block.items, (item) => !isAnnotation(item))
        const shown = cap === undefined ? listed : listed.slice(0, cap)
        const items = A.flatMap(shown, (item) => hang(blockMd(walk, item, depth, block.compact === true), "- ", "  "))
        const hidden = listed.length - shown.length
        return joinBlocks([items, hidden > 0 ? overflowMd(block.overflow, hidden, ctx) : []])
      },
      Table: (block): Lines => {
        const { columns, shown, hidden } = tableWindow(block)
        if (columns === 0) return []
        // A line break at the edge of a cell is not content: the cell is its trimmed text.
        const cell = (inlines: ReadonlyArray<Inline> | undefined): string =>
          inlines === undefined ? "" : trimCellEdges(inlineMd(inlines, ctx, "cell"))
        const header = A.makeBy(columns, (index) => cell(block.columns[index]?.header))
        const aligns = A.makeBy(columns, (index) => block.columns[index]?.align)
        const rows = A.map(shown, (row) => A.makeBy(columns, (index) => cell(row[index])))
        const overflow = hidden > 0 ? overflowMd(block.overflow, hidden, ctx) : []
        // No header text and no row shown, such as a counts table over zero projects: an empty table is noise, as in
        // the text renderers, which draw nothing for it.
        if (rows.length === 0 && A.every(header, (text) => text === "")) return overflow
        return joinBlocks([tableMd(header, aligns, rows), overflow])
      },
      Tree: (block): Lines => {
        const lines: Array<string> = []
        const visit: {
          (children: typeof block.root.children, indent: number): void
          (indent: number): (children: typeof block.root.children) => void
        } = dual(2, (children: typeof block.root.children, indent: number): void => {
          for (const child of children) {
            const label = flowLines(inlineMd(child.label, ctx, "line"))[0] ?? ""
            lines.push(Str.trimEnd(`${Str.repeat(indent)(" ")}- ${label}`))
            visit(child.children, indent + 2)
          }
        })
        visit(block.root.children, 0)
        return joinBlocks([flowLines(inlineMd(block.root.label, ctx, "line")), lines])
      },
      Collapsible: (block): Lines => {
        const title = htmlEscape(
          Str.replace(
            /\r\n|\r|\n/g,
            " "
          )(
            pipe(
              flatten(block.title, ctx),
              A.map((span) => span.text),
              A.join("")
            )
          )
        )
        const open = block.open === true ? " open" : ""
        // The HTML block ends at a blank line, so the body needs one before it and the close one after it.
        const body = joinBlocks(A.map(block.body, (child) => blockMd(walk, child, depth)))
        return [
          `<details${open}><summary>${title}</summary>`,
          "",
          ...(body.length === 0 ? [] : [...body, ""]),
          "</details>"
        ]
      },
      Callout: (block): Lines => {
        const body = joinBlocks(A.map(block.body, (child) => blockMd(walk, child, depth)))
        const first = block.body[0]
        const separate = first !== undefined && first._tag !== "Paragraph"
        const quoted = [`[!${Str.toUpperCase(block.kind)}]`, ...(separate ? [""] : []), ...body]
        return A.map(quoted, (line) => (line === "" ? ">" : `> ${line}`))
      },
      CodeBlock: (block): Lines => {
        const info = Str.replace(/`/g, "")(A.getUnsafe(pipe(sanitize(block.lang ?? ""), Str.trim, Str.split(/\s+/)), 0))
        return fenced(block.text === "" ? [] : textLines(block.text), info)
      },
      Diff: (block): Lines => {
        const cap = O.getOrUndefined(capOf(block.cap))
        const side: {
          (marker: string, text: string): Lines
          (text: string): (marker: string) => Lines
        } = dual(2, (marker: string, text: string): Lines => {
          const { shown, hidden } = textWindow(text, cap)
          return [
            ...A.map(shown, (line) => Str.trimEnd(`${marker} ${line}`)),
            ...(hidden > 0 ? [`  ${ctx.glyphs.ellipsis} ${hidden} more lines`] : [])
          ]
        })
        return fenced([...side("-", block.expected), ...side("+", block.received)], "diff")
      },
      Section: (block): Lines => {
        const level = Math.min(2 + depth, 6)
        const title =
          block.title === undefined
            ? []
            : [Str.trimEnd(`${Str.repeat(level)("#")} ${headingText(inlineMd(block.title, ctx, "line"))}`)]
        const parts = [title, ...A.map(block.children, (child) => blockMd(walk, child, depth + 1))]
        return compact === true ? joinTight(parts) : joinBlocks(parts)
      },
      Counts: (block): Lines => joinBlocks(countsMd(walk, block)),
      Verbatim: (block): Lines => {
        // Fenced, so the indentation survives: markdown would drop it from text, or read four spaces as code.
        const indent = Str.repeat(Math.max(0, Math.floor(block.indent ?? 0)))(" ")
        return fenced(block.text === "" ? [] : A.map(textLines(block.text), (line) => `${indent}${line}`), "")
      },
      Annotation: (): Lines => [],
      CountsTable: (block): Lines => blockMd(walk, countsTableOf(block), depth),
      Lines: (block): Lines => {
        // One paragraph, the entries kept apart by hard breaks, so a reader never runs them together. An empty entry
        // between two others is an empty line, a hard break of its own; at either end it has nothing to hold it.
        const entries = A.map(block.lines, (entry) => escapeLineStart(Str.trim(inlineMd(entry, ctx, "line"))))
        let first = 0
        let last = entries.length
        while (first < last && entries[first] === "") first++
        while (last > first && entries[last - 1] === "") last--
        const kept = entries.slice(first, last)
        return A.map(kept, (line, index) => (index < kept.length - 1 ? `${line}\\` : line))
      },
      Line: (block): Lines => flowLines(inlineMd(block.content, ctx, "line")),
      DiffText: (block): Lines => {
        const cap = O.getOrUndefined(capOf(block.cap))
        const lines = block.text === "" ? [] : textLines(block.text)
        const shown = cap === undefined ? lines : lines.slice(0, cap)
        const hidden = lines.length - shown.length
        return fenced([...shown, ...(hidden > 0 ? [`${ctx.glyphs.ellipsis} ${hidden} more lines`] : [])], "diff")
      }
    })
  }
)

/**
 * Render a document as GitHub-flavoured markdown.
 *
 * **Example** (Render a paragraph)
 *
 * ```ts
 * import { renderMarkdown } from "./renderMarkdown.ts"
 * import { Doc } from "../Doc.ts"
 * import { Render } from "../Render.ts"
 * const ctx = Render.contextOf({ audience: "human", color: "none" })
 * console.log(renderMarkdown([Doc.paragraph("Ready")], ctx)) // Ready
 * ```
 *
 * @internal
 * @category formatting
 * @since 0.0.0
 */
export const renderMarkdown: {
  (ctx: RenderContext.Encoded): (doc: Document) => string
  (doc: Document, ctx: RenderContext.Encoded): string
} = dual(2, (doc: Document, ctx: RenderContext.Encoded): string =>
  A.join(joinBlocks(A.map(doc, (block) => blockMd({ ctx }, block, 0))), "\n")
)
