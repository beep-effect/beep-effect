---
title: A package whose build is not declaration-only leads its check with the declaration check of its tsconfig.json
date: 2026-11-29
reversal: 'First give declarationCheckSegments the reverse row, `RetiredCheckSegment.make({ segment: DECLARATION_CHECK_COMMAND, replacement: OWN_SOURCE_CHECK_COMMAND })` in place of its current row in src/package-scripts/PackageScripts.schemas.ts, and run `bun run beep lint package-scripts --write`: the declaration branch of generatedCheck then rewrites only the leading declaration check of every app `beep:check` back to `tsrs -p tsconfig.check.json`, keeping its later segments. Then drop that branch, declarationCheckSegments, DECLARATION_CHECK_COMMAND and DECLARATION_CHECK_DIR together with their consumers: checkLeadsWithDeclarationCheck and the declaration arm of checkRunsBuildConfig in PackageScripts.schemas.ts, the declarationCheckFor export, the PackageScriptsPolicy JSDoc that names them, and the tests that import them (test/package-scripts.schemas.test.ts, test/package-scripts.policy.test.ts, and in /repo-cli test/build-turbo-outputs.test.ts, test/create-package.test.ts and test/test-tsgo-turbo-inputs.test.ts). generatedCheck stays as the build-served check, so PackageScriptsPolicy.ts and CreatePackage.command.ts keep their calls. Confirm the writer reports 0 drifting and both packages pass package-verify. The exported classes and include fixes can stay.'
governs:
  - src/package-scripts/PackageScripts.schemas.ts#DECLARATION_CHECK_COMMAND
  - src/package-scripts/PackageScripts.schemas.ts#DECLARATION_CHECK_DIR
  - src/package-scripts/PackageScripts.schemas.ts#declarationCheckSegments
  - src/package-scripts/PackageScripts.schemas.ts#generatedCheck
  - src/package-scripts/PackageScriptsPolicy.ts#PackageScriptsPolicy
enforcedBy:
  - test/package-scripts.schemas.test.ts#leads a check with the declaration check when the build is not declaration-only
  - test/package-scripts.schemas.test.ts#keeps the declaration check off the build and declaration-only shapes
  - test/package-scripts.policy.test.ts#leads a declaration-only check with its build, carries its flags, and keeps overrides and other builds
---

The 2026-11-13 ruling `goals/declaration-only-builds/decisions/2026-11-13-check-runs-the-build-program.md` made a declaration-only package's check lead with its build program, so `check` reports the declaration-emit diagnostics the build sees. The 19 apps and labs kept the no-emit `tsrs -p tsconfig.check.json`, so private branded classes reachable from exported types (TS2527, TS4023) and composite file-list gaps (TS6307) stayed visible in the editor but green in `check`.

Their check now opens with `tsrs -p tsconfig.json --noEmit false --emitDeclarationOnly --declarationMap false --outDir node_modules/.cache/beep-declaration-check --tsBuildInfoFile node_modules/.cache/beep-declaration-check/tsconfig.tsbuildinfo`: the editor's program, one parse and one type check, with declarations written to the per-package `node_modules/.cache/beep-declaration-check/`, which git, every Turbo task input and every repo file walker already skip. A first cut wrote to `.beep/declaration-check/`: Turbo then hashed the emitted `.d.ts` files into `lint:jsdoc` and `lint:laws`, whose `**/*.{ts,tsx}` inputs match gitignored files, and test-tsgo discovery read them as test sources. Every app `tsconfig.check.json` only extends `tsconfig.json` with emit options, so the type-checked program is unchanged. `--noEmit false` precedes `--emitDeclarationOnly` so the command never reads as the declaration-only build, and the Turbo graph is unchanged: app `check` still depends on `^build` only. Measured over the 19 apps, a cold run costs 1.43 s more in total than the no-emit check (about 0.7 s of wall time under Turbo) and a warm run 45% less.

The rule is derived, not stamped: `generatedCheck` serves a declaration-only build's check from the build and leads every other check with the declaration check, and the policy writer, the scaffold and `create-package` all call it. The app and lab default rows stay `tsrs -p tsconfig.check.json`, so the three apps with a declaration-only build stay build-served. `ownSourceCheckOverrides` is the single opt-out for both rewrites.

Rejected: a second step after the no-emit check that emits with `--noCheck --composite false`, which costs 84% more, type-checks twice and hides TS6307; and stamping the declaration check into the app default row, which would mis-scaffold an app whose build is declaration-only.
