# @beep/intake-domain

Intake decisions for incoming messages and deadlines.

## Deadline questions

Decode a provisional calendar entry and its candidate dates with `DeadlineReview`.
Call `draftQuestion` to keep the complete evidence in date order and propose
changes for the earliest three distinct days. The first source for each day
supplies the proposal. Manual handling and dismissal leave the calendar alone.
For a missed deadline the reviewer can instead confirm it was already handled.

## Boundaries

Intake owns these choices. Its host translates them to Review identifiers and
display text. Drafting a question performs no calendar or queue writes.

## Verify

```bash
# Build
bun run build

# Type check
bun run check

# Test
bun run test

# Integration test
bun run test:integration

# Lint
bun run lint:fix
```

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/intake-domain` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
