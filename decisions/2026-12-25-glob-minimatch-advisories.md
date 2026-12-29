---
title: glob and minimatch are forced to patched releases
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#overrides.glob
  - package.json#overrides.minimatch
enforcedBy: []
---

The glob and minimatch advisories fail the required Security check, so the patched releases
are forced across the tree (#2373).

Ends when: every dependent's own range resolves a release that passes
`bun run beep ci lane security` with the override removed, or the path leaves `bun.lock`.
