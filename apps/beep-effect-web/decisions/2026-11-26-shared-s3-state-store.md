---
title: State lives in the shared account-regional S3 store under the AWS-managed KMS key
date: 2026-11-26
reversal: Drop the encryption override, or move the stack to another backend after destroying its stages.
governs:
  - alchemy.run.ts#state
enforcedBy: []
---

The store is the account's one regional default bucket. Its objects are encrypted under the AWS-managed S3 key, which needs no key-policy grant for the CI state role. Credentials come from the environment. CI never creates the bucket. Runbook: `docs/runbooks/alchemy-infra.md`.

Rejected: a customer-managed KMS key, which needs a key-policy grant for the CI state role and a key to bootstrap before the store.
