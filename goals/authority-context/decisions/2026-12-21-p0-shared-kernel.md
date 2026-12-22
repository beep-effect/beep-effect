---
title: "P0 source hierarchy verified; kernel is the first bounded step"
date: 2026-12-21
kind: checkpoint
lane: "authority-context-shared-kernel"
reversal: "Reopen P0 if the governing standard or owning schemas change."
---

Verified the packet against origin/main eae823ba4c, the merged model-first doctrine and scaffolder (#3391, #3394), standards/ARCHITECTURE.md Model-First Slice Topology, and exploration decisions D4, D7, D18, D24–27, D30, D32, D36, D39, D63 and D64. The current shared kernel is packages/shared/domain. The prototype is a porting source only. Current Principal and EntityId.factory replace prototype stand-ins; ExecutionGrant already names principal, operation, resource and expiresAt. Only the kernel step is assigned here. Admission, accountability lifecycle, re-admission, receipt-before-grant checking, source scans, contract/model/host and swarm conformance remain open.
