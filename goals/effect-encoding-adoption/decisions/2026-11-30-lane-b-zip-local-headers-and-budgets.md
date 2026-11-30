---
title: "Zip readers read local headers only and drain every body against a total inflation budget"
date: 2026-11-30
lane: "feat/encoding-lane-b-archives-xml"
reversal: "Restore the fflate unzipSync and Unzip readers in CiFeedArtifact, RouteCorpus and MatchPerson.model-store and move fflate back to @beep/repo-cli dependencies."
---

effect/encoding/Zip reads entries from their local headers, never the central directory, and inflates every body it passes. The repo-cli readers (CiFeedArtifact, RouteCorpus, the MatchPerson model store) go through src/internal/archive/ZipEntries.ts, which keeps only the entries a caller names, caps each kept entry, and fails with ZipInflateLimit once the archive's inflated bytes exceed a total (16 times the download cap for the CI feeds, 1 GB for the model archive). A stored entry whose central-directory size disagrees with its local header is now read from the local header; the CI feed test that expected a rejection expects the read. DocText.service is not migrated; 2026-11-30-lane-b-doctext-stays-on-fflate-and-saxes.md records why. test/zip-entries.differential.test.ts runs the fflate implementation as its oracle. Rejected: trusting declared sizes to skip bodies, which a forged archive controls.
