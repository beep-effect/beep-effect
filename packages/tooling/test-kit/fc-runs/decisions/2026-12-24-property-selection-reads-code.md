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

The sweep once matched its patterns against the raw text of a test file. A test of a lint rule holds
fixtures such as `fc.assert(...)` and `import fc from "fast-check"` in strings, so eleven files with no
property were swept, nine of them whole. Eight more swept every plain test they hold, because a title or
a JSDoc example in their module graph named an inline call. In one repo-cli slice of 2026-12-24 one file
of each kind, `lint-command` (44.0 s) and `quality-tasks` (36.8 s), took 37% of the file time.
`moduleCode` parses the module with oxc-parser and cuts every comment, string, template text, regular
expression and JSX text that holds a property word before the patterns look at it. Module specifiers
stay, because `import fc from "fast-check"` is evidence. A source that does not parse is read as
written: the selector may sweep a file too many, never one too few.
A file whose support module registers the law counts too. Eight files of `@beep/markdown` call
`describePropertyFloor(...)` or `describeConstructFloor(...)` and name no property API themselves, so
the old patterns never swept them.
Rejected: a hand-written lexer, which has to tell a regular expression from a division and a nested
template from its end; ts-morph, whose load time every swept package would pay; the lexer inside
`@beep/repo-workspaces`, whose package reaches this one through its own tests and would close a cycle.
