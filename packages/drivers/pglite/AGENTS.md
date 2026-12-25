# Agent Guide

`@beep/pglite` is the driver-level in-process PGlite (embedded PostgreSQL)
runtime via `@effect/sql-pglite`. `makeLayer` provides the PGlite client and the
generic Effect `SqlClient`. Pass a `dataDir` for a store on disk; leave it out
for a store in memory.

It owns technical PGlite failures (`PgliteError`), not tables, queries or
product repositories.
