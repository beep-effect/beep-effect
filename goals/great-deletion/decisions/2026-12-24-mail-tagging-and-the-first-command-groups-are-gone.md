---
title: "Mail tagging and the first command groups are gone"
date: 2026-12-24
kind: checkpoint
reversal: "None needed, this records state"
---

P6 starts with the pull request that carries this note. The one before it, still in
P5, deleted mail tagging, the gateway and the setup app with the packages that only
they used.

This one deletes five command groups: kb, harness-ledger, agent-effectiveness,
ai-metrics and history. The metrics pipeline, the memory store and three other
packages go with them. Phoenix was shut down earlier and its stored data stays on
disk.

P5 keeps one step: the merged practice service. P6 keeps three: the corpus restore
tool moves into its own package, then the research, files, image, corpus and QA
commands go, and the CI and cache machinery that decides nothing goes.

The corpus restore tool and the database packages (P4) come next. Both are prepared
on branches.
