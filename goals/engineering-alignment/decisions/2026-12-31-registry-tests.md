---
title: Keep registry comparisons inside Identity
date: 2026-12-31
reversal: Restore the test directory exclusion and move the four composer comparisons back to consumer tests.
---

Consumer tests used the central registry to compute expected values.
That left a runtime dependency on every registered package even when
the module under test imported only its own composer. Keep comparisons
with the named registry entries in Identity. Check the consumer outputs
against published strings or the standalone root.

Apply the existing runtime import rule to test directories. Tests still
need to construct independent expected values, so the restriction on
constructing root composers outside a package leaf stays limited to
non-test directories.
