---
title: Keep runner handlers and identity modules private
date: 2026-12-30
reversal: Restore both wildcard maps and the previous test configs, restore the shared alias converter and regenerate workspace aliases.
---

Both runner packages load Lambda entry points by file path. They need no
public handler imports. Name the existing public modules in both maps and
point CI runner publish entries at the emitted files under `dist/src`.

The tests exercise individual handlers and compare local identities with
the registry. Keep these imports in the owning test config. Give Vitest
the same paths relative to the package config so a test cannot accidentally
depend on an alias from the workspace or another package.

Use the same converter for the repository gate and workspace discovery
tests. Workspace discovery imports five internal modules. Naming those
five in the test project keeps the package identity and limits private
and prevents a new internal module from becoming available by default.
Keep the existing isolated, sequential execution of workspace tests.

To reverse the test configuration change, restore the package Vitest
aliases and the previous workspace test paths together.
