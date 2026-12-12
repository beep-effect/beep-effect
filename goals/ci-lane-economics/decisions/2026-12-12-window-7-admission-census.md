---
title: "Window 7 denied P3 on wait, pickup and branch load"
date: 2026-12-12
kind: checkpoint
lane: "docs/window-seven-admission-census"
reversal: "Supersede this checkpoint with a new measurement or a verified configuration change."
---

Window 7 ran from 2026-12-05T05:31:58Z to 2026-12-12T05:31:58Z after the checked production admission of political-ontology. Of 15 required contexts, 13 breached the 20-minute wait p95. All duration p95s passed in the combined sample. Shard pickup was 17m18s across 1,891 observations. Peak load was three CI-active branches against the 15–20 target. The PR and push series breached on 10 and 15 waits respectively. The full context tables and source rows are in research/admission-week-7-p95.md.

Keep the heavy cap at five. Investigate Test Plan overflow decisions against observed pickup in the runs with the most late shards, and retain the separate main-push series for merge pacing. Window 8 observes the current configuration from 2026-12-12T05:31:58Z through 2026-12-19T05:31:58Z unless a qualifying change restarts it.
