---
title: Prepared mutation evidence precedes the graph commit pointer
date: 2026-12-21
reversal: Use another transactional evidence store; do not restore save-before-evidence ordering.
governs:
  - src/tools/OntologyToolService.ts#applyAndSave
  - src/aggregates/Session/Session.service.ts#makeSessionUseCases
  - src/aggregates/Session/Session.validation.ts#exportOntologyProvenance
enforcedBy:
  - test/OntologyToolService.test.ts#prepares immutable evidence before a conditional save and preserves legacy calls
  - test/OntologyToolService.test.ts#rejects malformed and cyclic history while retaining legacy pointer compatibility
---

One UUID names each attempted mutation, its activity IRIs and its artifacts. The artifacts are published before the graph, and the graph then carries a schema-encoded evidence pointer in a Turtle comment. The rename that commits the graph so commits the pointer, and a reader finds the exact artifact names in the graph source, without in-memory history or a file name guessed from a fingerprint. The target fingerprint stays a semantic graph fingerprint.
Artifacts are prepared evidence: their presence alone does not say the graph was committed. A failed or interrupted save keeps them for investigation and returns no success. Repeated graph states get distinct mutation ids, and no write, a standalone provenance export included, replaces an earlier artifact.
Each pointer also names an immutable copy of the graph as it was opened, published first, which keeps its own predecessor's pointer. The latest graph therefore roots the whole committed history without scanning, and abandoned attempts stay out of it. `readCommittedOntologyEvidence` follows the chain, stops at a graph from before pointers, and refuses a malformed, missing or cyclic one. The same copy is the recovery context when a publication is indeterminate.
Fingerprints and repair validation come from the attempt's own validated snapshot. The graph is not read again after publication, because another cooperating service may commit first, and its later state cannot invalidate this response.
