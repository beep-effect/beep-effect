---
title: "@distilled.cloud packages move only together with alchemy"
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.@distilled.cloud/**
enforcedBy: []
---

`@alchemy.run/*` beta.87 pins distilled `1.0.0-rc.20` exactly. With rc.21 a second copy
installs (TS377051, 344 errors), and `@distilled.cloud/github` loses its actions and apps.

Ends when: the newest alchemy release pins distilled at its latest. Move both together, see one
copy in `bun.lock`, and check the alchemy and infra packages.
