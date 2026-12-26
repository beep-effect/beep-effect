---
title: Both xml validators stay below their flexible-xml-parser releases
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.detailed-xml-validator
  - syncpack.config.ts#heldDependencies.fast-xml-validator
  - package.json#overrides.detailed-xml-validator
enforcedBy: []
---

fast-xml-validator 1.3 and detailed-xml-validator 2.2 bring `@nodable/flexible-xml-parser`,
which calls `Buffer.from` at module scope and breaks every browser bundle.

Ends when: its latest release loads in a browser bundle without a Buffer polyfill. Drop the held
names and the override together.
