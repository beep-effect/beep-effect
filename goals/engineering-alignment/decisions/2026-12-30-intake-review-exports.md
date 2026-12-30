---
title: Preserve nested Intake and Review module paths explicitly
date: 2026-12-30
reversal: Restore the wildcard exports in the five manifests and regenerate workspace aliases.
---

Consumers import commands, queries, events and projections by their full
module paths. Name all current public modules in the Intake domain and host
and the Review contract, domain and host. Keep both root and index entry
points. A new implementation file can now stay private without changing
the paths of existing consumers.
