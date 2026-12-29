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

Doctest runs only the fences marked `import.meta.vitest`. Only Docgen compiled any of the others, on the way to its interface pages, and it skipped `@internal` exports and some class members without a word. Those pages end by Benjamin's ruling of 2026-12-25, which keeps the examples compiled, so `beep docgen doctest types` takes that work over before Docgen goes.

It writes each TypeScript fence to a scratch folder, except a fence marked `skip-type-checking`, runs the compiler once per package with one shared setting, and reports each fault at its line in the source. It reads what Docgen read, and also the packages, files and test kits that Docgen left out. An example resolves `./Module.ts` as the module it documents does.

It leaves out the apps, each `src/internal` folder and the `internal` folders of this package, as Docgen did: nobody outside can import that code. An unused name in an example is no fault.
