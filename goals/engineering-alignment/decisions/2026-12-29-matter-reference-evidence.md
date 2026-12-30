---
title: Keep matter path evidence consistent across docket and family lookups
date: 2026-12-29
reversal: Restore the legacy parser in the use-cases package and its full-path scan for family keys and attorney numbers.
---

Matters owns the interpretation of docket text. The use-cases entry point
re-exports the parser and evidence schema so callers retain the same names
and schema identity during migration.

A filename can cite a different client's docket. Previously the parser could
take the docket from a folder and the family key from the filename. When a
folder identifies a docket, use the folders alone for all three kinds of
evidence, including attorney matter numbers. Otherwise scan the whole path
so an explicit client prefix in a filename still works. Extracted references
are candidates only. They confer no access.
