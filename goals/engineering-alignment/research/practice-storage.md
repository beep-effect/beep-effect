# Practice storage before the Review migration

This inventory describes the readers and writers at `a9ffc249197`. Paths
are relative to the configured directories. The first candidate writer
change covers verdicts alone. Keep every original file intact and use only
synthetic directories for the [reversal proof](../decisions/2026-12-29-review-history.md).

## File writer across a service upgrade and rollback

The [service entry point](../../../apps/practice-service/src/bin.ts) kept
both batches readable across the introduction of the optional verdict log
in #4286. All three processes used the default writer. Each launch ran
`bun --no-env-file run apps/practice-service/src/bin.ts serve` with Bun
1.5.0, a fresh port and the same temporary home and Review directory.
Only the hub ran. Each launch rejected a wrong bearer token and a wrong
login with HTTP 403 before the authenticated MCP calls.

For each launch, set `PRACTICE_SERVICE_REVIEW_HUB=true` and both
`PRACTICE_SERVICE_NOTICE` and `PRACTICE_SERVICE_DOCKET_INTAKE` to
`false`. Point `PRACTICE_REVIEW_HUB_DATA_DIR` at the synthetic directory.
Use a fresh random `PRACTICE_REVIEW_HUB_API_TOKEN` and one synthetic
login in `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS`. Send the bearer token and
`Tailscale-User-Login` to `/mcp`. Use `review_record_verdict` for both
judgments and withdrawals and `review_lock_batch` for locks.

1. At `01622643236`, seed a right verdict for `kg-answer:1` in batch A
   at revision 7 and time 200. Create a synthetic `verdicts.jsonl.lock`.
   A withdrawal returned `store-unavailable` and preserved both files.
   Remove the synthetic claim, withdraw the verdict and lock A. Send
   SIGKILL after the lock response and wait for exit.
2. At `577e2e7f845`, repeat the withdrawal on A. It returned `locked`.
   Record a right verdict for the same item in batch B and stop with SIGTERM.
3. Return to `01622643236`. A still refused the withdrawal as `locked`.
   Lock batch B and stop with SIGTERM.

| Process | Rows in file order by batch and revision |
| --- | --- |
| Before upgrade | A7, A8 (withdrawn), A9 (locked) |
| After upgrade | A7, A8, A9, B1 (right) |
| After rollback | A7, A8, A9, B1, B2 (locked) |

After each exit the previous bytes were an exact prefix of the new file
and the claim was absent. The older reader accepted the newer writer's
judgment and continued its revision sequence.

Repeat with separate source trees from `git archive` at each revision.
In each empty tree after extraction, run
`bun install --ignore-scripts --frozen-lockfile --filter @beep/practice-service`.
Run the first and third processes in the older tree and the second in the
newer tree. Both installs reported 287 packages. The same row sequences,
byte prefixes, access denials and lock checks passed. This covers the
service with its filtered dependencies. Full workspace installation,
service manager behavior and migration to a different storage engine
remain separate checks.

## Docket state directory

The [service commands](../../../apps/practice-service/src/Commands.ts)
and [docket layers](../../../apps/practice-service/src/docket/Layer.ts)
compose the store and journal. Dry run and undo planning can read state
without acquiring the writer lock. Undo and run summaries read the journal.

| Path | Existing contract |
| --- | --- |
| `state.json` | The [store](../../../packages/law-practice/server/src/DocketIntake/DocketIntake.store.ts) loads missing state as empty. The JSON object has optional `cursor` and `digestedThrough` and a message-keyed `ledger` defaulting to an empty record. Decode failures surface as `DocketIntakeError` at stage `store` with cause `decode`. Saving writes a unique exclusive owner-only sibling, syncs it and renames it over the destination. The same helper writes `digests/YYYY-MM-DD.md`. |
| `state.lock` | The scoped store links a complete JSON record containing `bootId`, `pid`, `startTime` and `startedAt`, then removes the lock on release. A matching live foreign process causes `state-locked`. The same PID, a different boot, missing or changed process start time, or an unreadable holder can trigger takeover. The store renames a stale candidate aside and checks the moved contents before replacing it. This lock does not protect Review. |
| `journal.jsonl` | The [journal](../../../packages/law-practice/server/src/DocketIntake/DocketIntake.journal.ts) stores `DocketJournalEntry` with `runId`, `kind`, UTC ISO `at` and optional event, message, receipt, idempotency, category and count fields. Preserve creation, adoption, reuse, marking, undo and completion records in append order. A missing file reads empty. The reader skips an unfinished tail and rejects malformed complete records with `journal-decode`. Opening the writer truncates an unfinished tail to the last LF. It syncs appended frames before returning. |

Check [store ownership](../../../packages/law-practice/server/test/DocketIntake.store.test.ts)
and [journal recovery](../../../packages/law-practice/server/test/DocketIntake.journal.test.ts)
separately. Never open the journal writer just to inspect a source snapshot.

## Review data directory

[ReviewFiles](../../../packages/law-practice/server/src/ReviewFiles/ReviewFiles.layer.ts)
provides the three logs to the hub, question publisher and notice flows.
The [JSONL adapter](../../../packages/law-practice/server/src/internal/JsonlLog.ts)
reads missing files as empty. It accepts LF and CRLF, skips whitespace-only
lines and ignores the unterminated final fragment. Complete malformed rows
fail the read. Preserve one-based physical line numbers including blanks.
Verdict and item errors carry a file and line reason. Answer errors carry
an operation and cause but discard that reason.

The adapter creates directories with mode `0700` and files with `0600`,
appends UTF-8 frames and syncs before success. Its permit belongs to one
adapter instance. Before appending to a nonempty file, the adapter checks
that the final byte is LF. It refuses to append after an unfinished row
and leaves the bytes intact. The rollback test removes just the final LF
from a three-row export. The file reader returns two rows, the queue
rejects a new verdict and the importer refuses the third row with
`InvalidRange`. Keep the frozen bytes for reconciliation before activation.

| Path | Existing contract |
| --- | --- |
| `items.jsonl` | `ReviewItemStore` reads the latest item per ID. [ReviewItemLine](../../../packages/law-practice/server/src/internal/ReviewItemLine.ts) projects untagged v1 rows. An empty legacy quote in a source or fact retains raw input and unresolved locations for repair. Ordinary upsert holds those items. New writes encode a `review-item/v2` envelope with `item`. Preserve `ReviewItemStoreError` for read and upsert failures. |
| `answers.jsonl` | [QuestionQueue](../../../packages/law-practice/use-cases/src/QuestionQueue/QuestionQueue.service.ts) appends `AnswerRow` with `itemId`, positive item revision, epoch milliseconds `recordedAt` and optional note. States are `decided` with `optionId`, `pending-on-client` with `resurfaceOn` as YYYY-MM-DD, `keep-reminding` and `withdrawn`. The file writer holds `answers.jsonl.lock` while checking the history and syncing the append. Preserve option validation, the digest date rule and `AnswerLogError` on read or append. |
| `verdicts.jsonl` | [ReviewQueue](../../../packages/law-practice/use-cases/src/ReviewQueue/ReviewQueue.service.ts) appends `VerdictRow` with `itemId`, `batchId`, `verdict`, positive `revision`, `recordedAt`, optional nonempty `note` and optional `lockedAt`. Both times are epoch milliseconds. Omit absent keys. Preserve `VerdictLogError` for read and append. A queue permit surrounds read, decision and append within that queue only. |
| `notice-sent/YYYY-MM-DD` | [DailyNotice](../../../packages/law-practice/use-cases/src/DailyNotice/DailyNotice.service.ts) skips an empty digest. Otherwise [NoticeMailbox](../../../packages/law-practice/server/src/NoticeMailbox/NoticeMailbox.layer.ts) exclusively creates the day file containing the date and LF before sending. An existing claim yields `already-sent`. Other claim failures raise `NoticeMailboxError`. A claim can survive a send failure, so its presence alone cannot establish delivery. |

## Verdict compatibility case

The [existing reduction](../../../packages/law-practice/use-cases/src/internal/latestVerdict.ts)
takes the greatest judgment time per item across batches, breaking ties
by the later source position. Exclude locks from that comparison.
Only `right` and `wrong` close a non-question. A withdrawn or partly
correct judgment reopens it. Questions use the separate answer queue.

The [file test](../../../packages/law-practice/server/test/ReviewFiles.test.ts)
starts with three CRLF rows for one synthetic item. Fresh scoped layers
reopen the same directory after the lock and after the next accepted write.

| Position | Batch | Revision | Recorded ms | Verdict | Expected effect |
| ---: | --- | ---: | ---: | --- | --- |
| 1 | A | 1 | 300 | right | Close the item and keep the note. |
| 2 | A | 2 | 200 | wrong | Position 1 still wins on time. |
| 3 | B | 1 | 300 | partly | Reopen on the tie. |
| 4 | A | 3 | 300 | right | Lock at 400, copying position 1 and its note. B still wins. |
| 5 | B | 2 | 500 | right | Close after a rejected write to A. |

The next revision is one plus the maximum for the item and batch, including
lock rows. The first lock closes the batch. Another write or lock returns
`VerdictBatchLockedError` with that time. Locking an empty batch returns
`VerdictBatchEmptyError`. Compare the entire log and the original byte
prefix as well as the open list. See also the [queue tests](../../../packages/law-practice/use-cases/test/ReviewVerdict.roundtrip.test.ts).

## Replay cases for a replacement reader

The [file-backed tests](../../../packages/law-practice/server/test/ReviewFiles.test.ts)
reopen six synthetic judgments at each prefix, including the empty file.
Every judgment ends with CRLF and a whitespace-only line. Two identical
rows at revision 9 both survive. The first item closes on the first row
and reopens on the fifth, when another batch wins a time tie. The second
item stays open. Each read must preserve the source and return rows in
append order.

Appending a judgment for the first item at time 150 gives revision 10.
Locking the batch at 500 copies the second item's judgment from time 300
and its UTF-8 note, at revision 5. The last append, highest revision and
closing judgment therefore describe different selection rules.

A separate legacy file carries two lock rows with times 600 then 400.
Both a new judgment and a second lock must fail with time 600. An empty
batch must refuse a lock. All three refusals leave the bytes unchanged.
These cases establish old-reader behavior only. Import policy must still
account for inconsistent input before activation.

## Committed writes and visible reads

Run `bun run --bun vitest run test/OpenItems.test.ts` in
[`packages/review/domain`](../../../packages/review/domain) and
`bun run --bun vitest run test/VerdictJournal.test.ts` in
[`packages/review/host`](../../../packages/review/host). Both use synthetic judgments.

| Boundary | Observation |
| --- | --- |
| Command receipt | The same command ID and input return the original receipt after a projection timeout. Changed input fails with `CommandIdReused`. The next accepted write spends revision 2. A signature authenticates the stream and version independently of delivery. |
| Production projection on a manual platform | A strong verdict command can return before `LatestVerdicts` catches up. An ordinary query can still return the old queue. An explicit `caughtUp` wait reports `ConsistencyTimeout` with the missing stream and version. An `atLeast` query waits for delivery and returns the updated queue. |
| Test-only Alchemy view | `BatchActivity.waitFor` reports `WaitTimeout` when no judgment satisfies its predicate. After the initial history drains, a client with `DefaultConsistency` set to `strong` waits for view delivery. The predicate then succeeds. Switching the default to `eventual` made the pending-command assertion fail. |
| SQLite replay | Stalling the host drain during import replay or replay of a new write triggers the five-second `TimeoutError`. The writer remains usable. A fresh snapshot recovers the expected log length, withdrawal position, revision and open item. |

The fixture view consumes real ReviewBatch events. It belongs only to the
test model. Callers of the Review model that need immediate visibility
must still pass the judgment receipt to the dependent query.

## Synthetic recovery and rollback evidence

The following checks use temporary directories and synthetic histories.
They exercise the replacement writer without switching practice data.

- [Frozen import](../../../packages/review/host/test/VerdictImport.test.ts)
  checks byte ranges across UTF-8 notes, CRLF and blank lines. It refuses
  changed retries, invalid UTF-8, malformed rows and an unterminated tail.
- [Journal replay](../../../packages/review/host/test/VerdictJournal.test.ts)
  checks committed prefixes, concurrent retries, fencing, tied timestamps
  and visibility after projection. A failed insert rolls back the chunk.
- [Process recovery](../../../packages/review/host/test/integration/VerdictRecovery.test.ts)
  interrupts import, commit, projection and sealing. A competing writer
  must time out while the child holds the transaction. When the child
  commits a withdrawal first, the next lock copies it at revision 9 and
  position 3. A new connection gets the same receipt on retry. A later
  judgment fails and leaves the position at 3. The opposite order
  exercises the child's lock winning first. Separate runs keep the previous
  writer idle until the child commits. Its first send must fail with
  `Fenced` before another writer opens, without a timeout closing it first.
  The seal also times out while a write holds the transaction. Retrying
  after the withdrawal commits exports the original bytes and exactly one
  revision 8 withdrawal. When the child holds the seal instead, a judgment
  times out, closing that writer. After the child commits, a new connection
  must refuse to open a writer with `Fenced` before any second seal. The
  export matches the original bytes. All 21 cases passed with each parent.
  Two cases kill the lock writer after inserting its receipt inside the
  transaction or after commit before acknowledgement. In the latter case,
  the restarted writer must reject a withdrawal before the first lock retry.
  Both cases end with a single lock at revision 8, the original judgment
  at revision 7 and exactly two attempts including the rejected withdrawal.
  Another child commits an empty-batch rejection and dies before replying.
  After a new judgment fills the batch, replaying the old action returns
  the original rejection. A fresh action with the same request locks it.
  Only the new judgment and lock advance the history position.
- [Original queue rollback](../../../apps/practice-service/test/VerdictRollback.test.ts)
  compares eight prefixes from empty through six judgments and one lock.
  At each prefix, compare the active snapshot with a fresh projection built
  after sealing, closing and reopening SQLite read-only. Check the ordered
  events, notes, revisions and open items against the file queue and compare
  the exported bytes with the input. The lock at time 550 must leave the
  previous judgment in the item index. A later judgment in the other batch
  still changes that index.
  The old queue remains usable after a partial import. The test opens the
  sealed export with the old
  reader and appends through the old writer. A fresh connection to the
  sealed journal must refuse to open a writer with `Fenced`. Sealing again
  must return the same bytes as the first export. The test then reopens
  the file queue and reimports its extended history into a second journal
  to check the original byte prefix and subsequent revision numbering.

Run `bun run beep:test` and `bun run beep:test:integration` in the Review
host package. Repeat the integration file with Node running Vitest.
Both parent runtimes start a Bun child. In Practice Service, run
`bunx --bun vitest run test/VerdictRollback.test.ts`. At `559c9a2a3af`,
31 host unit tests, ten recovery cases under each parent and three
rollback cases passed.

## Synthetic writer handoff

The file adapter claims `verdicts.jsonl.lock` for verdicts and
`answers.jsonl.lock` for answers. Each claim protects one log through its
synced append. This requires every file writer to use the updated adapter. Stop
older binaries before freezing a source. A leftover claim blocks writes
until the owner and log have been reconciled. See the
[server recovery instructions](../../../packages/law-practice/server/README.md).

The rollback fixture opens a file queue at revision 7, takes the exclusive
file claim and reads the frozen bytes. The queue refuses writes before
import, after SQLite accepts a withdrawal at position 2 (revision 8) and
after the sealed export replaces the file. The fixture compares both rows
through the open queue before releasing the claim. That queue then writes
revision 9. The original SQLite writer refuses a late command, and a fresh
file reader sees all three revisions in order.

In the partial import case, SQLite refuses activation with two of three
rows committed. The file queue still refuses writes while the claim is
held. The fixture verifies the original bytes before releasing the claim
and resuming file writes.

Removing the final line break from a rollback copy prevents both append
and reimport. The five rollback cases passed under Bun and Node using
temporary files.

The [authenticated hub test](../../../apps/practice-service/test/hub/Hub.test.ts)
uses the HTTP server and an MCP client against a temporary directory.
While the claim is held, verdict and batch lock requests both return
`store-unavailable` with the message
`The review store failed to append (VerdictLogError).` The message cannot
distinguish a live owner from a leftover claim. Open items remain readable.
After each release the same client can retry. The file contains just the
accepted verdict and lock, and a further verdict returns `locked`.

## Running hub during rollback

Run `bunx --bun vitest run test/Serve.test.ts` in Practice Service. The
[service test](../../../apps/practice-service/test/Serve.test.ts) starts
with a claimed synthetic file and forces the first server bind to fail.
After the 30-second retry the same authenticated client requests a batch
lock before import, after the journal accepts a withdrawal and after the
replacement process publishes the sealed file and dies by SIGKILL.
The fixture then interrupts the service fiber and starts the service again
in the same process with a fresh HTTP server on a different port. A second
authenticated client requests the same lock there. A separate Bun process
then starts the service against the same temporary directory with only the
hub enabled. All three clients must receive the exact storage error above
while the claim remains intact. Sealing also fences the SQLite writer.

The restarted client retries a lock after each of three failed release
checks. The first supplies the position before the accepted withdrawal.
The second changes the withdrawal timestamp by one millisecond while
preserving the row count and byte length. The third restores the exact
bytes but substitutes a foreign claim. Each attempt must return the
storage error and preserve both the installed history and the current
claim. The fixture restores its claim before verifying the accepted
position, installed bytes and legacy reader count together.

Once the fixture releases the claim, the second client retries successfully.
The file must contain the original revision 7, the exported withdrawal at
revision 8 and its lock at revision 9. The lock preserves the withdrawal's
recording time. The service releases its claim after appending.
Another fresh Bun process must report that batch A is locked and leave
the file byte for byte unchanged.

## Competing hubs after release

Two separate Bun processes start authenticated hubs against one synthetic
directory. Both must refuse a lock while the handoff claim is held.
After reconciliation, race both requests. Exactly one must succeed.
The other sees either a busy store or the committed lock. Check that only
revision 8 follows the original revision 7. A third process must see the
lock, leave the bytes unchanged and leave no claim behind.

From the Practice Service workspace, run
`bunx vitest run test/Serve.test.ts test/VerdictRollback.test.ts test/hub/Hub.test.ts`
and repeat with `bunx --bun vitest run` and the same paths. All 22 tests
passed under each parent runtime.

## Restart at the replacement boundary

Run the Practice Service rollback tests under Bun and Node. The parent
waits for a Bun child to report its checkpoint, sends SIGKILL and checks
the exit signal. The child either holds a staged file missing the final
newline, has finished staging, or has renamed the file. The parent keeps
the file claim in place and reopens SQLite using a separate frozen backup.
It preserves a torn copy and rebuilds staging from the sealed export.
A fresh journal writer must be fenced, and the old queue must refuse a
write to the open batch.

Both processes reopen SQLite read-only. They must recover the original
export byte for byte without repeating the seal or claiming ownership.
The last accepted position is three, including the imported row. Compare
the staged file before renaming it or verify the installed file if the
rename already happened. Before releasing the claim, the old reader must
recover the original judgment, the new lock and the withdrawal in order,
and show the item as open. After release, the locked batch still refuses
writes and the other batch accepts revision 2. Reopen the file queue to
verify the result and compare the backup with the original bytes.

The release check compares the installed bytes, the last accepted position,
the decoded row count and the claim contents. Exercise an active journal,
a stale position, an omitted suffix, two swapped rows and a foreign claim.
Each refusal leaves the claim intact. A missing claim fails the read.
The fixture assumes exclusive control of the directory. Reading a claim
and removing it in separate operations cannot protect against replacement
by another process between those operations.

## Authenticated hub with a synthetic journal

The service builds its shared stores once with a caller-supplied SQLite
verdict log. The first hub bind fails. After a 30-second test clock advance,
the second bind succeeds. The test releases the legacy file claim and
temporarily renames the SQLite history table. An authenticated client
gets the same public read error when listing items and recording a verdict.
Once the table returns, the same client withdraws the imported judgment at
revision 8, locks the batch at revision 9 and gets a locked-batch error on
another attempt. The sealed export must preserve the original revision 7
bytes and append exactly the withdrawal and lock.

After sealing, the legacy file remains writable. A write to a different, unlocked
batch must report an unavailable store. The original file stays unchanged.
A separate read-only connection must find the same sealed bytes at position
three. The test covers a bind retry with one client. It does not prove
that resubmitting a command after a lost reply is safe.

The ReviewFiles test selects a second directory for verdicts and checks the
identity of the supplied service. A verdict appears only in that log. A new
answer and review item are visible through the original hub directory.

## Restart the file-backed hub from the authenticated export

The same [service test](../../../apps/practice-service/test/Serve.test.ts)
stops the candidate service and closes its journal before installing the
sealed bytes under a synthetic file claim. The release check compares the
installed bytes with a read-only export and checks that the file reader sees
three rows. A fresh service process refuses a second lock on batch A and
records a judgment on batch B. Another fresh process locks B at revision 2.
Each append preserves the entire preceding file. The copied judgment retains
the recorded time of the first write to B.

This exercises the file-backed service with synthetic data in a temporary
directory. The test controls the directory exclusively and does not simulate
a power failure while replacing the file.


## Signed writes across processes

On Linux x64 with Bun 1.5.0, two separate processes ran with networking
isolated using `unshare --user --map-root-user --net`. The rehearsal used
the [OpenItems fixtures](../../../packages/review/domain/test/OpenItems.test.ts)
and the pinned Alchemy packages. Repeat the check in the Review Domain workspace.

1. Provide `ReviewMemory` and `Domain.SecretReceiptKey` with synthetic
   fixture A to a scoped in-process Review API. Record a right judgment
   for item x in batch A at time 100. Check that the first commit and
   receipt have the same signature. Write only `stream`, `version` and
   `sig` to a temporary JSON file and exit. Use a dedicated file because
   projection logs also go to standard output.
2. Start a new process with only the saved write, `RuntimeContext.phantom`
   and a fresh key layer. Call `ReceiptKey.verify` on the original write,
   version 2, stream `another-batch` and the original write with signature
   `!`. Repeat with fixture B. Change only one field per case.

| Key | ReviewBatch/A at version 1 | Version 2 | Other stream | Malformed signature |
| --- | --- | --- | --- | --- |
| A | accepted | refused | refused | refused |
| B | refused | refused | refused | refused |

The signature covers stream and version. It cannot establish payload
equality, authorize a read or prove that a local journal survived restart.
The automated test rebuilds services within one process. It also checks
that a signing failure leaves an unsigned commit visible to the projection.

## Default writer during service operation

[Serve.test.ts](../../../apps/practice-service/test/Serve.test.ts) starts
docket intake, the daily notice and the authenticated HTTP hub together.
It uses synthetic mailbox and docket inputs and an in-memory filesystem.
With no verdict log override, the hub serves the stored docket question.
While a handover holds `verdicts.jsonl.lock`, a verdict attempt reports
`store-unavailable`, preserves the claim and leaves the log absent.
After release, the same request succeeds. The next intake cycle leaves
exactly one revision in the configured file and no loop has stopped.

## Synthetic rollback release

The restart test keeps the file writer locked while the journal is active.
After sealing, the release helper checks the committed position, installed
bytes, legacy row count, every decoded row in replay order and claim owner.
The test injects a shorter legacy read and a same-length read with one
changed timestamp while the installed bytes stay intact. Both leave the
claim and file unchanged and the running hub refuses a batch lock.
Restoring agreement lets the hub lock the recovered revision.

## Remaining verification

Verify writer selection and reconciliation in the packaged service.
The synthetic rename alone does not prove durability across power loss.
