---
title: Documentation examples compile with tsrs, the compiler that gates Check
date: 2026-12-24
reversal: Set the tscExecutable default back to tsc in ConfigurationSchema and in the section-example fixture's wrapper.
governs:
  - src/Configuration.ts#ConfigurationSchema
  - src/Core.ts#runTscOnExamples
enforcedBy:
  - test/Core.test.ts#typechecks an Example section harvested from the description
  - test/Core.test.ts#fails the package that owns an example with a type error
  - test/Configuration.test.ts#uses defaults when configFile is omitted and no docgen.json is present
---

The default example compiler was `tsc`, the Effect-patched Go compiler. The goal that moved Build and Check to the Rust port on 2026-10-14 left examples behind until the port served the whole repo, which `tsrs` now does. The coldest hosted run on record spent 1,541 of its 4,048 process-seconds in that compile. On this repo's projects the port (then tsc-rs, since replaced by the faster tsrs) used 4.15 times less CPU than the Go compiler, with the same diagnostics on 283 of 284 projects.
Every package still compiles its own examples, with the same files, options and program, in its own Turbo task, so an error still names its package. The examples tsconfig loads no Effect plugin, so no Effect rule leaves this lane. Generated Markdown never passes through this compiler.
Rejected: one program for the examples of many packages. Its ambient declarations and module augmentations would join up, and one package's globals could hide another package's error.
Rejected: one long-lived ts-morph project for many packages. Printed signatures follow the checker's type creation order, so Markdown could change with whatever was parsed before it.
