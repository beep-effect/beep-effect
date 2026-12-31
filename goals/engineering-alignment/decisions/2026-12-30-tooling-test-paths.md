---
title: Keep tooling test paths out of source compilation
date: 2026-12-30
reversal: Restore the workspace library source path wildcard and the separate StateReader matcher.
---

The workspace library uses its private package specifiers only in tests.
Remove the unused wildcard from its source project. The five named test
paths remain available to that package's tests. Use the same Vitest path
converter for the turbo cache's StateReader as for the other test projects.

With the foundation, driver and practice changes applied, compare each
private test name against the 19 package configs using the converter and
the practice use-case config. Repeat with an extra path segment. TypeScript
resolution and Vitest alias matching agreed on 92 owning-package targets
and 3,588 denials. The shared Vitest aliases matched none of the 92 names.
