---
title: Structural punctuation, markers and the BOM are whitespace leaves in the CST
date: 2026-11-26
reversal: Add delimiter, indicator, marker and bom variants to CstNodeType and map each token kind to its own variant in leafNodeTypes.
governs:
  - src/internal/cst-parser.ts#leafNodeTypes
  - src/internal/cst-parser.ts#parseFlowCollection
enforcedBy: []
---

Every token that is punctuation rather than content becomes a `whitespace` leaf whose `source` keeps the raw text: the flow `,`, the `:`, `?` and `-` indicators when consumed as generic leaves (inside flow context), the `---` and `...` markers, the flow brackets (a collection's own delimiters and any consumed outside their parse path), the zero-width `block-map-start` and `block-seq-start` markers, and the byte-order mark. The CST keeps every source character without a node type per punctuation kind, and a reader tells indicators apart by their source.

Rejected: dedicated `CstNodeType` variants for delimiters, indicators, markers and the BOM; they widen the fifteen-category vocabulary every consumer switches on and buy nothing the raw `source` does not already say.
