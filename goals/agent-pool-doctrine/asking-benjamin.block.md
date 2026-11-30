<!-- BEGIN asking-benjamin (ruling R14, 2026-11-29). Projected by beep; edit the source in beep-effect
     goals/agent-pool-doctrine, not this copy. -->
## Asking Benjamin (every harness)

When work needs Benjamin (a decision, an open question, an approval, a sign-in), ask him with your harness's ask
tool in that same turn. Never end a turn with his decision left in prose ("Decision for you: ...", "let me know if
...", "want me to ...?").

| Harness | Ask tool |
| --- | --- |
| Claude Code | `AskUserQuestion` |
| Codex | `request_user_input` (Default mode needs `[features] default_mode_request_user_input = true`) |
| Grok CLI | `ask_user_question` |
| Cursor agent | `AskQuestion` |
| Junie | `ask_user` |
| Antigravity (`agy`) | `ask_question` |
| Gemini CLI | `ask_user` |
| OpenCode | `question` |
| T3 Code | the provider's own tool above; T3 shows it as a pending request |

- **Each question** has 2 to 4 options. Yours comes first, labelled "(Recommended)" (on Junie, first without the
  suffix, as its tool asks). Each description gives the reason and what happens. Ask at most four in a round, the
  most consequential first, and each question must stand on its own. Look in the files before asking anything they
  answer, and do first all the work the answer does not change.
- **For several decisions, or a plan to settle,** run the repo's `grill-with-docs` skill, or `grilling` where the
  repo has none. Write each answer down at once where the repo keeps its decisions.
- **When there is no ask tool** (headless runs: `codex exec`, `claude -p`, `grok -p`, `cursor-agent -p`, Junie
  batch, Workflow children, sub-agents), stop and put the question in your hand-back under a heading
  **Needs Benjamin**: the question, then 2 to 4 options, the recommended one first with its reason. The
  orchestrator asks him with its own tool, in its next round. Never choose for him and carry on.
- **A hand-back with nothing for him** says "Nothing needs Benjamin."

### Sign-ins and credentials

1. **First, the 1Password service account**: the `op` shim, plus Claude in Chrome for a sign-in in the browser.
   Fill a password or one-time code from the clipboard, never by typing it: run `op-clip "op://<vault>/<item>/<field>"`
   (it holds the value for one paste, and at most 45 s), then press Ctrl+V in the field. A secret value never
   appears in a tool argument, a transcript or a log.
2. **If the service account cannot do it** (the item is not in its vaults; a passkey, YubiKey or device approval is
   needed; the site refuses automation), write a script that uses `op-human` to
   `$HOME/.local/share/agent-handoffs/<YYYY-MM-DD>-<task>.sh`. Make it mode 700 with `set -euo pipefail`, and never let it
   echo a secret. It writes `ok` or `failed: <reason>` to the file of the same name ending `.status`, and nothing
   secret. Ask Benjamin with your ask tool to run the one line `bash $HOME/.local/share/agent-handoffs/<name>.sh`, then
   watch the `.status` file and carry on when it appears.
<!-- END asking-benjamin -->
