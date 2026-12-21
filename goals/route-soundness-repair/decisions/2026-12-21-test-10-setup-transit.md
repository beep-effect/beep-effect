---
title: "TEST-10 checks the shared Vitest setup dependencies"
date: 2026-12-21
kind: checkpoint
lane: "fix/vitest-setup-transit"
reversal: "Revert the three transit edges, the invariant and the reviewed baseline together. Regenerate the baseline against any intervening changes to the root tasks."
---

The shared setup imports GlobPattern. Give test, test:property and doctest an explicit @beep/glob#transit dependency. Only 74 entries in each family previously reached it, although a glob edit already changed every cacheable hash. The new graph assertion failed on the original definitions and passed after the change. The dry run then reached glob for all 217 unit, 218 property and 218 doctest entries. An edit to the root README changed no hash. The reviewed baseline covers 216 packages and the root digest, including the disabled eyecite test. No cache flag or qualification changed. The source digest on main predates the six fingerprint inputs from #3787. We kept all six inputs and checked each change across the same 217 subjects. The policy fingerprint matches main and the cache audit has no findings. See [the reviewed inventory](https://github.com/beep-effect/beep-effect/blob/363814d5f7b6129f57b00699418c356b328bc08b/goals/route-soundness-repair/research/test-10-cache-review.md).
