---
title: "P3 candidate implements identity and observation; scoped proofs recorded"
date: 2026-12-21
kind: checkpoint
reversal: "Supersede with the hosted proof and merge checkpoint; reopen any failed acceptance criterion"
---

Candidate baseline: current main contains P2/#3184 (f25ed5ed30b), and the
explicit AC-3 resolver-budget deferral to P5 is retained. P4 is not opened.
No personal notes, transcripts, client data, external model or indexer is used.
The package remains private, so no release changeset is warranted.

Implemented: schema-backed tiered write identity and conditional abstention,
write-time operation links, exact claim deferral without deleting physical
Markdown nodes, persisted advisory t=2 simhash flags, a separate durable
observation EventLog with distinct-lineage counts, and a local adapter owning
SCIP JSON definitions with span-only re-verification. The identity runtime uses
no occurrence counters. Imports and pre-P3 payloads retain their frozen wire format; new metadata
lives in atomic companion records.

Measured synthetic acceptance, one declared labeller per fixture:

- AC-4: each of split, merge, move+edit, reorder, duplicate and paraphrase has
  0/512 false continuations (3/n 0.586%) and 103/512 abstentions (20.12%).
  The 1,100-item independent delete-and-rewrite control mints with candidate
  edges, never claim transfer (zero-transfer bound 3/1100, 0.273%). Evidence
  availability is fixed by the fixture decision; real capture coverage is not
  inferred from these conditional tests.
- AC-5: all four typed observation kinds survive journal rebuilds; repeated
  occurrences from one lineage count once, and unknown nodes count zero.
  A transitive import/count-access guard excludes observations from admission
  and retrieval dependencies. Shared-client composition has its own journal
  isolation check.
- AC-7: 129/130 duplicate claims defer to exact tier-0 records (99.23%);
  all 130 physical content nodes and their exact file bytes survive restart,
  zero dropped (3/130 bound 2.31%). Near-duplicate flags are advisory and
  journaled. Four identifier-control strata have 0/1010 false flags at t=2
  (3/n bound 0.297%). These are synthetic regression rates, not estimates of
  the original spike's private corpus or real-world populations.

The focused suite initially passed 15 tests, and the selected P2 admission,
agent-write, event-schema and P3 regression passed 62 tests. Bounded package
verification first caught an introduced Digest dependency escaping the SCIP
resolver closure; it was captured and provided inside the returned method.
The full package verification now passes lint, audit (build, type checking,
unit and integration tests) and docgen. The complete unit run caught the
intentional new WriteIdentified tag missing from the schema tag-list test;
that list now includes the companion event. Original replay expectations,
timeouts and frozen fixtures remain unchanged. The worker final check passes
its local gates; cheap-gates, lint-policy, check, docgen, doctest, fallow and
coverage remain deferred to hosted CI by the worker profile. Publication,
independent review, hosted verification and merge remain the parent's work.

Final remediation evidence: the history-only main control passes in 68.51 s;
the candidate's unchanged history hook now passes, alongside frozen occurrence
roundtrips and live deferral/index recovery (10 tests, combined 121.27 s).
Metadata is now in atomic WriteIdentified companion records, preserving every
frozen node-event payload. The derived index has a contiguous journal-cursor
fence; cleared and stale projection recovery, global exact lookup and rollback
are exercised by the live-write fixture. Temporary diagnostic logs were removed.
