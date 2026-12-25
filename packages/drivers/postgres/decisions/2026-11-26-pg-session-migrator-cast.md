---
title: runPgEffectMigrations casts the pg session migrator to a typed Effect signature
date: 2026-11-26
reversal: Call the migrator without the cast once drizzle-orm publishes a typed Effect session surface.
governs:
  - src/PostgresDrizzle.service.ts#runPgEffectMigrations
enforcedBy: []
---

`runPgEffectMigrations` casts `PgEffectSessionMigrator.migrate`, and reads the database session as `unknown`, because the Effect migrator and session surface of drizzle-orm 1.0.0-rc.5 is still RC-shaped.
Rejected: drizzle's own folder entry point, which reads the migration files itself and so skips the split of files that hold several unmarked statements.
Accepted limit: transitional. Revisit the cast when drizzle's final Effect integration API ships.
