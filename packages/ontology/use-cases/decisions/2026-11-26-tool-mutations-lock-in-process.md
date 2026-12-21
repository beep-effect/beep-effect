---
title: Ontology tool mutations serialize on one in-process semaphore
date: 2026-11-26
reversal: Replace mutationSemaphore with a cross-process file lock or a stateful session repository.
governs:
  - src/tools/OntologyToolService.ts#makeOntologyToolService
enforcedBy: []
---

The tool service serializes validation, evidence preparation and publication within its own
instance. The durable file-store boundary additionally uses a per-target filesystem lock and
an exact opened-source precondition immediately before graph rename. The original accepted
second-writer race is superseded by the cooperating-writer fence in
`2026-12-21-mutation-evidence-before-graph.md`; arbitrary out-of-band filesystem writers still
require coordination with the desktop owner.
