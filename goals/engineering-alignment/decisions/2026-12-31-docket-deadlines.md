---
title: Keep stored deadline identities while moving the date rules to Intake
date: 2026-12-31
reversal: Restore the former deadline module, package exports and consumers together before removing the Intake definitions.
---

Intake owns the response period, candidate dates and reminder schedule.
The private law-practice domain cannot import another domain. Retire its
deadline entry point after migrating all consumers. The Intake root exposes
the same thirteen names. Practice-service, server and use cases import
the specific Intake rules and values so date calculations do not load the
Alchemy model.

Keep the original schema annotations in StoredDeadlineIdentity. The Intake
tests check the eight historical names and symbols, round-trip a stored
leap-day record and cover date arithmetic, candidate selection and reminders.
No stored record needs a rewrite.
