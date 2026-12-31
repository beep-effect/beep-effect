---
title: Keep docket assessment rules with the Intake records they evaluate
date: 2026-12-31
reversal: Move the assessment functions and their decision tests back to the workflow, restore the imports and retain the three historical schema identifiers.
---

The workflow supplies the readings, source evidence and prior rounds.
Intake computes deadlines, citation checks, disagreement, confidence and
the next review decision without calling a model or reacting to a committed
event. These functions belong in a rules module.

Keep the frozen check file and its digest test with the workflow that
loads historical records. Exercise the gate against those records there.
The pure decision tests, including unavailable document text, run in Intake.
