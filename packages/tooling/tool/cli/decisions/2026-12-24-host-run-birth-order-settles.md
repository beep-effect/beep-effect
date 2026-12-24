---
title: Host run birth order settles before a slot is taken
date: 2026-12-24
reversal: Replace the `birthOrderSettles` sleep in src/commands/Quality/QualityHostRuns.service.ts with a lock that every writer of the registry folder takes.
governs:
  - src/commands/Quality/QualityHostRuns.service.ts#birthOrderSettles
enforcedBy: []
---

Host slots go to the registry files with the earliest birth times, ties broken by name, so a run may take a slot only when no file can later appear ahead of its own. A run therefore creates its file directly in the registry folder, and one that may wait sleeps 50 milliseconds before it lists the folder. The kernel stamps birth times from a clock that ticks every few milliseconds: a file created just after ours can share our birth time and sort ahead by name, and after the sleep every new file is born later.

Rejected: writing the file elsewhere and renaming it in, because the rename keeps the older birth time and a paused run could appear ahead of one that had already started. Rejected: a lock file, because a killed owner leaves it stale and inventory-import, which shares the folder, would have to take the same lock.
