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

type Mode = "flow" | "cell" | "line"
type Overflow = ((hidden: number) => ReadonlyArray<Inline>) | undefined
type Aligns = ReadonlyArray<"left" | "right" | "center" | undefined>
type Rows = ReadonlyArray<ReadonlyArray<string>>
type CountsBlock = Extract<Block, { readonly _tag: "Counts" }>

const BREAK = "\u0000"

const escapeText = (text: string): string =>
  pipe(
    text,
    Str.replace(/[\\`!*_[\]<>&~|]/g, "\\$&"),
    Str.replace(/(?<=[a-z0-9+.-]):(?=\/\/)/gi, "\\:"),
    Str.replace(/\b(www)\./gi, "$1\\.")
  )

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

const pipeAfterOddBackslashes = (text: string): boolean => {
  let run = 0
  for (const ch of text) {
    if (ch === "|" && run % 2 === 1) return true
    run = ch === "\\" ? run + 1 : 0
  }
  return false
}

const codeSpan: {
  (text: string, mode: Mode): string
  (mode: Mode): (text: string) => string
} = dual(2, (text: string, mode: Mode): string => {
  const flat = Str.replace(/\r\n|\r|\n/g, " ")(text)
  if (mode === "cell" && pipeAfterOddBackslashes(flat)) return `<code>${escapeText(flat)}</code>`
  const longest = Math.max(0, ...A.map([...Str.matchAll(/`+/g)(flat)], (run) => run[0].length))
  const fence = Str.repeat(longest + 1)("`")
  const padded = /^`|`$/.test(flat) || (/^ .* $/.test(flat) && Str.trim(flat) !== "") || flat === ""
  // hazard: Escaping backslashes inside code spans changes the displayed source.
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

const repositoryUrl = (
  target: Extract<LinkTargetInput, { readonly file: string }>,
  ctx: RenderContext.Encoded,
  base: string
): string | undefined => {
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
  if (!Str.startsWith("/")(target.file) && !DRIVE.test(target.file)) return undefined
  const path = fileUrlPath(target.file)
  return O.getOrUndefined(O.map(path, (value) => `file://${value}`))
})

const destination = (raw: string): string => {
  const url = pipe(raw, Str.replace(/&/g, "&amp;"), Str.replace(/\|/g, "%7C"), Str.replace(/`/g, "%60"))
  return /^[^\s()<>\\]*$/.test(url)
    ? url
    : `<${pipe(url, Str.replace(/[\r\n]/g, ""), Str.replace(/\\/g, "\\\\"), Str.replace(/</g, "%3C"), Str.replace(/>/g, "%3E"))}>`
}

const emphasizeBody = (body: string, strong: boolean, em: boolean): string => {
  const lead = Str.slice(0, body.length - Str.trimStart(body).length)(body)
  const core = pipe(body, Str.slice(lead.length), Str.trimEnd)
  const trail = Str.slice(lead.length + core.length)(body)
  if ((!strong && !em) || core === "") {
    return body
  }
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

const endsText = (line: string): boolean =>
  line !== "" && !/^(?:#{1,6}(?:\s|$)|`{3,}|~{3,}|\||>|[-+*] |\d+[.)] |<)/.test(line)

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
      : [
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

const headingText = (markdown: string): string => {
  const text = Str.trim(markdown)
  let start = text.length
  while (start > 0 && text[start - 1] === "#") start--
  return `${Str.slice(0, start)(text)}${Str.repeat(text.length - start)("\\#")}`
}

const WHITESPACE = /\s/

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
        const listed = A.filter(block.items, (item) => !isAnnotation(item))
        const shown = cap === undefined ? listed : listed.slice(0, cap)
        const items = A.flatMap(shown, (item) => hang(blockMd(walk, item, depth, block.compact === true), "- ", "  "))
        const hidden = listed.length - shown.length
        return joinBlocks([items, hidden > 0 ? overflowMd(block.overflow, hidden, ctx) : []])
      },
      Table: (block): Lines => {
        const { columns, shown, hidden } = tableWindow(block)
        if (columns === 0) return []
        const cell = (inlines: ReadonlyArray<Inline> | undefined): string =>
          inlines === undefined ? "" : trimCellEdges(inlineMd(inlines, ctx, "cell"))
        const header = A.makeBy(columns, (index) => cell(block.columns[index]?.header))
        const aligns = A.makeBy(columns, (index) => block.columns[index]?.align)
        const rows = A.map(shown, (row) => A.makeBy(columns, (index) => cell(row[index])))
        const overflow = hidden > 0 ? overflowMd(block.overflow, hidden, ctx) : []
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
        const indent = Str.repeat(Math.max(0, Math.floor(block.indent ?? 0)))(" ")
        return fenced(block.text === "" ? [] : A.map(textLines(block.text), (line) => `${indent}${line}`), "")
      },
      Annotation: (): Lines => [],
      CountsTable: (block): Lines => blockMd(walk, countsTableOf(block), depth),
      Lines: (block): Lines => {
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
 * ```ts import.meta.vitest name="Render a paragraph"
 * import { renderMarkdown } from "./renderMarkdown.ts"
 * import { Doc } from "@beep/cli-kit/Doc"
 * import { Render } from "@beep/cli-kit/Render"
 * const ctx = Render.contextOf({ audience: "human", color: "none" })
 * renderMarkdown([Doc.paragraph("Ready")], ctx) // => "Ready"
 * ```
 *
 * @category formatting
 */
export const renderMarkdown: {
  (ctx: RenderContext.Encoded): (doc: Document) => string
  (doc: Document, ctx: RenderContext.Encoded): string
} = dual(2, (doc: Document, ctx: RenderContext.Encoded): string =>
  A.join(joinBlocks(A.map(doc, (block) => blockMd({ ctx }, block, 0))), "\n")
)
