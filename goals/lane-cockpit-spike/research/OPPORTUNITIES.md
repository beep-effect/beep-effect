# Lane cockpit opportunities

## 2026-12-21 · Local evidence in public checkpoints

Docs Policy on PR #3776 reported two `external-mirror-reference` findings
during `bun run knowledge:refs-check`. One home-relative shell history path in
the P4 checkpoint also appeared in the generated plan. Name the evidence
source in plain language, regenerate the plan and check references before
publishing. A checkpoint preview that flags local paths could catch both
findings at the source.
