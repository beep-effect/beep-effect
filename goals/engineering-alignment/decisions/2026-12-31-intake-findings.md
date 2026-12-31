---
title: Keep docket findings and their stored traces in Intake
date: 2026-12-31
reversal: Move the four schemas back to the docket review module and restore its imports while retaining the same stored identifiers.
---

Intake compares the extractor and critic before recording a docket outcome.
It owns the disputed fields, severities, findings and text-free trace entries.
The separate Review slice owns the operator's answer to a question.

Keep the original annotation identifiers in the shared registry so ledger
readers recognize historical records. Test the trace separately because a
critic's explanation may contain text that must stay out of the trace.
