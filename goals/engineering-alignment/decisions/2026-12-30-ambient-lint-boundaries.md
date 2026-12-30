---
title: Limit ambient declaration exceptions to their owners
date: 2026-12-30
reversal: Restore the previous theme glob and its configuration test if ownership changes.
---

The shared UI theme imports the MUI CSS variables augmentation as a type.
The upstream declaration exports no names. Its empty type import enables
theme typing without emitting a runtime import. Only the shared theme needs
this exception. A second UI package with the same folder layout must still
reject empty named imports.

The observability browser fixture needs an ambient variable so that the
utilities can read the optional built-in module loader through `globalThis`.
A lexical constant does not add a property to `globalThis`. Keep the
`no-var` exception on that declaration file alone.

The lint package tests the exact paths and rule names in the root
configuration and submits matching declarations under a different owner
to Oxlint. Both must fail there.
