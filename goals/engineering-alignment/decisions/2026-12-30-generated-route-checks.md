---
title: Check the generated site route tree for inline suppressions
date: 2026-12-30
reversal: Remove the type re-export when Start stops emitting the unused import. Remove the exact lint override when Router stops emitting the cast.
---

TanStack Router adds blanket lint and type disables to its default header.
Generate an empty header and retain the generated route types. With no
custom Start entry, the plugin imports the type of `createStart` without
using it. Re-export that type from the app's internal generated module
through the footer so declaration checks run without a runtime import.

The router generator casts route updates to `any` whenever it emits route
types. Permit that cast rule only in the site's generated route tree.
Check inline suppressions there, in other generated output and in agent
scripts. Keep the independent line-disable scan on those paths too.
