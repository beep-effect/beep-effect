---
title: "Only the fingerprint code of the parsers stays"
date: 2026-12-25
reversal: "Restore the parser packages from the recovery tag or from the parent of the deleting commit"
---

Question: which code of the parser packages is left after P8?

Answer: only the fingerprint code: `Mint`, `ActivityStart`, `ActivityRecord`,
`JsoncFingerprint` and the limits it uses. It stays in `@beep/jsonc` under the
same import names until P9. Callers import Effect or the library directly.

The one possible addition is the part of npm-spec that is decided after P7.

Rejected: a thin wrapper per format; one shared text package.
