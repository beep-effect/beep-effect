/**
 * GitHub job summary formatting.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array"
import { dual, flow } from "effect/Function"
import * as Str from "effect/String"

const escapeCell = flow(Str.replaceAll(/\r\n?|\n/g, "<br>"), Str.replaceAll(/(?<!\\)((?:\\\\)*)\|/g, "$1\\|"))

/**
 * Render a fixed-width GitHub table from Markdown cells.
 *
 * - `headers` — Column names that determine the row width.
 * - `rows` — Markdown cells for each data row.
 * - Result — A table with one line per row.
 *
 * **Example** (Render a job)
 *
 * ```ts
 * import { summaryTable } from "./SummaryTable.ts"
 *
 * console.log(summaryTable(["Job"], [["build"]]))
 * ```
 *
 * @category formatting
 */
export const summaryTable: {
  (headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string
  (rows: ReadonlyArray<ReadonlyArray<string>>): (headers: ReadonlyArray<string>) => string
} = dual(2, (headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string => {
  const row = (cells: ReadonlyArray<string>) =>
    `| ${A.join(
      A.map(headers, (_, index) => escapeCell(cells[index] ?? "")),
      " | "
    )} |`
  return A.join(
    [
      row(headers),
      `| ${A.join(
        A.makeBy(Math.max(1, headers.length), () => "---"),
        " | "
      )} |`,
      ...A.map(rows, row)
    ],
    "\n"
  )
})
