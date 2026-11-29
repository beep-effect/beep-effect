---
title: "CSV, JSONC, TOML and YAML have one parser each, the @beep engine"
date: 2026-11-29
lane: "feat/effect-encoding-adoption"
reversal: "Allow direct effect/encoding imports for these formats again by removing the import ban and reverting the moved call sites."
---

Operator ruling 2026-11-29 (round 2). Effect ships only a plain parser for these formats and it disagrees with ours (Jsonc rejects trailing commas, Yaml rejects most tags, Csv is strict-only), so a file must parse the same way everywhere. The production files calling Effect Yaml or Jsonc directly move to the engine, which also removes the Effect.try(Yaml.parse) defect waiting on the next Effect bump. Effect modules stay as test oracles. No engine code is deleted. Evidence: research/2026-11-29-owned-engines-vs-effect.md. Rejected: Effect for plain reads and the engine for the rest; rebuilding the engines on Effect parsers.
