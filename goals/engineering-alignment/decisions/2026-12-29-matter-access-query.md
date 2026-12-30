---
title: Resolve matter access through a policy-bound Alchemy query
date: 2026-12-29
reversal: Restore the server's local indexes and decision function and move the access schemas back to the use-cases package.
---

The host loads a fixed staffing policy at startup. The Matters model exposes
a read-only query because this path cannot change grants. Binding policy once
keeps permissions out of requests and isolates hosts with different grants.

Scope keys and client-qualified family keys can have the same spelling.
Validate each namespace independently before indexing it. Combine repeated
grants for the same principal so bulk filtering agrees with individual reads.
Resolve the key before checking staffing to preserve both denial reasons.
Keep configuration, principal selection, mail folder validation and tracing
in the host. Preserve the existing schema identifiers and use-case exports.

The domain client retains its typed RPC error. The legacy authority has no
error channel. A failure of the in-process client stops that read as a defect
with its original cause. Only the model can return a grant or a policy denial.
Remove this adapter when callers accept the typed client error directly.
