---
title: Keep matter path evidence consistent across docket and family lookups
date: 2026-12-29
reversal: Restore the legacy parser in the use-cases package.
---

Matters owns the interpretation of docket text. The use-cases entry point
re-exports the parser and evidence schema so callers retain the same names
and schema identity during migration.

Prefer a folder docket when selecting the docket. Preserve explicit family
keys and attorney numbers from the whole path. A filename can cite another
client. Dropping that citation would let the folder client win by inference
even when the evidence conflicts. The catalog accepts only a single key
that agrees with the docket family. Extracted references confer no access.
