/**
 * GitHub job summary formatting.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import { dual, flow } from "effect/Function";
import * as Str from "effect/String";

const escapeCell = flow(Str.replaceAll(/\r\n?|\n/g, "<br>"), Str.replaceAll(/(?<!\\)((?:\\\\)*)\|/g, "$1\\|"));

/**
 * Render a fixed-width GitHub table from Markdown cells.
 *
 * **Example** (Render a job)
 *
 * ```ts
 * import { summaryTable } from "@beep/repo-cli/commands/Ci/internal/SummaryTable"
 *
 * console.log(summaryTable(["Job"], [["build"]]))
 * ```
 *
 * @param headers - Column names that determine the row width.
 * @param rows - Markdown cells for each data row.
 * @returns A table with one line per row.
 * @category formatting
 * @since 0.0.0
 */
export const summaryTable: {
  (headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string;
  (rows: ReadonlyArray<ReadonlyArray<string>>): (headers: ReadonlyArray<string>) => string;
} = dual(2, (headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string => {
  const row = (cells: ReadonlyArray<string>) =>
    `| ${A.join(
      A.map(headers, (_, index) => escapeCell(cells[index] ?? "")),
      " | "
    )} |`;
  return A.join(
    [
      row(headers),
      `| ${A.join(
        A.makeBy(Math.max(1, headers.length), () => "---"),
        " | "
      )} |`,
      ...A.map(rows, row),
    ],
    "\n"
  );
});
