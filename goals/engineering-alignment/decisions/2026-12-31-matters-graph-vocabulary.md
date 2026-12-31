---
title: Keep persisted graph vocabularies in Matters
date: 2026-12-31
reversal: Restore the three law-practice modules and barrel exports, redirect consumers and regenerate aliases and coverage together.
---

Matters defines which nodes, edges and provenance labels the graph accepts.
The server projections and tool schemas use those values directly. The
tool-only bundle and bundle-manifest labels stay in the tool unions so
they cannot enter persisted rows through the domain schemas.

Remove the three names from the private law-practice domain package after
moving the workspace consumers. Re-exporting them there would couple two
domains. Preserve the server's existing provenance export, all encoded
literals and the original schema identifiers. The Matters graph tests pin
the closed sets and the stored annotation fields.
