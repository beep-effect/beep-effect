---
title: "The CLI is cut twice: dead commands now, the core later"
date: 2026-12-24
reversal: "Restore the paths from the recovery tag or from the parent of the deleting commit"
---

Question: when is the repo CLI cut, and how far?

Answer: dead parts now, core after. Kb, AIMetrics, AgentEffectiveness,
HarnessLedger, History, SyncDataToTs, Architecture and Labs go alongside the
packages they serve. A later phase replaces Yeet, Ci, Quality, Cache and the
rest of the core with a smaller version modelled on inventory-import.
