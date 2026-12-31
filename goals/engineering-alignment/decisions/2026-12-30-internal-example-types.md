---
title: Type-check internal examples with the shared source filter
date: 2026-12-30
reversal: Restore the internal path exclusions in DoctestTypes and the previous fixture expectations.
---

An internal example can import its sibling through a relative path. The compiler
already overlays the scratch tree and the package source tree. Keep public export
maps narrow and use this resolution for private examples. The same source filter
now selects examples for apps, packages and nested CLI commands. The regression
fixture checks the original source line for both kinds of internal directory.

This checks types only. Runtime assertions still require execution.
