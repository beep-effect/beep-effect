---
title: Quality path globs match with effect/Glob in the dot dialect
date: 2026-11-28
reversal: "Compile the three patterns with `@beep/glob` `GlobPattern.compileResult` and `GlobPatternOptions.make({ dot: true, nonegate: true, nocomment: true })` again, restoring the failure branches."
governs:
  - src/commands/Quality/Tasks.ts#coverageSelectorGlob
  - src/commands/Quality/internal/CoverageScope.ts#fixtureOwnerGlob
  - src/commands/Quality/internal/JSDocDocumentationInventory.ts#excludeGlob
enforcedBy: []
---

Coverage selectors, coverage fixture owner patterns and `docgen.json` exclude patterns are `effect/Glob` patterns made with `{ dot: true }`: `*` and `**` match a dot-leading segment, and a leading `!` or `#` is a literal character because `effect/Glob` has no negation or comment syntax.

Rejected: the minimatch defaults through `@beep/glob`, under which `*` stops matching a dot-leading segment and a leading `!` or `#` becomes negation or a comment; and `@beep/glob` with options that switch those features off, which keeps a second dialect and a failure channel these plain matchers never needed (see `@beep/glob` decision `effect-glob-routing`).

Hazard: `?`, `[..]`, `{a,b}` and `\` are glob syntax; no live pattern uses them. A malformed pattern, such as an unclosed `[`, matches literally instead of failing. Amended 2026-11-29 when the matchers moved from `@beep/glob` to `effect/Glob`.
