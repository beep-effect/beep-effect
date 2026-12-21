---
title: "SCIP paths stay lexically within the source root and only required prefix bytes use the budget"
date: 2026-12-21
reversal: "Supersede with equivalent lexical containment and prefix-boundary proofs before changing path or scan semantics"
---

SCIP document names are canonical relative POSIX paths. Validate each slash-
separated component as nonempty and different from dot or parent segments,
independently of line terminators. Reject malformed Unicode, controls and
backslashes in the wire path. Before any source access, use the provided
Effect Path.resolveWithin to normalize the configured root and enforce lexical
containment. A refused path is a typed SymbolResolutionError. Relative roots,
nested Unicode names and spaces remain supported. This is a lexical check.
It makes no promise about symlink behavior of the underlying filesystem and
adds no filesystem authority.

Count only bytes returned by throughEndLine against the existing 16 MiB prefix
budget, before strict UTF-8 decoding. Unrelated lookahead after the required
end line consumes neither this budget nor the span hash. Keep the underlying
16 MiB plus one-byte hard read cap and 4096-byte chunks unchanged. A prefix
exactly at the budget succeeds; a required prefix beyond it fails typed.

New rejection and short-read fixtures use FileSystem.makeNoop and inert byte
streams. They prove no source read on refusal, platform-normalized containment,
relative-root and Unicode positives, and below/equal/over-budget behavior when
the raw short-read stream reaches the unchanged hard cap. Existing UTF-8,
UTF-16, EOF, range, hashing and schema-derived properties remain intact.
