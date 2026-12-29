---
title: "Ban inline suppressions in owned code"
date: 2026-12-29
reversal: "Change the directive and lint rules together, with explicit tests for any newly permitted syntax and scope. Keep negative type tests independently verified."
---

Refactor avoidable violations and test narrow technical boundaries with allowed and rejected examples. A blanket exemption hides adjacent violations. Verify each negative type test against the intended diagnostic and a positive counterpart.
