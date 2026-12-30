# Technical Drawing declaration checks

Compared with eb6df26, all 19 public declaration files matched with comments
removed, both with and without internal stripping. All 217 existing fenced
examples matched. The generated font data matched after removing JSDoc.
Regeneration and the generator's drift check passed.

A separate TypeScript consumer compiled the sheet label schema and read the
figure option against source and stripped declarations. Both layouts rejected
direct LabelOutline and LabelGlyphs imports with TS2307.

The package type check, all 150 tests, package verification, strict source
documentation lint and affected Fallow dead-code check passed.
