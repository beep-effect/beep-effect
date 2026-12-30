---
title: Name the public SchemaUtils leaves and isolate the descriptor installer
date: 2026-12-30
reversal: Restore the previous maps and internal tags together, remove the package test aliases and regenerate workspace aliases.
---

The utility wildcard also matched nested modules. Removing the visibility
tag would advertise the descriptor installer through that path. Both
export maps now name all nine direct utility leaves, including the index,
and deny other descendants. This closes the previously reachable internal
JavaScript path. Only the owning test used that path in the workspace.

Keep the test import working through package-local TypeScript and Vitest
aliases. The installer example imports its sibling directly. Future public
leaves require an explicit export and regenerated aliases.
