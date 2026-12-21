---
title: Ontology publications are synced and conditionally atomic
date: 2026-12-21
reversal: Replace with a transactional durable store before retiring filesystem evidence.
governs:
  - src/aggregates/Session/Session.file-store.ts#makeFileSystemOntologyFileStore
enforcedBy:
  - test/OntologyDurability.test.ts
---

The file-store stages and syncs complete private files before publication. Evidence uses an
exclusive hard link, so an existing artifact or symlink cannot be overwritten. Graph writes
compare the exact opened source under a per-target lock immediately before rename. On POSIX
the adapter syncs the parent directory after each publication. The Win32 path service selects
the same staged sync and atomic link or rename without opening the directory. Node and Bun
cannot flush Win32 directory handles through this API, so Windows has no separate guarantee
that a new directory entry survives sudden power loss. Errors from supported operations
propagate. Any evidence failure stops the graph commit. Path containment remains in force.

The lock fences all cooperating file-store instances. A process killed while holding it leaves
a lock that fails closed; recovery must establish ownership and inspect evidence before
removing it. Arbitrary external filesystem writers do not participate in this protocol.

New artifacts use reserved, UUID-only filenames in the existing workspace root. The adapter
always treats that namespace as no-replace, even if a generic write omits the create-only
flag or reaches it through an alias. Keeping artifacts in an existing directory also avoids
an unsynced newly created ancestor in the durability path.

Graph rename and parent-directory acknowledgement run without cooperative interruption. A
rename error is reconciled under the writer lock against the captured original bytes or confirmed
absence, including legacy calls without an expected-source precondition. If that state remains
intact, the failure is an ordinary rejection. Once publication may have happened,
directory open/sync, rename acknowledgement, staging cleanup and lock-release failures become
`publicationIndeterminate`, never an assertion that the graph stayed unchanged. Governed writes
carry the exact immutable prior-graph recovery path in that error. Recovery inspects the current
graph and this snapshot before retrying; it must not overwrite a later cooperating writer.
An indeterminate result deliberately does not claim durable success or roll back another edit.
