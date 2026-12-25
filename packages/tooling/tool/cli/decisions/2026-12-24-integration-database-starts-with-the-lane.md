---
title: the shared SQL database of the integration lane starts beside the parallel tests
date: 2026-12-24
reversal: Acquire the database after the parallel steps again.
governs:
  - src/commands/Quality/Tasks.ts#collectRootIntegrationFailures
enforcedBy: []
---

The serial step needs a PGlite container whose image takes about 22 seconds to pull on a fresh runner (run 51707982968), and nothing else ran meanwhile. The pull is network time, so it now runs beside the parallel steps. The serial step still waits for the database, and a failed start still fails the lane there.

Rejected: failing the lane as soon as the database fails to start, which would hide the results of the parallel tests.
