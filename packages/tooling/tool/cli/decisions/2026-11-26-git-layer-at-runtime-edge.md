---
title: Git.layer is provided once at the repo-cli runtime edge
date: 2026-11-26
reversal: Drop Git.layer from BaseLayers and provide Git.make at each leaf again.
governs:
  - src/bin-main.ts#BaseLayers
enforcedBy: []
---

Command paths take `Git` from their requirements, and one `Git.layer` at the runtime edge provides it. A test can then substitute `Git` for a whole command, and no leaf builds a second client.

Rejected: `Git.make` at each leaf, which hides the dependency from the command's type.
