# github-reporting — upstream knowledge bundle (verbatim)

Provenance: ~/YeeBois/references/effect/effected @ af7566a9da2eff169cb74955efcc5ede1e5de9f8; files listed below.
Relative `okf/...` links refer to that checkout. Content is carried verbatim,
without the passages on modules this package does not carry; port decisions live in README.md → Port notes, not here.

This is the reporting interface document of upstream `@effected/github-actions`
(`okf/interfaces/actions-reporting.md`), kept beside the reporting suite it describes. The
rest of that package's bundle is in `packages/drivers/github-actions/KNOWLEDGE.md`.

Upstream paths map onto this package as follows: `packages/github-actions/src/GitHubMarkdown.ts`
is `src/` here and its `__test__/` suites are `test/` here. `@effected/github-reporting` does
not exist upstream; the suite was part of `@effected/github-actions`. Where the text says
"this package", read `@beep/github-reporting`; `markdown` is `@beep/markdown`.
Run `bun run test` and `bun run check` in this directory, or
`bun run beep quality package-verify @beep/github-reporting` from the repo root.

---
<!-- okf/interfaces/actions-reporting.md -->
---
type: Interface
title: actions-reporting
description: GitHubMarkdown — the writer for the surfaces an action reports progress into.
status: stable
kind: api
resource: ../../packages/github-actions/src
tags:
  - architecture
  - dx
generated:
  by: "okfit/claude-code"
  at: 2026-09-22T01:21:07Z
  body_sha256: ccef981ebe664a6beecefcbbfc4a6a6ce7e37a38f62e3dd6dab98dba7187c2c6
verified:
  - by: human:spencer
    at: 2026-09-24T00:12:29.767Z
---

# actions-reporting

## Contract

### `GitHubMarkdown` — the writer

A fluent writer for GitHub's surfaces (tables, headings, links, code,
lists, collapsible sections, raw passthrough). Every member takes
pre-rendered markdown and returns a string, so compositions read as plain
string assembly — the writer owns the structure. This deletes the defect
where joining strings corrupts a table when a cell contains a pipe: a
cell's pipes are escaped, a fence inside a code block widens the fence,
and a URL with spaces is bracketed. The serializer's only failure is a
nesting-depth guard that is unreachable from this writer, because every
member wraps pre-rendered markdown in exactly one passthrough node, so a
composition nests strings, not trees — pinned by tests that nest the
writer's own output a thousand deep. `tableFor` requires a `format`
option for any non-string-encoded field rather than defaulting to
stringification; the serializer's impossible arm is a defect, not a
fallback.

## Stability

`GitHubMarkdown` is the contract surface.
