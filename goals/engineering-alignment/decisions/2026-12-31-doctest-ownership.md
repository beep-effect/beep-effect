---
title: Retire a generated doctest command with its last marked example
date: 2026-12-31
reversal: Revert the package scripts policy change and restore a marked example in each former owner before enabling its doctest task again.
---

Doctest discovery treats either script as evidence of ownership. Moving
the last example must therefore remove both generated scripts. Match the
implementation against the workspace kind's scaffold default before removing
it. If a package has a custom command, preserve it and report the conflict.

Only doctest ownership follows source markers. Optional tasks can share an
implementation with a required task, such as property tests using the unit
test command. Removing those implementations could break a remaining task.
