#!/usr/bin/env bash
# sequence-break-notifier: content-free, fail-open notification worker for one
# PermissionRequest row. permission-notice.sh starts this process only after it
# has appended that row. Optional local origin/navigation context is used only for
# desktop presentation, never the evidence ledger or phone transport.
# The worker never receives prompt, command, tool-input, tool-result, message, or
# error content.

# PermissionRequest hook stdout can decide the permission.
# This detached worker redirects both output streams to /dev/null to keep its
# output away from the inherited hook protocol.
exec 1>/dev/null 2>/dev/null

set -uo pipefail

# Every path is fail-open. A notifier defect must not answer, deny, delay, or
# otherwise perturb the coding-agent permission decision.
action_id_file=""
trap 'rm -f "${action_id_file}"; trap - EXIT; exit 0' EXIT

agent_kind="${1:-}"
session_id="${2:-}"
request_ts="${3:-}"
wait_reason="${4:-}"
target="${5:-}"
tool_name="${6:-}"
notifier_rev="${7:-}"
origin_cwd="${8:-}"
open_uri="${9:-}"
origin_terminal="${10:-}"
open_relation="${11:-self}"
action_listener_pid=""
# One desktop card per wait: reminder stages replace it, resolution closes it.
desktop_notification_id=""
runtime_dir=""
bus_address=""
# Do not propagate a local navigation override to transport subprocesses.
unset BEEP_SEQUENCE_BREAK_OPEN_URI

# Capture phone configuration once, then remove its exported names before any
# external command or desktop transport can inherit them. The worker-scoped
# copies remain available to every escalation stage without being exported.
ntfy_base_url="${BEEP_SEQUENCE_BREAK_NTFY_BASE_URL:-https://ntfy.sh}"
ntfy_topic="${BEEP_SEQUENCE_BREAK_NTFY_TOPIC:-}"
ntfy_token="${BEEP_SEQUENCE_BREAK_NTFY_TOKEN:-}"
unset BEEP_SEQUENCE_BREAK_NTFY_BASE_URL BEEP_SEQUENCE_BREAK_NTFY_TOPIC BEEP_SEQUENCE_BREAK_NTFY_TOKEN

BEEP_AGENT_EVIDENCE_ROOT="${BEEP_AGENT_EVIDENCE_ROOT:-${XDG_STATE_HOME:-${HOME:-/tmp}/.local/state}/beep/agent-evidence}"
disarm_sentinel="${BEEP_HOOK_PULSE_DISARM_SENTINEL:-${BEEP_AGENT_EVIDENCE_ROOT}/hook-pulse.disarmed}"

# The operator silences notices by creating this file. It wins before
# dependencies, state directories, or transports are consulted, and no "skipped"
# row is written while it exists.
if [ -e "${disarm_sentinel}" ]; then
  exit 0
fi

case "${agent_kind}" in
  claude-code | codex-cli) ;;
  *) exit 0 ;;
esac
case "${session_id}" in
  "" | *[!0-9a-f]*) exit 0 ;;
esac
[ "${#session_id}" -eq 64 ] || exit 0
case "${tool_name}" in
  "" | *[!A-Za-z0-9_.:-]*) exit 0 ;;
esac
[ -n "${notifier_rev}" ] || exit 0

# Target and waitReason are redundant on purpose. The worker refuses a
# disagreement before it can notify the operator about a wait class that
# permission-notice.sh did not record.
case "${target}:${wait_reason}" in
  human-input:tool-permission | plan-approval:plan-approval | tool-permission:tool-permission) ;;
  *) exit 0 ;;
esac

for dependency in jq gawk sort date flock mktemp mv mkdir; do
  command -v "${dependency}" >/dev/null 2>&1 || exit 0
done

request_epoch_ms="$(date -u -d "${request_ts}" +%s%3N 2>/dev/null)" || exit 0
case "${request_epoch_ms}" in
  "" | *[!0-9]*) exit 0 ;;
esac

state_root="${BEEP_AGENT_EVIDENCE_ROOT}/sequence-break"
ledger_dir="${state_root}/notification-events"
damping_dir="${state_root}/damping"
hook_ledger_dir="${BEEP_AGENT_EVIDENCE_ROOT}/hook-events"
mkdir -p "${ledger_dir}" "${damping_dir}" || exit 0

now_epoch_ms() {
  date -u +%s%3N
}

now_iso() {
  local value
  value="$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)"
  case "${value}" in
    *N*) date -u +%Y-%m-%dT%H:%M:%SZ ;;
    *) printf '%s' "${value}" ;;
  esac
}

age_ms() {
  local current age
  current="$(now_epoch_ms)" || return 1
  age=$((current - request_epoch_ms))
  if [ "${age}" -lt 0 ]; then
    age=0
  fi
  printf '%s' "${age}"
}

append_delivery() {
  local transport="${1}"
  local stage="${2}"
  local status="${3}"
  local reason="${4:-}"
  local measured_age="${5}"
  local ts day delivery row shard_path

  if [ -e "${disarm_sentinel}" ]; then
    return 0
  fi

  case "${transport}" in desktop | ntfy) ;; *) return 0 ;; esac
  case "${stage}" in initial | reminder | urgent) ;; *) return 0 ;; esac
  case "${status}" in sent | skipped | failed) ;; *) return 0 ;; esac
  case "${measured_age}" in "" | *[!0-9]*) return 0 ;; esac

  ts="$(now_iso)" || return 0
  day="${ts:0:10}"
  case "${status}" in
    sent)
      delivery='{"status":"sent"}'
      ;;
    skipped)
      case "${reason}" in
        transport-unconfigured | storm-damped | circuit-open | bracket-resolved | bracket-unattributed | coordination-unavailable | instrument-disarmed) ;;
        *) reason="coordination-unavailable" ;;
      esac
      delivery="$(jq -cn --arg reason "${reason}" '{status:"skipped",reason:$reason}')" || return 0
      ;;
    failed)
      case "${reason}" in command-unavailable | command-failed | timeout | unknown) ;; *) reason="unknown" ;; esac
      delivery="$(jq -cn --arg reason "${reason}" '{status:"failed",reason:$reason}')" || return 0
      ;;
  esac

  row="$(
    jq -cn \
      --arg schemaVersion "sequence-break-notification/v1" \
      --arg ts "${ts}" \
      --arg requestTs "${request_ts}" \
      --arg sessionId "${session_id}" \
      --arg agentKind "${agent_kind}" \
      --arg notifierRev "${notifier_rev}" \
      --arg target "${target}" \
      --arg waitReason "${wait_reason}" \
      --arg stage "${stage}" \
      --argjson ageMs "${measured_age}" \
      --arg transport "${transport}" \
      --argjson delivery "${delivery}" \
      '{
        schemaVersion:$schemaVersion,
        ts:$ts,
        requestTs:$requestTs,
        sessionId:$sessionId,
        agentKind:$agentKind,
        notifierRev:$notifierRev,
        target:$target,
        waitReason:$waitReason,
        stage:$stage,
        ageMs:$ageMs,
        evidenceTier:"derived",
        transport:$transport,
        delivery:$delivery
      }'
  )" || return 0

  shard_path="${ledger_dir}/sequence-break-${day}-${session_id}.ndjson"
  printf '%s\n' "${row}" >>"${shard_path}" 2>/dev/null || true
}

append_pair_skipped() {
  local stage="${1}"
  local reason="${2}"
  local measured_age
  measured_age="$(age_ms)" || measured_age=0
  append_delivery desktop "${stage}" skipped "${reason}" "${measured_age}"
  append_delivery ntfy "${stage}" skipped "${reason}" "${measured_age}"
}

# Replays one session's permission-notice.sh rows (ts, agentKind, sessionId,
# agentId, hookEvent, toolName, toolUseId) in two hops, request to tool use and
# tool use to its end, and returns only the state of this exact
# PermissionRequest timestamp. Each request claims the unique nearest preceding
# unpaired PreToolUse of the same agent and tool. If distinct candidates share
# that nearest timestamp, attribution is refused; row sort order is not evidence
# of invocation identity.
#
# The claimed toolUseId's own terminal event closes it. A call that Claude Code
# refuses by itself, or that the operator rejects in the dialog, has no terminal
# event. For those, two events prove that the agent has no open call left:
# PostToolBatch, which follows the last call of a message, and UserPromptSubmit,
# which the main agent cannot take while a dialog blocks it. A sibling call that
# finishes proves nothing, because it can start and end while the dialog is open.
# SessionEnd closes everything.
bracket_status() {
  local files=()
  shopt -s nullglob
  files=("${hook_ledger_dir}"/permission-events-*-${session_id}.ndjson)
  shopt -u nullglob
  if [ "${#files[@]}" -eq 0 ]; then
    printf 'unknown'
    return 0
  fi

  jq -r --arg session "${session_id}" --arg agent "${agent_kind}" '
      select(.sessionId == $session and .agentKind == $agent)
      | [
          .ts,
          (if .hookEvent == "PreToolUse" then 1
           elif .hookEvent == "PermissionRequest" then 2
           elif (.hookEvent == "PostToolUse" or .hookEvent == "PostToolUseFailure" or .hookEvent == "PermissionDenied") then 3
           else 4 end),
          .hookEvent,
          (.toolName // ""),
          (.toolUseId // ""),
          (.agentId // "")
        ] | @tsv
    ' "${files[@]}" 2>/dev/null \
    | LC_ALL=C sort -t $'\t' -k1,1 -k2,2n \
    | gawk -F '\t' -v targetTs="${request_ts}" -v targetTool="${tool_name}" '
        function key2(a,b) { return a SUBSEP b }
        {
          ts=$1; event=$3; tool=$4; toolUseId=$5; agent=$6
          if (event == "PreToolUse" && tool != "" && toolUseId != "") {
            stack=key2(agent,tool)
            owner[toolUseId]=agent
            top[stack]++
            stackId[key2(stack,top[stack])]=toolUseId
            stackTs[key2(stack,top[stack])]=ts
            status[toolUseId]="unpaired"
          } else if (event == "PermissionRequest") {
            stack=key2(agent,tool)
            found=""
            foundTs=""
            ambiguous=0
            for (position=top[stack]; position>=1; position--) {
              candidate=stackId[key2(stack,position)]
              if (status[candidate] == "unpaired") {
                candidateTs=stackTs[key2(stack,position)]
                if (found == "") {
                  found=candidate
                  foundTs=candidateTs
                } else if (candidateTs != foundTs) {
                  break
                } else if (candidate != found) {
                  ambiguous=1
                }
              }
            }
            if (found != "" && ambiguous == 0) {
              status[found]="claimed"
              if (ts == targetTs && tool == targetTool) {
                targetMatches++
                targetId=found
              }
            } else if (ts == targetTs && tool == targetTool) {
              targetMatches++
              targetUnattributed=1
            }
          } else if ((event == "PostToolUse" || event == "PostToolUseFailure" || event == "PermissionDenied") && toolUseId != "") {
            if (status[toolUseId] == "claimed") status[toolUseId]="closed"
            else if (status[toolUseId] == "unpaired") status[toolUseId]="closed-auto"
          } else if (event == "PostToolBatch" || event == "UserPromptSubmit") {
            for (candidate in status) {
              if (owner[candidate] != agent) continue
              if (status[candidate] == "claimed") status[candidate]="closed"
              else if (status[candidate] == "unpaired") status[candidate]="closed-auto"
            }
          } else if (event == "SessionEnd") {
            for (candidate in status) if (status[candidate] == "claimed") status[candidate]="tombstoned"
          }
        }
        END {
          if (targetMatches != 1 || targetUnattributed == 1 || targetId == "") print "unknown"
          else if (status[targetId] == "claimed") print "open"
          else print "resolved"
        }
      '
}

# Claude Code asks about a call and refuses it by itself within a moment when no
# dialog can be shown. This pause keeps such a call from sending a notice and from
# using up the damping window of the next real wait.
settle_seconds="${BEEP_SEQUENCE_BREAK_SETTLE_SECONDS:-3}"
case "${settle_seconds}" in "" | *[!0-9]*) settle_seconds=3 ;; esac
sleep "${settle_seconds}" || exit 0

initial_status="$(bracket_status)" || initial_status="unknown"
case "${initial_status}" in
  resolved)
    append_pair_skipped initial bracket-resolved
    exit 0
    ;;
  open) ;;
  *)
    append_pair_skipped initial bracket-unattributed
    exit 0
    ;;
esac

# One lock covers the read/compare/write claim. The state is shared across every
# clone and worktree, so a test-then-write sequence here could send one notice
# twice.
damping_key="${session_id}-${target}"
damping_lock="${damping_dir}/${damping_key}.lock"
damping_state="${damping_dir}/${damping_key}.json"
exec 9>>"${damping_lock}" || {
  append_pair_skipped initial coordination-unavailable
  exit 0
}
if ! flock -w 1 9; then
  append_pair_skipped initial coordination-unavailable
  exit 0
fi

storm_seconds="${BEEP_SEQUENCE_BREAK_STORM_SECONDS:-900}"
case "${storm_seconds}" in "" | *[!0-9]*) storm_seconds=900 ;; esac
current_ms="$(now_epoch_ms)" || current_ms="${request_epoch_ms}"
expires_ms=0
if [ -f "${damping_state}" ]; then
  expires_ms="$(
    jq -er \
      --arg sessionId "${session_id}" \
      --arg target "${target}" \
      --arg notifierRev "${notifier_rev}" '
        select(
          .schemaVersion == "sequence-break-damping/v1"
          and .sessionId == $sessionId
          and .target == $target
          and .notifierRev == $notifierRev
          and (.claimedEpochMs | type) == "number"
          and .claimedEpochMs >= 0
          and (.claimedEpochMs | floor) == .claimedEpochMs
          and (.expiresEpochMs | type) == "number"
          and .expiresEpochMs >= .claimedEpochMs
          and (.expiresEpochMs | floor) == .expiresEpochMs
        )
        | .expiresEpochMs
      ' "${damping_state}" 2>/dev/null
  )" || {
    flock -u 9 || true
    append_pair_skipped initial coordination-unavailable
    exit 0
  }
  case "${expires_ms}" in
    "" | *[!0-9]*)
      flock -u 9 || true
      append_pair_skipped initial coordination-unavailable
      exit 0
      ;;
  esac
fi
if [ "${current_ms}" -lt "${expires_ms}" ]; then
  flock -u 9 || true
  append_pair_skipped initial storm-damped
  exit 0
fi

expires_ms=$((current_ms + storm_seconds * 1000))
damping_tmp="$(mktemp "${damping_state}.XXXXXX")" || {
  flock -u 9 || true
  append_pair_skipped initial coordination-unavailable
  exit 0
}
if ! jq -cn \
  --arg schemaVersion "sequence-break-damping/v1" \
  --arg sessionId "${session_id}" \
  --arg target "${target}" \
  --arg notifierRev "${notifier_rev}" \
  --argjson claimedEpochMs "${current_ms}" \
  --argjson expiresEpochMs "${expires_ms}" \
  '{schemaVersion:$schemaVersion,sessionId:$sessionId,target:$target,notifierRev:$notifierRev,claimedEpochMs:$claimedEpochMs,expiresEpochMs:$expiresEpochMs}' \
  >"${damping_tmp}" 2>/dev/null; then
  rm -f "${damping_tmp}"
  flock -u 9 || true
  append_pair_skipped initial coordination-unavailable
  exit 0
fi
if ! mv "${damping_tmp}" "${damping_state}"; then
  rm -f "${damping_tmp}"
  flock -u 9 || true
  append_pair_skipped initial coordination-unavailable
  exit 0
fi
flock -u 9 || true

notification_title() {
  case "${target}" in
    human-input) printf 'Coding agent needs your input' ;;
    plan-approval) printf 'Coding agent plan is awaiting approval' ;;
    tool-permission) printf 'Coding agent needs permission' ;;
  esac
}

notification_body() {
  local stage="${1}"
  local measured_age="${2}"
  local age_minutes=$((measured_age / 60000))
  case "${stage}" in
    initial) printf 'A human decision is blocking progress now.' ;;
    reminder) printf 'The human decision has been waiting for %s minutes.' "${age_minutes}" ;;
    urgent) printf 'The human decision is still blocked after %s minutes.' "${age_minutes}" ;;
  esac
}

# Sanitize filesystem labels before either notification markup or terminal OSC.
# Git is bounded and read-only; a deleted/non-Git directory still has a label.
desktop_origin() {
  local root common clone label
  root="${origin_cwd%/}"
  [ -n "${root}" ] || return 0
  if command -v git >/dev/null 2>&1 && command -v timeout >/dev/null 2>&1; then
    root="$(timeout 2s git -C "${origin_cwd}" rev-parse --show-toplevel 2>/dev/null)" || root="${origin_cwd%/}"
    common="$(timeout 2s git -C "${origin_cwd}" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" || common=""
  else
    common=""
  fi
  common="${common%/}"
  case "${common}" in
    */.git) clone="${common%/.git}" ;;
    *.git) clone="${common}" ;;
    *) clone="${root}" ;;
  esac
  label="Clone: ${clone##*/}"
  if [ "${root}" != "${clone}" ]; then
    label="${label} · Worktree: ${root##*/}"
  fi
  jq -nr --arg label "${label}" '$label | gsub("[\u0000-\u001f\u007f-\u009f;]"; " ") | .[0:240]'
}

# Only explicit, session-specific app routes are accepted. Never evaluate a
# callback command, accept an arbitrary URL, or fall back to "last session".
# A "self" route must name the notifying agent's own app. A "parent" route
# names the desktop task that launched a headless child, so either app is
# valid, and the notification labels it as the parent rather than the session.
case "${open_relation}" in self | parent) ;; *) open_relation="self" ;; esac
case "${open_relation}:${agent_kind}:${open_uri}" in
  self:codex-cli:codex://threads/* | parent:*:codex://threads/*)
    if [[ ! "${open_uri#codex://threads/}" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then open_uri=""; fi
    ;;
  self:claude-code:claude://code/continue\?session=local_* | parent:*:claude://code/continue\?session=local_*)
    if [[ ! "${open_uri#claude://code/continue\?session=local_}" =~ ^[A-Za-z0-9-]{1,64}$ ]]; then open_uri=""; fi
    ;;
  *) open_uri="" ;;
esac
open_label="Open task"
[ "${open_relation}" != "parent" ] || open_label="Open parent task"
local_origin="$(desktop_origin)"

# Joins the clone/worktree label, a destination suffix, and the stage text.
origin_body() {
  local suffix="${1}" stage_text="${2}"
  if [ -n "${local_origin}${suffix}" ]; then
    printf '%s%s\n%s' "${local_origin}" "${suffix}" "${stage_text}"
  else
    printf '%s' "${stage_text}"
  fi
}

# A bounded background listener owns the notification action. Its stdout is
# private to this pipe, never the permission hook. Receipt of the notification
# ID proves the send; closing/dismissing never opens an app. Reminder delivery
# does not wait on this listener. No session URL is written to the ledger.
deliver_action_notification() {
  local stage="${1}" measured_age="${2}" urgency="${3}" title="${4}" body="${5}" replace_id="${6:-}"
  local replace=()
  [ -z "${replace_id}" ] || replace=(--replace-id="${replace_id}")
  (
    XDG_RUNTIME_DIR="${runtime_dir}" DBUS_SESSION_BUS_ADDRESS="${bus_address}" \
      timeout 3600s stdbuf -oL notify-send --app-name="beep agent" --urgency="${urgency}" --expire-time=0 \
      --print-id "${replace[@]}" --action="default=${open_label}" "${title}" "${body}" 7>/dev/null |
      {
        local notification_id action
        if ! IFS= read -r notification_id; then
          append_delivery desktop "${stage}" failed command-failed "${measured_age}"
          exit 0
        fi
        case "${notification_id}" in
          "" | *[!0-9]*) append_delivery desktop "${stage}" failed command-failed "${measured_age}"; exit 0 ;;
        esac
        append_delivery desktop "${stage}" sent "" "${measured_age}"
        [ -z "${action_id_file}" ] || printf '%s' "${notification_id}" >"${action_id_file}" 2>/dev/null || true
        if IFS= read -r action && [ "${action}" = "default" ] && [ ! -e "${disarm_sentinel}" ] &&
          [ "$(bracket_status)" = "open" ]; then
          XDG_RUNTIME_DIR="${runtime_dir}" DBUS_SESSION_BUS_ADDRESS="${bus_address}" \
            timeout 5s xdg-open "${open_uri}" </dev/null >/dev/null 2>&1 || true
        fi
      }
  ) </dev/null >/dev/null 2>&1 &
  action_listener_pid=$!
}

action_listener_alive() {
  [ -n "${action_listener_pid}" ] && kill -0 "${action_listener_pid}" 2>/dev/null
}

# The listener learns the card ID asynchronously. Give a live listener up to
# three seconds to hand it over, so a fast resolution or escalation does not
# miss the card it must close or replace.
action_notification_id() {
  local tries=0 notification_id=""
  [ -n "${action_id_file}" ] || return 0
  while :; do
    if [ -s "${action_id_file}" ]; then
      notification_id="$(head -c 32 "${action_id_file}" 2>/dev/null)" || notification_id=""
      break
    fi
    action_listener_alive || break
    [ "${tries}" -lt 30 ] || break
    sleep 0.1 || break
    tries=$((tries + 1))
  done
  case "${notification_id}" in "" | *[!0-9]*) return 0 ;; esac
  printf '%s' "${notification_id}"
}

# Stops the live listener chain: its timeout forwards TERM to notify-send, and
# the reader exits before it can open anything. The card itself stays up.
stop_action_listener() {
  action_listener_alive || return 0
  pkill -TERM -P "${action_listener_pid}" 2>/dev/null || true
  kill -TERM "${action_listener_pid}" 2>/dev/null || true
  wait "${action_listener_pid}" 2>/dev/null || true
  action_listener_pid=""
}

deliver_desktop() {
  local stage="${1}"
  local measured_age="${2}"
  local urgency title body exit_code output
  local replace=()
  if [ "${BEEP_SEQUENCE_BREAK_DESKTOP_ENABLED:-1}" != "1" ]; then
    append_delivery desktop "${stage}" skipped transport-unconfigured "${measured_age}"
    return 0
  fi
  command -v timeout >/dev/null 2>&1 || {
    append_delivery desktop "${stage}" failed command-unavailable "${measured_age}"
    return 0
  }
  case "${stage}" in initial) urgency=normal ;; reminder | urgent) urgency=critical ;; esac
  case "${agent_kind}" in claude-code) title="Claude Code" ;; codex-cli) title="Codex" ;; esac
  case "${target}" in
    human-input) title="${title} needs your input" ;;
    plan-approval) title="${title} plan is awaiting approval" ;;
    tool-permission) title="${title} needs permission" ;;
  esac
  local stage_text osc_body
  stage_text="$(notification_body "${stage}" "${measured_age}")"
  case "${open_relation}:${open_uri}" in
    self:codex:*) body="$(origin_body " · ChatGPT Desktop" "${stage_text}")" ;;
    self:claude:*) body="$(origin_body " · Claude Desktop" "${stage_text}")" ;;
    parent:codex:*) body="$(origin_body " · Headless child of a ChatGPT Desktop task" "${stage_text}")" ;;
    parent:claude:*) body="$(origin_body " · Headless child of a Claude Desktop session" "${stage_text}")" ;;
    *) body="" ;;
  esac

  # Ghostty binds its native OSC notification to the emitting surface, including
  # the tab/split click action. FD 7 was opened before the hook detached. Never
  # write terminal escapes to hook stdout or reopen a potentially recycled PTY.
  # A child's own Ghostty surface is a closer destination than its parent task;
  # the parent route stays the fallback until the terminal accepts the bytes.
  if [ "${origin_terminal}" = "ghostty" ] && [ -t 7 ] &&
    { [ -z "${open_uri}" ] || [ "${open_relation}" = "parent" ]; }; then
    # Ghostty uses the body as its notification ID. Distinguish simultaneous
    # sessions in the same checkout so one cannot replace the other's action.
    osc_body="$(origin_body " · Ghostty" "${stage_text}")"
    osc_body="$(jq -nr --arg body "${osc_body} [${session_id:0:12}]" '$body | gsub("[\u0000-\u001f\u007f-\u009f;]"; " ")')"
    if [ ! -e "${disarm_sentinel}" ] &&
      timeout 2s bash -c 'printf "\\033]777;notify;%s;%s\\033\\\\" "$1" "$2" >&7' bash "${title}" "${osc_body}"; then
      append_delivery desktop "${stage}" sent "" "${measured_age}"
      return 0
    fi
  fi
  if [ -z "${body}" ]; then
    if [ "${origin_terminal}" = "ghostty" ]; then
      body="$(origin_body " · Ghostty" "${stage_text}")"
    else
      body="$(origin_body "" "${stage_text}")"
    fi
  fi
  command -v notify-send >/dev/null 2>&1 || {
    append_delivery desktop "${stage}" failed command-unavailable "${measured_age}"
    return 0
  }
  body="$(jq -nr --arg body "${body}" '$body | @html')"

  # Terminal and background agent processes on this workstation do not always
  # inherit the graphical session variables even though the Plasma user bus is
  # live. Reconstruct only the conventional same-UID bus address, and refuse if
  # its socket is absent; no display name or session content enters evidence.
  runtime_dir="${XDG_RUNTIME_DIR:-}"
  if [ -z "${runtime_dir}" ]; then
    command -v id >/dev/null 2>&1 || {
      append_delivery desktop "${stage}" failed command-unavailable "${measured_age}"
      return 0
    }
    runtime_dir="/run/user/$(id -u)"
  fi
  bus_address="${DBUS_SESSION_BUS_ADDRESS:-}"
  if [ -z "${bus_address}" ]; then
    if [ ! -S "${runtime_dir}/bus" ]; then
      append_delivery desktop "${stage}" failed command-failed "${measured_age}"
      return 0
    fi
    bus_address="unix:path=${runtime_dir}/bus"
  fi

  # Recheck at the transport boundary, after all setup that can consume time.
  # The stage-level check alone is insufficient if disarm races bus discovery.
  if [ -e "${disarm_sentinel}" ]; then
    return 0
  fi
  if [ -n "${open_uri}" ] && command -v xdg-open >/dev/null 2>&1 && command -v stdbuf >/dev/null 2>&1; then
    # A later stage escalates the same card: stop the live listener, then
    # replace its card with a fresh listener, so each wait keeps exactly one
    # actionable card and one listener. Without pkill the card stays as is.
    # The last card is replaced even after its listener expired (one hour), so
    # a late stage never strands an older card that resolution cannot close.
    local replace_id=""
    if action_listener_alive; then
      if ! command -v pkill >/dev/null 2>&1; then
        append_delivery desktop "${stage}" skipped storm-damped "${measured_age}"
        return 0
      fi
      replace_id="$(action_notification_id)"
      stop_action_listener
    else
      replace_id="$(action_notification_id)"
    fi
    if [ -z "${action_id_file}" ]; then
      action_id_file="$(mktemp "${damping_dir}/${damping_key}.notification.XXXXXX")" || action_id_file=""
    else
      : >"${action_id_file}" 2>/dev/null || true
    fi
    deliver_action_notification "${stage}" "${measured_age}" "${urgency}" "${title}" "${body}" "${replace_id}"
    return 0
  fi
  [ -z "${desktop_notification_id}" ] || replace=(--replace-id="${desktop_notification_id}")
  if output="$(
    XDG_RUNTIME_DIR="${runtime_dir}" DBUS_SESSION_BUS_ADDRESS="${bus_address}" \
      timeout 2s notify-send --app-name="beep agent" --urgency="${urgency}" --expire-time=0 --print-id \
      "${replace[@]}" "${title}" "${body}" </dev/null 2>/dev/null
  )"; then
    output="${output%%$'\n'*}"
    case "${output}" in "" | *[!0-9]*) ;; *) desktop_notification_id="${output}" ;; esac
    append_delivery desktop "${stage}" sent "" "${measured_age}"
  else
    exit_code=$?
    if [ "${exit_code}" -eq 124 ]; then
      append_delivery desktop "${stage}" failed timeout "${measured_age}"
    else
      append_delivery desktop "${stage}" failed command-failed "${measured_age}"
    fi
  fi
}

deliver_ntfy() {
  local stage="${1}"
  local measured_age="${2}"
  local base_url="${ntfy_base_url}"
  local topic="${ntfy_topic}"
  local token="${ntfy_token}"
  local title body priority exit_code

  case "${topic}" in "" | *[!A-Za-z0-9_-]*)
    append_delivery ntfy "${stage}" skipped transport-unconfigured "${measured_age}"
    return 0
    ;;
  esac
  case "${base_url}" in https://*) ;; *)
    append_delivery ntfy "${stage}" skipped transport-unconfigured "${measured_age}"
    return 0
    ;;
  esac
  case "${base_url}${token}" in *$'\n'* | *$'\r'*)
    append_delivery ntfy "${stage}" skipped transport-unconfigured "${measured_age}"
    return 0
    ;;
  esac
  command -v curl >/dev/null 2>&1 || {
    append_delivery ntfy "${stage}" failed command-unavailable "${measured_age}"
    return 0
  }

  # Consult the shared network breaker before publishing. The probe deliberately
  # does not use `--fail`: any HTTP response proves the route is reachable,
  # while DNS/connect/TLS/timeout failures trip the machine-wide circuit. Topic,
  # token, and notification body never enter the probe or its ledger.
  local breaker_path="${BASH_SOURCE[0]%/*}/circuit-breaker.sh"
  local probe_exit
  if [ ! -x "${breaker_path}" ]; then
    append_delivery ntfy "${stage}" failed command-unavailable "${measured_age}"
    return 0
  fi
  if "${breaker_path}" run network hook -- \
    curl --silent --show-error --max-time 3 --output /dev/null "${base_url%/}/" \
    >/dev/null 2>&1; then
    probe_exit=0
  else
    probe_exit=$?
  fi
  case "${probe_exit}" in
    0) ;;
    75)
      append_delivery ntfy "${stage}" skipped circuit-open "${measured_age}"
      return 0
      ;;
    76)
      append_delivery ntfy "${stage}" skipped coordination-unavailable "${measured_age}"
      return 0
      ;;
    28)
      append_delivery ntfy "${stage}" failed timeout "${measured_age}"
      return 0
      ;;
    *)
      append_delivery ntfy "${stage}" failed command-failed "${measured_age}"
      return 0
      ;;
  esac

  # The reachability probe can consume the entire three-second timeout. Honor a
  # disarm that arrived during it before any topic or notification body leaves
  # the machine.
  if [ -e "${disarm_sentinel}" ]; then
    return 0
  fi

  title="$(notification_title)"
  body="$(notification_body "${stage}" "${measured_age}")"
  case "${stage}" in initial) priority=3 ;; reminder) priority=4 ;; urgent) priority=5 ;; esac

  # JSON publishing targets the public server root; the secret topic travels in
  # stdin, never in the URL or process arguments. An optional bearer header is
  # exposed to curl through an inherited file descriptor, not `-H "Bearer ..."`
  # where process listings could capture it.
  if [ -n "${token}" ]; then
    exec 8< <(printf 'Authorization: Bearer %s\n' "${token}")
    if printf '{"topic":"%s","title":"%s","message":"%s","priority":%s,"tags":["robot"]}' \
      "${topic}" "${title}" "${body}" "${priority}" \
      | curl --fail --silent --show-error --max-time 3 --request POST \
          --header 'Content-Type: application/json' --header @/dev/fd/8 \
          --data-binary @- "${base_url%/}/" >/dev/null 2>&1; then
      exit_code=0
    else
      exit_code=$?
    fi
    exec 8<&-
  elif printf '{"topic":"%s","title":"%s","message":"%s","priority":%s,"tags":["robot"]}' \
    "${topic}" "${title}" "${body}" "${priority}" \
    | curl --fail --silent --show-error --max-time 3 --request POST \
        --header 'Content-Type: application/json' --data-binary @- "${base_url%/}/" >/dev/null 2>&1; then
    exit_code=0
  else
    exit_code=$?
  fi

  if [ "${exit_code}" -eq 0 ]; then
    append_delivery ntfy "${stage}" sent "" "${measured_age}"
  elif [ "${exit_code}" -eq 28 ]; then
    append_delivery ntfy "${stage}" failed timeout "${measured_age}"
  else
    append_delivery ntfy "${stage}" failed command-failed "${measured_age}"
  fi
}

# Closing the persistent card once the wait resolves is best effort. Only the
# ID this worker received is closed; the session bus is never asked to list or
# close anything else.
close_desktop() {
  local notification_id="${desktop_notification_id}"
  [ -n "${notification_id}" ] || notification_id="$(action_notification_id)"
  case "${notification_id}" in "" | *[!0-9]*) return 0 ;; esac
  [ -n "${bus_address}" ] || return 0
  command -v gdbus >/dev/null 2>&1 || return 0
  XDG_RUNTIME_DIR="${runtime_dir}" DBUS_SESSION_BUS_ADDRESS="${bus_address}" \
    timeout 2s gdbus call --session --dest org.freedesktop.Notifications \
    --object-path /org/freedesktop/Notifications \
    --method org.freedesktop.Notifications.CloseNotification "${notification_id}" \
    </dev/null >/dev/null 2>&1 || true
}

# Sleeps up to $1 seconds in poll-sized steps, returning early once the wait is
# no longer open so a resolved card closes promptly. Prints the last observed
# bracket status. Sleep failure or a shared kill-switch disarm ends the wait early.
wait_while_open() {
  local remaining="${1}" step status
  while [ "${remaining}" -gt 0 ]; do
    step="${poll_seconds}"
    [ "${step}" -le "${remaining}" ] || step="${remaining}"
    sleep "${step}" || return 1
    remaining=$((remaining - step))
    [ ! -e "${disarm_sentinel}" ] || return 1
    status="$(bracket_status)" || status="unknown"
    if [ "${status}" != "open" ]; then
      printf '%s' "${status}"
      return 0
    fi
  done
  [ ! -e "${disarm_sentinel}" ] || return 1
  status="$(bracket_status)" || status="unknown"
  printf '%s' "${status}"
}

# A resolved wait closes its card; an unattributable one leaves it in place,
# because the worker can no longer prove the decision was made.
settle_after() {
  local stage="${1}" status="${2}"
  case "${status}" in
    resolved)
      append_pair_skipped "${stage}" bracket-resolved
      close_desktop
      ;;
    *) append_pair_skipped "${stage}" bracket-unattributed ;;
  esac
}

# After the last escalation stage, keep watching (bounded) only to close the
# card when the decision lands.
watch_until_resolved() {
  local status
  status="$(wait_while_open "${close_watch_seconds}")" || return 0
  [ "${status}" != "resolved" ] || close_desktop
}

deliver_stage() {
  local stage="${1}"
  local measured_age
  if [ -e "${disarm_sentinel}" ]; then
    return 0
  fi
  measured_age="$(age_ms)" || measured_age=0
  deliver_desktop "${stage}" "${measured_age}"
  deliver_ntfy "${stage}" "${measured_age}"
}

poll_seconds="${BEEP_SEQUENCE_BREAK_POLL_SECONDS:-15}"
close_watch_seconds="${BEEP_SEQUENCE_BREAK_CLOSE_WATCH_SECONDS:-3600}"
case "${poll_seconds}" in "" | *[!0-9]* | 0) poll_seconds=15 ;; esac
case "${close_watch_seconds}" in "" | *[!0-9]*) close_watch_seconds=3600 ;; esac

deliver_stage initial

max_stage="${BEEP_SEQUENCE_BREAK_MAX_STAGE:-urgent}"
case "${max_stage}" in initial | reminder | urgent) ;; *) max_stage=urgent ;; esac
if [ "${max_stage}" = "initial" ]; then
  watch_until_resolved
  exit 0
fi

reminder_seconds="${BEEP_SEQUENCE_BREAK_REMINDER_SECONDS:-300}"
urgent_seconds="${BEEP_SEQUENCE_BREAK_URGENT_SECONDS:-900}"
case "${reminder_seconds}" in "" | *[!0-9]*) reminder_seconds=300 ;; esac
case "${urgent_seconds}" in "" | *[!0-9]*) urgent_seconds=900 ;; esac
if [ "${urgent_seconds}" -lt "${reminder_seconds}" ]; then
  urgent_seconds="${reminder_seconds}"
fi

reminder_status="$(wait_while_open "${reminder_seconds}")" || exit 0
if [ "${reminder_status}" != "open" ]; then
  settle_after reminder "${reminder_status}"
  exit 0
fi
deliver_stage reminder

if [ "${max_stage}" = "reminder" ]; then
  watch_until_resolved
  exit 0
fi

urgent_status="$(wait_while_open "$((urgent_seconds - reminder_seconds))")" || exit 0
if [ "${urgent_status}" != "open" ]; then
  settle_after urgent "${urgent_status}"
  exit 0
fi
deliver_stage urgent
watch_until_resolved

exit 0
