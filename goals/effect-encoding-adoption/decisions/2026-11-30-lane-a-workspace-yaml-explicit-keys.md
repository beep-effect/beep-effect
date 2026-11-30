---
title: "pnpm-workspace templates accept the engine's form for control-character keys"
date: 2026-11-30
lane: "feat/encoding-lane-a-owned-formats"
reversal: "Restore the JSON-quoted string templates in packedInstallPlan.ts and configDependencyFetch.ts."
---

Lane A. The repo-workspaces `pnpm-workspace.yaml` templates now go through `@beep/yaml` (`internal/workspaceYamlText.ts`). A property test proves the bytes match the old JSON-quoted template for every string without C0/C1 controls, U+2028/2029 or a BOM. That covers every valid package name, version, URL and path. For text holding those characters, the engine writes a line-break key as an explicit `? key` / `: value` pair and escapes C0 controls YAML-style (`\x01`). Both forms parse to the same value, so two hostile-input tests now pin the engine form. Rejected: keeping a string template beside the engine for inputs no package manager accepts.
