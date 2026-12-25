---
title: "How the parser phase runs"
date: 2026-12-25
kind: checkpoint
reversal: "Replace this order with a new checkpoint before P8 starts"
---

P8 has not started. Seven rulings of this date settle what replaces the parsers,
and `research/SOURCES.md` holds the figures behind them. The order of work:

1. List the parser users that P7 left. Delete each parser package that has none.
2. Split the fingerprint code from the JSONC parser. All 14 golden digests stay
   the same.
3. Move the readers to Effect: JSONC, TOML, SemVer, glob, then YAML. Keep the
   final newline when cutting frontmatter out of a file. Write down the glob
   differences for patterns that start with `!` or `./`.
4. Move the editors to `jsonc-parser` and `yaml`. Edit YAML by position. Never let
   the library write the whole file again, because that changes other lines.
5. Move the Markdown readers to the mdast packages. Then delete `@beep/md` and
   `@beep/markdown`.
6. Settle npm-spec. Then delete the old packages with their fixture suites.

Edits made with `jsonc-parser` have not been compared with the in-house editor.
Step 4 does that before it moves the first caller.
