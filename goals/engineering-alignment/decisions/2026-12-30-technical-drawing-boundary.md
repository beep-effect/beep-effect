---
title: Keep drawing label types reachable through public sheets
date: 2026-12-30
reversal: Restore the prior package maps and registry imports, regenerate aliases and retain all label types referenced by public sheets.
---

Sheet declarations depend on the label face and ink box. Keep those types in
the emitted internal module, and expose only the root and named public files
through the workspace and publication maps. The old wildcard allowed direct
imports of font internals. Only the font name test needs a private alias, so
its TypeScript and Vitest configurations resolve that one module.

Build schema identifiers from the identity root inside the package. A test
pins the full model specification identifier to preserve stored names.
