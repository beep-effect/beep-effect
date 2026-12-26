---
title: A machine lists the provider instances that stay off on it
date: 2026-12-25
reversal: Remove disabledInstances from PoolMachineEntry and from mergeT3Settings; the next enroll turns the instances on again.
governs:
  - src/commands/Accounts/AccountsPool.schemas.ts#PoolMachineEntry
  - src/commands/Accounts/AccountsPool.logic.ts#mergeT3Settings
enforcedBy:
  - test/accounts-pool.test.ts#keeps a disabled instance off through plan and a second enroll
---

Enrollment writes `enabled: true` for every manifest account, so an account switched off by hand on
one machine came back with the next enroll, and automatic failover could move work to a paid account.
`machines[].disabledInstances` names the instances to keep off. Enroll and plan write an existing one
with `enabled: false`, never create a missing one, and leave it out of the failover pools. A pool that
this empties is not written. An id the manifest does not declare is an error, because a misspelled one
would leave a paid account on.

The list covers T3 settings only. Wrapper scripts and key files are still installed, so turning an
instance back on needs no new secret.
