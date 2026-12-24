# Friction Ledger

Receipts recorded while the campaign runs. Each says what got in the way, the
evidence, and what would have prevented it.

## 2026-12-24: the push guard reads text as a command

- Doing: writing lane briefs and packet files from the shell.
- Evidence: the pre-tool guard refused commands whose heredoc body only talked
  about pushing, and any command that mixed those words with command
  substitution.
- Prevention: match the parsed command, not the text of its input. Until then,
  write such files with the editor tool.

## 2026-12-24: package deletion refuses most real packages

- Doing: five trial runs of `beep delete-package`.
- Evidence: all five refused. Most refusals name package paths written into repo
  CLI tables and test fixtures.
- Prevention: derive those tables from the workspace list. The smaller CLI in P7
  should have no such tables.
