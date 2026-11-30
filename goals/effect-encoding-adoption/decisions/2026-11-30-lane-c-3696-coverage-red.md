---
title: "Lane C first PR merged over an inherited Coverage Regression red"
date: 2026-11-30
lane: "feat/encoding-lane-c-ndjson"
pullRequest: 3696
reversal: "Delete this file; the red attribution for #3696 then has no record and goal closeout refresh reports it unverified."
redAttribution:
  finalPullRequest: 3696
  reds:
    - { context: "Heavy / Coverage Regression", attribution: inherited, fixPullRequest: 3697 }
---

#3696 (head 00de976) merged as dfd4b46 with Heavy / Coverage Regression red (run 46326242474, job 141548918139). Every regression row was in @beep/repo-cli, which the coverage lane selected only as a dependent of @beep/jsonl; #3696 changed no repo-cli file. SchemaFirstScan.ts lost function, line and statement floors after #3685's chunked semantic pass; EffectIdiomHints.ts and IdiomSource.ts arrived uncovered with #3681. #3697 (e812d75ea3) covers both idiom hint files and restores the SchemaFirstScan.ts floors.
