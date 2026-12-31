---
title: Preserve stored deadline identities when moving date rules to Intake
date: 2026-12-31
reversal: Restore the law-practice deadline module and its consumers before removing the Intake exports and shared identity entries.
---

Intake owns the response period, candidate dates and reminder schedule.
Moving those values must leave stored records readable and preserve the
schema names that consumers use to identify them. Keep the original
annotations in StoredDeadlineIdentity and re-export the same schema objects
from the law-practice deadline entry point. Use the Intake leaves there so
a legacy import does not load unrelated Intake services.

The Intake tests cover date arithmetic, candidate selection, encoding and
reminder boundaries. The law-practice tests compare the eight schema
objects and their metadata and encode a leap-day record through the original
entry point after decoding it through Intake.
