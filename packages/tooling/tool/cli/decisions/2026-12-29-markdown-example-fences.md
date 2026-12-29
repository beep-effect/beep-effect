---
title: Read examples from the Markdown tree and edit only verbatim bodies
date: 2026-12-29
reversal: Restore the Markdown workspace and its readers together, then compare the code blocks again.
governs:
  - src/commands/Docgen/internal/ExampleFences.ts#exampleFences
enforcedBy:
  - test/example-fences.test.ts#marks only verbatim fence bodies as spliceable in place
  - test/example-fences.test.ts#gives the raw info string and the exact source offsets
---
The CLI already reads GitHub Flavored Markdown. Its tree gives the code inside quotes and lists without the line prefixes. Replacing that code at the raw offsets could erase the prefixes. Allow a splice only when the source body agrees with the parsed code after line ending normalization.

The retired parser also tested inline trees on 20,000 inputs with seed 20261022. Those trees were private to that parser. Keep their SHA-256 values for checking a reversal.

- GFM `6f438e5c32819cc1e10d304588ccc8c6062d1c56c1e355ddca461535f34b174d`
- CommonMark `af1831ef2fd95386b38bab705668f23880861e80a8c2f2cf0a155bbdc910714a`
