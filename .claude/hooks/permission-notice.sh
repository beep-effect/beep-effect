#!/usr/bin/env bash
# permission-notice: tells the operator that a Claude Code or Codex session waits
# for a permission decision. It appends one row per hook event to
# $BEEP_AGENT_EVIDENCE_ROOT/hook-events and, after a PermissionRequest row,
# starts sequence-break-notifier.sh, which replays those rows to see whether the
# wait is still open.
#
# Usage: permission-notice.sh [claude-code|codex-cli] <hook-payload.json
#
# A row holds only the time, agent kind, salted session digest, agent id, event,
# tool name and tool use id. Prompts, tool input and tool output are never read.
#
# PermissionRequest is a decision hook: its stdout can answer the permission. This
# script never writes to stdout and always exits 0.
exec 1>/dev/null 2>/dev/null

agent_kind="${1:-claude-code}"
case "${agent_kind}" in claude-code | codex-cli) ;; *) exit 0 ;; esac

# The body runs under its own deadline, below the hook timeout of the harness.
if [ "${2:-}" != "--bounded-body" ]; then
  timeout --kill-after=1s "${BEEP_PERMISSION_NOTICE_CAP:-3s}" "${BASH_SOURCE[0]}" "${agent_kind}" --bounded-body
  exit 0
fi

command -v jq || exit 0
if command -v sha256sum; then
  hash_stdin() { sha256sum; }
else
  hash_stdin() { shasum -a 256; }
fi

# Cursor also runs the Claude Code hooks and marks its payload with
# cursor_version. Those events are not Claude Code waits.
{
  IFS= read -r -d '' raw_session_id
  IFS= read -r -d '' agent_id
  IFS= read -r -d '' hook_event
  IFS= read -r -d '' tool_name
  IFS= read -r -d '' tool_use_id
  IFS= read -r -d '' raw_cwd
} < <(jq -j '
  select(type == "object" and (has("cursor_version") | not))
  | (.session_id, .agent_id, .hook_event_name, .tool_name, .tool_use_id, .cwd)
  | (if type == "string" then . else "" end) + "\u0000"
')
[ -n "${raw_session_id}" ] || exit 0
raw_cwd="${raw_cwd:-${PWD}}"

case "${hook_event}" in
  PreToolUse | PermissionRequest | PostToolUse | PostToolUseFailure | PermissionDenied) ;;
  PostToolBatch | UserPromptSubmit | SessionEnd) ;;
  *) exit 0 ;;
esac
# These three values go into the JSON row as they are.
case "${agent_id}${tool_name}${tool_use_id}" in *[\"\\[:cntrl:]]*) exit 0 ;; esac

# The NUL separator must go straight into the pipe: a shell variable drops it.
session_digest="$(printf 'beep-permission-notice\000%s' "${raw_session_id}" | hash_stdin)"
session_digest="${session_digest%% *}"
[[ "${session_digest}" =~ ^[0-9a-f]{64}$ ]] || exit 0

ts="$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)"
case "${ts}" in *N*) ts="$(date -u +%Y-%m-%dT%H:%M:%SZ)" ;; esac

evidence_root="${BEEP_AGENT_EVIDENCE_ROOT:-${XDG_STATE_HOME:-${HOME:-/tmp}/.local/state}/beep/agent-evidence}"
store="${evidence_root}/hook-events"
[ -d "${store}" ] || mkdir -p "${store}" || exit 0
printf '{"ts":"%s","agentKind":"%s","sessionId":"%s","agentId":"%s","hookEvent":"%s","toolName":"%s","toolUseId":"%s"}\n' \
  "${ts}" "${agent_kind}" "${session_digest}" "${agent_id}" "${hook_event}" "${tool_name}" "${tool_use_id}" \
  >>"${store}/permission-events-${ts:0:10}-${session_digest}.ndjson" || exit 0

# A row is useful only while its wait can be open, so old files of this hook go.
if [ "${hook_event}" = "SessionEnd" ]; then
  find "${store}" -maxdepth 1 -type f -mmin +2880 -regextype posix-extended \
    -regex '.*/permission-events-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9a-f]{64}\.ndjson' -delete
fi

[ "${hook_event}" = "PermissionRequest" ] && [ -n "${tool_name}" ] || exit 0
# A cloud container has no desktop to notify.
[ "${BEEP_AGENT_HOST:-}" != "cloud" ] || exit 0
notifier_path="${BASH_SOURCE[0]%/*}/sequence-break-notifier.sh"
[ -x "${notifier_path}" ] && command -v setsid || exit 0

case "${tool_name}" in
  AskUserQuestion) wait_reason="tool-permission" target="human-input" ;;
  ExitPlanMode) wait_reason="plan-approval" target="plan-approval" ;;
  *) wait_reason="tool-permission" target="tool-permission" ;;
esac

# Keep the controlling terminal open before setsid detaches the notifier.
notification_terminal=""
if [ "${TERM_PROGRAM:-}" = "ghostty" ]; then
  if { exec 7>/dev/tty; } && [ -t 7 ]; then
    notification_terminal="ghostty"
  fi
fi

# A desktop host is the "self" route only when its session id equals the id of
# this hook. A headless child inherits the ids of its launcher and gets that
# host as a "parent" route.
notification_uri="${BEEP_SEQUENCE_BREAK_OPEN_URI:-}"
if [ "${agent_kind}" = "codex-cli" ] && [ "${notification_uri}" != "codex://threads/${raw_session_id}" ]; then
  notification_uri=""
fi
notification_relation="self"
codex_desktop_thread=""
if [ "${CODEX_INTERNAL_ORIGINATOR_OVERRIDE:-}" = "Codex Desktop" ]; then
  codex_desktop_thread="${CODEX_THREAD_ID:-}"
fi
claude_desktop_session="${CLAUDE_CODE_HOST_SESSION_ID:-}"
if [ -z "${notification_uri}" ]; then
  if [ "${codex_desktop_thread}" = "${raw_session_id}" ]; then
    notification_uri="codex://threads/${raw_session_id}"
  elif [ "${agent_kind}" = "claude-code" ] && [ -n "${claude_desktop_session}" ] &&
    [ "${CLAUDE_CODE_SESSION_ID:-}" = "${raw_session_id}" ]; then
    notification_uri="claude://code/continue?session=${claude_desktop_session}"
  elif [ -n "${codex_desktop_thread}" ]; then
    notification_uri="codex://threads/${codex_desktop_thread}"
    notification_relation="parent"
  elif [ -n "${claude_desktop_session}" ]; then
    notification_uri="claude://code/continue?session=${claude_desktop_session}"
    notification_relation="parent"
  fi
fi

notifier_args=(
  "${agent_kind}" "${session_digest}" "${ts}" "${wait_reason}" "${target}" "${tool_name}" "desktop-ntfy-1"
  "${raw_cwd}" "${notification_uri}" "${notification_terminal}" "${notification_relation}"
)
if [ "${BEEP_SEQUENCE_BREAK_FOREGROUND:-0}" = "1" ]; then
  # A foreground run is for tests. It does not stay to close its card.
  BEEP_SEQUENCE_BREAK_CLOSE_WATCH_SECONDS=0 "${notifier_path}" "${notifier_args[@]}" </dev/null
else
  setsid -f -- "${notifier_path}" "${notifier_args[@]}" </dev/null
fi
exit 0
