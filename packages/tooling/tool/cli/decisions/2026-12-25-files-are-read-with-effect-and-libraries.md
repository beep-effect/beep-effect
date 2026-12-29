---
title: Files are read with Effect and libraries, not with parsers of our own
date: 2026-12-25
reversal: Name another library for a format in a new decision, then move its readers.
governs:
  - src/internal/markdown/MarkdownNodes.ts#markdownBlocks
enforcedBy: []
---

Benjamin ruled that the home-made parsers for YAML, Markdown, TOML, JSONC, globs and versions go. New code does not add one.

- Reading: `effect/encoding/Yaml`, `effect/encoding/Toml`, `effect/encoding/Jsonc`, `effect/Glob`, `effect/SemVer` and `effect/SemVerRange`.
- Changing a file in place: `yaml` and `jsonc-parser`. Edit YAML by position. Never let the library write the whole file again, because that changes other lines.
- Markdown: `mdast-util-from-markdown` and `mdast-util-gfm`.

The fingerprint code in `@beep/jsonc` stays, because `@beep/text` makes its occurrence ids with it.
Rejected: one dedicated library for each format, and a reader of our own over the tokens of `micromark`.
