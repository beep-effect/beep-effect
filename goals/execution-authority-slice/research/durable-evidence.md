# Durable mutation evidence follow-up

PR #3799 extends the decision links from #3780 and preserves the regression cases from #3800.

The #3780 review found that a first sidecar failure could follow a successful graph save, and
that A→B→A→B reused the B fingerprint's sidecar names. Both are audit-integrity failures.

## Publication boundary

Each attempt has a UUID, unique Session/activity identity and distinct provenance/dataset paths.
It first durably stores the exact prior graph, including its predecessor pointer. The current
graph roots a historical commitment chain; abandoned attempts remain outside that chain.
The physical adapter syncs complete staging bytes, publishes each artifact without replacement,
and syncs the directory on POSIX. Only after the prior graph and both artifacts succeed does it rename the
graph, carrying a schema-encoded evidence pointer in its first Turtle comment. Its exact
opened bytes are checked immediately before rename under a filesystem publication lock.

The pointer is the commit association. A sidecar without a committed graph pointer is prepared
evidence, never a successful mutation claim. A failed save leaves the prepared pair available
for investigation. Source reopening retains the pointer even though the in-memory change log
starts empty. A later mutation or recurring graph fingerprint cannot change the old files.

A desktop save that supplies only a path and session reads the destination's current pointer
and carries it forward. The store checks those exact source bytes under its publication lock.
An unreadable or malformed pointer stops the save. A missing destination uses create-only
publication so a concurrent creator keeps its file. Saving a copy starts a new history.
The comparison protects the interval between reading the destination at save time and
publishing the write. It does not detect edits made before that save began.

Creation uses a hard link. A competing creator causes a normal rejection. A lost link
acknowledgement, interruption or cleanup failure after publication reports
`publicationIndeterminate`. Replacement uses a rename and applies the same rule.
The adapter compares the file with its prior state under the lock when a publication fails.
Only a confirmed unchanged file or a known create-only conflict permits ordinary rejection.
Governed mutations supply the immutable before-image recovery path. Success responses use the attempt's
own validated snapshot, avoiding unlocked post-save reads of another writer's later graph.

All current public tool responses and semantic fingerprints are preserved. Optional storage
preconditions and pointer metadata extend existing commands without requiring old callers to
supply them. Standalone export path/overwrite guards remain, backed by no-replace storage.

## Fault and recurrence proof

The server's own `OntologyDurability.test.ts` uses the real filesystem adapter and tests both
proposal and verified repair. It injects failures at the before-image, provenance, dataset,
file sync, stale source fence, graph rename, and interruption. Post-rename directory open/sync,
rename acknowledgement, unreadable reconciliation, staging cleanup and lock release produce
explicit uncertainty with exact prior bytes. Legacy rename failures still reject normally when
the captured prior state is confirmed intact. No such failure returns a successful mutation.
The tests check graph bytes, retained prepared decision links and publication order, and verify
both artifact files are readable before the actual graph rename.

Two independently constructed services interleave commits after lock release: each entrypoint
returns its own fingerprint and repair validation despite the later writer. Post-publication
read failures cannot affect a successful response. A fresh child process receives only the
workspace root and recovers all three committed evidence records through the latest graph,
excluding an abandoned prepared attempt without retaining any earlier artifact paths in memory.

The desktop MCP/PGlite test follows the pointer from actual graph bytes, queries the allowed
ledger row, and repeats A→B→A→B. It retains the first actual paths and contents and checks them
after the second B state. Mutation IDs and artifact paths differ despite identical semantic
fingerprints. The repair integration uses the same pointer recovery path.
The historical chain also resolves three distinct allowed ledger rows from the current graph.
The focused desktop execution-authority and ontology-MCP suites pass all 15 tests.

The owning use-case suite additionally tests provenance with/without decision links and actor
refusal; its orchestration unit tests exercise evidence ordering and conditional save. Server
handler tests cover approval delivery to both entrypoints and missing caller/link refusals.
These address coverage regressions from hosted job 156808727954 without lowering any floor.

## Limits

Windows uses the same staged file sync, exclusive hard links and atomic graph replacement.
Node and Bun cannot open and flush the parent directory through their Win32 file API.
This adapter therefore makes no additional power-loss guarantee for Windows directory entries.
It still propagates payload, publication and cleanup errors. POSIX directory failures retain
their original rejection and indeterminate-publication behavior.

The filesystem lock coordinates cooperating adapters. It deliberately fails closed after
unclean process death until owner recovery establishes that the holder is dead; it does not
silently evict locks. Uncoordinated direct filesystem writes require owner coordination. The
interruption test simulates termination at the persistence boundary; it is not a power-loss
hardware test. Unreferenced prepared artifacts are retained, never silently removed.

## Verification

Results and final committed head are recorded in the private `ontology-durability.md` handoff.
The full desktop package audit exceeded the worker's 6 GiB scope; its partial result is kept
separate from the passing focused integrations and owning-package proofs. Hosted validation
remains authoritative for gates that this worker cannot complete.

New artifacts use reserved, UUID-only filenames in the existing workspace root. The adapter
always treats that namespace as no-replace, even if a generic write omits the create-only
flag or reaches it through an alias. Keeping artifacts in an existing directory also avoids
an unsynced newly created ancestor in the durability path.

After integrating #3800, all 68 use-case tests passed across nine files with Istanbul coverage.
All previously reported regression rows clear their existing floors: validation statements
96.62%, lines 96.47% and functions 93.54%. Tool-service lines reached 67.3% and package
branches reached 73.2%.
No baseline or floor changed. The coverage summary is retained in the private handoff artifacts.

The integrated branch passed all 82 server tests in six files with Istanbul coverage.
Handler branches are 100%. The file store covers all lines, statements and functions
and 31 of 32 branches (96.87%). This run includes the reserved-namespace overwrite
and in-flight-lock checks and eight physical creation cases. Six of those cases failed
before the fix. Each creation case keeps a hard link to the original graph and verifies
that the old bytes survive both successful and failed creation attempts.

The three Windows cases reproduced the old failure and passed with the directory guard.
They exercise ordinary desktop replacement, proposal and repair using real staged files.
Each forces a payload sync failure, verifies that the graph is intact, then checks successful
publication order and the original hard-linked bytes. On Linux the fixture supplies the
Win32 separator and rejects parent handles while retaining the host filesystem operations.
On Windows it keeps the native path service. These results came from Linux.
