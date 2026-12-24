---
title: An account's usage ranks as unknown unless the reading is under five minutes old and in the current window
date: 2026-12-23
reversal: Make staleReadingOf in src/commands/Accounts/Accounts.schemas.ts return O.none(), so every reading ranks on its figures whatever its age.
governs:
  - src/commands/Accounts/Accounts.schemas.ts#staleReadingOf
enforcedBy: []
---

`accounts` ranks a reading as ready or used up only within `AccountHeadroomSpec.freshnessBound` of being taken, and only if none of its windows has reset since. Any other account is `unknown`: it sorts after ready accounts and before used-up ones, keeps the figures as they were read, and shows their age. A sign-in that reports no usage gets a row with its reason instead of no row.
Reason: agents pick a subscription from this output. A stale 100% made a plan look exhausted after its limit had reset, and a plan on a setup token was missing altogether.
Rejected: assuming 0% used once a window resets, because the staged report carried that guess into later polls as if it had been read; a new outcome tag for unreadable usage, because the Palantiri parcel decodes the outcome tags strictly, so `Failed` carries an optional `reason` instead.
