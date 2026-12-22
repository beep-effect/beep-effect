---
title: "Prefer files before directory indexes"
date: 2026-12-21
kind: checkpoint
reversal: "Revert this resolution-order correction while preserving the earlier checker fixes."
---

Extensionless imports check the exact file first and then supported suffixed files. Directory indexes are fallback candidates when no file resolves. Explicit directory requests retain their intent through path and file URL normalization. Filesystem roots remain absolute. An empty checkout-relative destination becomes ./.

Intentional source replacements remain checked together. Each declared export alternative retains its own file or directory intent. Wildcards, role checks, checkout containment and transitive traversal keep their existing rules. Runtime primary-export value-kind checks remain outside this slice.

Six original regression cases failed before correction. A separate filesystem-root URL regression also failed before its guard was corrected. All 201 final cases pass on Node and pinned Bun 1.4.5. Checker V8 covers every line, statement, function and branch. Strict lint, scoped test policy, real checker, schema-derived property detector and CLI quick verification pass. Source-only metrics have no cognitive or cyclomatic ceiling violation. Independent review approves the exact package blobs. Parent owns publication and hosted proof.
