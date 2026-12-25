---
title: The first enforced route refinement takes packet markdown and commits out of build and check
date: 2026-11-26
reversal: Set the refinement's mode to shadow, or revoke it in standards/verification-route.sentinel.json.
governs:
  - src/commands/Ci/RouteFootprints.ts#ROUTE_REFINEMENTS
enforcedBy: []
---

Packet Markdown lies outside every workspace glob, Turbo has no root build or check task, and no source file outside the tests imports a `.md` or `.mdx` file, so it cannot change a build or check result. Both lanes read only the tree, so commit messages are out as well. Packet data files stay in both footprints. `test/ci-route-refinements.test.ts` holds this.
