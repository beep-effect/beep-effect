---
title: "Check bounded search measurements at the unit producer"
date: 2026-12-29
reversal: "Replace the producer checks when candidate-specific verification records enforce the same bounds and reject incomplete searches."
---

The named assertion that performs each search must report its own measurements.
A passing proof in the same file cannot supply them. Check the search payload
strictly so that extra fields reporting truncation or a counterexample cannot
silently pass. Vitest can still add unrelated metadata outside that payload.

The current deterministic examples visit 28 Docket sequences and 12 states,
125 ReviewBatch sequences and 94 states, 20,672 Question histories, and 576
Authorize reads across 16 staffing pairs. These counts describe the current
inputs. They do not establish safety outside those bounds.

When the model, generator or engine changes, inspect the resulting search space
before revising the expected counts and independent fixtures. Keep deeper nightly
runs separate from these pull request expectations. The producer checks the
report before sealing coverage. Retaining model evidence with the candidate
and verifier identities remains a separate requirement.
