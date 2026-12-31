---
title: Resolve only named private CLI modules in tests
date: 2026-12-30
reversal: Restore the CLI command wildcard and the package and fixture prefix aliases.
---

Of 123 distinct CLI imports in non-fixture test sources, 87 already have
source exports. Let those resolve through the existing package and workspace
maps. The other 36 need exact test-only paths. Derive Vitest aliases from
the test project so the two resolvers share the same private targets.
The subprocess fixture needs only the CLI identity and matches it exactly.

The export test checks that private aliases cannot shadow a source export,
match an entire directory or redirect a name to another file. To check the
boundary, resolve each test import and try an extra path segment on each
name. Also try a new command and a new private command helper. None of the
125 extra names should resolve. The shared configuration must match none
of the 36 private names.
