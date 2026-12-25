---
title: "The database layer is gone"
date: 2026-12-24
kind: checkpoint
reversal: "None needed, this records state"
---

P4 is one pull request, the one that carries this note. It deletes 41 workspaces:
the architecture-lab proof app and its seven packages, the agents, documents,
epistemic, execution-authority, ontology, party and workspace families, every
Postgres table package, the database admin package and the in-house Drizzle layer.

No kept app used one of those tables. The lane wrote no migration and connected to
no database. Whether a hosted Postgres still holds rows was not checked.

The command that generated packages in the old shape goes too, with the checks that
enforced it. A new package comes from `beep create-package`.

Two things stay with a reason. Shared domain keeps the id schemas its users import,
and the claim lifecycle by ruling. The Practice KG keeps its own PGlite and DuckDB
files, and every stored name it reads or writes is unchanged.

The repository goes from about 15,040 tracked files to about 13,370, and from 153
workspaces to 112.

Next in order: the corpus restore tool, the CI and cache machinery that decides
nothing (both P6), then the merged practice service (P5). The restore tool is
prepared on a branch.
