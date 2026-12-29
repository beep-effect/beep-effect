# Great Deletion - Sources And Provenance

- **Origin:** a grilling session with the operator on 2026-12-24. There is no
  source exploration.
- **Survey:** a read-only sweep of the repository on 2026-12-24 at
  `adae1f87acf` and `b72b7e5fbe3`: 28 area reports, five refuting passes and
  one completeness check. Import reachability came from a parsed workspace
  graph, not from a build.

## How Far To Trust It

- Nothing was built, typechecked or tested. Treat every count as an estimate
  and every "nothing imports this" as a claim to re-check on current `main`.
- Path and name references that no import shows were found by text search. The
  known ones are under Known Traps in [`PLAN.md`](../PLAN.md).
- The raw reports name private hosts, accounts and local paths, so they are not
  committed. The orchestrating workstation keeps them.

## Not Checked

- Whether the attorney uses the desktop extension day to day.
- Whether the candor and legal-position tables hold rows anywhere.
- How coverage and heavy lanes behave once there are no labs.

## Parser Comparison

The first survey left open whether any library parser matches the in-house ones
on their fixtures. A study on 2026-12-25 at `c00b9b1192f` compared them. The
table shows the replacements that were chosen. None of these matches on every
fixture. The rulings ask for the same results on the repository's own files
instead.

| Format | Replacement | Our own files | Fixtures |
| --- | --- | --- | --- |
| YAML | `effect/encoding/Yaml` | 61 of 61 files; 471 of 471 frontmatter blocks when the final newline is kept | 301 of 402 |
| TOML | `effect/encoding/Toml` | 15 of 15 files | 680 of 681 accepted or rejected alike, with strict UTF-8 |
| JSONC | `effect/encoding/Jsonc` | 820 of 820 files | 49 of 51, and all 14 golden digests |
| Glob | `effect/Glob` | 925 of 1,133 patterns; the other 208 start with `!` or `./` | 8,786 of 10,043 |
| SemVer | `effect/SemVer`, `effect/SemVerRange` | 521 of 521 versions; 773 of 783 ranges, and Effect alone accepts the other 10 | 46 of 46 range checks; 9 of 12 version bumps |
| Markdown | `mdast-util-from-markdown` with GFM | the same headings and code fences in 1,279 of 1,279 files; the same tree in 1,275, leaving out positions and line breaks in inline code | 627 of 652 CommonMark trees; 25 of 52 GFM trees |
| npm-spec | none chosen; `npm-package-arg` was tried | not compared | 13 of 18 |

- Two libraries that were not chosen for reading did match their fixtures.
  `minimatch` 10.2.6 gave all 10,043 glob results, and `jsonc-parser` gave all
  51 JSONC results.
- Editing YAML: replacing only the value, at the position the `yaml` library
  reports, gave the in-house result for 578 of 578 values. Letting the library
  write the whole file gave it for 128.
- Editing JSON: `jsonc-parser` 3.3.1 was compared with the in-house editors on
  1,555 of 1,582 tracked JSON files at `1e34eea7345`. The formatter matched in
  3,110 of 3,110 runs. The formatted editor matched in 79,024 of 79,591 edits.
  The other 567 delete the last item of a list.
- To repeat it, extend the tracked test
  [`JsoncParserOracle.test.ts`](https://github.com/beep-effect/beep-effect/blob/1e34eea73456b1c1b5187bd5b62f47dc96dc7f4c/packages/foundation/modeling/jsonc/test/JsoncParserOracle.test.ts),
  which holds both editors to the same bytes on its own samples and records the
  deletion bug below. For each file, take up to six values, objects and lists
  spread over the file, or three above 200,000 characters. Replace, add, insert
  and delete there with the same path, value and two-space formatting in both
  editors, then compare the bytes. Of the 27 files left out, 24 do not parse,
  one is about 4 MB and two are very long single lines.
- In 485 of those 567 the library was wrong: 466 broken files and 19 wrong
  values. This happens when `]` directly follows the item, so `[1, 23]` becomes
  `[13]`. The preview `4.0.0-next.2` made no such error. `DeletePackage` is the
  only command found that deletes a list item. The root `package.json` keeps one
  item per line and is not affected.
- The minimal editor, `JsoncModifier.modify`, uses another algorithm. The library
  matched it for the edits its two callers make, when given the file's
  indentation. Other edits often differ in layout.
- The glob patterns came from quoted strings in the code, so some may not be
  globs.
- The Markdown comparison used `mdast-util-from-markdown` 2.1.0. The lockfile
  holds 2.0.3.
- The packages' own test suites were not run against the replacements.

## External Pattern

| Source | What we take |
| --- | --- |
| inventory-import (operator's private repository) | the `contract`, `domain`, `host` context layout and its smaller CLI |
