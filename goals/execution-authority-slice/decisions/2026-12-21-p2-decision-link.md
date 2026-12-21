---
title: "Carry the persisted decision IRI through gate approval into Session attribution"
date: 2026-12-21
reversal: "Remove the optional decision link, callback dispatch form and provenance relation; existing journal entries continue to decode."
---

At baseline `664f7c6feb`, the move in #2853 had shipped and Session changes carried an
actor alone. The governed gate now returns an IRI built from the persisted decision hash.
It supplies the IRI only after the ledger accepts an allowed decision. The dispatch
callback passes that approval directly to the mutation handler without shared state.

Require the IRI at the governed mutation boundary. Keep the field optional on the shared
gate contract and the journal schema so older callers and entries remain readable.
Reconstruct actor and decision fields from trusted arguments in `applyAndSave`. A caller
cannot choose its own attribution. Use `prov:wasInfluencedBy` to retain the link in the
exported provenance. The existing desktop composition supplies the gate, so ontology
needs only the foundation IRI and MCP contracts. Ledger schema and hash inputs stay fixed.
