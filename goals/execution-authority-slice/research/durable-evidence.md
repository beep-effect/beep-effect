# Durable mutation evidence follow-up

Baseline: `429877dbf4`, containing the merged link change #3780. The follow-up preserves active
packet status; the parent owns the eventual PR binding and lifecycle transition.

The #3780 review found that a first sidecar failure could follow a successful graph save, and
that A→B→A→B reused the B fingerprint's sidecar names. Both are audit-integrity failures.

## Publication boundary

Each attempt has a UUID, unique Session/activity identity and distinct provenance/dataset paths.
The physical adapter syncs complete staging bytes, publishes each artifact without replacement,
and syncs the directory. Only after both artifacts succeed does it conditionally rename the
graph, carrying a schema-encoded evidence pointer in its first Turtle comment. Its exact
opened bytes are checked immediately before rename under a filesystem publication lock.

The pointer is the commit association. A sidecar without a committed graph pointer is prepared
evidence, never a successful mutation claim. A failed save leaves the prepared pair available
for investigation. Source reopening retains the pointer even though the in-memory change log
starts empty. A later mutation or recurring graph fingerprint cannot change the old files.

All current public tool responses and semantic fingerprints are preserved. Optional storage
preconditions and pointer metadata extend existing commands without requiring old callers to
supply them. Standalone export path/overwrite guards remain, backed by no-replace storage.

## Fault and recurrence proof

The server's own `OntologyDurability.test.ts` uses the real filesystem adapter and tests both
proposal and verified repair. It injects failures at the first artifact, second artifact,
file sync, stale source fence, graph rename, and interruption. No such failure returns a
successful mutation. It checks graph bytes, retained prepared decision links and publication
order, and verifies both artifact files are readable before the actual graph rename.

The desktop MCP/PGlite test follows the pointer from actual graph bytes, queries the allowed
ledger row, and repeats A→B→A→B. It retains the first actual paths and contents and checks them
after the second B state. Mutation IDs and artifact paths differ despite identical semantic
fingerprints. The repair integration uses the same pointer recovery path.

The owning use-case suite additionally tests provenance with/without decision links and actor
refusal; its orchestration unit tests exercise evidence ordering and conditional save. Server
handler tests cover approval delivery to both entrypoints and missing caller/link refusals.
These address coverage regressions from hosted job 156808727954 without lowering any floor.

## Limits

The filesystem lock coordinates cooperating adapters. It deliberately fails closed after
unclean process death until owner recovery establishes that the holder is dead; it does not
silently evict locks. Uncoordinated direct filesystem writes require owner coordination. The
interruption test simulates termination at the persistence boundary; it is not a power-loss
hardware test. Unreferenced prepared artifacts are retained, never silently removed.

## Verification

Results and final committed head are recorded in the private `ontology-durability.md` handoff.

New artifacts use reserved, UUID-only filenames in the existing workspace root. The adapter
always treats that namespace as no-replace, even if a generic write omits the create-only
flag or reaches it through an alias. Keeping artifacts in an existing directory also avoids
an unsynced newly created ancestor in the durability path.

The full owning use-case package run passed all 65 tests (nine files) with Istanbul coverage.
All previously reported regression rows clear their existing floors: validation statements
96.62%, lines 96.47%, functions 93.54%; tool-service lines 66.45%; package branches 72.8%.
No baseline or floor changed. The coverage summary is retained in the private handoff artifacts.
