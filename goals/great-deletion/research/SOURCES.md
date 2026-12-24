# Great Deletion - Sources And Provenance

- **Origin:** a grilling session with the operator on 2026-12-24. There is no
  source exploration.
- **Survey:** a read-only sweep of the repository on 2026-12-24 at
  `adae1f87acf` and `b72b7e5fbe3`: 28 area reports, five refuting passes and
  one completeness check. Import reachability came from a parsed workspace
  graph, not from a build.

## How Far To Trust It

- Nothing was built, typechecked or tested. Treat every count as an estimate
  and every "nothing imports this" as a claim to re-check on current `main`.
- Path and name references that no import shows were found by text search. The
  known ones are under Known Traps in [`PLAN.md`](../PLAN.md).
- The raw reports name private hosts, accounts and local paths, so they are not
  committed. The orchestrating workstation keeps them.

## Not Checked

- Whether the attorney uses the desktop extension day to day.
- Whether the candor and legal-position tables hold rows anywhere.
- How coverage and heavy lanes behave once there are no labs.
- Whether any library parser matches the in-house ones on their fixtures.

## External Pattern

| Source | What we take |
| --- | --- |
| inventory-import (operator's private repository) | the `contract`, `domain`, `host` context layout and its smaller CLI |
