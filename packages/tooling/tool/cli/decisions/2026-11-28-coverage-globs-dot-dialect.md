---
title: Quality path globs compile in the dot dialect
date: 2026-11-28
reversal: Drop the three options objects to `GlobPatternOptions.make({})` and re-check every selector, owner and exclude pattern against the minimatch defaults.
governs:
  - src/commands/Quality/Tasks.ts#coverageSelectorGlob
  - src/commands/Quality/internal/CoverageScope.ts#fixtureOwnerGlob
  - src/commands/Quality/internal/JSDocDocumentationInventory.ts#excludeGlob
enforcedBy: []
---

Coverage selectors, coverage fixture owner patterns and `docgen.json` exclude patterns compile with `GlobPatternOptions` set to `dot: true, nonegate: true, nocomment: true`: `*` matches a dot-leading segment, and a leading `!` or `#` is a literal character.

Rejected: the minimatch defaults, under which `*` stops matching a dot-leading segment and a leading `!` or `#` becomes negation or a comment.

Hazard: `?`, `[..]`, `{a,b}`, `+(..)`, `\` and an in-segment `**` (`src/**.ts`) are minimatch magic under these options; no live pattern uses them.
