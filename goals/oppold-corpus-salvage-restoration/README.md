# Oppold Corpus Salvage Restoration

Status: the first lines of [`SPEC.md`](./SPEC.md).

**Paused by operator ruling (finish board, 2026-11-13).** It still has data value, but it is blocked on the execution-identity question, and the 11-05 consolidation already did most of the recovery. Set it to paused so nothing claims to be in flight. No lane is working on it; to resume it, move its row to Now in [`docs/ROADMAP.md`](../../docs/ROADMAP.md). Decision: [`decisions/2026-11-13-finish-board-ruling-pause.md`](./decisions/2026-11-13-finish-board-ruling-pause.md).

This packet closes two separate gates. P0 preserves and independently verifies
the current T7 salvage state. The transformation wave then restores mail,
reconciles all three recycle volumes, and converts distinct legacy-Word
digests while retaining the originals.

## Next action

Read the [2026-11-05 workstation consolidation handoff](history/2026-11-05-workstation-consolidation-handoff.md)
before resuming. It records verified encrypted recovery, applied exact-copy
retirement, changed legacy-path behavior, retired temporary backup inputs and
an independent native extraction/publication job still in progress. Refresh its
private receipts; do not replay sealed families or treat backup/native extraction
as this packet's P2 acceptance. The packet stays `paused` until it is picked up.

### Retained 2026-10-14 recovery stop

Recovery ordinal 5 sealed failure with TikaSecondPassFailure (exit 1,
empty output, no truncation), retained as unsupported recovery evidence;
never a third attempt. Ordinals 7/8/9 never started. The restoration code
itself has changed since that freeze, so the old launcher and the old
manifests cannot start a run. See history/p2/2026-10-14-recovery-progress.md.
No accepted recovery output.

### When the goal resumes

The restore tool is now the package `packages/tooling/tool/corpus-restore`.
The other beep corpus commands this packet cites, such as beep corpus provenance, were last on main at the tag
pre-great-deletion-2026-12-24.

The [2026-12-24 freeze amendment](./decisions/2026-12-24-recovery-freeze-moves-to-the-corpus-restore-package.md)
says how ordinals 7, 8 and 9 can run:

1. Put the corpus data back on a disk. The tool is proven on made-up data only.
2. Write and commit one new manifest per ordinal, just before its run. It names
   the merged commit, the digest of the launcher file and the engine versions
   installed that day.
3. Start the ordinal with the package's `restore-launch` command. The package
   [README](../../packages/tooling/tool/corpus-restore/README.md) lists its
   arguments and exit codes. Compare the manifest with the machine first: a
   refusal with code 70 or higher uses up the ordinal's one attempt.

## Launcher

```text
/goal follow the instructions in goals/oppold-corpus-salvage-restoration/GOAL.md
```

## Reading order

1. [`SPEC.md`](SPEC.md) - normative scope, acceptance gates, constraints,
   decision log, and capability inventory.
2. [`PLAN.md`](PLAN.md) - P0-P3 sequencing and exit criteria.
3. [`GOAL.md`](GOAL.md) - compact execution launcher.
4. [`research/SOURCES.md`](research/SOURCES.md) - inherited provenance and
   capability citations.

## Provenance

Graduated 2026-08-24 from
the oppold-corpus-overhaul exploration ([`BRIEF.md`](./research/oppold-corpus-overhaul/BRIEF.md),
[`DECISIONS.md`](./research/oppold-corpus-overhaul/DECISIONS.md))
as G1, the exploration's only promised-now candidate. Pipeline v2, semantic
ingestion v2, enrichment v2, and practice-kg bundle v2 remain gated MAP
re-entry points. The solo-practice corpus kit remains deferred.

## Latest evidence

The [workstation consolidation handoff](history/2026-11-05-workstation-consolidation-handoff.md)
adds later operational context. The dated entries below retain their original
outcomes and are not live job status.


2026-10-14 reboot resume: recovery ordinal 5 sealed failure, exit one;
TikaSecondPassFailure (empty stdout, no truncation), unsupported recovery
occurrence, no third attempt. Retained 354,621,761 bytes; family elapsed
1,264,398 ms; memory peak 30.1G; zero accepted store/child rows. Main
integration succeeds, but three JSDoc blocks fail frozen source equality.
Ordinals 7/8/9 unstarted; no new execution or identity override. See
history/p2/2026-10-14-recovery-progress.md.

2026-10-14: Recovery engine #1731 merged at 226087bfda. Four fresh
manifests were committed before launch for failed ordinals 5/7/8/9.
Ordinal 5 started at 13:38:59.023Z; its sole detached family unit is active
in archive re-verification. Both real sandbox smokes, four focused
restoration tests and two recovery regressions pass. Knowledge refs has
fifteen inherited gates in eleven documents matching main, zero introduced
gates. No recovery terminal outcome yet; old sealed state retained.


2026-10-14: Ordinal 9 sealed failure, result one, one unapproved engine-failure.
Input 456,877,056 bytes; retained output 1,177,728,174 bytes; family elapsed
7,222,485 ms. Timing supports attachment-repair elapsed-budget exhaustion;
exact cause unresolved. Nine sealed: five accepted, four failed. Accepted
families reconcile 19,438 children. Frozen policies and identities match.
See history/p2/2026-10-14-first-wave-terminal.md and the bounded recovery amendment.


2026-10-14: Ordinal 9 launched at 08:42:20Z after both admitted sandbox
smokes, four focused tests and the full sixty-second interval. Capacity
403,566,137,344 bytes. Eight prior seals, policy identities and ledger hashes
unchanged. Execution source matches the existing fallback amendment;
no accepted ordinal-9 outcome or runtime-policy match is claimed yet.
Knowledge refs has one attributed inherited documentation gate from #1685.


2026-10-14: Family 8 sealed failure, result 1 and one unapproved engine-failure.
Retained output 1,037,230,305 bytes from 436,306,944 input bytes; family
elapsed 2,996,198 ms, within retained ceilings. Partial dispositions: 109
repaired occurrences / 95 distinct digests, 95 unsupported, zero unchanged.
96 copies and 95 Tika outputs; the unmatched PDF copy reproduces Tika exit
1, empty stdout and TikaException/IOException counts. No accepted store
or child rows. Retained digests independently match; eight sealed, five
accepted and three failed, ordinal 9 unstarted. No retry or next launch.
See history/p2/2026-10-14-family-08-stop.md.

2026-10-14: Family 7 sealed failure, result 1 and one unapproved engine-failure.
Retained output 910,603,343 bytes from 354,026,496 input bytes (2.572133310x).
Family elapsed 7,211,513 ms; no accepted store or terminal child rows.
Partial dispositions: 288 repaired occurrences / 245 distinct digests,
217 unsupported; 246 repair copies and 245 Tika files. One unmatched PDF
copy near the attempt time cap supports elapsed-budget exhaustion; exact
cause is unresolved because the generic catch discarded it. Five accepted,
two failed, two unstarted; no next launch or retry.
See history/p2/2026-10-14-family-07-stop.md.


2026-10-14: First bounded wave stopped at family 5. Result 1, one unapproved
engine-failure, zero store or terminal child passes, zero warnings and
interruptions. Input 157,975,552 bytes; retained output 354,621,626 bytes,
amplification 2.244788016x; family 1,491,085 ms, within retained ceilings.
Partial dispositions: 108 repaired occurrences / 98 distinct digests,
217 unsupported, zero unchanged. Retained copies/Tika outputs 99/98.
The unmatched 3,020-byte GIF reproduces Tika exit 1, empty stdout and
TikaException. All nine frozen identities match. Four accepted, one failed,
four unstarted; P2 remains in-progress. No next launch or retry.
See history/p2/2026-10-14-first-wave-stop.md.


2026-10-14 — Fourth bounded P2 family accepted: one store, 836 accounted
children (796 engine plus 20 repair-copy and 20 Tika children), zero warnings,
exceptions or interruptions. Both derived digest sets match 20 distinct
repaired digests; 23 repaired occurrences, 62 unsupported, zero unchanged.
Input 119,120,896 bytes; output 337,512,124 bytes (2.833357835x); attempt
4,789,718 ms, family 4,797,300 ms. All ceilings and frozen identities hold.
Four of nine accepted; ordinal 5 is the sole active family after renewed
admitted preflight, sixty seconds and the 100 GB floor. P2 remains incomplete.

2026-10-13 — Second bounded P2 family accepted: one store, 4,310 accounted
children (4,064 engine plus 123 repair-copy and 123 Tika children), zero
warnings, exceptions or interruptions. Both derived digest sets equal the
123 distinct repaired digests; 125 repaired occurrences, 218 unsupported,
zero unchanged. Input 98,804,736 bytes; output 265,766,621 bytes
(2.689816620x); attempt 2,588,015 ms, family 2,611,137 ms. All ceilings
and frozen identities hold. Two of nine sealed; next ordinal awaits preflight.
P2 remains in-progress and incomplete.

2026-10-13 — First bounded P2 family accepted: one store, 3,785 accounted
children (3,623 engine plus 81 repair-copy and 81 Tika children), zero warnings,
exceptions or interruptions. Dispositions: 82 repaired occurrences / 81
distinct digests, 233 unsupported, zero unchanged. Input 61,727,744 bytes;
output 147,490,617 bytes (2.389373197x); attempt 769,470 ms, family 847,540 ms.
All ceilings and frozen identities hold. Family 2 is active, seven unstarted;
P2 remains in-progress. Both real smokes and four focused tests pass again.

2026-10-10 — Fresh P1 slice sealed acceptance: one store pass, zero warnings,
exceptions or interruptions, 3,339 accounted children (3,237 engine plus 51
repair-copy and 51 Tika children). Attachment dispositions: 59 repaired
occurrences / 51 distinct digests, 147 unsupported, zero unchanged. Input
56,140,800 bytes; promoted output/family disk usage 132,668,272 bytes
(2.363134690x); attempt 809,685 ms, family 822,686 ms. All ceilings hold.
Archive re-verification took 254,472 ms before family start. Four focused
restoration tests pass. P1 complete, P0/P4 complete, P2/P3 pending, lifecycle
active. PR3 #1606 merged; PR4 records the outcome and post-push receipts.
See `history/p1/2026-10-10-fresh-slice-acceptance.md`.


2026-10-10 — Run-5 selector regression passes: a new mail family uses the original
sealed archive, creates a distinct transformation identity and output tree, and
leaves the first terminal ledger unchanged. All five focused tests pass. The
fresh live slice uses the retained object, engines and ceilings after PR3 is
content-final; its outcome is separate evidence for PR4.

2026-10-10 — Sealed P1 diagnosis attributes an attachment-reuse engine defect.
Eleven repaired digests and 22 unsupported dispositions preceded a duplicate
attachment. Two real Tika invocations exited 0 with unchanged extracted content
and one differing parser-duration field. First-evidence reuse passes the new
synthetic regression. The fresh family is authorized by run 4; acceptance is
pending. See `history/p1/2026-10-10-engine-failure-diagnosis.md`.


2026-10-09 — PR1 #1596 merged the probe-proven Tika capture and portable-name
fixes. The frozen live slice ran once and sealed a failure: one unapproved
`engine-failure`, zero store passes, zero warning rows, and zero terminal child
rows. Attachment dispositions: 11 repaired, 22 unsupported, zero unchanged.
Input 56,140,800 bytes; retained output 115,418,004 bytes (2.055866749x);
family elapsed 350,398 ms; archive re-verification 282,677 ms. The output fits
the frozen disk/time ceilings, but final child reconciliation did not complete.
The four fresh synthetic exception/accounting/resume cases pass. P1 remains
in-progress; no second launch or artifact mutation is authorized. See the
handoff and frozen run manifest for aggregate evidence and digests.

2026-10-06 — P0 resumed and P4 opened (lane E, corpus provenance completion).
The 2026-08-27 archive run had stalled at a 90.25 GB root-archive partial;
the source tree had since lost 1,818 operator-deleted noise files (recorded
as inherited loss, see `SPEC.md` decision log). The run resumed under
re-measured denominators on a USB 3 link and **closed P0**: 11,451 objects /
348,605,703,418 bytes preserved, independent verification 11,451/11,451, zero
unapproved rows. The catalog now registers the T7 run (10,696 rows) and the
2026-10 tom-pc run (8,237 rows; 35,707 files / 18,464 distinct digests in
all). Full-hash reconcile: 5,086 T7 files (28.5 GB) have a copy elsewhere in
the corpus home; 5,610 (320.1 GB, 4,354 distinct digests, including the four
large PSTs and both OSTs) exist only in the preserved payload. P4 schemas and service contracts
landed (`ProvenanceIndex.schemas.ts`, `ProvenanceIndex.contracts.ts`), and the
header index ran over both mail trees: 118,771 + 122,730 messages, 72,980 +
101,107 with RFC 5322 headers, 116,951 + 186,180 attachments, 1,539 + 1,582
embedded items (`staging/provenance/messages-<tree>.jsonl`).

2026-10-07 — P4 attachment repair applied and the census run (lane E). The
byte-signature repair scanned 299,998 files directly under `Attachments/` in
both mail trees and renamed 299,371 (exact completion 267,237; fully eaten
extension 31,228; remnant mismatch 515; inexact 16; 627 left as
`ambiguous-mime`, 375 already consistent from the interrupted first run);
zero collisions, missing or size-changed sources. Two append-only journals
(375 + 298,996 rows) are the undo input. pffexport keeps Windows backslashes
inside attachment names (793 proposals in the refresh tree alone); the first
apply stopped on them and the path schema was corrected
(`CorpusRelativePath`, see the decision log), after which the header index
was regenerated so its attachment paths match the repaired tree. Metadata
census (`staging/provenance/metadata.jsonl`, exiftool 13.55, magic-identified):
346,062 files over `raw/` (25,763), `incoming/` (16,521), `organized/`
(3,780; its 28 symlinks into `raw/` dedupe to their canonical path) and the
two attachment trees (115,402 + 184,596); 344,908 read cleanly, 1,154 engine
errors kept as rows, 60,643 with an author, 102,883 with a creation date, 67
file types (PDF 88,648; JPEG 80,115; GIF 64,599; PNG 48,679; ZIP 19,637; DOC
13,090). P4 is complete; the hand-off to workstreams C and D goes through the
orchestrator with file names, counts and digests only.


2026-08-27 — P0 in progress. Bar-v2 preservation schemas landed in the repo
CLI Corpus command family (`Preservation.schemas.ts`): occurrence identity,
six attempt outcomes with pre/post source-stability observations, the
five-class inherited-loss opening balance, two-state capacity preflight with
an approved ceiling, fresh-process verification outcomes, and the tagged
provenance-ledger record decoding beside legacy salvage rows. Services,
streaming runners, and synthetic proofs are next; no archive run has
occurred.
