---
title: "In-house parsers are replaced by libraries"
date: 2026-12-24
reversal: "Restore the paths from the recovery tag or from the parent of the deleting commit"
---

Question: replace the in-house YAML, Markdown, TOML, JSONC, glob, semver and
npm-spec parsers?

Answer: yes, after the CLI shrinks. Save the JSONC fingerprint code (`Mint`,
`ActivityStart`, `ActivityRecord`, `JsoncFingerprint`) byte for byte first, with
golden digests, because stored fingerprints depend on its exact output.

This reverses two rulings of 2026-11-29: that owned formats keep one in-house
parser, and that unused engine surface is out of scope for removal.
