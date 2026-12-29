# Law Docketing Reliability

## Status

Lifecycle: `paused`

**Paused by operator ruling (finish board, 2026-11-13).** Unstarted and coupled to the paused patent spine. No lane is working on it; resume with `bun run beep goals set-status law-docketing-reliability active` when it is picked up. Decision: [`decisions/2026-11-13-finish-board-ruling-pause.md`](./decisions/2026-11-13-finish-board-ruling-pause.md).

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Prove years-out reminders cannot fail silently through escalation,
acknowledgment, bounded recovery, and an independent dead-man path that alerts
with the desktop off.

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/law-docketing-reliability/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth and dependency edge.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/SOURCES.md`](./research/SOURCES.md) - inherited implementation provenance.
6. [`history/`](./history/) - evidence and closeouts, when present.
7. [`solo-firm-docketing`](../law-docketing-patent-spine/research/solo-firm-docketing/BRIEF.md) - source exploration.

## Current Phase

P0 Research: consume the patent spine's lifecycle/records contract, refresh ODP
operational facts, and select a genuinely independent external heartbeat and
alert path with a testable recovery contract.

## Latest Evidence

Not started.

## Notes

This packet depends on the patent spine's lifecycle/records contract and blocks
that packet's v1 acceptance until kill-app alert and recovery proof pass.
