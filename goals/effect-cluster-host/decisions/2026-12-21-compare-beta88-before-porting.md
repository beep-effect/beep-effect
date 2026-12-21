---
title: "Carry only the missing beta.88 runner-routing fix"
date: 2026-12-21
lane: "effect-cluster-host-p0"
reversal: "Remove the cluster root patch and its patchedDependencies entry, regenerate the lockfile, and keep host admission blocked pending a compatible fixed release"
---

Current main uses Alchemy beta.88 and Effect 4.2.1. Published beta.88 matches
that peer range and already contains the prototype lease, commit-version and
RPC-encoding fixes. The beta.87 patch set must not be transplanted unchanged.
The source comparison is `research/UPSTREAM-COMPARISON.md`.

Carry the remaining general runner-background routing fix in
`@alchemy.run/effect-cluster` ObjectHost, where beta.88 moved the namespace.
Reuse its existing joined deferred; preserve a calling handler's Sharding.
Patch source and compiled entries. The root development dependency supplies the
installed entries for scoped canaries until the conformance package is created.

Strict shard ownership, named pools and startup/config checks still need a
coherent patch and tests. Upstream main's version fence is a different property;
no upgrade to unreleased code and no claim that D45/D49 is satisfied is made.
The repo-owned platform stays. The packet remains active through later work,
including the complete conformance package, swarm evidence and descriptors.
The ledger defines release-based removal and rollback for this first patch.
