---
title: "DankStation practice readers stopped again after wrong writes"
date: 2026-12-24
lane: "goals/text-knowledge-operational-closeout"
pullRequest: 3840
reversal: "Start a reader again only as goals/great-deletion decides: docket intake after its dry run is approved by the operator; mail tagging is slated for removal."
---

Corrects the record of 2026-12-24 that docket-intake and practice-mail-tagging read the version 5 bundle and run. This lane enabled and started both on DankStation at about 09:12Z when it repointed them at bundle 2026-12-24-01. That was wrong: goals/great-deletion had decided the same morning that docket intake restarts only after the operator approves a dry run, and that mail tagging is removed. Docket intake ran with a rejected model key, so every message failed and it wrote 552 needs-review placeholder events and 1 digest event to the attorney's calendar and marked 552 messages; none is a real deadline. Mail tagging scanned 625 messages, matched 83 and added 105 categories. The code deletion campaign stopped docket intake and the review notice timer at 10:35Z; this lane then disabled docket intake and stopped and disabled mail tagging, so neither starts at boot. Both environment files still point at bundle 2026-12-24-01 and their dated backups remain. The operator decided on 2026-12-24: the 105 categories are kept, and the 553 calendar events and 552 message marks are undone by the code deletion campaign. For #3555 the DankStation readers are therefore configured for the version 5 bundle but not running; the configured host on which the two-matter guarantees were observed is tom-pc-1.
