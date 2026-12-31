---
title: "Include dependency patches and solver setup in model evidence"
date: 2026-12-30
reversal: "Replace these paths with an equivalent immutable verifier identity in the producer, collector and nightly archive together."
---

A patch can change installed code without changing its filename in the lockfile.
Record the root manifest, patches tree and solver setup alongside the packages
tree, lockfile and vendor tree for runs with model results. Recompute all six
object IDs at collection from the tested commit. Reject older incomplete
manifests and rerun their producers.

Nightly archives keep the three additional IDs in `verifier-inputs.txt` in
that order. Preserve the published three-ID violation record for replay of
existing findings. Its pinned revision identifies the full checkout.
