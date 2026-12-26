---
title: The occurrence preimage is twelve fixed elements with a literal UTF-16 unit, decoded through the row schema
date: 2026-11-23
reversal: Widen the unit element to several units and decode the elements into a plain struct instead of through Anchored.
governs:
  - src/Occurrence.ts#OccurrenceElements
  - src/Occurrence.ts#OccurrenceSchema
enforcedBy: []
---

The twelve elements after the `occurrence/v1` domain tag are, in order: scope ref, source ref, locator, source digest, text digest, extractor name, extractor version, normalization version, unit, start, end and quote. The tuple identifies a text occurrence once; a citation mention id is derived from it together with the engine artifact and the semantic kind, so two engines at one occurrence stay two mentions.
The unit element is the literal `utf16-code-unit`: one range spelled in two units must not mint two ids.
Decoding builds the `Anchored` row through its own schema, so a golden vector whose width disagrees with its quote fails as a schema issue; encoding reads the row's fields.
Rejected: a unit element with several values, which lets equal ranges hash apart by spelling.
