# Technical Drawing declaration checks

Compared with eb6df26, all 19 public declaration files matched with comments
removed, both with and without internal stripping. All 217 existing fenced
examples matched. The generated font data matched after removing JSDoc.
Regeneration and the generator's drift check passed.

A separate TypeScript consumer compiled the sheet label schema and read the
figure option against source and stripped declarations. Both layouts rejected
direct LabelOutline and LabelGlyphs imports with TS2307.

The package type check, all 151 tests, package verification, strict source
documentation lint and affected Fallow dead-code check passed.

The SheetDeclarations test emits stripped types into a temporary package
using the publication export map. It compiles a strict consumer with library
checking enabled and requires TS2307 for both private imports. Replacing
the temporary LabelOutline declaration with an empty module in a negative
control produced TS2305 for the missing LabelFace in Sheet.schemas.
