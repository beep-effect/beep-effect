---
title: "Seam 1b test readers reconciled with current source"
date: 2026-12-21
kind: checkpoint
lane: "t3/seam-1b-test-reader-subjects"
reversal: "Revert this reader change; the declaration model and earlier source surfaces remain available."
---

The remaining five test-reader files now consult the declaration-aware checkout inventory at their relevant file reads. Repository paths, packet paths, and the relocated @beep/infra-turbo-cache policy fixture retain their actual subjects. The graph census and workflow security assertions remain independent of optional upstream fixture checks. Seam 1b implementation is submitted for parent review after #3392; validation evidence is recorded in research/2026-12-21-seam-1b-test-readers.md. Seam 1b is not claimed merged here. Seams 2 through 5 and the final prune rehearsal remain open.
