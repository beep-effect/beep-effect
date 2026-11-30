import * as NodeModule from "node:module";
import { extractEffectTsgoReadmeRuleNamesForTesting } from "@beep/repo-cli/commands/Quality/Quality.command";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import { XMLParser } from "fast-xml-parser";

const startMarker = "<!-- diagnostics-table:start -->";
const endMarker = "<!-- diagnostics-table:end -->";

const cellCode = (cell: unknown): O.Option<string> => {
  if (!P.isObject(cell)) return O.none();
  const direct = "code" in cell ? cell.code : undefined;
  if (P.isString(direct)) return O.some(direct);
  const linked = "a" in cell && P.isObject(cell.a) && "code" in cell.a ? cell.a.code : undefined;
  return P.isString(linked) ? O.some(linked) : O.none();
};

const ruleNamesWithFastXmlParser = (readme: string): ReadonlyArray<string> => {
  const start = O.getOrElse(Str.indexOf(startMarker)(readme), () => -1);
  const end = O.getOrElse(Str.indexOf(endMarker)(readme), () => -1);
  if (start === -1 || end <= start) return [];
  const parsed = new XMLParser({ ignoreAttributes: false, trimValues: true }).parse(
    `<root>${Str.slice(start + startMarker.length, end)(readme)}</root>`
  );
  const rows: unknown = parsed?.root?.table?.tbody?.tr;
  if (!A.isArray(rows)) return [];
  return A.sort(
    A.dedupe(
      A.flatMap(rows, (row: unknown) => {
        const cells: unknown = P.isObject(row) && "td" in row ? row.td : undefined;
        if (!A.isArray(cells)) return [];
        const description: unknown = cells[1];
        if (P.isString(description) && Str.startsWith("Deprecated:")(description)) return [];
        return O.match(cellCode(cells[0]), { onNone: () => [], onSome: A.of });
      })
    ),
    Order.String
  );
};

const table = (rows: ReadonlyArray<string>) =>
  A.join(
    [startMarker, "<table><thead><tr><th>Rule</th></tr></thead><tbody>", ...rows, "</tbody></table>", endMarker],
    "\n"
  );

const installedReadme = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = NodeModule.createRequire(import.meta.url).resolve("@effect/tsgo/package.json");
  return yield* fs.readFileString(path.join(path.dirname(manifest), "README.md"));
});

const readmes: ReadonlyArray<readonly [string, string]> = [
  [
    "bare and linked rule cells",
    table([
      `<tr><td colspan="2"><strong>Correctness</strong> <em>Wrong code.</em></td></tr>`,
      `<tr><td><code>floatingEffect</code></td><td>Detects floating Effects</td></tr>`,
      `<tr><td><a href="https://example.test/rule.md"><code>missingEffectError</code></a></td><td>Detects &#39;errors&#39;</td></tr>`,
      `<tr><td><code>oldRule</code></td><td>Deprecated: use floatingEffect</td></tr>`,
      `<tr><td><code>floatingEffect</code></td><td>Repeated row</td></tr>`,
    ]),
  ],
  ["a single row", table([`<tr><td><code>onlyRule</code></td><td>Only</td></tr>`])],
  ["no table", "# README without a table"],
];

describe("Effect tsgo README rule names differential against fast-xml-parser", () => {
  it.each(readmes)("reads %s as fast-xml-parser did", (_, readme) => {
    expect(extractEffectTsgoReadmeRuleNamesForTesting(readme)).toStrictEqual(ruleNamesWithFastXmlParser(readme));
  });
});

it.layer(NodeServices.layer)("the installed Effect tsgo README", (it) => {
  it.effect("reads the installed @effect/tsgo README as fast-xml-parser did", () =>
    Effect.map(installedReadme, (readme) => {
      const ruleNames = extractEffectTsgoReadmeRuleNamesForTesting(readme);
      expect(ruleNames).toStrictEqual(ruleNamesWithFastXmlParser(readme));
      expect(A.length(ruleNames)).toBeGreaterThan(10);
    })
  );
});
