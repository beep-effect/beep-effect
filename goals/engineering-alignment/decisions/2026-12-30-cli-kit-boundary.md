---
title: Keep CLI Kit construction helpers private
date: 2026-12-30
reversal: Restore the previous maps, visibility tags and registry imports, remove the five public entry modules and regenerate aliases.
---

Five modules combined public declarations with seven helpers that disappeared
when TypeScript stripped internal declarations. Removing the tags alone would
publish those helpers. Give each affected subpath a named re-export of its
existing public declarations and leave the runtime implementations in place.
Use the same boundaries for source and published consumers. The earlier
JavaScript wildcard permitted direct imports of private helpers.

Keep the package's tests on explicit local aliases. Examples that exercise
private construction use the example compiler's package-local source alias.
Build identifiers from the identity root and pin the logger options identifier
in the public export test.
