---
title: Both host stacks keep their state in the shared Alchemy S3 store
date: 2026-11-26
reversal: Point state in alchemy.run.ts and openclaw.alchemy.run.ts at another backend after moving each stack's state out of the shared bucket.
governs:
  - alchemy.run.ts#state
  - openclaw.alchemy.run.ts#state
enforcedBy: []
---

The store is the account's one regional default bucket. Its objects are encrypted under the AWS-managed S3 key, which needs no key-policy grant. Credentials come from the environment. Runbook: `docs/runbooks/alchemy-infra.md`.

Rejected: a customer-managed KMS key for the bucket, which needs that grant.
