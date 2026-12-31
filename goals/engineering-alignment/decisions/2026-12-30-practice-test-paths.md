---
title: Limit practice tests to the two private modules they exercise
date: 2026-12-30
reversal: Restore the two test path wildcards and matching package Vitest aliases.
---

The server tests import ReviewItemLine and VerdictSnapshot. Resolve just
those names from the server test project and derive Vitest aliases relative
to that same project. Use-case tests need no private imports and can use the
shared configuration directly. This leaves public package maps unchanged.

For both packages, probe every internal module and a prospective new module
with and without an extra path segment. Of 72 matches tested across the two
Vitest configs and the shared config, only the two server imports should
match. The previous patterns also matched 22 unintended names. TypeScript
must agree with Vitest for both test projects.
