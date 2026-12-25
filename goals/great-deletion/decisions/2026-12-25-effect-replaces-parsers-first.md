---
title: "Effect's own modules replace the parsers first"
date: 2026-12-25
reversal: "Name another library per format in a new decision before P8 moves that format"
---

Question: which libraries does P8 try first?

Answer: Effect's own modules for reading: `effect/encoding/Yaml`,
`effect/encoding/Toml`, `effect/encoding/Jsonc`, `effect/Glob`, `effect/SemVer`
and `effect/SemVerRange`. Where they cannot do the job, `yaml`, `jsonc-parser`
and `micromark`, which the root catalog already lists.

Effect's modules cannot edit a file in place, and Effect has no Markdown or
npm-spec parser that we found.

Rejected: one dedicated library per format; choosing per format later.
