# Prototype versus current Alchemy

Checked 2026-12-21 against repo base `6fb189255c`. This is P0 evidence and the
first compatible patch slice; the host is not yet admitted for a real slice.

## Dependency boundary

The repo already pins Alchemy packages to `2.0.0-beta.88` and Effect packages to
`4.2.1`. npm reports beta.88 as `latest` for domain and effect-cluster (published
2026-12-03); both require Effect `~4.2.0`. The cluster package's platform-node
and sql-pg dependencies have the same range. Keep those versions. No downgrade
or general dependency upgrade is needed. Add the missing cluster catalog entry
and a root development dependency to install and test the carried patch.

Published artifacts:

- `@alchemy.run/domain@2.0.0-beta.88`: npm integrity
  `sha512-Eixc81Fgq90qwa0DNntjSL3u2hAKr5dSZZTcEFvl9mX58PqcR5uYUOwhz2lspUCgO4PTUIxS5DO3hU4lOIEUrg==`.
- `@alchemy.run/effect-cluster@2.0.0-beta.88`: npm integrity
  `sha512-+AVdSr0/GWopIFH/KyDZAAqTAj9v1eBWVcvHOY4G8tuheDKtCGeJkuG9QeGWdAu4u9bnTMxE5quut6IMbnvzxQ==`.
- Tag `v2.0.0-beta.88` resolves to `eb9f78bf832180ffdd0642fd27fc321113d156bd`.
- Upstream main was `dcfcb24b3ada848ae54df54cbb72deee9a065b05`. Files were
  re-read at this immutable SHA, rather than relying on the November prototype
  comparison. GitHub REST returned `403: rate limit exceeded`; git ref discovery
  and immutable raw-file reads supplied source evidence without posting anything.

## Library changes since the prototype

Paths and lines here refer to the **unpatched published beta.88 tarballs**.
The November source paths and patches cannot be applied wholesale: storage and
RPC hosting moved out of Domain into `effect-cluster/src/ObjectHost.ts`.

| Prototype item | beta.88 evidence | Current disposition |
| --- | --- | --- |
| 01 drain lease takeover | Domain `DurableObjects.ts:535` acquires in a transaction; queue `:595` reschedules at the held expiry; projection `:3016` calls `wake(held)` | Already released. Do not reapply. Queue passes are bounded to 5 seconds (`:552`); projection renews after batches (`:3048`). Long individual handlers still need cluster proof. |
| 02 runner background calls | Cluster `ObjectHost.ts:721` captures joined Sharding at `:737`, but `:744` builds the self namespace with an empty URL; Gateway `:248` chooses native routing only from the calling fiber's Sharding | Still present. Carry only the small namespace fallback patch, reusing the existing joined deferred. |
| 03 commit version check | Domain `DurableObjects.ts:1334` checks version and held state; `:1380` checks inside the write transaction and retries stale writes; Cluster `ObjectHost.ts:149` serializes transactions with an instance advisory lock | Already released, including the held-instance condition. Do not reapply the old CommitConflict implementation. |
| 04 leases follow shard ownership | beta.88 lease remains a stored expiry number, not an activation identity | Not part of this patch. Upstream main now uses WorkLeases in the host; evaluate it when released rather than copying its unreleased host rewrite. |
| 05 stream after publisher rebuild | Domain `InMemory.ts:2253` has `admitStreamWrite`; it understands writer generations, unlike the November two-number origin comparison; DurableObjects uses it at `:3356` | Implementation changed upstream. Do not describe the original defect as unchanged or remove the D43 publisher restriction without an upgrade regression. |
| 06 call arguments preserve undefined | Cluster `ObjectHost.ts:381` uses Alchemy `encodeRpcArgs`, decoded at `:605` | Already released through shared RPC encoding. Do not carry the beta.87 JSON sentinel patch. |
| 07 shard-ownership fence | Cluster `ObjectHost.ts:144` takes only an instance advisory transaction lock; it does not read the runner's shard-lock session | Strict D45/D49 requirement remains open. Version serialization is not proof of current shard ownership. |
| 08 name runner pool | Bootstrap `:62` creates PgClient without applicationName | Not released. Needed together with the strict fence, not as a standalone safety claim. |
| 09 projection backlog | Domain `Projection.ts:156` exposes history and caughtUp; no full accepted/processed/source-outbox backlog API | D50 deployment checker remains required. |
| 10 fail unnamed runner at start | RunnerHost has no poolName/checkRunnerPool contract | Not released. Implement with fence and pool identity as one coherent later slice. |
| 11 launched layers receive ShardingConfig | Bootstrap `:305` embeds config into NodeClusterHttp and `:367` provides only cluster | The prototype startup guard cannot be transplanted alone. Any new guard must also receive the same effective config. |
| old root in-memory timer patch | Current root has only the unrelated AWS beta.88 patch; beta.88 uses Alchemy storage callbacks and has substantially changed callback handling | No old domain patch is retained or resurrected. Existing vault-sync tests are the compatibility gate. |

Upstream main has another storage design in
[`internal/ObjectStorage.ts`](https://github.com/alchemy-run/alchemy/blob/dcfcb24b3ada848ae54df54cbb72deee9a065b05/packages/effect-cluster/src/internal/ObjectStorage.ts):
`ObjectFenced` (`:69`), a cached version confirmation (`:338`) and an atomic SQL
compare-and-write (`:414`). This detects a competing object's committed version;
it does not inspect the current runner's shard ownership or identify a named
lock session. It must not be counted as the strict D45/D49 guarantee. Main still
builds the empty-URL self namespace without the general background fallback
(`ObjectHost.ts:867`). No unreleased main code is adopted here.

## Decision-by-decision boundary

| Decisions | Current interpretation and remaining proof |
| --- | --- |
| D37 | Two-runner Postgres proof remains required. No Docker/swarm operation occurred in P0. |
| D38, D41 | D41 supersedes the prohibition on local patches. Released version checks address the mechanism; paused-inside-commit regression still needs to be ported and run. |
| D39 | Pool gateway trust and per-call provenance remain application requirements; no authentication change in this slice. |
| D40 | Entry modules still belong in the app and newest fact versions cannot retire; descriptor generator is later work. |
| D42 | One-lease recovery plus wake latency remains the bound. Source lease retry is released; no new cluster timing result is claimed. |
| D43 | Keep immutable published-writer versions despite newer upstream generation-aware code until upgrade tests establish an equivalent rule. |
| D44, D48, D52, D54, D62 | Historical posting holds and the authorized November comments remain recorded in SENT.md. This task posts nothing upstream. |
| D45, D49 | Missing strict shard-ownership fence, pool identity and startup refusal are explicit P1 requirements; first-commit-wins is insufficient. |
| D46 | Shared RPC codec replaces the prototype missing-cursor fix; prove first-page undefined and actual backfill in conformance. |
| D47, D50 | Drain-old-publisher-before-replace and generic backlog checker remain required; history/caughtUp alone are not a backlog certificate. |
| D51 | Generation retirement needs complete successor data, all descriptor consumers caught up and stable positions; no retirement here. |
| D53 | Repo-owned Postgres platform stays; source inspection and a routing canary do not authorize retirement. |
| D55 | Retry-budget bound, one stored command and receipt reuse remain required tests. No new library retry behavior is introduced. |
| D61 | Carry only fixes still absent from the compatible release and record their removal conditions. |

## First patch and proof limits

The patch changes only the runner-mode namespace in Cluster ObjectHost. A call
with Sharding keeps its current service; otherwise it waits for the existing
joined deferred and provides the runner's service while constructing the native
client. The caller-mode gateway and wire encoding do not change. Both `src/`
and `lib/` are patched because the package selects different entries for Bun
and Node. The namespace's other properties are preserved.

The focused canary executes the installed routing closure with a namespace
probe and real Effect services. It covers both entries, existing context,
waiting and cancellation. It is not a substitute for running the full runner
bootstrap, Postgres, gateway, ten upstream scenarios, backup/restore, or any
strict fencing and timing case. Later P1 steps remain in PLAN.md.
