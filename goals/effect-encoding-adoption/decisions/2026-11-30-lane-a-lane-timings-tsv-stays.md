---
title: "Ci/LaneTimings.ts keeps its hand-written TSV"
date: 2026-11-30
lane: "feat/encoding-lane-a-owned-formats"
reversal: "Move the site to @beep/csv once it has a no-quote, no-formula-guard TSV mode."
---

Lane A. With a tab delimiter, `@beep/csv` quotes any cell holding a double quote and formula-guards cells such as `-1`; on read, a stray `"` swallows the following lines. The lane-timing TSV is unquoted, so the engine output is not byte-identical and the site stays. Rejected: changing the TSV format consumers read.
