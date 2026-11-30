---
title: "Laws/CommentStrip.ts keeps its TSV split"
date: 2026-11-30
lane: "feat/encoding-lane-a-owned-formats"
reversal: "Move the site to @beep/csv once it has an unquoted TSV mode."
---

Lane A. `Laws/CommentStrip.ts` splits git's tab-separated output, which is unquoted. `@beep/csv` would treat a `"` in a path or line as a quote and formula-guard on write, so the result is not byte-identical and the site stays. Rejected: switching git to a quoted output format.
