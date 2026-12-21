---
title: "Publish immutable prepared evidence before the graph commit pointer"
date: 2026-12-21
reversal: "Restore the previous save/export ordering only together with another durable transaction protocol; never delete existing immutable evidence."
---

The merged #3780 implementation saved the graph before sidecars and keyed sidecars only by semantic fingerprint. Evidence failures could leave an unattributed graph; A-B-A-B could overwrite the first audit record. Every attempt now gets a UUID and unique session/activity IRIs, immutable no-replace provenance and dataset paths, and an encoded evidence pointer in the atomically published graph. Sidecars alone are prepared evidence, not a commit claim. Each file is synced before publication. POSIX also syncs the directory. Graph save requires the exact opened bytes under a per-target filesystem publication fence. Existing public tool responses and semantic fingerprints remain unchanged. Orphan prepared evidence remains for investigation after failures; it is never represented as a successful mutation. A lock left by process death fails closed and requires owner recovery, rather than guessing that another writer is dead.

Independent review requires a rooted historical commitment chain, explicit publication uncertainty
after rename, and responses tied to each attempt's own snapshot. New evidence pointers name an
immutable exact prior graph, preserving preceding committed pointers through recurrence and
restart. The physical adapter reconciles failed rename acknowledgements against expected bytes
under its lock. A publication that may have occurred returns `publicationIndeterminate` with
the before-image path; directory sync errors are never swallowed or represented as unchanged
graphs. Recovery inspects both current history and prior bytes before retrying. Responses use
the prevalidated committed snapshot, so a later cooperating writer cannot cause a false CAS
rejection or replace repair validation. Reversing this protocol requires another durable history
and uncertainty contract before changing these optional metadata fields.

Win32 file handles cannot acknowledge a directory sync through the Node or Bun filesystem API.
Keep the synced staging file and atomic link or rename on Windows, without claiming a separate
directory flush under power loss. Determine this from the injected path service before opening
the parent. Never ignore errors from supported operations. Revisit this decision if a native
directory durability primitive becomes available.
