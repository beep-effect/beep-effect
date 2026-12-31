---
title: Select the verdict log when the service builds its shared stores
date: 2026-12-31
reversal: Omit the supplied verdict log to retain file wiring in a fresh service. Reconcile accepted journal writes before any operational switch.
---

A hub-only override could hide a second writer in the service context.
Bind the caller-owned log once in the same cached store layer used by
the service loops. A hub retry reuses that layer. A failed append must
surface the storage error even if the legacy file is writable.

The live wiring continues to select the file log. The SQLite adapter
remains test-only. No environment setting enables it.
