---
title: Separate billing key provisioning from status polling
date: 2026-12-21
reversal: Remove the billing key file specs and billing reader and retire the corresponding local files.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#makeBillingReader
  - src/commands/Accounts/AccountsPool.service.ts#billingKeys
enforcedBy: []
---

Enrollment stages distinct reference-hashed billing keys on the local status host. Token capture stages
them locally. Status accepts regular mode 0600 key files and never invokes a secret provider.
A private cache records attempts and the last successful balance per active grant window. A directory lock
serializes refreshes across processes. Wait fifteen minutes after any attempt, including a refusal,
and preserve the prior observation time on failure so a stale reading remains identifiable.

Token storage succeeds independently of billing. Report each missing or unwritable billing file and continue staging the rest. Cache the aggregate by amount, earliest active start and nearest expiry. Return the observed row even when persisting it fails.
