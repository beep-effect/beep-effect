---
title: "P1 step 3 review fixes cover live foundation and every static root branch"
date: 2026-12-21
kind: checkpoint
lane: "model-first-standard-step-3"
reversal: "Revert the review-fix commit."
---

Review of fd9cc1106a reproduced one scaffold compatibility failure and three static enforcement gaps: the real identity closure imports type-fest only for types; relative source spellings were treated as terminal; conditional exports were reduced to their first source; root purity was tied to index.ts. Nine new cases failed before the fixes while the original fourteen passed. The checker now tracks type-only edges with their declaring file, permits legal foundation type dependencies without relaxing runtime, Node, React, driver or context boundaries, resolves supported relative source spellings or fails missing edges, visits every conditional workspace target, and validates actual root export targets. Conditional root maps without a dot key are normalized before resolution, mirror comparison and root validation. Related exact and specific-pattern export denials also take precedence over broader wildcards. Thirty focused cases pass with the real identity, contract-kit and primitive/types sources and manifests included. Baselines remain empty and runtime primary-export value-kind checks remain outside this slice. Parent owns independent re-review and hosted follow-through.
