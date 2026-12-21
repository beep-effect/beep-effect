---
title: "Select the newest operationally eligible missing-verdict SHA"
date: 2026-12-21
kind: checkpoint
lane: "feat/main-verdict-offline-decision-20261221"
reversal: "Revert this selection correction; keep the offline decision inactive and the starvation finding open for repair."
---

Parent-reviewed Greptile P1 on draft PR 3803 identified starvation: a cancelled head was selected before checking its total per-SHA attempt budget and prior claims. The decision now validates both complete snapshots and all census joins and dates first, rejects ambiguous original event ordering globally, then chooses the first candidate in original Check creation order with an available summed attempt budget and no prior claim. Exhausted and claimed SHAs are skipped without bypassing global evidence checks; tied or inconsistent evidence on skipped candidates still refuses. An empty candidate set retains no-eligible-push; when every candidate is operationally ineligible, the newest candidate retains its specific expired-run, attempt-bound or already-proposed reason. Fixtures cover exhausted/claimed newest candidates, mixed sets, several available older commits, summed per-SHA ceilings, ties and invalid skipped evidence. The patch remains offline/default-off, with no live read, write, rerun, workflow or scheduler integration. Independent review is required before this local correction is pushed. Existing activation and hosted observation gates remain open; P1 remains in progress and P2b pending.
