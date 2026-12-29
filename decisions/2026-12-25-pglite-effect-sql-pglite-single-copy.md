---
title: pglite stays in the range of @effect/sql-pglite
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.@electric-sql/pglite
enforcedBy: []
---

`@effect/sql-pglite` wants `^0.5.17`. With 0.6.x a second copy nests under it, and
`CREATE EXTENSION` for btree_gist fails.

Ends when: its range admits the latest pglite. Then see no nested entry in `bun.lock` and run
the db-admin PGlite integration tests.
