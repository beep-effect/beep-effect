---
title: Match manual scopes to their own cleanup
date: 2026-12-31
reversal: Remove the no-unguarded-scope registration and configuration when equivalent lifetime diagnostics replace it.
---

Check direct Effect Scope.make calls in maintained TypeScript outside tests.
A close for one scope cannot discharge another allocation. Resolve imports and
local bindings so domain constructors named Scope and shadowed identifiers
do not affect the result.

For a yielded scope, look for its close in an ensuring, onExit or onError
finalizer. For acquireRelease and acquireUseRelease, inspect the release
argument and its resource parameter. Scope.fork already attaches cleanup
to a parent scope.

This syntactic check cannot prove cleanup on every control-flow path.
Use Effect.scoped for ordinary lifetimes and review ownership transfers
separately when cleanup only runs on error.

Follow known Effect instrumentation through pipe and inspect the body of
Effect.fn and Effect.fnUntraced releases. Stop at unknown transformations
because they may replace the resource. Scope.makeUnsafe is deliberately
outside this rule. It returns a scope synchronously, so checking it requires
tracking direct bindings and delayed acquisition separately from yield*.
