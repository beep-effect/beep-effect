---
title: "Unused engine surface is recorded, not deleted"
date: 2026-11-29
lane: "feat/effect-encoding-adoption"
reversal: "Open a deletion PR for the recorded surface under a new decision."
---

Operator ruling 2026-11-29 (round 2). YamlLint with rules (about 4,700 lines) and YamlVisitor/YamlToken (about 600) have no consumer outside @beep/yaml; they are listed in research and left alone. Rejected: deleting YamlLint here; deleting all proven-unused surface.
