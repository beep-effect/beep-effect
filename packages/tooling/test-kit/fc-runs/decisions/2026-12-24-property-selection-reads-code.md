---
title: The deep property sweep selects a file by its code, never by words in its strings or comments
date: 2026-12-24
reversal: Match the property patterns against the raw source in moduleCode, so any file that names a property API is swept again.
governs:
  - src/PropertySelection.ts#moduleCode
  - src/PropertySelection.ts#isPropertyTestFile
enforcedBy:
  - test/PropertySelection.test.ts#isPropertyTestSource
  - test/PropertySelection.test.ts#isPropertyTestFile
---

The sweep matched its patterns against the raw text of a test file, so fixtures such as `fc.assert(...)` in
strings swept eleven files with no property. Two such files took 37% of one repo-cli slice on 2026-12-24.
`moduleCode` parses the module with oxc-parser and cuts every comment, string, template text, regular
expression and JSX text that holds a property word. Module specifiers stay, because an import of fast-check
is evidence. A source that does not parse is read as written: too many files swept, never one too few.
A file whose support module registers the law counts too, as in eight files of `@beep/markdown`.
Rejected: a hand-written lexer, which has to tell a regular expression from a division; ts-morph, whose load
time every swept package would pay; the lexer of `@beep/repo-workspaces`, which would close a cycle.
