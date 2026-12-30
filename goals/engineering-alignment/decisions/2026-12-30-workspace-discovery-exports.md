---
title: Keep workspace discovery helpers private
date: 2026-12-30
reversal: Restore the previous wildcard maps and visibility annotations together, remove the test aliases and regenerate workspace aliases.
---

Only this package's tests and examples used the internal paths. Name the root,
index and five public modules in both export maps. Block internal paths there
and give the package's own tests a local alias. This keeps the traversal limits
private when their declaration annotations change.

With comments removed, all twelve declaration files matched the original
output. With internal declarations stripped, only the private limits module
changed. An isolated TypeScript consumer checked all five modules against
the root in both modes and rejected all six internal paths. Node resolved
the expected public paths and rejected the same private paths in both maps.
