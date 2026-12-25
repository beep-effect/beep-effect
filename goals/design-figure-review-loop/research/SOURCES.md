# Design Figure Review Loop — Sources & Provenance

- **Source exploration:** patent drawing pipeline — primary ledger:
  [archived source ledger](https://github.com/beep-effect/beep-effect-goals-archive/blob/main/explorations/patent-drawing-pipeline/research/SOURCES.md) (re-graduated 2026-10-13).
- **Predecessor ledger:** design figure generation (kernel, rules, upstream licenses):
  [archived source ledger](https://github.com/beep-effect/beep-effect-goals-archive/blob/main/goals/design-figure-generation/research/SOURCES.md).
  Section 2 repeats the license rows that the predecessor's constraints rely on.
- **Provenance:** the attorney's 2026-10-10 review, the operator's 2026-10-13 request, and the
  attorney's 2026-10-14 answers to the round-1 questions (SPEC Source Hierarchy #1).

## 1. Mined source corpus

Matter material is held under `BEEP_OPPOLD_CORPUS_ROOT`; the repo records only what identifies a
source, never its content.

| Source | Title | Location | Theme | Disposition |
|--------|-------|----------|-------|-------------|
| `review-mail-2026-10-10` | The attorney's reply of 2026-10-10, subject "Re: [client] design application: draft drawing sheets for your review" (client name redacted) | Mailbox; attachments saved under `<corpus>/ops/patent-drawing-pipeline/matter/inputs/feedback-2026-10-10/` (eight annotated sheet PDFs, two reference images) | F1-F10 markup | Source Hierarchy #1; quoted only in the corpus |
| `answers-mail-2026-10-14` | The attorney's reply of 2026-10-14 02:09Z answering the round-1 questions, same subject thread (client name redacted) | Mailbox; answers transcribed under `<corpus>/ops/patent-drawing-pipeline/matter/round-2/attorney-answers-2026-10-14.md` | Rulings on F1, F2, F3, F5, F6, F8, F10; Q7 open | Source Hierarchy #1; SPEC Decision Log rows of 2026-10-14; quoted only in the corpus |
| `guide-1993` | USPTO, Guide for the Preparation of Patent Drawings (1993), Appendix 4 Examples 32-38 (surface shading) at pp. A-4-77..A-4-89 | HathiTrust full-view id `osu.32437010555650` | F4 shading calibration | reference |
| `guide-2002-hathi` | USPTO, Guide for the Preparation of Patent Drawings (June 2002) | HathiTrust full-view id `mdp.39015051563529` | F4, F7 | reference |
| `guide-2002-gbooks` | Same 2002 edition, 149 pages; Examples 16 (spaced-line shading) and 17 (stippling) | Google Books id `iu5UAAAAMAAJ`; PDF saved under `<corpus>/ops/patent-drawing-pipeline/reference/` (sha256 `4e5ab386f190586bcf7ff3c6cff0871c12c53b0b96cbed4951d17f716936b882`) | F4 calibration | reference |
| `label-fonts-2.1.5` | Liberation Sans Regular and Liberation Serif Regular 2.1.5 (OFL-1.1; Arial / Times New Roman character widths) | Workstation package `ttf-liberation 2.1.5-2`; file hashes and the generator recipe in [`label-glyphs.md`](label-glyphs.md) | F2, F3 label outlines | vendored as an OFL subset (`src/internal/LabelGlyphs.ts`, `licenses/OFL-1.1.txt`) |
| `cfr-1.84-g` | 37 CFR 1.84(g) — sheet margins (cm and inch figures) | eCFR | F7 | normative |
| `cfr-1.84-m` | 37 CFR 1.84(m) — shading; light from the upper left at 45° | eCFR | F4, F8 | normative |
| `cfr-1.84-p` | 37 CFR 1.84(p) — numbers, letters, minimum 0.32 cm height | eCFR | F2, F3 | normative |
| `cfr-1.152` | 37 CFR 1.152 — design drawings; surface shading; broken lines for unclaimed matter | eCFR | F4, F5, F10 | normative |
| `mpep-1503.02` | MPEP 1503.02 — drawings in design applications (broken lines, shading, views) | MPEP | F1, F4, F10 | normative |
| `ecfr-1.84-full` | 37 CFR 1.84 (all paragraphs; last amended 80 FR 17962, 2015) | eCFR (text confirmed via the versioner API as of 2026-10-01 and Cornell LII) | sheet-level `must` checks | normative |
| `mpep-608.02` | MPEP 608.02 (R-01.2024, page modified 2026-03-09) — drawing requirements, OPAP vs examiner review | MPEP | who objects, and to what | normative |
| `mpep-507` | MPEP 507 — OPAP drawing review grounds A–G | MPEP | floor, not the design-set standard | reference |
| `uspto-2012-10-25-memo` | USPTO memo, Elimination of the Notice of Draftsperson's Patent Drawing Review (PTO-948), 2012-10-25 | uspto.gov | PTO-948 categories are historical | reference |
| `patent-center-pdf` | Patent Center PDF Guidelines (updated 2024-10-02): PDF 1.1–1.6 or PDF/A, embedded fonts, A4/Letter, 300 dpi images | uspto.gov | pdf-version, fonts, PDF/A-1b | normative |
| `design-guide` | USPTO Design Patent Application Guide (modified 2025-04-21) — shading, broken lines, solid black | uspto.gov | 1.152 restatement | reference |
| `tc2900-objections-fy23` | USPTO TC 2900 design drawing objections, FY2023 (fetched, not yet mined) | uspto.gov | next research pass: objection frequencies | reference |
| `research-2026-10-14` | Deep-research digest, 11 verified findings, 7 refuted | `research/uspto-validation-research.md` | the follow-up validator PR | derived |

**How these inform implementation:** the 1993 examples set the graded and surface-class shading
rules (PR-E); 1.84(g) sets `cfr-strict`; 1.84(p) sets the label cap-height check; 1.152 and MPEP
1503.02 fix broken lines as unclaimed visible edges only (PR-D).

## 2. Upstream repositories & licenses

| Repo | License | Port discipline | What we take |
|------|---------|-----------------|--------------|
| Liberation Fonts 2.1.5 (Sans, Serif) | OFL-1.1 | vendored generated glyph subset with the license text; Reserved Font Name respected | label outlines metric-compatible with Arial / Times New Roman |
| sgenoud/replicad | MIT | port-with-attribution | HLR projection call shape |
| donalffons/opencascade.js | LGPL-2.1 | link only, never vendor | OCCT WASM kernel |
| gumyr/build123d | Apache-2.0 (verify before a port) | port-with-attribution | drawing export workflow (fallback) |
| ArtifexSoftware/mupdf.js | AGPL-3.0 | clean-room / external binary only | none |
| Arial, Times New Roman (operator-supplied) | proprietary | never committed; read at render time, sha256 in the manifest | optional literal typefaces |

## 3. External research sources

The Guide editions above are public-domain US government works; the catalog sits behind a bot
wall (receipt of 2026-10-13 in [`OPPORTUNITIES.md`](OPPORTUNITIES.md)).

## 4. In-repo capability references

| Brick | Path | Use |
|-------|------|-----|
| `@beep/technical-drawing` | `packages/foundation/capability/technical-drawing` | extend (sheet, view, part, manifest, review schemas) |
| `@beep/occt` | `packages/drivers/occt` | extend (isometric camera, broken compounds, shading rules) |
| `@beep/pdf-tools` | `packages/drivers/pdf-tools` | extend (word boxes, ink coverage, annotations) |
| `@beep/m365` | `packages/drivers/m365` | reuse `listMessageAttachments` / `downloadMessageAttachment` (#1456); extend (app-only env loader, Outlook item refs) |
| `beep drawings` | `packages/tooling/tool/cli/src/commands/Drawings` | extend (`beep drawings intake`, review ingest, statement guard) |
| Drawing judge | `packages/tooling/tool/cli/src/commands/Drawings/drawing-judge-prompt.md` | extend (claim-scope rule) |

## 5. Cross-links & provenance

- Predecessor: design figure generation. Its constraints and sign-off rules are in this packet's
  `decisions/`.
- Sibling: agentic CAD patent tooling. Its rulings D6 to D9 and the two D9 exceptions are in this
  packet's `decisions/`.
- Exploration: patent drawing pipeline (re-graduated 2026-10-13).
