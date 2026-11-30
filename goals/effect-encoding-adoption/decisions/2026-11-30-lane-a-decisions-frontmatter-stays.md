---
title: "Goals/Decisions.ts keeps its YAML frontmatter template"
date: 2026-11-30
lane: "feat/encoding-lane-a-owned-formats"
reversal: "Move the site to @beep/yaml stringify once the stringifier can pad flow-map braces."
---

Lane A. A styled `YamlDocument` reproduces every frontmatter line `Goals/Decisions.ts` writes except the `redAttribution` entries: the stringifier writes `{context: …}` where existing decision files carry `{ context: … }` (for example `goals/citation-extraction-engine/decisions/2026-11-13-final-2966-attributed-reds.md`), and it has no brace-padding option. New files would differ from every committed attributed-red decision, so the site stays. Rejected: re-rendering committed decision files, or a flow-map post-processing regex.
