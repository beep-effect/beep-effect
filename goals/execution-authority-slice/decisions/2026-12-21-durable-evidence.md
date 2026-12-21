---
title: "Publish immutable prepared evidence before the graph commit pointer"
date: 2026-12-21
reversal: "Restore the previous save/export ordering only together with another durable transaction protocol; never delete existing immutable evidence."
---

The merged #3780 implementation saved the graph before sidecars and keyed sidecars only by semantic fingerprint. Evidence failures could leave an unattributed graph; A-B-A-B could overwrite the first audit record. Every attempt now gets a UUID and unique session/activity IRIs, immutable no-replace provenance and dataset paths, and an encoded evidence pointer in the atomically published graph. Sidecars alone are prepared evidence, not a commit claim. Each file is synced before publication, followed by directory sync; graph save requires the exact opened bytes under a per-target filesystem publication fence. Existing public tool responses and semantic fingerprints remain unchanged. Orphan prepared evidence remains for investigation after failures; it is never represented as a successful mutation. A lock left by process death fails closed and requires owner recovery, rather than guessing that another writer is dead.
