---
title: "Retain reproduced Review lock violations beyond artifact expiry"
date: 2026-12-30
reversal: "Migrate open findings and their replay evidence before changing the publisher or the merge reader."
---

A nightly artifact expires after 30 days. Preserve the synthetic trace, both
outcomes, main revision, input tree IDs, search bounds and replay instructions
in an issue so a long-lived failure remains reproducible.

The read-only job verifies the pair of reports again and compares the entire
record with the tested inputs. A separate job on main can write issues and
never checks out code. Ignore a repeated report only when an open Actions
issue for the same rule and revision already contains the same record.
Publication never clears a finding. A successful repair must first land
and pass replay on main.
