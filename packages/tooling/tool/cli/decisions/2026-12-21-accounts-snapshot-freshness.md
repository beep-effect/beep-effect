---
title: Rank Claude readings by their observation time
date: 2026-12-21
reversal: Remove the T3 reader and restore first-readable selection in dedupeAccountUsages.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#t3Usage
enforcedBy: []
---

T3's checkedAt describes the measurement. A later file write must not replace a newer reading.
Use the snapshot email, the matching plan email, then the instance ID. Prefer readable Claude
observations by time, retain the five-minute poll floor, and mark older snapshots estimated.
Only the unscoped weekly window determines weekly headroom. Version 3 adds reset options and
API credits. Palantiri accepts both versions during deployment and projects only the usage fields.

The disk reader upgrades version 2 snapshots in memory so the first version 3 poll retains its previous observations and cadence. Writers always emit version 3.
