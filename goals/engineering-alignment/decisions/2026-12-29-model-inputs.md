---
title: "Identify committed model inputs in partition manifests"
date: 2026-12-29
reversal: "Replace the three Git object IDs with per-model dependency records once the verifier proves their completeness."
---

For a partition carrying model results, resolve the packages tree, Bun lockfile
and vendored Alchemy tree at the execution commit. Check the ordered paths and
object IDs again at collection, including results outside the coverage plan.
A missing input or a manifest without its required identities fails collection.

The packages tree includes model sources, tests, hosts and shared dependencies.
Using the whole tree deliberately includes unrelated packages until the affected
model graph can narrow that scope. The lockfile identifies the declared solver
dependency and the vendor tree covers the kept archives and provenance record.
These IDs describe committed inputs. They cannot detect a modified installation
or establish which executable ran.
