import { summaryTable } from "@beep/repo-cli/commands/Ci/internal/SummaryTable";
import { markdownBlocks } from "@beep/repo-cli/test/SharedInternals";
import { describe, expect, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const Cell = S.String.check(S.isPattern(/^[a-z|\\` \n\r*_<>]{0,16}$/u));

describe("GitHub summary tables", () => {
  it.effect.prop(
    "GFM reads one row per job and one cell per header",
    [Arbitrary.schema(S.Array(S.Tuple([Cell, Cell])))],
    ([rows]) =>
      Effect.sync(() => {
        const blocks = markdownBlocks(summaryTable(["Job", "Id"], rows));
        expect(blocks).toHaveLength(1);
        const table = blocks[0];
        if (table?.type !== "table") throw new Error("Expected a GFM table");
        expect(table.children).toHaveLength(rows.length + 1);
        for (const row of table.children) expect(row.children).toHaveLength(2);
      })
  );
  it("keeps headers and job text on one row for every line ending", () => {
    for (const ending of ["\r", "\r\n", "\n"]) {
      expect(summaryTable([`a${ending}b`, "Id"], [[`x${ending}y`, "1"]])).toBe(
        "| a<br>b | Id |\n| --- | --- |\n| x<br>y | 1 |"
      );
    }
  });
  it("escapes only pipes after an even number of backslashes", () => {
    for (let n = 0; n < 8; n++) {
      const prefix = Str.repeat(n)("\\");
      expect(summaryTable(["a||b"], [[`${prefix}|x`]])).toBe(
        `| a\\|\\|b |\n| --- |\n| ${prefix}${n % 2 === 0 ? "\\" : ""}|x |`
      );
    }
  });
  it("keeps inline Markdown and pads or truncates to the header width", () => {
    expect(summaryTable(["Job", "Id"], [["[build](url) **ok**"], ["test", "2", "extra"]])).toBe(
      "| Job | Id |\n| --- | --- |\n| [build](url) **ok** |  |\n| test | 2 |"
    );
    expect(summaryTable([], [])).toBe("|  |\n| --- |");
  });
});
