---
title: Match identity and type imports across workspace and package resolution
date: 2026-12-30
reversal: Restore the two wildcard maps, regenerate workspace aliases and remove the identity test aliases.
---

The package maps denied private identity modules but the generated workspace
wildcards let consumers load them. Name the existing public modules, including
the index and packages subpaths, in source and publish maps. New files require
an explicit public entry.

Only identity tests need the generated registry data and schema statics at
runtime. Scope those exact aliases to their Vitest config. The CLI's negative
type proof already extends the identity test config and retains access there.

## Consumer verification

Compile both packages with JavaScript and declarations. Package the emitted
files with the publish maps and resolved dependency versions. Install just
the two local archives into an empty project with Bun's isolated linker,
then repeat with a frozen lockfile and lifecycle scripts disabled.

Node and Bun each loaded 15 public entry points and matched all 238 source
records, including identifiers resolved through Effect. Both rejected the
three existing private identity modules and four unlisted modules added to
the installation with JavaScript and declarations present.

Strict NodeNext compilation resolved the 15 public imports and rejected the
same seven paths with TS2307. The authority retained its literal type.
Both the root namespace and direct type import accepted a nonempty literal,
and the root namespace rejected the empty string with TS2322.
