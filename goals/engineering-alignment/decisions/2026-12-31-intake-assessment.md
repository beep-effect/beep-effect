---
title: Keep docket assessment values and historical check decoding in Intake
date: 2026-12-31
reversal: Move the schema module and its tests back to law practice and restore consumer imports without changing the stored identifiers.
---

The extractor and critic assess an incoming docket item before any attorney
answers a question. Intake owns the checks, disputes, round evidence,
settings and verdict. Practice service reads configuration and supplies it
to the workflow.

The original Boolean check format is read-only. Decoding preserves the side,
field and historical provenance. Writes use the current tagged format.
A historical success cannot satisfy the gate for a resumed round.
Keep the frozen fixture and the resumption tests with the consuming workflow.
