---
title: Derive repository CLI identifiers from one private package module
date: 2026-12-30
reversal: Restore the registry imports, remove the CLI test aliases and delete the private composer.
---

The CLI uses its own package prefix across commands, services and tests.
Derive it once from the identity root. Source modules import that file
directly. The test project, its Vitest runner and the separate spawn
fixture resolve the same private module through a test-only alias. Keep
the package export map closed to internal paths.

Keep registry references in generated source strings and in probes of the
registry itself. Those imports describe other programs.

Against `72d76713598`, compare the old and new composers for each of the
203 calls in 193 source files and ten tests. Check a
probe name for every path and the literal names found in tagged templates
and annotation calls. All 1,387 comparisons agreed, including repeated
names. Check the spawn fixture separately because it loads its own Vitest
configuration.
