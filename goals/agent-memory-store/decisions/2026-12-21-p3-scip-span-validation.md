---
title: "Separate SCIP span validation from symbol resolution"
date: 2026-12-21
reversal: "Inline the unchanged helper if a simpler resolver passes the same static gates and behavior tests"
---

Hosted Fallow 3.34.1 attributed one introduced static-estimated CRAP finding to resolve:
cyclomatic 12, cognitive 7, partial estimated coverage, CRAP 43.1. Measured local
coverage had hidden this gate failure. Preserve measured artifacts outside detection and
prove audit plus health against main 1133b4c043a with static estimates.

Extract range validation and span selection into the private selectDefinitionSpan Effect
helper. Keep the checks, UTF-16 slicing, exact-symbol definition lookup, ambiguity, role
masks, range wire decoding and normalization unchanged. Static audit and health now pass
with zero findings; the resolver file maximum estimated CRAP is 21.8. No thresholds,
coverage floors, baselines or diagnostic configuration change. Parent retains
publication and hosted verification.
