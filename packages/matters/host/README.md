# @beep/matters-host

Read docket document mentions for authorized system lookups.

## Use

Bind the read-only bundle connection with `documentMentions(db)`, then pass a
`PracticeKgMatterLookupRequest`. It returns sorted, distinct family keys for known matters.
Query failures and malformed rows fail the lookup with `PracticeKgMatterLookupError`.

## Boundaries

The caller authorizes system access, validates the bundle and owns the connection.
This query searches across clients. Keep client-scoped reads on the scoped lookup path.

## Verify

Run `bun run beep:test` in this package. The tests use synthetic in-memory data.
