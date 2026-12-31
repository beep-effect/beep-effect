---
title: Check CLI internal documentation behind the existing export maps
date: 2026-12-30
reversal: Restore the previous documentation override and comments together, retaining the public command declarations.
---

Apply the four declaration tags to the CLI internal tree. Keep module
metadata on package overviews. Describe inputs and failure cases before
examples, using the source test kits for private implementations.

Both export maps deny direct internal paths. The published map also denies
the test kits. Removing visibility tags changes private declaration files
when stripping is enabled. Compare resolved exports as well as emitted files
because a public signature can refer to a type through a private barrel.

Keep the root command and the six AWS models re-exported by Runners in
stripped output. Their names were already public in the ordinary build.
Removing them would leave the existing barrels with unresolved references.
