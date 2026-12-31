---
title: Check the selected workspace with the repository Oxlint rules
date: 2026-12-30
reversal: Remove the root Oxlint invocation from the lint plan and restore its formatter-only fixtures.
---

The package formatter accepted an inline type specifier that failed Laws
and Repo Sanity on #4240. Run the existing root `lint:oxlint` command on
the selected package directory after its formatter passes. This covers
tests as well as source without duplicating the CI configuration.

Keep the same lint step in quick and full mode. A failed full preflight
skips audit and examples. Packages without a lint script keep their
existing skip behavior. CI still checks the whole repository independently.
