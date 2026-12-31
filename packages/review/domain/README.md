# @beep/review-domain

The [Review model](src/Review.model.ts) hosts one [ReviewBatch](src/ReviewBatch/ReviewBatch.aggregate.ts)
per sitting. RecordVerdict assigns an item revision. LockBatch copies the most
recent judgment and adds a lock time. A tie goes to the later append. The
revision comes from the highest revision for that item in the sitting, even
when that row has an older timestamp. The host supplies times and must
validate historical facts before importing them.

For interleaved sittings, run [planVerdictImport](src/ReviewBatch/ReviewBatch.transition.ts)
on the complete sequence before writing. Its one-based ordinal identifies a
fact in the input sequence. Its expected version counts preceding facts in
that batch. Submit one fact per step in plan order. Grouping by batch can
reverse a tie. Keep the judgment time in the payload and let the platform
stamp the import. The host must verify the frozen source and compare each
receipt with its intended fact before advancing on a retry.

Use [reconcileBatch](src/ReviewBatch/ReviewBatch.transition.ts) on the complete
sitting in append order. Preserve duplicate judgments and original revisions.
Stop on the first inconsistent fact, including a repeated lock. The returned
ordinal starts at one within that sitting. Keep the original file positions
for diagnostics and for ordering judgments across sittings.

[Batch tests](test/ReviewBatch.test.ts) exercise these decisions in memory. The
practice service still owns writes. The proof fixture below tests a smaller
model and does not establish the full model’s invariants.

The model uses integer UTC epoch milliseconds within the JavaScript date
range. Convert legacy UTC values at the host boundary. The bounded search
exercises the five outcomes reachable from an empty sitting in three commands.
The two RevisionExhausted paths require a larger history. Tests import the
largest safe revision and check both refusals and subsequent writes to another item.

The lock proof runs on ReviewBatch itself. Alchemy treats nextRevision and
advance as pure, schema-preserving functions of revision data. Neither receives
the batch lock or closing state. Under those assumptions the lock invariant
and transition hold independently of list length. The proof does not establish
revision arithmetic. Exploration executes both helpers directly, and a separate
test checks updates at every position in a 128-item history. Without abstraction
the pinned prover checks revision lists only through two entries.

The [revision fixture](test/fixtures/RevisionStep.aggregate.ts) calls both production
helpers directly with one arbitrary prior counter. It proves that replay keeps
the larger revision for a matching item, preserves an unrelated counter and
appends the new item. Allocation starts at one for a different item, increments
a matching revision and refuses to increment the largest safe integer. This
proof covers one step with one prior counter. The [bounded search](test/RevisionStep.search.test.ts)
checks both items after every prefix using revisions 1, 2 and the two largest
safe integers. Merge checks cover all 512 three-step histories. Nightly checks
cover all 4,096 four-step histories. Separate tests exercise larger lists.

## Open items

[LatestVerdicts](src/ReviewBatch/LatestVerdicts.projection.ts) routes judgments
from all batches to one projection key. Its position breaks timestamp ties
across batches and stays the same on redelivery. Lock copies are excluded.
The host must submit historical judgments in original append order and wait
for delivery before serving reads. A projection position is local to that
log and cannot replace an original file offset for rollback.

[OpenItems](src/ReviewBatch/OpenItems.query.ts) filters candidate IDs and kinds
in supplied order. Callers supply authorized candidates and can pass a write
receipt to wait for its projection. The in-memory implementation exercises
this path without exposing a network endpoint or changing practice storage.

## Engine qualification

Run `bun run beep:test` here. The [batch fixture](test/fixtures/Batch.aggregate.ts)
tracks whether a verdict exists and whether the batch has been locked. A lock
requires a previous verdict. After the lock, no command may emit an event.
The second aggregate deliberately accepts a verdict after locking.

The [tests](test/Batch.prove.test.ts) check symbolic proofs, bounded exploration
and native model search. The failing case must produce a concrete violation
on the third command. Keep the fixture classes exported from their own module
so the source reader can load them without registering tests again.

These fixtures use synthetic IDs. They omit verdict payloads, item revisions,
history, access and persistence. The existing practice service still owns writes.

## Question answers

The host resolves the authorized question and its distinct option IDs and supplies
the recording time. Only the [answer payload](../contract/src/Question/RecordAnswer.payload.ts)
comes from the caller. Keep the internal command off public endpoints.

[Question](src/Question/Question.aggregate.ts) allocates revisions per question.
For display, the latest timestamp wins and a later append breaks ties. The
[digest query](src/Question/QuestionsDue.query.ts) reads each supplied ID once,
preserving caller order and duplicates. It makes no cross-question snapshot
guarantee. Withdrawal removes a question from the digest. A pending question
returns on its specified calendar day.

[CurrentAnswers](src/Question/CurrentAnswers.query.ts) returns one row per answered
question among the IDs the host authorized. Withdrawn answers remain visible
in this lookup. Both queries reject a latest answer whose item ID differs
from the requested stream. The rejection names only the requested ID.

These in-memory decisions do not write calendars or replace the answer log.
