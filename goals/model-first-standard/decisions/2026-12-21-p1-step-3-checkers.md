---
title: "P1 step 3 checker implementation and fixtures are prepared"
date: 2026-12-21
kind: checkpoint
lane: "model-first-standard-step-3"
reversal: "Revert the step 3 checker commit."
---

Steps 1 and 2 landed as #3391 and #3394. Step 3 adds lint model-first, required cheap-gate registration, role and placement rules, exact export/mirror validation, workspace import closure checks, exact finding baselines and planted fixtures. Tests use the actual model-first scaffold operations and export renderer, and preserve seven-role legacy support. See research/02-checkers.md for the acceptance mapping and landing order. Package verification and committed-head final-check remain explicit handoff evidence; this checkpoint does not claim hosted verification or merge. Parent owns publication and follow-through. Next: land step 3, then implement the separate P1 step 4 generators.
