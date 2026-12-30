# @beep/intake-host

Translate Intake decisions for local practice services.

## Question options

`questionOptions` maps an Intake draft to the stored question identity and
ordered Review choices. The identifier combines the reason with the first
32 hexadecimal digits of the message ID’s SHA-256 digest. Existing answers
depend on this exact format.

`questionEvidence` renders the question and the ordered facts. Document
references belong to the dated facts only. Older ledger records can lack
mail, calendar and matter context.

## Boundaries

This adapter validates the proposed choices against the Review contract.
It does not store questions, authorize a decision or write to the calendar.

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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/intake-host` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
