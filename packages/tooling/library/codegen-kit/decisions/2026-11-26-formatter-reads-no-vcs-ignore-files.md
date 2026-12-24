---
title: Generated output is formatted by explicit path without VCS ignore files
date: 2026-11-26
reversal: Drop `--vcs-use-ignore-file=false` from the Biome invocation in src/internal/format.ts and let Biome apply the clone's ignore files.
governs:
  - src/internal/format.ts#makeFormatter
enforcedBy: []
---

A tool given a path the repository owns must not read the clone's own ignore state: a `.git/info/exclude` entry could otherwise make Biome skip a generated file in one checkout and format it in another. The configuration's own `files` rules still apply.
