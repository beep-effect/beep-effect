---
title: "SCIP wire defaults and bounded UTF-16 source verification"
date: 2026-12-21
reversal: "Replace the bounded scanner with an indexed byte-range reader or another tested bound while retaining exact symbol and wire compatibility"
---

The published SCIP grammar escapes spaces within its four global-symbol header
fields with doubled spaces, permits empty or omitted symbols on highlighting
occurrences, and encodes symbol roles as int32. Accept the wire defaults while
keeping domain references nonempty, reject nonnegative values above int32 before
bit masking, and retain exact-symbol matching with ambiguous definitions unresolved.

Amends p3-scip-adapter-owns-a-decoded-json-index-and-hashes-only-definition-spans:
only hashing was span-scoped in the first implementation; its source read loaded
the entire document. Line/character coordinates require scanning the preceding
bytes unless another index supplies byte offsets. The adapter now streams a
prefix through the requested end line in 4096-byte chunks, with at most one
chunk of lookahead and a 16 MiB scan budget. It splits only fresh chunks and carries unfinished line segments in Effect
MutableList, joining each completed line once. This avoids rescanning or copying
an accumulated long line on every chunk. It retains only the current line and
selected lines, each bounded by that budget, and closes the stream on success or
failure. It never falls back to a whole-file read. A definition beyond the budget
fails with a typed resolution error. This fixed limit can be revised with the
same bounded-read proof; it is not an identity or liveness threshold.

The reader decodes UTF-8 strictly across chunk boundaries, preserves a BOM as a
UTF-16 code unit, treats LF and CRLF as line separators, retains lone CR, and
handles empty EOF lines. The adapter's declared coordinate convention remains
UTF-16: omitted/unspecified encoding retains that legacy convention; explicit
UTF-8 or UTF-32 coordinate encodings are rejected instead of silently misread.
Malformed ranges, unsupported coordinate encodings and invalid UTF-8 fail closed.
Only the selected definition span enters whitespace-v1 hashing, never a whole-file
digest or a staleness verdict. No dependency, quality gate or baseline changes.
