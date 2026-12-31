---
title: Reject wildcard paths when loading shared Vitest aliases
date: 2026-12-30
reversal: Restore wildcard conversion and replace the rejection fixtures before introducing any patterned alias.
---

Package test paths can expose an entire private directory independently of
the package export map. Reject a wildcard on either side of the mapping
when loading the Vitest config. Keep regular expression punctuation literal
and match the entire specifier. This applies to the shared conversion helper
and leaves application-specific Vite aliases alone.
