---
title: Check immediate discards of nested Effects in Repo Sanity
date: 2026-12-31
reversal: Remove the law command and its Repo Sanity test together when the compiler covers the same fixtures.
---

A synchronous thunk can build a lazy write without running it. Replacing its
success value immediately then loses the write. Check direct calls and the
first pipe stage so that composing the result through flatten stays valid.

Filter tracked application and package sources by syntax before loading their
TypeScript projects. Use resolved declarations to distinguish Effect imports
from shadowing locals, and require every thunk signature to return an Effect.
An unknown result or mixed union is insufficient evidence. Skip declaration
files and generated directories. Reject candidates with no project.

Run this check with the repository scans so it can inspect tracked files in
CI without requiring a checkout in the isolated unit suite.
