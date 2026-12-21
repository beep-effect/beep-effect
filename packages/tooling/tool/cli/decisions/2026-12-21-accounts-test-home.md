---
title: Require a scoped home before account pool tests may provision files
date: 2026-12-21
reversal: Replace the shared layer with an equally isolated filesystem before removing the home check.
governs:
  - test/accounts-pool.test.ts#poolSandboxLayer
enforcedBy: []
---

A process HOME stub alone can disagree with the Effect configuration inherited by a test.
The suite supplies a temporary configuration root. Before enrollment or token capture, the
shared service checks that the resolved home is a child of that root, differs from the original
home and matches the active process fixture. A regression test exercises the refusal path.
