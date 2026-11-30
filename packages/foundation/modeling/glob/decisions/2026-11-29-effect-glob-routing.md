---
title: Plain path matchers use effect/Glob; @beep/glob keeps the minimatch dialect
date: 2026-11-29
reversal: "Point the migrated call sites back at `GlobPattern.compileResult` and drop the `effect/Glob` imports; nothing in this package changed shape."
governs:
  - src/GlobPattern.ts#GlobPattern
  - src/GlobSet.ts#GlobSet
enforcedBy: []
---

New code that only asks "does this path match this pattern" uses `effect/Glob` (`Glob.make`, `Glob.match`) and, for file system walks, `FileSystem.glob`. `@beep/glob` stays the home for the needs `effect/Glob` does not meet:

- minimatch fidelity for patterns whose meaning is defined elsewhere, such as the GitHub Actions cache `path` and `hashFiles` emulation;
- typed compile failures where the failure is the behavior (config validation, error reports, fallbacks);
- `!` exclusion sets (`GlobSet`) and enumeration metadata (`enumerationPrefix`, `literals`, `wildcards`, `crossesSegments`, `hasMagic`) that drive `@beep/walker` and workspace enumeration;
- extglobs, numeric brace sequences, `nobrace`/`noext`, and win32 paths.

Next step: Effect's `PathFilter`, `IgnoreFile` and rule-list `FileSystem.glob` (Effect-TS/effect#10274, merged 2026-11-27, not yet released after 4.1.7) cover the `!` sets, ignore-file parsing and pruned directory walks. The Effect bump that first contains them moves `GlobSet` consumers, `FsUtils.globFiles` ignore splitting, `@beep/walker` descend and the CODEOWNERS matcher onto them, and re-evaluates what remains of this package.

Rejected: retiring this package now, which would silently change the meaning of user-supplied minimatch patterns and drop the walker's prefix pruning; and keeping every plain matcher on this package, which keeps a 15k-line second dialect in paths that never use it.
