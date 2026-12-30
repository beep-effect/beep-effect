---
title: Match identity and type imports across workspace and package resolution
date: 2026-12-30
reversal: Restore the two wildcard maps, regenerate workspace aliases and remove the identity test aliases.
---

The package maps denied private identity modules but the generated workspace
wildcards let consumers load them. Name the existing public modules, including
the index and packages subpaths, in source and publish maps. New files require
an explicit public entry.

Only identity tests need the generated registry data and schema statics at
runtime. Scope those exact aliases to their Vitest config. The CLI's negative
type proof already extends the identity test config and retains access there.
