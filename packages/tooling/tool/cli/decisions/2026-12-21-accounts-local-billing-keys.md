---
title: Keep billing credentials on the local status host
date: 2026-12-21
reversal: Replace local staging with an authenticated billing service before enabling remote status reads.
governs:
  - src/commands/Accounts/AccountsPool.service.ts#buildManagedFiles
  - src/commands/Accounts/AccountsPool.service.ts#staleCreditKeys
enforcedBy: []
---

Only the local machine that owns the manifest needs organization cost access. A remote agent
with the same user ID could read even mode 0600 files. Use read-only or usage-scoped keys and
exclude billing files from remote plans and writes. Remote enrollment retires matching cached
billing files, even for removed accounts. Preserve the existing host policy for inference keys.
