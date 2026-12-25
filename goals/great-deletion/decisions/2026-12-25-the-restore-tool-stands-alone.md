---
title: "The restore tool stands alone"
date: 2026-12-25
kind: checkpoint
reversal: "None needed, this records state"
---

The corpus restore tool has its own package, `packages/tooling/tool/corpus-restore`,
with its command, its tests and its decision. The paused corpus goal needs it to
bring files back, so it left the Corpus command group before that group goes. The
move changed no restore rule. Its proof uses made-up files only; no restore ran on
real data.

The review of the move found faults the old command had too. A launch now refuses a
second launch that races it, a relative path to a restore engine is refused, and the
command drains its output before it exits.

Next in order: the CI and cache machinery that decides nothing, then the research,
files, image, corpus and QA command groups, then the one practice service.
