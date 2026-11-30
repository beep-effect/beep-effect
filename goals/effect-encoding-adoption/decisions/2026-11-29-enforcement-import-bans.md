---
title: "Enforcement is import bans plus the needs map"
date: 2026-11-29
lane: "feat/effect-encoding-adoption"
reversal: "Delete the lint rule entries and restore the previous EffectModuleNeeds rows."
---

Operator ruling 2026-11-29 (round 3). As each family finishes, a lint rule bans production imports of the removed libraries and of effect/encoding Yaml, Jsonc, Toml and Csv outside the owning @beep package and tests; EffectModuleNeeds names one owner per need. Hand-written patterns are not linted. Rejected: also linting hand-written shapes; no enforcement.
