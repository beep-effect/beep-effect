---
title: Check internal Corpus Restore examples without starting recovery
date: 2026-12-30
reversal: Restore the prior comments and remove the Corpus Restore internal lint override together.
---

Use the public schema entry point for ledger examples. Check the accepted
and rejected discriminants independently of file contents. For private
operations, construct the Effect and assert that it is an Effect without
running it. Test hooks stay on the existing source-only path.

The package doctest excludes internal directories. Check the new examples
separately with the package compiler and synthetic values. No example
authorizes a restore, a change to stored records or access to live data.
