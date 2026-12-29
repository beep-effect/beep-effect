---
title: A by-status run listing one run short of its total does not fail the fleet missed-event check
date: 2026-12-24
reversal: Set `BY_STATUS_MISSING_ITEMS_ALLOWED` to 0 in src/commands/Ci/FleetMissedEvent.command.ts, so a short by-status listing fails the run after its three walks.
governs:
  - src/commands/Ci/FleetMissedEvent.command.ts#BY_STATUS_MISSING_ITEMS_ALLOWED
enforcedBy: []
---

On 2026-12-24 the check failed four times (runs 51493378182, 51574449221, 51620478529 and 51638404225) because a by-status run listing returned one run fewer than its `total_count`: 5 of 6, 3 of 4, 0 of 1 and 4 of 5. The likely cause is a run changing status while GitHub counts it. The first short walk failed the run, before the check could walk the listing again.

A walk that ends on an empty page short of its total is now an unconfirmed walk. The check waits two seconds and walks the listing again, up to three walks. When every walk is short, the fullest one decides, counting each item once however many pages repeat it, by listing:

- **`queued` and `in_progress` runs:** one missing run is accepted. The union of the walks counts, and the summary notes how many items the fullest walk read. Two or more missing runs fail the run, so an empty answer to a large total is never read as a quiet fleet.
- **Runs created in the last two hours:** any missing run fails the run. This listing supplies a recent run the by-status listings miss, and it carries the launches and the progress.
- **A run's jobs:** any missing job fails the run, because it could be the job nobody served.
- **Org runners:** any missing runner fails the run. The count is stable, and a missing runner changes the cap and idle verdicts.

What remains: a run created more than two hours ago and missing from its by-status listing in all three walks is not seen in that check. A missed job in it is reported by a later check that lists the run. Without that run, the rank of younger queued jobs or the pool's progress can read too low, which can raise a `NoLaunch` or `Wedged` alert; the note is printed with it.

Rejected: accepting any short listing with a note, because a broken GitHub answer would then pass as green.
