---
title: Separate command examples from private CLI test imports
date: 2026-12-30
reversal: Restore the source command wildcard and the internal exports, remove the test command aliases and regenerate the root aliases.
---

The CLI source wildcard exposed command internals and automatically added
new files to the workspace API. Keep the existing command entry points and
name the 60 additional paths used by package examples. Retain direct access
to the cache schemas, template service and two sync error modules. Their
types, constructors and error helpers belong to the existing source API.
Leave the published map unchanged.

Tests resolve private command files in the CLI test project and Vitest
configuration. Source test kits use explicit relative files for deep imports.
Keep single-file helpers local. Exercise the merge gate's runtime schemas
against actual decisions, review states, verdicts and replay proofs.

Check every source entry against its previous target. Reject imports of
each command file under an internal directory through Node package
resolution. Run the examples separately because test aliases alone cannot
prove documentation imports work.
