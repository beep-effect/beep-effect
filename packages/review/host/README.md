# @beep/review-host

The Review host checks one reconciled verdict fact against a frozen import
plan before sending it to Alchemy. It has no live writer or network endpoint.

[prepareVerdictSegments](src/VerdictPlan.host.ts) takes source metadata and
frozen bytes. It checks the digest, UTF-8, line boundaries and blank lines,
then reconciles the whole history and computes individual segment digests.
The host decodes each legacy row directly and checks it again before import.
Use `encodeLegacyVerdict` to translate committed events for the rollback writer.

Persist the plan before importing. Use a fresh destination per frozen source,
one writer, and one import ID per global ordinal. Reserve the `review-import:`
prefix for historical facts. The caller must verify the entire source identity,
size and digest independently and supply the observed metadata, decoded event
and exact bytes from the half-open segment range.

[importVerdictSegment](src/VerdictImport.host.ts) checks the observed plan,
byte count and SHA-256 digest. On an accepted import or retry it checks the
returned stream, version and event. Stop on any mismatch. A receipt mismatch
can mean the destination already contains a different fact under the same ID.
Reconcile it before advancing the checkpoint.

## Resume an offline import

[resumeVerdictImport](src/VerdictJournal.host.ts) takes a verified source,
its frozen bytes and a positive chunk limit. Provide a dedicated writable
SQLite client and a digest service. Call it outside a transaction. Each call
checks the source, reconstructs a private Alchemy model in append order and
stores up to the limit of new events. It reads back all committed segments
before committing the transaction. An error rolls back the entire chunk.
Retry from the same frozen bytes after an interruption.

The limit bounds new writes. Verification still reads the whole source and
replays the stored prefix on every call. When committed equals total, compare
the recovered answers with the legacy reader before any writer change.

The [journal tests](test/VerdictJournal.test.ts) exercise file reopen,
rollback and corrupted checkpoints using synthetic data. The journal is
offline. The application still owns the original writer and its files.

## Exercise a candidate writer offline

After a complete import, [openVerdictWriter](src/VerdictWriter.host.ts)
takes exclusive ownership in SQLite. Each successful open replaces the
previous owner. A stale handle must stop. Send each command with a stable,
unique action ID. Retrying the same command with that ID reads its saved
outcome. A different command with that ID fails.

If the caller has selected a specific event, pass it as the optional third
argument to `writer.send(actionId, command, expected)`. The writer compares
each accepted event with that expectation before commit, including a saved
acceptance on retry. A mismatch fails with `EventMismatch` and rolls back
the current transaction. An earlier commit stays intact. Reopen the writer
and check the committed state before submitting another command.

Each attempt commits the request, outcome and updated positions together.
After a storage failure, reopen and retry with the same ID. Recovery imports
the historical facts and replays subsequent commands through Alchemy.
A disagreement with a stored outcome stops recovery.

For rollback, stop submissions and call `sealVerdictJournal`. A successful
transaction permanently closes this destination to new writers. It returns
the original bytes and appends accepted facts in commit order. Repeating the
export is safe after a lost reply. To check the existing seal without taking
ownership, call `readSealedVerdictExport` with the frozen source. An active
journal returns `None`. Only a verified seal yields bytes and the last accepted
position. Stop on any error or discrepancy. Verify the result in a separate directory
with the old reader before allowing the old writer to append. Preserve the
frozen original. The host never replaces a file or switches an application.

## Compare a cold snapshot

After the first successful writer open, call
[readVerdictSnapshot](src/VerdictSnapshot.host.ts) with the frozen source,
its bytes and the authorized item IDs and kinds in display order. It reads
one SQLite snapshot without taking ownership. It also works after sealing.
Each call builds a fresh in-memory model, so use it for offline comparison.

Compare the log in append order, the per-batch locks and maximum revisions,
the latest judgment for each item and the ordered open list. A rejected
command contributes no fact. The log and batch state include terminal locks.
The projection only consumes judgments, so the host waits for the last
judgment in each batch. Both queries have a five-second timeout. A timeout
fails the comparison and must never be interpreted as an empty queue.

The returned log and latest index cover the entire journal. Candidate IDs
only constrain the open list. Keep the snapshot inside the trusted host.

## Compare a question digest

Pass decoded answer log text, a local calendar day and authorized question
IDs to [readAnswerSnapshot](src/AnswerSnapshot.host.ts). Use empty text
for a missing file only after confirming it is absent. Propagate read errors.
The caller handles UTF-8 decoding and any leading byte order mark.

The snapshot reports the first unfinished line and only imports complete
rows. Count blank lines in diagnostics. Stop a migration if an unfinished
line remains. The private model cannot append answers or dispatch writes.
Keep the entire log inside the host. Only the digest and question states
are filtered by the supplied candidates.
