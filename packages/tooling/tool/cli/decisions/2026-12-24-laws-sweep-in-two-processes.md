---
title: The hosted package laws run as at most two processes instead of one per package
date: 2026-12-24
reversal: Leave `lint:laws` in the medium graph of both abreast plans and drop the steps built from `lawsSweepShards`.
governs:
  - src/commands/Quality/Tasks.ts#lawsSweepShards
  - src/commands/Quality/Tasks.ts#LAWS_TARGETS_PER_PROCESS
  - src/commands/Laws/LawsPackage.ts#scanLawsPackages
enforcedBy: []
---

When the law fingerprint changes, Turbo started 216 CLI processes. They cost 613 to 697 task-seconds, of which about 400 to 450 was process startup. The sweep now runs `lint laws --all-packages` in two processes, each over every second package. A changed scope runs one process over the packages that Turbo selects, and two once it selects more than 60.

Each finding line starts with its package directory, and every package reports before the run fails. A package whose scan breaks is listed with its cause, and the packages after it are still scanned. Each package gets a TSMorph service of its own, so a process holds one package's syntax trees at a time.

The hosted sweep neither reads nor writes the Turbo cache for `lint:laws`. Each half is estimated at 80 to 120 seconds with nothing cached, and it ran beside a scan of 107 to 130 seconds that is now deleted. A cache hit would therefore not have shortened the lane then; that has not been measured again. The package task and its cache are unchanged for local runs, which now find fewer entries in the remote cache.

Rejected: one process, because about 200 seconds of scanning would become the longest step of the lane. Also rejected: more than two, because each repeats the startup and the manifest walk, and the six Turbo slots leave two of 8 cores.

Accepted limit: `test/lint-policy-abreast.test.ts` and `test/lint-workers.test.ts` cover the split, but no enforcer is listed because the reversal has not been run against them.
