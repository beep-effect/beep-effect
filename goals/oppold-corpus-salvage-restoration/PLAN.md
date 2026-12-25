# PLAN — Oppold Corpus Salvage Restoration

Mutable execution plan. `SPEC.md` is normative; this file sequences the work.

## Status

Status: `active`

## Current storage and resumption context

Read the [2026-11-05 workstation consolidation handoff](history/2026-11-05-workstation-consolidation-handoff.md)
and refresh the private operator receipts before executing this plan. Legacy
archive paths can resolve through verified links; the old temporary backup
capture is retired. A separate native worker family is still in progress and
has not met this packet's restoration gates. Preserve the existing frozen
manifests and the accepted/failed seals. The phase evidence below remains dated
proof, not authority to repeat completed operations.

The [2026-12-24 freeze amendment](./decisions/2026-12-24-recovery-freeze-moves-to-the-corpus-restore-package.md)
answers the execution-identity stop of 2026-10-14. The restore commands are now
in `packages/tooling/tool/corpus-restore`. Run them from the repository root:

```bash
bun run packages/tooling/tool/corpus-restore/src/bin.ts <command> --corpus-root <directory>
```

## Phases

Current phase state:

- **P0 Preservation gate:** tooling is implemented. The approved archive run
  started 2026-08-27 (`restore-preserve`, 400 GB ceiling) and stalled the same
  day at a 90.25 GB `root-archive.zip.partial` when its writer process died;
  the tree payload was never started. Resumed 2026-10-06 (lane E) under
  re-measured denominators after the source changed: see the 2026-10-06
  decision-log entries in `SPEC.md`. **Complete 2026-10-06:** sealed run
  `t7-salvage-2026-08-10:1791318827540:2721` preserved 11,451 objects
  (10,695 files, 755 directories, the verbatim root archive) /
  348,605,703,418 bytes with zero unapproved rows; the fresh-process
  `restore-verify` reported terminals=11451 passes=11451 over the same bytes.
- **P1 Mail vertical slice:** run-bound source-path extraction, child
  reconciliation, attachment repair, sandboxing, hard resource ceilings, and
  synthetic exception lanes are implemented. **Complete 2026-10-10:** the fresh
  slice sealed acceptance with one store pass, 3,339 accounted children, zero
  warnings/exceptions, and measured disk/time amplification within ceilings.
- **P2 Transformation wave:** recycle, legacy-Word, and acceptance tooling has
  synthetic occurrence, fidelity, restart, tamper, and acceptance-integrity
  coverage; the single live wave follows the passing slice.
- **P3 Close:** reconcile every ledger, write the reflection, drive the final
  PR to mergeable through Yeet, and flip packet state in that same PR.
- **P4 Provenance index:** normalized per-message header index over every
  pffexport tree, attachment clipped-extension repair with an undo journal,
  and an exiftool metadata census over base files and attachments, shipped as
  `beep corpus provenance` tooling and run on the corpus home. Opened
  2026-10-06 from the salvage coverage audit; runs alongside P1-P2 and
  precedes P3.

## P0 — Preservation gate (this week)

The existing `corpus salvage` command violates bar v2 because it hashes a
whole source in memory before copying and fails closed on an existing
destination. P0 is tool work followed by the archive operation, not a rerun.

1. Define archive-object, content/occurrence, inherited-loss, terminal outcome,
   and verification schemas.
2. Define service contracts for streaming hashing, archive writing,
   truncate-and-resume-by-hash, manifest persistence, and independent
   verification.
3. Implement focused synthetic proofs for large streaming input, interrupted
   attempts, existing partial and complete destinations, mismatches,
   unreadable entries, and crash recovery.
4. Record capacity preflight and an approved ceiling.
5. Copy once while hashing into atomic destinations under
   `raw/t7-salvage-2026-08-10/`. Keep `oppold-corpus.zip` verbatim and
   separate as its own archive object.
6. From a fresh process, reparse the destination manifest and verify every
   terminal row against destination bytes.
7. Extend the out-of-repo `raw/provenance.jsonl` ledger and seed the
   inherited-loss ledger from the ratified aggregate opening classes.
8. Run the bar-v2 fail-closed checks for the recorded absent recycle tree,
   the post-staging E-tree mutation class, and row-by-row source-manifest
   reconciliation.

**Exit:** P0 has zero unapproved terminal rows and an independent PASS. No
transformation result contributes to this gate.

**Met 2026-10-06** (lane E): 11,451 terminal PASS rows, 0 unapproved,
independent verification 11,451/11,451.

## P1 — Mail vertical slice

1. Select one non-stub PST occurrence from a recycle surface using metadata,
   never a client filename.
2. Run a public source-path libpff process at concurrency one with `-m all`.
3. Persist raw engine output, per-child digests, child counts, warnings,
   failures, and atomic attempt promotion under the following P1 location inventory:

   | Surface | Location |
   | --- | --- |
   | Corpus home | `~/data-home/oppold-corpus` |
   | P1 run root, relative to corpus home | `staging/restoration/runs/t7-salvage-2026-08-10/**` |
   | Run-root children | `ledgers/mail/slice.jsonl`, `output/mail/slice/`, and `writer-claims/` |

4. Repair attachment types from byte signatures and run second-pass
   extraction.
5. Exercise corrupt, password, and codepage lanes with synthetic fixtures.
6. Measure disk/time amplification and compare it with the approved ceiling.

**Exit:** zero unaccounted children and approved amplification. Otherwise stop;
do not expand to the estate.

**Not met 2026-10-09:** the one frozen slice sealed `family-acceptance-failure`
after one unapproved `engine-failure`; zero store passes and zero terminal child rows.
Retained output 115,418,004 bytes / input 56,140,800 bytes (2.055866749x), family
elapsed 350,398 ms. Eleven repairs and 22 unsupported dispositions are recorded,
but final child acceptance is absent. Stop without retry; the orchestrator owns any
fresh-ledger route. P1 is in-progress, P2/P3 remain pending.

**Progress 2026-10-10:** the first slice sealed an unapproved engine failure.
Diagnosis attributes repeated Tika extraction of duplicate attachment digests:
parser-duration metadata changes between invocations. Run 4 authorizes a fix and
one fresh slice after its PR is content-final. Fresh run-root label:
`t7-salvage-2026-08-10-p1-2026-10-10-engine-fix`, under the same corpus restoration runs
parent, with `ledgers/mail/slice.jsonl`, `output/mail/slice/`, and `writer-claims/`.
The original run is retained; P1 remains in-progress until fresh acceptance.
Run 5 authorizes `--preservation-label t7-salvage-2026-08-10` independently of
the fresh output label. Launch follows content-final PR3 #1606 and preflight;
the fresh manifest and private log policy retain the original freeze evidence.
The outcome lands later as PR4; P1 remains in-progress until accepted.


**Met 2026-10-10:** fresh family accepted one store with zero unaccounted
children. Input 56,140,800 bytes; output 132,668,272 bytes (2.363134690x);
attempt 809,685 ms, family 822,686 ms. All 3,339 children reconcile (3,237 engine
plus 51 repair-copy and 51 Tika children); 59 repaired occurrences / 51 distinct
digests, 147 unsupported, zero unchanged. No warnings, exceptions, or interruptions.
Both sealed families are retained; see the fresh slice acceptance record.

## P2 — Transformation wave

Run the remaining work in this order. The commands are `restore-mail`,
`restore-recycle` and `restore-legacy-word`; `restore-accept` then reconciles
their ledgers.

Recovery ordinals 7, 8 and 9 are still open. They run one at a time, each with a
new manifest written just before its run and started with `restore-launch`.
Ordinal 5 never gets a third attempt.

1. Restore the mail estate store by store. Reconcile every child and assign
   non-PST families an explicit process, quarantine, or defer outcome. The
   store list includes the four containers that had no copy anywhere before
   P0 closed on 2026-10-06 and now live only in
   `raw/t7-salvage-2026-08-10/payload/tree`: the 24,544,478,208-byte PST
   (f-oip-law), the 12,387,542,016-byte PST (a-OppoldIPLaw), and the two OSTs
   (f-outlook-cache, about 1.0 GB together). Their extraction belongs here,
   not to P4.
2. Reconcile all three recycle volumes with the valid-pair, missing-`$R`,
   orphan-`$R`, and duplicate classes. Reconcile directory trees and apply
   the declared path/collision policy.
3. Format-validate and convert distinct legacy-Word digests in a pinned
   sandbox. Retain originals, measure the declared fidelity dimensions, and
   quarantine terminal exceptions.

**Exit:** all three family ledgers reconcile, the wave stays within approved
disk/time ceilings, and no more than one full transformation run occurs.

## P4 — Provenance index

Opened 2026-10-06 from the read-only salvage coverage audit, which found no
normalized header index on disk (only pffexport sidecars), the attachment
extension repair proposed but never applied, and no per-attachment or
document metadata census. Schema → service → implementation order applies
(`internal/ProvenanceIndex.schemas.ts`, `internal/ProvenanceIndex.contracts.ts`).

1. Header index: walk `staging/<tree>/children/*.export`, emit one
   `MailMessageIndexRecord` per item (MAPI headers, RFC 5322 headers where
   `InternetHeaders.txt` exists, recipients, body, attachments, embedded
   items) to `staging/provenance/messages-<tree>.jsonl` with a counts-only
   summary. Both the base and the 2026-07-refresh trees are indexed.
2. Attachment repair: sniff every file directly under `Attachments/` by magic
   bytes (`file --mime-type`/`--extension`), classify against the clipped
   name remnant, write proposals, then `apply` with an append-only rename
   journal and a tested `undo`. Never infer a type from the name alone.
3. Metadata census: `exiftool` (magic-identified, batched) over `raw/`,
   `incoming/`, `organized/`, and every `Attachments/` file; normalized
   fields plus the raw tag set to `staging/provenance/metadata.jsonl`.
4. Hand the summaries to workstream C (pass-3 identification) and the
   practice-kg bundle; record counts only in the packet.

**Exit:** both mail trees indexed with summaries, the repair journal applied
and its undo proven on a synthetic tree, the census complete over the named
roots, and `beep corpus provenance` covered by package tests.

**Progress 2026-10-07:** steps 1-3 ran on the live trees: 118,771 + 122,730
messages indexed (regenerated after the repair so attachment paths are
post-rename), 299,371 attachment extensions repaired from 299,998 scanned
with two undo journals and zero skips,
census 346,062 files (344,908 ok, 1,154 engine errors kept as rows) over the
five named roots. Step 4 is the orchestrator hand-off to workstreams C and D.

## P3 — Close

1. Reconcile preservation plus mail, recycle, DOC, warning, failure, mapping,
   and inherited-loss ledgers. No unapproved terminal row may remain.
2. Record aggregate evidence only: counts, verification results, disk/time
   amplification, and terminal exception classes.
3. Write `history/reflections/<YYYY-MM-DD>-<agent>.md` through `/reflect` and
   pass `bun run beep lint reflection-artifacts`.
4. Run `bun run beep yeet repair`, `verify`,
   `publish --pr --message "<conventional commit>"`, and `monitor` until
   `merge-ready: yes` (a message-less publish is only valid for an
   already-committed clean HEAD or the explicit amend/no-edit retry).
5. Flip every authoritative closeout surface together in the same PR as the
   final work and closeout reflection: `initiative.status` and the top-level
   `lifecycle` in `ops/manifest.json`, the README `Lifecycle:` token, and the
   final phase status — partial flips trip the goals doctor's
   status-consistency findings.

## Current blockers

P0 is sealed under the 2026-10-06 re-measured denominators (decision log).
P1 ceilings are set by the 2026-10-09 sizing-probe decision: ratio 4, two hours
per attempt, 2 GiB total output, and twelve hours total elapsed. Only P2's
ceilings remain undecided. The two probe-proven pre-run fixes merged through
#1596 before the first live slice. That immutable failure remains evidence;
the run-4/5 authorized fresh family passed after the PR3 engine and selector
fixes. P1 is complete; only P2 ceilings and expansion remain for the orchestrator.
Recovery ordinals 7, 8 and 9 wait for the operator to resume the goal, for the
corpus data on a disk, and for their new manifests.
The T7 exFAT volume
carries a dirty flag;
an unmounted `fsck.exfat` is an operator decision and is not required for the
read-only archive run.

## Execution notes

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep all corpus paths, object records, and ledgers outside this public repo.
- If a parent-MAP gate fires, reopen the exploration at `decompose`. Do not
  append G2-G4 or bundle v2 to this packet.


## P2 bounded-wave launch preflight — 2026-10-10

Run-8 authorizes the first wave after #1609 merged. Retained ceilings and the
P1 measured basis are recorded in SPEC. Plan nine remaining non-stub PST
occurrences in ascending size/object identity order, one fresh family at a time,
with 60 seconds between successful seals. Stop at the first failure; no code
change inside the wave. Stub-sized and non-PST estate obligations stay open.

Run-8 launch stopped because slice scope selected the accepted P1 occurrence,
full scope selected the entire estate and was forbidden, and the public options
had no bounded occurrence selector. Run 9 authorizes that selector; P2 stays
pending until run-10 execution. Zero families started; P1 remains complete.


Run-9: nine inputs at most 536,870,912 bytes, range 61,727,744 to 456,877,056;
eighteen larger remaining occurrences await a later ceiling ruling. Membership
is pinned in history/evidence/p2-first-wave-membership.json. PR6 adds the public
bounded selector; run 10 launches the wave after content-final. No family started.


## P2 bounded-wave launch — 2026-10-13

PR6 #1611 merged at 6eb3d03677. Run-10 go and its branch correction
authorize the first wave. All nine source identities match the sealed archive;
each has a pre-launch freeze record. Family 1 is active under detached
beep-heavy; zero families sealed at the first transformation observation.
Its policy matches the freeze record. Four focused tests and both real
sandbox smokes pass. See the dated handoff and first-wave progress record.

P2 is in-progress, not complete. Continue one family at a time, reconcile
acceptance before progressing, wait 60 seconds between successful seals,
and stop at the first failure. No source/engine/launcher changes inside
the wave. Existing blockers about the absent public selector are historical:
PR6 closes that precondition. Later estate, recycle and DOC obligations
remain open; P3 remains pending. PR7 records the terminal wave outcome.


**Run-11 progress 2026-10-13:** family 1 accepted and fully reconciled:
3,785 children, zero warnings/exceptions, 2.389373197x amplification,
769,470 ms attempt / 847,540 ms family. After renewed preflight and sixty
seconds, family 2 is active under the same frozen launcher. One of nine
sealed; seven not launched. Continue sequentially from the dated handoff,
stop at the first failure, retain all sealed state. P2 remains incomplete.


**Run-12 progress 2026-10-13:** family 2 accepted and fully reconciled:
4,310 children, zero warnings/exceptions, 2.689816620x amplification,
2,588,015 ms attempt / 2,611,137 ms family. Both derived digest sets
match 123 distinct repaired digests. Two of nine sealed; ordinal 3 awaits
renewed preflight through shared heavy admission. The full sixty-second
interval is complete. Continue with the same frozen launcher sequentially,
stop at the first failure and retain all state. P2 remains incomplete.


**Runs 13+ progress 2026-10-13:** renewed real engine smokes and four
focused restoration tests pass after shared admission. All frozen identities
match; two of nine accepted families retain their ledger hashes. After a
full sixty-second interval and 332,194,398,208 free bytes, ordinal 3 was
submitted to the sole detached family unit with the unchanged frozen script.
The watcher reconciles its terminal result before ordinal 4. P2 remains
incomplete; stop at the first failure, retain all state and never retry seals.


**Standing continuation 2026-10-13:** family 3 accepted and fully reconciled:
4,416 children, zero warnings/exceptions, 2.494159146x amplification,
2,409,929 ms attempt / 2,430,372 ms family; 154 repair digest pairs.
After renewed admitted smokes/focused proof and sixty seconds, ordinal 4
was submitted with the SAME frozen launcher as the sole wave unit.
Three of nine accepted; P2 remains incomplete. The watcher resumes after
the unit ends. Retain every family; stop at the first failure.


**Standing continuation 2026-10-14:** family 4 accepted and fully reconciled:
836 children, zero warnings/exceptions, 2.833357835x amplification,
4,789,718 ms attempt / 4,797,300 ms family; 20 repair digest pairs.
Renewed admitted smokes and four focused tests passed; a full sixty-second
interval followed. Ordinal 5 submitted with the SAME frozen launcher as the
sole wave family unit, with 422,327,496,704 free bytes. Four of nine accepted;
P2 remains incomplete. Watcher resumes after unit 5 ends and reconciles all
acceptance conditions before ordinal 6. Stop at the first failure; retain state.


**Standing stop 2026-10-14:** family 5 exited 1 and sealed one unapproved
engine-failure. Four families accepted, one failed, four unstarted.
A read-only reproduction of the unmatched GIF repair copy gives Tika exit 1,
empty stdout and TikaException. All frozen identities and retained ceilings
hold; no terminal children or store pass were published for family 5.
The wave is stopped; ordinal 6 must not launch and family 5 must not retry.
P2 remains in-progress. See history/p2/2026-10-14-first-wave-stop.md.


**Run 17 continuation 2026-10-14:** the orchestrator supersedes the preceding
ordinal-6 prohibition and authorizes ordinals 6-9 with the SAME frozen launcher.
Four accepted families plus family 5 sealed-failure are retained. Renewed
admitted preflight and the full sixty-second interval precede ordinal 6;
stop and diagnose any further sealed failure. Family 5 is not retried or
accepted. Separate parser-exception recovery follows the wave. P2 incomplete.

Ordinal 6 submitted 2026-10-14T01:07:39Z after full interval and capacity
417,793,134,592 bytes. Unit beep-heavy-corpus-restore-p2-2026-10-13-6.service;
five of nine sealed, four accepted plus family 5 failed. Driver resumes
after unit 6 ends; 7-9 unstarted. Runtime acceptance is pending.


### 2026-10-14: first bounded wave stops again at family 7

Seven of nine sealed, five accepted and two failed (5 and 7). Ordinals 8-9
remain unstarted under Run 17's further-failure stop rule. P2 remains
in-progress; family-7 elapsed-budget diagnosis is qualified by lost exception
cause. See history/p2/2026-10-14-family-07-stop.md. No retry or next launch.


**Continuation 2026-10-14 06:26Z:** ordinal 8 submitted as the sole detached
wave family unit after the 06:25Z fallback freeze amendment, renewed admitted
smokes/focused proof, sixty seconds and 407,447,691,264 free bytes. Seven
sealed: five accepted, families 5 and 7 failed; ordinal 9 unstarted.
Immutable manifests and launcher unchanged; execution source delta recorded
before launch. Standing driver reconciles ordinal 8 after its unit ends.
P2 remains in-progress; separate failed-family recovery and larger estate
obligations remain open. Never retry a sealed family.


### 2026-10-14: first bounded wave stops at family 8

Eight families sealed: five accepted (1-4 and 6), three failed (5, 7, 8).
Family 8 result 1, one unapproved engine-failure. The unmatched PDF repair
copy reproduces a nonzero/empty frozen Tika second pass; precise original
cause remains unavailable. Bytes and time fit their ceilings. Ordinal 9
is unstarted; no next launch or retry. Publish the aggregate stop record
and await orchestrator continuation/recovery scope. P2 remains in-progress.
Separate family-5/7 recovery, the new family-8 parser follow-up, eighteen
larger occurrences and estate/recycle/DOC gates remain open.
See history/p2/2026-10-14-family-08-stop.md.


**Authorized continuation 2026-10-14 08:35:38Z:** ordinal 9 launched once
at 08:42:20Z under the unchanged launcher and committed fallback amendment.
Eight prior families sealed: five accepted, three failures (5/7/8).
Driver reconciles the ninth seal before its separate record PR. One bounded
recovery amendment for 5/7/8 follows; commit it and obtain the orchestrator's
approved reply before recovery launch. Repeated PDF second-pass failure is
unsupported, with no third attempt. Eighteen larger occurrences and
estate/recycle/DOC gates remain open for P3; P2 remains in-progress.


**Terminal wave 2026-10-14:** nine sealed, five accepted, four failed
(5/7/8/9). Ordinal 9 timing supports attachment-repair elapsed-budget
exhaustion. No retry. Publish the separate terminal record and bounded
5/7/8 recovery amendment; next extraction-engine binding and orchestrator
approval required before launch. Family 9 needs explicit recovery scope.
Eighteen larger occurrences and estate/recycle/DOC gates remain open for P3.


**Recovery authorization 2026-10-14 11:14Z:** failed ordinals 5/7/8/9 have
one bounded recovery batch using the SAME Java/Tika chain. The engine PR
lands on main before execution. Four fresh sequential tool families, one
occurrence/attempt each, use new manifests and attempt 22,320,000 ms;
family 43,200,000 ms, ratio 4, 2 GiB output and 100 GB floor stay fixed.
Preserve original cause classes/stable fields without messages. Repeated
second-pass failure is dispositioned unsupported, never tried a third time;
sealed failures and partial repairs stay evidence. No launch in the engine
PR preparation run. Eighteen larger occurrences and estate/recycle/DOC
gates remain open for P3. P2 stays in-progress.


**Recovery freeze 2026-10-14:** engine PR #1731 merged at 226087bfda.
Main integrated; source identity matches main. Four new pre-launch manifests
bind failed ordinals 5/7/8/9, one fresh family each, concurrency one and
one recovery attempt each. Attempt 22,320,000 ms; family 43,200,000 ms,
ratio 4, 2 GiB output and 100 GB floor retained. Both admitted sandbox
smokes and four focused tests pass. Launch ordinal 5 after committing
freeze records and the full sixty-second interval; driver resumes after
seal review. Repeated second-pass failure is unsupported with evidence,
never accepted partial output or a third attempt. P2 stays in-progress;
eighteen larger occurrences and estate/recycle/DOC gates stay open for P3.


**Recovery launch 2026-10-14:** ordinal 5 started at 13:38:59.023Z in
beep-heavy-corpus-restore-p2-recovery-2026-10-14-5.service. Sole live
recovery family; archive re-verification active, result pending. The driver
waits for this unit, then relaunches the lane to reconcile seal/children,
fill the manifest policy digest once and progress to 7/8/9. No recovery
accepted yet. All old families and their evidence remain immutable.


**Recovery reboot resume 2026-10-14:** ordinal 5 sealed failure, result 1,
TikaSecondPassFailure (exit 1, empty output, no truncation); unsupported
recovery disposition, never a third attempt. Retained 354,621,761 bytes;
family 1,264,398 ms; memory peak 30.1G. Main integration imports three
JSDoc-only blocks in Corpus.service.ts, violating the frozen launcher's
whole-directory byte comparison. Ordinals 7/8/9 remain unstarted pending
orchestrator identity resolution; frozen manifests/launcher unchanged.
