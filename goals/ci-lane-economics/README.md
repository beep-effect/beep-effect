# CI Lane Economics

Lifecycle: `superseded`

Successor packet to `ci-fleet-endgame` P5, carrying the second co-primary
charter outcome: **no required job waits 20 minutes**. Split out 2026-08-13 so
the fleet packet can close on its infrastructure outcomes while lane placement
proceeds on its own track.

The remote Turbo cache (live since #673/#674) changes every prior lane
measurement: placement decisions made on cold-cache numbers are stale. This
packet re-measures first and moves lanes second.

- Anchor: [SPEC.md](./SPEC.md) — charter and constraints
- Plan: [PLAN.md](./PLAN.md) — phases and exit criteria
- Ledger: [research/OPPORTUNITIES.md](./research/OPPORTUNITIES.md)

Superseded by [`ci-under-five-minutes`](../ci-under-five-minutes/README.md), whose target is five minutes of
runner time per job.
