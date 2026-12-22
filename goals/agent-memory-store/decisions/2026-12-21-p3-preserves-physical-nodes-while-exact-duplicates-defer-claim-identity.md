---
title: "P3 preserves physical nodes while exact duplicates defer claim identity"
date: 2026-12-21
reversal: "Remove write-time identity metadata by a versioned migration preserving every physical node and parent chain"
---

An exact duplicate is a claim-identity deferral, not deletion of a physical
Markdown node. Admission still appends the submitted node, with its exact bytes,
file and predecessor, and records a tier-0 pointer in a WriteIdentified companion event in
the same transaction. Its deferred outcome names the existing node. This preserves
the ordered partition, dependent inserts and log-only reconstruction. Gap nodes
never defer or flag. Near-duplicate flags persist in WriteIdentified.flags and
return on landed outcomes; they never change admission or text. The frozen
NodeCreated, NodeRevised and NodeStatusChanged payloads remain byte-identical; existing journal bytes are never regenerated.

Captured replacements and status moves record operation continuation on their
existing node in the same companion-event transaction. The standalone resolver
checks explicit handles and captured operations against live candidate revision and kind. Without that authority,
exact text defers, symbol identity or token similarity creates candidate edges,
and all other writes mint. Symbol and similarity decisions cannot encode claim
transfer. The API takes an already validated live candidate set; it is not a
trust boundary for untrusted caller evidence.

The observation layer owns separate SqlEventJournal tables and supports the
four typed event kinds. Counts are computed from the journal as distinct
lineages across kinds. Rebuilding the layer preserves them. No admission,
retrieval, ranking or gate dependency may import the observation service or
read its count accessor; a transitive source-dependency test enforces that.

Current-node lookup uses the rebuildable SQLite projection described in
`p3-indexes-current-node-identity-in-the-journal-transaction`, avoiding a full
journal fold per replay store. Only live nodes of the same Markdown kind
participate. Fingerprints are cached inside each admission layer; no
module-global state or prevalence enters them.

The observation runtime is Layer.fresh so composing it with MemoryLogLayer on
one SQL client cannot memoize the memory EventLog runtime under the wrong
journal. A shared-client integration test checks both raw journal tables as
well as the service outputs; the journals remain separate on composition.

The existing P2 replay counters use the pre-existing toClaimGateResult
projection when tallying successful operations: both landed and deferred are
admitted. A deferred insert still has its own physical node in the export.
The independent byte/content-loss oracle, all expected replay counts and every
AC-3 threshold stay unchanged; held and rejected operations still do not count
as successful. The resolver-needed judgment remains at P5.

Frozen occurrence tests rejected optional metadata fields on the old node
schemas: even defaults changed their binary re-encoding. The final design
therefore leaves those schemas untouched and appends WriteIdentified with the
physical node id, revision, author, identity decision and flags. Admission and
hold resolution append the node event and companion in one journal transaction.
Gap insertions have no claim companion. Projectors ignore companion content
while advancing their normal journal cursor. The original frozen fixtures pass
without regeneration.
