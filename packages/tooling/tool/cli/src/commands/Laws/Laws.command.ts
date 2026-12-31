/**
 * Effect governance command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError"
import { printCommandJson } from "@beep/repo-cli-kit/cli/Json"
import { printLines } from "@beep/repo-cli-kit/cli/Printer"

import { ConflictMarkersExecutionError } from "./Laws.errors.ts"
import { PrivateHomePathsOptions } from "./PrivateHomePaths.model.ts"
import { formatPrivateHomePathFinding, runPrivateHomePaths } from "./PrivateHomePaths.ts"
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

const marker = /^(?:<{7} |[|]{7} |={7}$|>{7} )/mu
const fenceLine = /^ {0,3}(`{3,}|~{3,})(.*)$/u
const nextFence = (current: string, text: string): string => {
  const [, delimiter = "", info = ""] = fenceLine.exec(text) ?? []
  if (current !== "") return Str.startsWith(current)(delimiter) && Str.trim(info) === "" ? "" : current
  return Str.startsWith("`")(delimiter) && Str.includes("`")(info) ? "" : delimiter
}

const markdownMarkers = () => {
  let fence = ""
  let open = false
  return (text: string): boolean => {
    fence = nextFence(fence, text)
    if (fence !== "" || !marker.test(text)) return false
    if (text === "=======") return open
    if (Str.startsWith("<")(text)) open = true
    if (Str.startsWith(">")(text)) open = false
    return true
  }
}

const MarkerFinding = S.Struct({ file: S.String, line: S.Int })
const scanMarkers = (file: string, content: string): ReadonlyArray<typeof MarkerFinding.Type> => {
  if (!marker.test(content)) return []
  const isMarker = /\.mdx?$/iu.test(file) ? markdownMarkers() : (text: string) => marker.test(text)
  const findings: Array<typeof MarkerFinding.Type> = []
  let line = 0
  for (const text of Str.split(/\r?\n/u)(content)) {
    line += 1
    if (!isMarker(text)) continue
    findings.push(MarkerFinding.make({ file, line }))
  }
  return findings
}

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
    "- bun run beep laws conflict-markers --check",
    "- bun run beep laws private-home-paths --check"
  ])
).pipe(
  Command.withDescription("Effect governance validation and migration commands"),
  Command.withSubcommands([lawsConflictMarkersCommand, lawsPrivateHomePathsCommand])
) as Command.Command<"laws", {}, {}, never, never>
