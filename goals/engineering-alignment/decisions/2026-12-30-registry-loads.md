---
title: Guard runtime identity registry loads independently of leaf presence
date: 2026-12-30
reversal: Restore the leaf presence condition and the earlier import fixtures together.
---

A missing private composer must not exempt a workspace from the registry
boundary. Check literal module loads in scanned TypeScript files outside the
identity package, including re-exports and deferred imports. Keep the existing
diagnostic name so consumers can still group reports by rule.
The explicit `@beep/identity/index` export loads the same barrel as the package root.

Declaration-level type imports and exports disappear during emit. Inline type
specifiers can leave an empty runtime import under verbatim module syntax.
Tests may still load the registry to compare the public identity with the
package composer. This check covers direct literal loads and does not resolve
computed module names.

Parentheses, assertions and other erased wrappers retain the same runtime
expression. Follow only their expression operand and the first argument of
a loader call. This keeps literal types and extra arguments out of the report.

The parser decodes escaped module names. The text prefilter therefore passes
any file containing a backslash to the parser. Directory enumeration and
file reads must succeed before the command can report a clean scan.
