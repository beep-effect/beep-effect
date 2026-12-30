---
title: "Run domain tests when a host enters the affected unit plan"
date: 2026-12-29
reversal: "Replace the expansion with a verified model dependency map. Keep the host-only regression and widen uncertain cases to all models."
---

An Intake host edit can change what reaches Review without changing either
domain package. Turbo follows workspace dependencies toward consumers, so
the host alone can appear in the affected test selection.

When the affected unit plan includes a `-host` workspace, include every
`-domain` workspace. This also runs shared and legacy domain tests. The
planner and each partition use the same selection. Extra test execution
does not grant permission to rewrite additional coverage baselines.

This selects packages. A separate check must still establish that every
required proof and bounded search ran and returned a conclusive result.
