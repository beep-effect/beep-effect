# Agent desktop notifications

Claude Code and Codex run `.claude/hooks/permission-notice.sh` on `PreToolUse`,
`PermissionRequest`, `PostToolUse`, `PostToolUseFailure`, `UserPromptSubmit` and
`SessionEnd`. Claude Code also runs it on `PermissionDenied` and `PostToolBatch`.
The hook records each event as one row. After a `PermissionRequest` row it starts the
`.claude/hooks/sequence-break-notifier.sh` worker, which reads the rows to see
whether the wait is still open. Cursor has no permission-request event, so it has no
such notice. A cloud session (`BEEP_AGENT_HOST=cloud`) records
the rows but starts no worker, because there is no desktop to notify.

Codex runs a project hook only after you trust it in that checkout. It stores the
trust of each hook by its position in `.codex/hooks.json`, so a hook with a new
command or a new position needs trust again. After such a change, open `/hooks` in
Codex in each checkout and trust the hooks it lists. Until then Codex skips those
hooks and runs the others. It sends no notice while the permission notice is one of
the skipped hooks.

Desktop notifications identify the agent, owning clone, and linked worktree.
For example:

```text
Claude Code needs your input
Clone: beep-effect19 · Worktree: notification-origin · Ghostty
A human decision is blocking progress now.
```

The directory comes from the hook event, including when the agent is working
inside a package. Git resolves it to the worktree root and common Git directory.
Unavailable Git metadata falls back to the directory basename. Control characters
and terminal delimiters are removed, and notification markup is escaped.

Dead-owner pull request waves use a separate worker,
`.claude/hooks/yeet-pr-wave-notifier.sh`, spawned by a detached
`yeet monitor --until-ready` job. It writes its own ledger under
`$BEEP_AGENT_EVIDENCE_ROOT/pr-wave/notification-events/` and never touches the
sequence-break worker or its evidence.

## When a wait ends

A wait ends when the tool call it belongs to succeeds, fails or is denied. Some
calls get no such event: Claude Code can refuse a call by itself, and a call you
reject in the dialog is dropped without a word. Those waits end with the next
`PostToolBatch` or `UserPromptSubmit` of the same agent, because an agent cannot
finish its batch or take a prompt while a dialog blocks it. A parallel call that
finishes does not end the wait, and neither does an event of another agent in the
session. `SessionEnd` ends every wait.

Codex sends no event for a call you reject, and it has no `PostToolBatch`. There the
wait of a rejected call ends with your next prompt.

The worker waits `BEEP_SEQUENCE_BREAK_SETTLE_SECONDS` (default 3) before the first
notice, so a call that Claude Code refuses at once sends none.

## Returning to the originating session

- **Ghostty:** when `TERM_PROGRAM=ghostty` and the hook has a controlling terminal,
  the hook retains a terminal descriptor before detaching. The worker emits an
  OSC 777 notification through that descriptor. Ghostty owns its click action and
  selects the originating terminal surface. A short pseudonymous session suffix
  distinguishes simultaneous waits in the same checkout. Hook stdout remains silent. If the
  terminal is unavailable, the worker falls back to a labeled desktop notification.
- **ChatGPT Desktop / Codex:** the hook automatically offers **Open task** when
  `CODEX_INTERNAL_ORIGINATOR_OVERRIDE=Codex Desktop` and `CODEX_THREAD_ID` equals
  the hook's raw session ID. The exact `codex://threads/<UUID>` route opens that
  task.
- **Claude Desktop:** the hook automatically offers **Open task** when the host
  exports `CLAUDE_CODE_HOST_SESSION_ID=local_<id>` and `CLAUDE_CODE_SESSION_ID`
  equals the hook's raw session ID. The exact
  `claude://code/continue?session=local_<id>` route opens that session.
- **Headless children:** a `claude -p` or `codex exec` child launched from one of
  those desktop hosts inherits the host's IDs, but its own session ID differs.
  It never claims the host as its own destination. Instead the notification
  says "Headless child of a ChatGPT Desktop task" (or "… Claude Desktop
  session") and offers **Open parent task**, which opens the launching task.
  The child's permission prompt is not answerable there; the parent is where
  the operator can see and stop the work. A Codex Desktop thread wins over a
  Claude Desktop session when both are inherited. If the child also owns a
  Ghostty terminal, the Ghostty surface wins over the parent route.
- **T3 Code and Grok:** there is no automatic integration in this hook. A
  T3-launched session already surfaces its permission prompt in the T3 thread
  (an orchestrator sees it as `hasPendingQuestion` / `pendingApproval` on
  `task_status` and `t3_thread_wait`), so the hook adds nothing there; Grok
  needs its own event adapter. Agents already covered by the Claude/Codex hooks
  retain origin labels when hosted elsewhere.

A launcher that already knows the session can also supply it explicitly:
`BEEP_SEQUENCE_BREAK_OPEN_URI` accepts `claude://code/continue?session=local_<id>`
for Claude Code and `codex://threads/<UUID>` for Codex.
Self routes must match the agent; arbitrary URLs, extra query parameters,
and “last session” destinations are rejected. This override is for a launcher
that already knows the session, not a command to evaluate. An explicit app route
takes precedence over Ghostty terminal notification delivery.

Each wait keeps one desktop card. Reminder and urgent stages replace the
previous card in place (`notify-send --replace-id`) instead of stacking another.
After its last stage the worker keeps polling the wait bracket every
`BEEP_SEQUENCE_BREAK_POLL_SECONDS` (default 15) for up to
`BEEP_SEQUENCE_BREAK_CLOSE_WATCH_SECONDS` (default 3600). Once the decision
lands, it closes its own card over the session bus (`CloseNotification` with the
ID it received, nothing else). A foreground (`BEEP_SEQUENCE_BREAK_FOREGROUND=1`)
worker skips this watch so the hook never waits on the decision. Between stages the same poll ends the wait early.
A wait it can no longer attribute leaves the card in place, because the worker
cannot prove the decision was made. Ghostty OSC notifications belong to the
terminal and are not closed.

The desktop action listener runs separately from the permission hook and reminder
worker, and expires after one hour. Each wait has at most one live action listener.
A later stage stops it (needs `pkill`; without it the stage is damped) and starts a
replacement listener on the same card, so a clickable card escalates in place.
Phone escalation continues normally. Dismissing a notification never opens an app.
The listener checks that the wait is still open and that notices are not silenced
before opening a destination.
It requires `notify-send`, `stdbuf`, and `xdg-open`; without the action helpers,
delivery falls back to a labeled notification. Desktop focus policy can still
affect whether an application comes to the foreground.

## Silencing notices

Create the file `hook-pulse.disarmed` in the evidence folder to stop the notices, and
delete it to get them back. The evidence folder is `$BEEP_AGENT_EVIDENCE_ROOT`, by
default `~/.local/state/beep/agent-evidence`.

```sh
touch ~/.local/state/beep/agent-evidence/hook-pulse.disarmed
rm ~/.local/state/beep/agent-evidence/hook-pulse.disarmed
```

The file silences this worker and the pull request wave worker, and it stops the
event rows of `.claude/hooks/circuit-breaker.sh`. `permission-notice.sh` keeps
recording its rows. `BEEP_HOOK_PULSE_DISARM_SENTINEL` points the workers at another
file.

## Evidence and privacy

`permission-notice.sh` writes to
`hook-events/permission-events-<day>-<session>.ndjson` in the evidence folder. A row
holds the time, agent kind, session digest, agent ID, event, tool name and tool use
ID, and nothing else. The agent ID is the random ID Claude Code gives a subagent, and
it is empty for the main agent. The digest is a salted SHA-256 of the session ID. When
a session ends, the hook deletes its own files older than two days.

Clone/worktree names and session destinations are local presentation context.
They are neither added to the rows or the worker's evidence nor sent to ntfy.
Phone notifications carry a generic text. The worker never receives questions,
commands, tool inputs, or tool results.

A successful desktop receipt means the transport accepted the send (or the
terminal accepted the OSC bytes); it does not prove a user saw or clicked it.
Ghostty's surface-bound action is implemented in its
[Linux notification sender](https://github.com/ghostty-org/ghostty/blob/332b2aefc6e72d363aa93ab6ecfc86eeeeb5ed28/src/apprt/gtk/class/surface.zig#L1718).
