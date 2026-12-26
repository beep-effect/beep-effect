---
title: "@distilled.cloud packages move only together with alchemy"
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.@distilled.cloud/**
enforcedBy: []
---

`@alchemy.run/*` 2.0.0-beta.88 pins distilled at exactly `1.0.0-rc.23`, while the newest aws, github
and vercel packages are rc.24. A catalog ahead of that pin installs a second copy, which fails with
TS377051 in every package that imports both.

Ends when: the newest alchemy release pins distilled at its latest. Move both together, see one
copy in `bun.lock`, and check the alchemy and infra packages.
