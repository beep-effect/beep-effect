---
title: Keep capability identity modules private and scope internal imports to package tests
date: 2026-12-30
reversal: Restore the registry imports, wildcard maps and internal examples together, remove the new identity modules and local aliases, then regenerate shared paths with tsconfig-sync.
---

Chalk, Runtime Env, Observability and XDG derive their identities locally.
Chalk, Runtime Env and XDG now name each supported entry point explicitly.
Observability already had a narrow map. All four manifests mark the package
private. Runtime Env and XDG previously exposed internal files even through
their publish maps. No other workspace imports those paths. Chalk and
Runtime Env tests use package-local aliases for the helpers they exercise.
Internal examples import their siblings directly. This keeps new files from
becoming public by accident.

## Verification

Import every source module recursively and compare the package, file,
export name, resolved schema identifier, string key and literal tag with
the prior inventory. Excluding the four new identity modules, 299 of the
310 prior entries matched. All 237 entries outside internal directories
matched. The 11 removed exports were private Chalk implementation details
from AnsiStyles and ChalkSchema. The StylerEntry schema keeps its identifier
inside AnsiStyles. Hex rendering already goes through RGB, so the unused
hexToAnsi and hexToAnsi256 wrappers were removed.

Closing the wildcard paths exposed 71 Fallow findings. Keep all 53 method
and property signatures directly on ChalkInstance so they remain available
to callers. Keep the AgentEnvKey type alongside its public schema. The
declaration consumer accessed all 53 members, chained background and
foreground colors and used AgentEnvKey as both a value and a type.

For the three changed maps, resolve each root, source module and a hypothetical
future module against isolated source and publish layouts with placeholder
files. Each layout accepted 16 requests and refused 22. Shared TypeScript
and Vitest resolution agreed. A separate TypeScript consumer using emitted
declarations across all four packages accepted five public imports and
rejected 20 internal paths and four attempts to import private composers
from public modules.
