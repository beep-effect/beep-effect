---
title: "Generated XML and XLSX fixtures come from Xml.encodeString and Zip.encode"
date: 2026-11-30
lane: "feat/encoding-lane-b-archives-xml"
reversal: "Restore the string templates and fflate zipSync in Sources.ts and PdfTools.service.ts and re-pin the XLSX digest."
---

pinnedFontconfig builds its document as Xml events and now returns an Effect; for plain names it writes the template's exact bytes, and names that need escaping decode to the same elements (test/PdfTools.fontconfig.differential.test.ts). The LeJeune synthetic XLSX parts are Xml element trees encoded with Xml.encodeString and stored with Zip.encode at a fixed mtime. The encoder writes empty elements as a start and end tag, so the XLSX bytes changed and its digest is re-pinned to ca4bc5606f66c5b79bbc38cffac244def17669c9ea322781c45f1eef065279e6 in Bundle.ts, fixture-manifest.json and Bundle.test.ts; goals/ history evidence keeps the digest it recorded. test/Sources.ooxml.differential.test.ts checks every part decodes to the template's events. strToU8 becomes a TextEncoder copy (src/domain/Utf8.ts) because jsdom's realm rejects a TextEncoder Uint8Array as S.Uint8Array. Rejected: keeping the templates, which the census grades plausible sites.
