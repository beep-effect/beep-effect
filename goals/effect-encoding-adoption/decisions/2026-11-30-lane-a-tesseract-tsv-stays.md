---
title: "Tesseract.schema.ts keeps its TSV row parsing"
date: 2026-11-30
lane: "feat/encoding-lane-a-owned-formats"
reversal: "Move the site to @beep/csv once it has an unquoted TSV mode."
---

Lane A. `packages/drivers/tesseract/src/Tesseract.schema.ts` reads Tesseract's TSV output, which is unquoted. Under `@beep/csv` with a tab delimiter, a `"` inside recognised text opens a quoted field and swallows later rows, so the parse is not equivalent and the site stays. Rejected: pre-escaping Tesseract output to fit CSV quoting.
