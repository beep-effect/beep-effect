---
title: "Carry the persisted decision IRI through gate approval into Session attribution"
date: 2026-12-21
reversal: "Remove the optional decision link, callback dispatch form and provenance relation; existing journal entries continue to decode."
---

P1 is merged in #2853 and is present on origin/main 664f7c6feb. Live source has no authorizedBy implementation. The governed gate adds urn:beep:execution-authority:decision:<decision hash> only after appendDecision succeeds and the verdict is allowed. The foundation TierGate approval has an optional IRI, and its additive dispatch callback passes the approval directly to the handler without ambient mutable state. Ontology handlers require the link for governed Session mutations; direct legacy service calls remain compatible. applyAndSave reconstructs attribution from trusted arguments and discards caller-provided actor and authorizedBy. Existing journal entries decode with no link and no fabricated authority. PROV-O export retains the link with prov:wasInfluencedBy. Ontology imports only the foundation IRI and MCP boundary, never the execution-authority slice. The desktop composition already supplies the governed TierGate, so its existing wiring carries the link without new cross-slice dependencies. No database migration or hash-input changes are needed.
