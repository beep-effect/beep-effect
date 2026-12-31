---
title: Keep driver test aliases exact without changing fixture order
date: 2026-12-30
reversal: Restore the five driver Vitest configs with their former local path tables.
---

The Git, GitHub, GitHub Actions, commands and OCCT drivers had fourteen
private file paths declared separately in TypeScript and Vitest. Each
Vitest string alias also matched a slash and an extra path segment.
Use the test project's paths as the source for exact Vitest matches.

Retain the Git driver's staged fixture order and the GitHub and GitHub
Actions suites' sequential execution. Alias resolution must leave these
settings intact. Check every named path, the same path with an extra
segment, and the absence of the private name in the shared aliases.
