---
title: "Finished goal and exploration packets are hard-deleted"
date: 2026-12-24
reversal: "Restore the paths from the recovery tag or from the parent of the deleting commit"
---

Question: what happens to finished goal and exploration packets?

Answer: tag `main`, then delete every finished packet and stub, up to about
19,000 files. No new stubs and no archive round. Files that tests and CI read
move first.

This replaces the tombstone rule in `goals/README.md` and the closeout skill.
Those change in the same PR, or agents recreate the stubs.
