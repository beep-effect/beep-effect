---
title: oxlint and its plugin package stay at 1.99.0
date: 2026-12-28
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.@oxlint/plugins
  - syncpack.config.ts#heldDependencies.oxlint
enforcedBy: []
---

oxlint 1.100.0 lets a disable directive hide an empty range at its boundary (oxc-project/oxc#32452).
`beep/no-comments` reports a directive that turns it off as an empty range at the start of the file, so
`// oxlint-disable-line` on line 1 now hides its own finding. 1.99.0 has the fix for
oxc-project/oxc#30960, which held both packages at 1.96.0.

Ends when: `beep/no-comments` reports that directive on the newer release. Bump both together; the
`oxlint-rules.test.ts` suite of `@beep/lint-rules` must pass with no fixture removed.
