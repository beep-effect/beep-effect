---
title: "Accept workspace export forms and preserve the empty day-one ceiling"
date: 2026-12-21
reversal: "Revert this scoped checker correction while retaining prior ordered-export and schema-property fixes."
---

Workspace discovery admits root export strings, fallback arrays and condition/subpath objects, including publish variants. Read these as metadata and normalize root targets under the dot key before applying the modern-context rules. Reject malformed modern target structures and mixed subpath/condition keys with findings instead of aborting all discovered workspaces. Preserve recursive fallback and condition order, exact subpath checks, root purity and import closure traversal.

The actual model-first scaffolder always emits a publish export mirror, including for private packages. Require it for every modern role rather than treating absence as an exception. Existing positive host/prediction fixtures now declare their valid mirrors explicitly; their assertions are unchanged.

The accepted day-one census found no modern contexts, and every committed rule baseline starts empty. Zero is therefore the immutable prior ceiling for this checker: report every actual finding, reject every added baseline row, and retain stale/duplicate/rule-identity checks. A newly matching exception cannot authorize itself. No Git command, mutable base ref, environment override or caller-supplied basis is introduced; empty baselines and no-repository, missing-base and shallow metadata fixtures remain sound. A future change to this zero ceiling requires an explicit code/policy decision, not a baseline edit.

The relative-extension suggestion is outside this checker slice. The ratified BN-14 row in standards/architecture/DECISIONS.md states that .ts specifiers are codified with no new gate. Import closure resolution must still follow emitted .js/.mjs/.cjs spellings into legal foundation sources, as existing compatibility tests require. Preserve that behavior rather than turning graph traversal into a new style gate.

Corrected regression fixtures reproduced thirteen failures and four supported-shape controls before correction. All ninety-seven focused cases now pass on Node and Bun. Checker V8 covers 346/346 lines, 398/398 statements, 91/91 functions and 247/247 branches. The real model-first command, real SFV4 detector, strict checker/test lint, scoped test policy and CLI quick lint/typecheck pass. Source-only complexity diagnostics have no cognitive/cyclomatic ceiling violation and do not replace hosted Fallow proof. Independent static review approves the exact two code blobs; parent retains publication and hosted follow-through. Baseline files, policy floors and the earlier ordered-export/schema-property assertions remain unchanged.
