---
title: "Apply the owned-code taxonomy to the shared UI kit"
date: 2026-12-29
reversal: "Revise the kit rules and fixtures, regenerate exports and rewrite all consumers together. Keep one implementation per control and rerun behavior tests."
---

Use the same declaration and naming checks in shared and application UI. Consolidate both Button implementations into `Button.component.tsx`. Name hooks by purpose, such as `useTheme.hook.ts`. This gives a single convention for locating behavior.
