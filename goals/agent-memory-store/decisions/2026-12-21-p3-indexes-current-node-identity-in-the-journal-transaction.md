---
title: "P3 indexes current node identity in the journal transaction"
date: 2026-12-21
reversal: "Drop the derived identity projection and rebuild it from immutable journal entries while retaining every physical node"
---

The first identity implementation made both existing P2 replay fixture hooks
exceed 120 seconds: each reopened admission store folded the complete journal
and scanned its current nodes. The replacement keeps agent_memory_identity as
a disposable current-node projection with node id, file, kind, revision, exact
content hash, bytes and liveness. NodeCreated, NodeRevised, NodeStatusChanged
and NodeRetired update it in the same writer transaction as their journal
entry and heads. No observation count appears in it. Exact lookups use a
(kind, content_hash, live) index and compare the exact bytes as well.

A pre-P3 or cleared projection is backfilled from the immutable journal in one
transaction, in batches of 100 rows. A consistency check compares the number
of physical nodes and projected rows before a non-gap insert. It runs in the
writer transaction rather than caching successful initialization across a
rollback. The test clears the derived rows, reopens the store and confirms an
exact deferral after the log-only rebuild. The log and every physical node
remain intact throughout.

Non-exact candidate lookup uses the written file as its locality clue and
keeps the Markdown kind fixed. Fused-text candidate edges remain advisory;
only those candidate edges enter the t=2 simhash flag check. This is a
conservative flag prefilter, not a claim-transfer rule or a near-duplicate
recall promise. Explicit handle and operation resolution still takes its
caller's validated live candidate set. The synthetic acceptance labels,
original replay expected counts, timeouts and every SPEC threshold stay fixed.
The successful replay evidence below verifies this remediation locally.

The integrity check compares projection row coverage and its committed journal
cursor. recordOrder advances the projection cursor only when it was already
contiguous; an older writer leaves a gap that later writes cannot conceal.
A stale cursor triggers a log-only rebuild in the writer transaction. This
avoids a full scan of every node head for each insert. The test forces a
same-cardinality stale projection and checks that all projected heads agree
after rebuilding. A deliberately aborted journal append leaves the journal
cursor, heads and identity rows unchanged. The first exact deferral in a newly
created file is asserted to point into the previously imported file.

Pure token and trigram sets are cached per admission layer. Jaccard overlap
counts the intersection without allocating union/intersection sets, with a
mathematically equivalent token upper-bound check. Simhash masks are immutable
constants, and a fingerprint is computed only when an advisory candidate edge
exists. None of these caches is authority, module-global mutable state or a
prevalence signal; matching thresholds and fingerprint values are unchanged.

A reversible control using main's admission/log implementations passed the
history replay in 68.51 seconds on this worker. The final indexed/companion
candidate passes the same three history tests under the unchanged 120-second
fixture hook; the combined history, frozen-occurrence and live deferral run
passes 10 tests in 121.27 seconds. The expected replay numbers, zero-loss oracle
and every SPEC bar are unchanged. Control implementation files were restored
byte-for-byte; no baseline source substitution remains.
