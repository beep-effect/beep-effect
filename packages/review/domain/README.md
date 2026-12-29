# @beep/review-domain

This workspace qualifies the pinned Alchemy engines before moving Review
decisions out of the practice service. It exports no runtime API yet.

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
