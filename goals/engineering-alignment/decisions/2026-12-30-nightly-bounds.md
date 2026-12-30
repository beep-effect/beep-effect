---
title: "Use larger model inputs in the nightly suite"
date: 2026-12-30
reversal: "Remove the opt-in settings after replacing the nightly suite with equal or greater search coverage."
---

Use five commands and a 30,000 sequence budget for ReviewBatch and Docket.
The first depth-five runs completed 8,590 and 48 sequences respectively.
Enumerate four Question commands and all staffing subsets for three Matters.
These bounds exercise 368,928 histories and 4,096 authorization reads.
Use distinct titles so a nightly run cannot stand in for the PR assertions.

Set `BEEP_MODEL_NIGHTLY=true` and run Vitest under Node in each domain with
`--sequence.concurrent=false --hookTimeout=120000`. The longer timeout applies
to the nightly invocation. PRs keep the default search bounds.
