---
title: DOCX input is re-packed from validated, Mammoth-read parts before Mammoth parses it
date: 2026-11-26
reversal: Pass the source bytes straight to mammoth.extractRawText with a declared-size cap.
governs:
  - src/DocText.service.ts#boundedDocx
enforcedBy: []
---

`boundedDocx` reads the archive from its local headers with `effect/encoding/Zip` and charges actual inflated output against the byte budget, so forged ZIP size declarations cannot bypass it. A body that inflates past its declared size, or short of it, fails as `input-limit`: the old fflate reader reached the same outcome by charging the actual bytes or rejecting the declared size against the remaining budget.
Effect Zip inflates every body it passes, so one scan drains every entry, ignored media included, against a 256 MiB total inflation budget, and retains only `.xml` and `.rels` bodies, and only while the retained total fits the byte budget. A part Mammoth needs that was not retained is read again by another pass over the same archive. Every byte a re-read inflates, skipped bodies included, is charged to the same 256 MiB budget as the scan, so the whole document, re-reads and all, never inflates more than 256 MiB.
Every entry name, ignored media included, is checked for duplicates, absolute paths and backslashes first: JSZip normalizes such aliases and may let one overwrite another part.
Only the parts Mammoth's docx-reader reads before raw-text conversion are charged and validated with `effect/encoding/Xml`, then re-packed into a stored archive with `Zip.encode`, so JSZip cannot later select a different, unvalidated entry from an inconsistent central directory. A DOCTYPE, an XML `Limit` error, more than 128 levels of nesting, or more nodes (elements, attributes, text runs, comments and processing instructions) than the budget allows fails as `input-limit`; other XML errors reject the part.
Part selection copies Mammoth's reader: its literal joinPath (one leading slash stripped, no dot or slash normalization), the first existing target per relationship type, and namespace resolution used only for element selection, where an unbound prefix resolves to no namespace instead of failing the part. Well-formedness errors still reject the part.
`test/DocText.boundedDocx.differential.test.ts` keeps the fflate and saxes implementation as an oracle and checks both agree on extracted text and error reason.
Rejected: handing Mammoth the original archive under a declared-size cap, which trusts the sizes and central directory an attacker controls.
Rejected: spec-normalized OPC part resolution, which would validate different parts than the ones Mammoth then reads.
Rejected: retaining every candidate part from one pass, which holds up to the inflation budget in memory instead of the byte budget.
