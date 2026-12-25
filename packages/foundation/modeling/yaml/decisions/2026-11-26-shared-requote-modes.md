---
title: One module defines re-quotability, with a byte-exact mode and a value-escaping mode
date: 2026-11-26
reversal: Inline requoteEscaping into YamlFormat, or keep one mode only.
governs:
  - src/internal/requote.ts#requoteScalarText
  - src/internal/requote.ts#requoteConservative
  - src/internal/requote.ts#requoteEscaping
  - src/internal/requote.ts#isSingleQuotable
enforcedBy: []
---
`requoteScalarText` is the one answer to "can this scalar take that quote, and with what text", and `YamlFormat`'s `requoteScalars` asks it. Only untagged, unanchored, single-line string scalars are candidates; a source span holding a line break (LF, or a bare CR, YAML 1.2 b-carriage-return) folds breaks into its value and is skipped whole, since re-quoting the value would collapse the layout.
`"conservative"` is the byte-exact mode: a swap or wrap happens only when the raw inner text is the parsed value (no escapes, no doubled quotes) and never holds the target quote. `"escaping"` is the value-preserving mode of the format path: only an opposite-quoted source converts (plain and block scalars stay as they are), rendered through the stringifier's own `renderDoubleQuoted` / `renderSingleQuoted`, so flipping a node's `style` and re-stringifying gives the same text. Double to single returns `None` for a value holding tab, LF, CR, another C0 control, DEL or a C1 character, since `''` is single-quoted style's only escape (§7.3.2).
Reason: skipping is always correct and corrupting never is; a byte-exact swap must not rewrite escapes, while formatting may.
Rejected: one escaping mode only, which re-encodes escapes on a swap that should keep the bytes.
