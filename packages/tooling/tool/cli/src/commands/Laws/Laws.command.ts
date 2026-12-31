/**
 * Effect governance command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError"
import { printCommandJson } from "@beep/repo-cli-kit/cli/Json"
import { printLines } from "@beep/repo-cli-kit/cli/Printer"

import { flattenNodes, markdownBlocks, mdxBlocks } from "../../internal/markdown/MarkdownNodes.ts"
import { ConflictMarkersExecutionError } from "./Laws.errors.ts"
import { PrivateHomePathsOptions } from "./PrivateHomePaths.model.ts"
import { formatPrivateHomePathFinding, runPrivateHomePaths } from "./PrivateHomePaths.ts"
import { discardedNestedEffects } from "./internal/DiscardedNestedEffect.ts"
import { messageGitErrorAdapter, scanTrackedTextFiles } from "./internal/TrackedTextFiles.ts"

const lawCheckFlags = (checkDescription: string) => ({
  check: Flag.Boolean("check").pipe(Flag.withDefault(false), Flag.withDescription(checkDescription)),
  json: Flag.Boolean("json").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Emit the complete law summary as schema-shaped JSON")
  )
})

const reportLawSummary = Effect.fn("reportLawSummary")(function* (options: {
  readonly prefix: string
  readonly check: boolean
  readonly json: boolean
  readonly summary: unknown
  readonly counters: ReadonlyArray<readonly [name: string, value: number]>
  readonly findings: ReadonlyArray<string>
}) {
  if (options.json) {
    return yield* printCommandJson(options.summary)
  }
  yield* Console.log(`[${options.prefix}] mode=${options.check ? "check" : "report"}`)
  yield* Effect.forEach(options.counters, ([name, value]) => Console.log(`[${options.prefix}] ${name}=${value}`), {
    concurrency: 1,
    discard: true
  })
  yield* Console.log(`[${options.prefix}] findings=${options.findings.length}`)
  yield* Effect.forEach(options.findings, (line) => Console.log(line), { concurrency: 1, discard: true })
})

const marker = /^(?:<{7,} |[|]{7,} |={7,}$|>{7,} )/mu
const exampleRanges = (file: string, content: string) =>
  /\.mdx?$/iu.test(file)
    ? A.flatMap(flattenNodes(/\.mdx$/iu.test(file) ? mdxBlocks(content) : markdownBlocks(content)), (node) =>
        node.type === "code" && node.position !== undefined ? [node.position] : []
      )
    : []

const MarkerFinding = S.Struct({ file: S.String, line: S.Int })
const collectMarker = (file: string, findings: Array<typeof MarkerFinding.Type>) => {
  let width = 0
  let separator = 0
  const recordSeparator = (text: string, line: number) => {
    if (text.length === 7 && (width === 7 || !/\.mdx?$/iu.test(file))) findings.push(MarkerFinding.make({ file, line }))
    else if (text.length === width) separator = line
  }
  return (text: string, line: number) => {
    if (Str.startsWith("=")(text)) return recordSeparator(text, line)
    if (Str.startsWith("<")(text)) {
      width = O.getOrThrow(Str.indexOf(" ")(text))
      separator = 0
    }
    if (Str.startsWith(">")(text)) {
      if (separator > 0 && width === O.getOrThrow(Str.indexOf(" ")(text)))
        findings.push(MarkerFinding.make({ file, line: separator }))
      width = 0
      separator = 0
    }
    findings.push(MarkerFinding.make({ file, line }))
  }
}

const scanMarkers = (file: string, content: string): ReadonlyArray<typeof MarkerFinding.Type> => {
  if (!marker.test(content)) return []
  const examples = exampleRanges(file, content)
  const findings: Array<typeof MarkerFinding.Type> = []
  const collect = collectMarker(file, findings)
  let line = 0
  for (const text of Str.split(/\r?\n/u)(content)) {
    line += 1
    if (!marker.test(text) || A.some(examples, ({ start, end }) => start.line <= line && line <= end.line)) continue
    collect(text, line)
  }
  return findings
}

const discardedCommand = Command.make(
  "discarded-nested-effect",
  lawCheckFlags("Fail when a sync thunk constructs work that as or asVoid immediately discards"),
  Effect.fn(function* ({ check, json }) {
    const result = yield* discardedNestedEffects(process.cwd())
    const strictFailure = check && result.findings.length > 0
    yield* reportLawSummary({
      prefix: "discarded-nested-effect",
      check,
      json,
      summary: { ...result, strictFailure },
      counters: [
        ["scanned_files", result.scannedFiles],
        ["typed_files", result.typedFiles]
      ],
      findings: A.map(
        result.findings,
        ({ file, line, column, endLine, endColumn }) =>
          `${file}:${line}:${column}-${endLine}:${endColumn} no-discarded-nested-effect  Compose the inner Effect directly or use Effect.suspend instead of Effect.sync.`
      )
    })
    if (strictFailure) return yield* failWithReportedExit("discarded-nested-effect: check failed.")
  })
).pipe(Command.withDescription("Find immediately discarded Effect.sync work"))

const lawsConflictMarkersCommand = Command.make(
  "conflict-markers",
  lawCheckFlags("Fail on unresolved merge markers in tracked text outside Markdown code fences"),
  Effect.fn(function* ({ check, json }) {
    const result = yield* scanTrackedTextFiles({
      cwd: process.cwd(),
      gitErrors: messageGitErrorAdapter(ConflictMarkersExecutionError.new),
      mapError: ConflictMarkersExecutionError.mapError,
      scan: scanMarkers
    })
    const strictFailure = check && A.length(result.findings) > 0
    yield* reportLawSummary({
      prefix: "conflict-markers",
      check,
      json,
      summary: { ...result, strictFailure },
      counters: [["scanned_files", result.scannedFiles]],
      findings: A.map(
        result.findings,
        ({ file, line }) => `${file}:${line}: resolve the merge conflict and remove its markers`
      )
    })
    if (strictFailure) return yield* failWithReportedExit("conflict-markers: check failed.")
  })
).pipe(Command.withDescription("Locate unresolved merge markers in tracked text"))

const lawsPrivateHomePathsCommand = Command.make(
  "private-home-paths",
  lawCheckFlags("Fail when any git-tracked text file records an absolute home path of a non-placeholder user"),
  Effect.fn(function* ({ check, json }) {
    const summary = yield* runPrivateHomePaths(PrivateHomePathsOptions.make({ cwd: process.cwd(), strictCheck: check }))

    yield* reportLawSummary({
      prefix: "effect-governance-private-home-paths",
      check,
      json,
      summary,
      counters: [
        ["scanned_files", summary.scannedFiles],
        ["exempt_files", summary.exemptFiles],
        ["skipped_exemptions", A.length(summary.skippedExemptions)]
      ],
      findings: A.map(summary.findings, formatPrivateHomePathFinding)
    })
    if (!json) {
      yield* Effect.forEach(
        summary.skippedExemptions,
        (file) =>
          Console.log(
            `[effect-governance-private-home-paths] skipped ${file}: its packet is absent from this checkout`
          ),
        { concurrency: 1, discard: true }
      )
    }

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-private-home-paths: check failed.")
    }
  })
).pipe(Command.withDescription("Check git-tracked text files for absolute home paths; record them relative to ~"))

/**
 * Laws command group.
 *
 * **Example** (Reference the laws command group)
 *
 * ```ts
 * console.log("lawsCommand")
 * ```
 *
 * @category utilities
 */
export const lawsCommand = Command.make("laws", {}, () =>
  printLines([
    "Effect governance commands:",
    "- bun run beep laws discarded-nested-effect --check",
    "- bun run beep laws conflict-markers --check",
    "- bun run beep laws private-home-paths --check"
  ])
).pipe(
  Command.withDescription("Effect governance validation and migration commands"),
  Command.withSubcommands([discardedCommand, lawsConflictMarkersCommand, lawsPrivateHomePathsCommand])
) as Command.Command<"laws", {}, {}, never, never>
