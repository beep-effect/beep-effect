---
title: An empty host run file is not judged dead for ten seconds
date: 2026-12-24
reversal: Remove `emptyFileGraceMillis` from src/commands/Quality/QualityHostRuns.service.ts once no writer can expose an empty registry file.
governs:
  - src/commands/Quality/QualityHostRuns.service.ts#emptyFileGraceMillis
enforcedBy: []
---

A run creates its registry file and then writes its record, so a reader can meet the file empty. An empty file names no PID namespace, and a reader in another namespace would probe the wrong PID and delete a live registration. An empty file is therefore kept for ten seconds after its last change even when its PID looks dead, five times the two-second limit on a registry write. Older versions write only empty files, so a crashed one holds its place up to ten seconds longer.

A nested run also checks that its own file is still listed before it starts, and registers again if it is not.

Rejected: publishing a finished file by rename or hard link, because the file keeps the earlier birth time and a paused run could appear ahead of one that has started.
