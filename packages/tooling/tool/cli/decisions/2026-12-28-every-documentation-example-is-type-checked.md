---
title: Every documentation example is type-checked by one command in the Doctest lane
date: 2026-12-28
reversal: Take the `ci:doctest:types` step out of doctestLaneSteps and delete `internal/DoctestTypes.ts`.
governs:
  - src/commands/Docgen/internal/DoctestTypes.ts#checkExampleTypes
  - src/commands/Ci/CiLane.ts#doctestLaneSteps
enforcedBy:
  - "test/doctest-types.test.ts#names the line of an example that does not compile and leaves a sound one alone"
  - test/ci-lane.test.ts#plans the example type check and the full Turbo Doctest fleet as repo-cli and every other package, without a mode flag
---

Doctest runs only the fences marked `import.meta.vitest`. Only the generator of interface pages (Docgen) compiled any of the others, and it skipped `@internal` exports and some class members without a word. Those pages ended by Benjamin's ruling of 2026-12-25, which keeps the examples compiled, so `beep docgen doctest types` does that work.

It writes each TypeScript fence to a scratch folder, except a fence marked `skip-type-checking`, runs the compiler once per package with one shared setting, and reports each fault at its line in the source. It reads what the generator read, and also the packages, files and test kits that the generator left out. An example resolves `./Module.ts` as the module it documents does.

Apps and internal modules use the same source filter as public packages. An example can import a private sibling by relative path through the compiler’s shared source roots. An unused name in an example is no fault.
