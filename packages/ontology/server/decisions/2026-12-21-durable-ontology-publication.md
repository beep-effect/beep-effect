---
title: Ontology publications are synced and conditionally atomic
date: 2026-12-21
reversal: Replace with a transactional durable store before retiring filesystem evidence.
governs:
  - src/aggregates/Session/Session.file-store.ts#makeFileSystemOntologyFileStore
enforcedBy:
  - test/OntologyDurability.test.ts#durable ontology mutation evidence
---

The file store writes and syncs a private staging file before it publishes. Evidence is published by an exclusive hard link, so an existing artifact or symlink is never overwritten. A graph is renamed into place under a per-target lock, right after its exact opened source is compared. Any evidence failure stops the graph commit, and path containment stays in force.
On POSIX the parent directory is synced after each publication. Node and Bun cannot flush a Win32 directory handle, so Windows gets the same staged sync and atomic link or rename, but no guarantee that a new directory entry survives sudden power loss.
The lock fences cooperating stores only. A process killed while holding it leaves a lock that fails closed: establish who owned it and inspect the evidence before removing it.
Evidence uses reserved, UUID-only file names in the existing workspace root. That namespace never replaces a file, even when a write omits the create-only flag or arrives through an alias, and it needs no new directory whose own entry would be unsynced.
The rename and the directory sync are not interruptible. If the captured original bytes, or the confirmed absence, are still there after a rename error, the write was rejected. Once publication may have happened, any later failure is `publicationIndeterminate`, never a claim that the graph is unchanged or that the write is durable.
For a governed write that error names the immutable copy of the prior graph. Recovery reads the current graph and that copy before it retries, and must not overwrite a later cooperating writer.
