---
title: "D11. A full pull-request run asks for at most 70 hosted jobs"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Restate the ceiling in SPEC.md"
---

Question: how many GitHub-hosted jobs may one full pull-request run ask for? It is 65 to 69 today, against 60 slots
shared by every repository of the organization.

Answer: never above 70. Jobs get cheaper first and are split only as far as slots allow. Splitting finishes once
great-deletion phase 5 has removed the citation shards. Some jobs stay over five minutes until then.

Evidence, simulated hosted wall in minutes for 1, 3, 6 and 15 full runs at once on 60 servers:

| Layout | 1 | 3 | 6 | 15 |
| --- | ---: | ---: | ---: | ---: |
| Today | 19.9 | 33.5 | 48.1 | 91.7 |
| Split before the deletion, 101 jobs | 16.2 | 27.3 | 44.7 | 97.6 |
| Split after the deletion, 70 jobs | 13.1 | 20.6 | 31.9 | 64.4 |

Rejected: splitting at once to about 100 jobs; a ceiling of 60.
