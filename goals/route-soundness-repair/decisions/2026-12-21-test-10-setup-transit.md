---
title: "TEST-10 checks the shared Vitest setup dependencies"
date: 2026-12-21
kind: checkpoint
lane: "fix/vitest-setup-transit"
reversal: "Revert the three transit edges, the invariant and the reviewed baseline together. Regenerate the baseline against any intervening changes to the root tasks."
---

The shared setup imports GlobPattern. Give test, test:property and doctest an explicit @beep/glob#transit dependency. Only 74 entries in each family previously reached it, although a glob edit already changed every cacheable hash. The new graph assertion failed on the original definitions and passed after the change. The dry run then reached glob for all 217 unit, 218 property and 218 doctest entries. An edit to the root README changed no hash. The reviewed baseline covers 216 packages and the root digest, including the disabled eyecite test. No cache flag or qualification changed. See [the reviewed inventory](https://github.com/beep-effect/beep-effect/blob/ee12edafa0e42d5749f6417dc8c4d94906f531dd/goals/route-soundness-repair/research/test-10-cache-review.md).
