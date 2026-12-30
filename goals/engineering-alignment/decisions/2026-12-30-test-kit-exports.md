---
title: Keep reporter and test runner internals inside their package tests
date: 2026-12-30
reversal: Restore both manifests and test configurations, revert the example imports and regenerate workspace aliases.
---

The reporter tests exercise seven implementation modules and the test runner
tests exercise five. Give their own test configs these paths and derive Vitest
aliases from the same entries. Examples in private files use relative imports.

Keep the named reporter import used by workspace test runs and the existing
source-only test kit. The published test runner continues to deny the test kit.
