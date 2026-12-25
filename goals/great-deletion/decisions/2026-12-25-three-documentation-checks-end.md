---
title: "Three documentation checks end"
date: 2026-12-25
reversal: "Restore the jobs and their baselines from git history"
---

Three checks end: the count of faults in source comments (JSDoc Ratchet), the
generated interface pages (Docgen) and the limit on type check work per package.

Code examples are still compiled and run before each merge, and every package keeps
its type check.

This changes the ruling d08 of `goals/ci-under-five-minutes` for these three. The
pull request that ends them adds a decision file there with the name of each check.
