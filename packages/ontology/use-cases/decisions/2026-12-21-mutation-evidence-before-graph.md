---
title: Prepared mutation evidence precedes the graph commit pointer
date: 2026-12-21
reversal: Use another transactional evidence store; do not restore save-before-evidence ordering.
governs:
  - src/tools/OntologyToolService.ts#applyAndSave
  - src/aggregates/Session/Session.service.ts#makeSessionUseCases
  - src/aggregates/Session/Session.validation.ts#exportOntologyProvenance
enforcedBy:
  - test/OntologyToolService.test.ts
  - test/Session.validation.test.ts
---

A UUID identifies each attempted mutation, its activity IRIs and its immutable artifact pair.
The validated target fingerprint remains a semantic graph fingerprint. Both artifacts must be
published before the graph, which atomically carries a schema-encoded evidence pointer in a
Turtle comment. A reader can recover the exact artifact names from the committed graph source
without relying on in-memory history or a guessed fingerprint filename.

Sidecars are prepared evidence. Their presence alone does not assert graph commitment. Failed
or interrupted saves retain the prepared artifacts for investigation and return no successful
mutation response. Repeated graph states have distinct mutation IDs and cannot replace prior
provenance or dataset artifacts. Standalone provenance export also uses no-replace writes.
