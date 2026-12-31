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

Since 2026-12-30 glob is forced to major 15, outside the `~14.0.6` range of `@serwist/build` and
`@serwist/next`: GHSA-ph72-6qx5-m2gq has no fix in 14. Both packages only call `globSync`, and
both majors return the same files for the calls they make on `apps/oip-web`.

Ends when: every dependent's own range resolves a release that passes
`bun run beep ci lane security` with the override removed, or the path leaves `bun.lock`.
