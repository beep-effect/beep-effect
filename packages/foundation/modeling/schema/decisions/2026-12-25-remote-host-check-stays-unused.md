---
title: The remote host check stays although nothing uses it
date: 2026-12-25
reversal: Delete assertAllowedRemoteHost with its tests.
governs:
  - src/SafeRemoteHost.ts#assertAllowedRemoteHost
enforcedBy: []
---

Unused library code is deleted. `assertAllowedRemoteHost` is an exception: a security check is not deleted as a side effect of a cleanup.
