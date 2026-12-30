---
title: Share review thread fields across the four state schemas
date: 2026-12-30
reversal: Inline the shared fields in each state schema and keep the wire format tests.
---

The CLI needs the same thread location and outdated flag in every review state.
Both states with a later comment also require its author and accept an optional
timestamp. Define these fields once so changes cannot silently diverge across
the merge gate and review reports. Keep the individual schema identities,
state tags, constructor defaults and field order.
