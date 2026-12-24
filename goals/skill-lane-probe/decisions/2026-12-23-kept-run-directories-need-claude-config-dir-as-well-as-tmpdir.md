---
title: "Kept run directories need CLAUDE_CONFIG_DIR as well as TMPDIR"
date: 2026-12-23
lane: "goals/skill-lane-probe-close"
reversal: "Drop CLAUDE_CONFIG_DIR once the user settings stop setting TMPDIR; nothing in the analysis depends on the location."
---

On this workstation the user-level Claude settings set `env.TMPDIR`, which replaces the shell value inside `claude plugin eval`, so exporting TMPDIR alone does not move the kept directories. The scored run sets both `TMPDIR` and a separate `CLAUDE_CONFIG_DIR` under the lane cache directory. One unscored run confirmed the location first. The user settings are unchanged.
