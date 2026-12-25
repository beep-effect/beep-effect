# @beep/shared-domain Agent Guide

Shared-kernel domain language: entity ids and the claim lifecycle. New exports
must meet the promotion bar in `packages/shared/README.md`.

## Surface Map

| Surface | Key exports | Notes |
| --- | --- | --- |
| entry module | `EntityId`, `Epistemic`, `LawPractice`, `Shared`, `ClaimLifecycle` | package root namespaces |
| `src/entity/EntityId.ts` | `EntityIdValue` | the positive integer every shared id is built on |
| `src/identity/` | `Epistemic.CandidateClaimId`, `LawPractice.MatterId`, `Shared.UserId` | the shared ids |
| `src/values/ClaimLifecycle/` | `ClaimLifecycle`, `ClaimLifecycleTransition` | admission states of a claim |

## Add Here

- Schema-first shared value objects and domain models.
- Pure behavior, policies, invariants, guards, and domain events.
- Driver-neutral vocabulary that multiple slices intentionally share.

## Keep Out

- Slice-private models, config access, persistence, UI, server/client adapters,
  drivers, workflow orchestration, and generic foundation helpers.

## Laws

- Domain stays pure and driver-neutral.
- Domain may depend only on allowed shared-kernel language and foundation
  primitive/modeling packages.
- Define a shared id by branding `EntityIdValue` under `src/identity/<Slice>/`.
  Keep the brand and identity string of an existing id.
- Decode and check ids with the `effect/Schema` free functions.
