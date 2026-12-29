---
title: postcss-selector-parser is forced to 7.1.8 or later
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#overrides.postcss-selector-parser
enforcedBy: []
---

`@tailwindcss/typography` pins 6.0.10, which carries GHSA-rj75-hqrm-r3gf (fixed in 7.1.6).
7.1.6 carries GHSA-67xj-gfww-g738 (fixed in 7.1.8).

Ends when: every dependent's own range resolves a release that passes
`bun run beep ci lane security` with the override removed, or the path leaves `bun.lock`.
