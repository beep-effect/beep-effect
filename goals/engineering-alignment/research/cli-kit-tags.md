# CLI Kit declaration migration

The documentation rule covers the entire package source. Compare the
[foundation declarations](foundation-declaration-tags.md) with eb6df26
using separate output directories for each value of `stripInternal`.

- All 52 original declaration files matched without stripping or comments.
- With stripping, 20 top-level files matched directly. The five new entry
  modules exported the same 20 distinct names across those five paths as
  the corresponding stripped declarations.
- External TypeScript consumers resolved the root and all 25 named modules
  against source and published declarations. Both layouts rejected all seven
  private helper imports and the internal logger and package identity paths.
- The package type check, 1,299 tests, package audit, 224 example checks and
  affected dead-code check passed. The test suite checks both formatting
  methods, all seven private names and the logger options identifier.

## Strict CLI Kit lint

Removed the package comment override and all CLI Kit file exceptions for
inferred types, character classes and script URLs. Oxlint reported 290
comment warnings before this pass and no diagnostics afterward.

The old and reordered wide-character patterns agreed for all 1,114,112
code points. The new test pins the two gaps between ranges alongside
combining marks and wide kana. The existing string-width sweep checks
assigned characters. All 1,300 tests passed, including the hostile link
and Markdown cases. The type check and package verification passed.

Bun transpilation matched for 31 of the 32 edited source files. Only
the width module changed its emitted code. All edited source examples
matched and both declaration sets were identical with comments removed.
