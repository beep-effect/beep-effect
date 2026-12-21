---
"@beep/mcp-kit": minor
"@beep/ontology-domain": minor
"@beep/ontology-use-cases": minor
"@beep/ontology-server": patch
"@beep/execution-authority-server": patch
---

Carry the persisted allowed decision IRI from governed gate approval into each Session change
and its exported provenance. Legacy journal entries and effect-based dispatch callers remain
compatible. Governed Session mutations require a decision link and replace caller attribution.
