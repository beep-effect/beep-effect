---
title: Run the pure CLI Kit examples as assertions
date: 2026-12-30
reversal: Revert the example markers and regenerate package scripts. Keep syntax validation in the rewrite planner.
---

Use the existing doctest runner for CLI Kit examples that pass its purity
checks. Keep all examples in the compiler check, including private examples
that import a relative module. Do not expose a private module to run a snippet.

The marker planner must skip malformed expected expressions and ambiguous
JSON display output. A numeric prefix can parse through error recovery and
a printed array can be a serialized string. Neither is evidence of a valid
equality assertion. Keep literal observations and test both rejection cases.

Explicitly mark the reviewed internal examples that import direct siblings.
Compare structured values before serialization. Detect JSX using syntax nodes
so TypeScript type arguments such as `O.none<number>()` remain runnable.
A generic arrow or angle-bracket assertion can produce a JSX element with
a zero-width closing tag during parser recovery. Require a written closing
tag for paired elements. Keep TSX fences and React imports excluded.

A marked example in a top-level source module may reference that same
module via its package-local `@/` alias. Keep other aliases excluded.
The command construction and process entry examples stay outside the
in-process runner. Exercise those separately in child processes with
synthetic arguments so the runner never invokes the platform exit hook.
