---
title: fast-uri is forced to 3.1.9 for four advisories
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#overrides.fast-uri
enforcedBy: []
---

fast-uri 3.1.8, which ajv brings, carries GHSA-333x-w4r6-6crp, GHSA-w74x-v6f9-j3xg,
GHSA-wjr9-j795-jxcr and GHSA-xhq7-xmqj-769h (#2176). 3.1.9 is inside ajv's range.

Ends when: every dependent's own range resolves a release that passes
`bun run beep ci lane security` with the override removed, or the path leaves `bun.lock`.
