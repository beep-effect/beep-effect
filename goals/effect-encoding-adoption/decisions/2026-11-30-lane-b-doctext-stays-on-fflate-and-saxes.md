---
title: "DocText keeps its fflate and saxes DOCX reader"
date: 2026-11-30
lane: "feat/encoding-lane-b-archives-xml"
pullRequest: 3701
reversal: "Move DocText.service to effect/encoding/Zip and Xml once Effect Zip can frame stored entries with data descriptors, restore its differential test and drop its biome.jsonc exemption."
---

CodeRabbit on #3701 found that effect/encoding/Zip reads entries from local headers only and fails with Unsupported on a stored (uncompressed) entry written with a data descriptor, because nothing in the local header gives its length. A test that writes word/document.xml through fflate's ZipPassThrough proved it: the fflate Unzip reader returned the document text and the Effect Zip reader failed with file-extraction-failed. Streaming writers produce that layout, and the goal ruling is that a site moves only once its migration is proven, so DocText.service keeps main's fflate Unzip/UnzipInflate plus SaxesParser reader with its caps unchanged, fflate and saxes stay in @beep/doc-text dependencies, and DocText.service.ts is exempt from no-replaced-archive-xml-imports. test/DocText.service.test.ts keeps the stored data-descriptor case as a regression test. Rejected: a central-directory pre-pass in front of Effect Zip, which would be a second ZIP parser kept beside the one the goal adopts.
