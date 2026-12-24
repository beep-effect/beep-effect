#!/usr/bin/env bash
# Local inbox adapter for Claude Code, Codex, and Grok-compatible tails.
# The hook never calls GitHub. Its hot path reads only .beep/inbox state.
# PreToolUse events inject context without denying tools. Unacknowledged P0 rows
# gate Stop and SubagentStop once per P0 set per stop chain. On stop_hook_active,
# release an already-blocked set so Claude Code's 9-block cap is not the release valve.
set -u

harness="${1:-claude}"
payload="$(cat 2>/dev/null || true)"

# A missing parser must not turn inbox bookkeeping into a standing denial.
command -v jq >/dev/null 2>&1 || exit 0

event="$(printf '%s' "$payload" | jq -r '.hook_event_name // empty' 2>/dev/null || true)"
session_id="$(printf '%s' "$payload" | jq -r '.session_id // "anonymous"' 2>/dev/null || printf 'anonymous')"

root="${BEEP_YEET_HOOK_ROOT:-}"
if [ -z "$root" ]; then
  root="$(printf '%s' "$payload" | jq -r '.cwd // empty' 2>/dev/null || true)"
fi
if [ -z "$root" ]; then
  root="${PWD:-${CLAUDE_PROJECT_DIR:-}}"
fi

# Hooks can fire from a package directory. Walk to the checkout without
# invoking git on the usual same-checkout path.
# CLAUDE_PROJECT_DIR can name the owning clone for a linked worktree session;
# the payload cwd (or process cwd) identifies the invoking checkout instead.
while [ "$root" != "/" ] && [ ! -e "$root/.git" ]; do
  root="${root%/*}"
  [ -n "$root" ] || root="/"
done

# A transient cwd in an independent clone (including .repos/*) or outside Git
# must not bypass the owning project's inbox. Linked worktrees keep their own
# inbox; compare canonical common directories only across checkout boundaries.
if [ -z "${BEEP_YEET_HOOK_ROOT:-}" ] && [ -n "${CLAUDE_PROJECT_DIR:-}" ]; then
  project_root="$CLAUDE_PROJECT_DIR"
  while [ "$project_root" != "/" ] && [ ! -e "$project_root/.git" ]; do
    project_root="${project_root%/*}"
    [ -n "$project_root" ] || project_root="/"
  done
  if [ "$root" != "$project_root" ]; then
    root_common="$(git -C "$root" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
    project_common="$(git -C "$project_root" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
    if [ -z "$root_common" ] || [ "$root_common" != "$project_common" ]; then
      root="$project_root"
    fi
  fi
fi

# Codex names no project directory, and its payload cwd can be outside Git. The
# process cwd, then this script's own checkout, still identify the project.
if [ "$root" = "/" ]; then
  for candidate in "${PWD:-/}" "$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd)"; do
    root="${candidate:-/}"
    while [ "$root" != "/" ] && [ ! -e "$root/.git" ]; do
      root="${root%/*}"
      [ -n "$root" ] || root="/"
    done
    [ "$root" = "/" ] || break
  done
fi

inbox="$root/.beep/inbox"
failures="$inbox/failures.ndjson"
active_failures="$inbox/active.ndjson"
active_failures_version="$inbox/active-p0-safe-v2"
if [ -f "$active_failures" ] && [ -f "$active_failures_version" ]; then
  failures="$active_failures"
fi
acks="$inbox/acks"
dispatch="$inbox/dispatch.json"
sessions="$inbox/sessions"

failures_present=true
[ -f "$failures" ] || failures_present=false

# Refuse to follow a local symlink at the evidence boundary. Report the broken
# state as context, but fail open so bookkeeping cannot deadlock repair work.
if [ "$failures_present" = true ] && { [ -L "$failures" ] || [ ! -r "$failures" ]; }; then
  context="yeet inbox state is unreadable. Inspect $failures before trusting the checkout as clear."
  if [ "$event" = "Stop" ] || [ "$event" = "SubagentStop" ]; then
    jq -cn --arg context "$context" '{hookSpecificOutput:{hookEventName:"Stop",additionalContext:$context}}'
  else
    jq -cn --arg event "$event" --arg context "$context" \
      '{hookSpecificOutput:{hookEventName:$event,additionalContext:$context}}'
  fi
  exit 0
fi

if ! mkdir -p "$sessions" 2>/dev/null; then
  printf 'yeet inbox: cannot create session directory: %s\n' "$sessions" >&2
  exit 1
fi

pretool_tool_name=''
pretool_checkout_mutating=false
if [ "$event" = "PreToolUse" ]; then
  pretool_tool_name="$(printf '%s' "$payload" | jq -r '.tool_name // empty' 2>/dev/null || true)"
  case "$pretool_tool_name" in
    Bash|Write|Edit|NotebookEdit|MultiEdit|apply_patch) pretool_checkout_mutating=true ;;
    *) pretool_checkout_mutating=false ;;
  esac
fi

parse_timestamp_epoch() {
  timestamp="$1"
  normalized_timestamp="$timestamp"
  case "$normalized_timestamp" in
    *.*Z) normalized_timestamp="${normalized_timestamp%%.*}Z" ;;
  esac
  parsed_epoch="$(date -u -d "$normalized_timestamp" +%s 2>/dev/null || true)"
  if [ -n "$parsed_epoch" ]; then
    printf '%s' "$parsed_epoch"
    return 0
  fi
  parsed_epoch="$(date -u -j -f '%Y-%m-%dT%H:%M:%SZ' "$normalized_timestamp" +%s 2>/dev/null || true)"
  [ -n "$parsed_epoch" ] || return 1
  printf '%s' "$parsed_epoch"
}

active_ack_ids() {
  # Read ack files in batches rather than one jq process per file. The pipeline
  # has multiple jq stages, and find may split a large input into several batches.
  # The former per-file loop outran the 2s UserPromptSubmit hook budget.
  # `find -type f` skips symlinks, matching the old `-f && ! -L` guard, and
  # `find -exec ... {} +` stays portable to BSD userlands (no `xargs -d`).
  [ -d "$acks" ] || { printf '[]'; return 0; }
  ack_list="$(cd "$acks" && find . -mindepth 1 -maxdepth 1 -type f 2>/dev/null)"
  [ -n "$ack_list" ] || { printf '[]'; return 0; }
  # A waiver whose expiry is past or unparseable no longer acknowledges its row.
  # Non-waive acks, waivers without an expiry and unreadable files still count.
  # Expiries are RFC 3339: `Z` or a numeric offset, with optional fractions.
  expired_ack_ids="$(cd "$acks" && find . -mindepth 1 -maxdepth 1 -type f -exec jq -nRc --argjson now "$(date +%s)" '
    def epoch:
      sub("\\.[0-9]+"; "")
      | if test("Z$") then fromdateiso8601
        else capture("^(?<base>.+T[0-9:]+)(?<sign>[+-])(?<hh>[0-9]{2}):?(?<mm>[0-9]{2})$")
          | ((.base + "Z") | fromdateiso8601)
            - ((if .sign == "+" then 1 else -1 end) * ((.hh | tonumber) * 3600 + (.mm | tonumber) * 60))
        end;
    [inputs | {f: input_filename, l: .}]
    | group_by(.f)
    | map(
        (map(.l) | join("\n") | try fromjson catch null) as $doc
        | select(
            ($doc | type) == "object"
            and $doc.resolution.kind? == "waive"
            and $doc.resolution.expiresAt? != null
            and (([$doc.resolution.expiresAt | tostring | try epoch catch null] | .[0]) as $expiry
                 | $expiry == null or $expiry <= $now)
          )
        | .[0].f | ltrimstr("./")
      )' {} + 2>/dev/null | jq -sc 'add // []' 2>/dev/null || printf '[]')"
  [ -n "$expired_ack_ids" ] || expired_ack_ids='[]'
  printf '%s\n' "$ack_list" | jq -Rsc --argjson expired "$expired_ack_ids" \
    'split("\n") | map(select(length > 0) | ltrimstr("./")) | . - $expired' 2>/dev/null || printf '[]'
}

# Serialize per-session seen-state updates when possible. A busy or unavailable
# bookkeeping mutex must not hide inbox context or bypass the Stop P0 decision.
if exec 9>"$inbox/hook-mutex.lock" 2>/dev/null; then
  if command -v flock >/dev/null 2>&1; then
    # Wait well inside the 2s hook budget. Going on without the lock can only
    # repeat a reminder; timing out loses it.
    flock -w 0.3 9 2>/dev/null || true
  fi
fi

ack_ids="$(active_ack_ids)"

wave='null'
if [ -f "$dispatch" ] && [ ! -L "$dispatch" ] && [ -r "$dispatch" ]; then
  wave="$(jq -c 'select(.schemaVersion == "yeet-dispatch/v1")' "$dispatch" 2>/dev/null || printf 'null')"
  [ -n "$wave" ] || wave='null'
fi

# Row kinds whose liveness is not a wave question: the wave-exempt kinds a push
# does not resolve (YeetInboxWaveExemptRowKind) plus the observed kinds
# (YeetInboxObservedRowKind). Keep the line under the marker one JSON array: a
# repo-cli test parses exactly that line and fails when it drifts from the kits.
# yeet-inbox: wave-exempt-kinds (parity-tested)
wave_exempt_kinds='["pr-comment","pr-merge-ready","proof-job-finished","review-thread"]'

# Decode complete NDJSON rows, keep the first observation for each id, join
# receipt existence and current-head liveness, and drop superseded evidence.
# Wave-exempt and observed kinds are live whatever the wave record says:
# readiness rows use the monitor-owned fix-sha receipts, so a remediation wave
# from an older failed head must not suppress a newly ready head, and review
# threads and comments survive a push.
entries='[]'
if [ "$failures_present" = true ]; then
entries="$(jq -Rsc --argjson acks "$ack_ids" --argjson wave "$wave" --argjson exempt "$wave_exempt_kinds" '
  def valid_id: type == "string" and test("^[A-Za-z0-9._-]+$");
  def decoded_rows:
    split("\n")
    | map(try fromjson catch empty)
    | map(select(.schemaVersion == "yeet-inbox/v1" and (.id | valid_id)))
    | unique_by(.id);
  decoded_rows
  | map(. as $row | select(($acks | index($row.id)) == null))
  | map(. + {
      _liveness: (
        if (.kind as $kind | $exempt | index($kind)) != null then "live"
        elif ($wave | type) != "object" then "unknown"
        elif (.capsule.headSha? == null or .capsule.prNumber? == null) then "unknown"
        elif (.capsule.headSha == $wave.headSha and .capsule.prNumber == $wave.prNumber) then "live"
        else "superseded"
        end
      )
    })
  | map(select(._liveness != "superseded"))
' "$failures" 2>/dev/null || printf '[]')"
fi

session_key="$(printf '%s' "$harness:$session_id" | cksum | awk '{print $1}')"
state_path="$sessions/$harness-$session_key.json"
state='{"schemaVersion":"yeet-hook-session/v1","incidentId":null,"seenIds":[]}'
if [ -f "$state_path" ] && [ ! -L "$state_path" ] && [ -r "$state_path" ]; then
  loaded="$(jq -c 'select(.schemaVersion == "yeet-hook-session/v1")' "$state_path" 2>/dev/null || true)"
  [ -z "$loaded" ] || state="$loaded"
fi

write_state() {
  state_tmp="$(mktemp "$sessions/.yeet-hook-state.XXXXXX" 2>/dev/null || true)"
  [ -n "$state_tmp" ] || return 0
  if printf '%s\n' "$state" >"$state_tmp" 2>/dev/null; then
    mv -f "$state_tmp" "$state_path" 2>/dev/null || true
  else
    rm -f "$state_tmp" 2>/dev/null || true
  fi
}

entry_label='def row_label:
  (if .kind == "pr-merge-ready" then "merge-ready" elif .kind == "proof-job-finished" then "proof job \(.capsule.phase // "finished")" else (.capsule.lane // .capsule.shard // .capsule.threadId // .capsule.base // .kind // "incident") end) as $label
  | "\(.severity) \($label) [\(.id)]";
def detail:
  row_label +
  (if .capsule.prNumber? != null then " PR #\(.capsule.prNumber)" else "" end) +
  (if .capsule.link? != null then " \(.capsule.link)" else "" end);'

render_context() {
  selected="$1"
  printf '%s' "$selected" | jq -r "$entry_label"'
    (map(select(.kind == "pr-merge-ready")) | if length > 0 then
      "Good news, not incident work:\n" +
      (map("- " + detail + " — acknowledge with `bun run beep yeet inbox ack " + .id + " --thread-url " + (.capsule.url // "<pr url>") + "`.") | join("\n")) + "\n"
    else "" end) +
    (map(select(.kind != "pr-merge-ready")) | if length > 0 then
      "Fix this now. The checkout has unacknowledged Yeet inbox work:\n" +
      (map("- " + detail) | join("\n"))
    else "" end) +
    "\nAcknowledge each row with exactly one form, where <id> is the whole value in square brackets: " +
    "`bun run beep yeet inbox ack <id> --observed` (proof jobs); " +
    "`bun run beep yeet inbox ack <id> --fix-sha <sha>`; " +
    "`bun run beep yeet inbox ack <id> --environment-only --reason \"<text>\"`; " +
    "`bun run beep yeet inbox ack <id> --wontfix --reason \"<text>\"`; " +
    "`bun run beep yeet inbox ack <id> --thread-url <url>`; or " +
    "`bun run beep yeet inbox ack <id> --waive --actor <actor> --expires-at <timestamp> --shard <shard> --reason \"<text>\"`."
  '
}

# Additive first-injection stamps (pr-event-awareness W1): firstSeenAt maps a
# row id to the first time this session was handed the row. An existing stamp
# is never overwritten and nothing is pruned; schemaVersion and seenIds keep
# their shape. The caller writes the state.
stamp_first_seen() {
  stamp_ids="$(printf '%s' "$1" | jq -c 'map(.id)' 2>/dev/null || true)"
  [ -n "$stamp_ids" ] || return 0
  stamp_now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  stamped="$(printf '%s' "$state" | jq -c --argjson ids "$stamp_ids" --arg now "$stamp_now" '
    .firstSeenAt = (reduce $ids[] as $id
      ((if (.firstSeenAt | type) == "object" then .firstSeenAt else {} end);
        if has($id) then . else .[$id] = $now end))' 2>/dev/null || true)"
  [ -z "$stamped" ] || state="$stamped"
}

# P0 rows reach the session at PreToolUse and Stop without entering seenIds, so
# those paths stamp directly and write only when a new stamp landed.
stamp_first_seen_and_write() {
  stamp_previous_state="$state"
  stamp_first_seen "$1"
  [ "$state" = "$stamp_previous_state" ] || write_state
}

mark_seen() {
  selected="$1"
  ids="$(printf '%s' "$selected" | jq -c 'map(.id)')"
  state="$(printf '%s' "$state" | jq -c --argjson ids "$ids" '.seenIds = ((.seenIds + $ids) | unique)')"
  stamp_first_seen "$selected"
  write_state
}

unseen_for() {
  severities="$1"
  seen="$(printf '%s' "$state" | jq -c '.seenIds // []')"
  printf '%s' "$entries" | jq -c --argjson severities "$severities" --argjson seen "$seen" \
    'map(. as $row | select(($severities | index($row.severity)) != null and ($seen | index($row.id)) == null))'
}

emit_context() {
  selected="$1"
  [ "$(printf '%s' "$selected" | jq 'length')" -gt 0 ] || return 1
  context="$(render_context "$selected")"
  jq -cn --arg event "$event" --arg context "$context" \
    '{hookSpecificOutput:{hookEventName:$event,additionalContext:$context}}'
  mark_seen "$selected"
  return 0
}

first_p0="$(printf '%s' "$entries" | jq -c '[.[] | select(.severity == "P0")][0] // empty')"
if [ -z "$first_p0" ]; then
  previous_state="$state"
  state="$(printf '%s' "$state" | jq -c '.incidentId = null')"
  # Clearing a real incident still persists immediately. A clear session has
  # no changed bookkeeping to write; P1 delivery below keeps its own write.
  [ "$state" = "$previous_state" ] || write_state
fi

case "$harness:$event" in
  grok:*|*:GrokTail)
    if [ "$(printf '%s' "$entries" | jq 'length')" -eq 0 ]; then
      printf '[yeet] inbox clear\n'
    else
      printf '%s' "$entries" | jq -r "$entry_label"'"[yeet] inbox", (.[] | "- " + detail)'
    fi
    ;;

  *:SessionStart)
    selected="$(unseen_for '["P0","P1","P2"]')"
    emit_context "$selected" || true
    ;;

  *:UserPromptSubmit)
    selected="$(unseen_for '["P0","P1"]')"
    emit_context "$selected" || true
    ;;

  *:PreToolUse)
    if [ -n "$first_p0" ]; then
      stamp_first_seen_and_write "[$first_p0]"
      incident_id="$(printf '%s' "$state" | jq -r '.incidentId // empty')"
      row_id="$(printf '%s' "$first_p0" | jq -r '.id')"
      context="$(render_context "[$first_p0]")"
      tool_command="$(printf '%s' "$payload" | jq -r '.tool_input.command // empty' 2>/dev/null || true)"
      p0_new_work=false

      # A2-A3 in goals/ship-velocity/SPEC.md ratified re-arming only for
      # unrelated new work. Agent/Task/spawn_agent can launch checkout-mutating
      # children; Skill, plan/discovery, cancellation, MCP, and unknown tools
      # cannot.
      case "$pretool_tool_name" in
        Agent|Task|spawn_agent)
          p0_new_work=true
          ;;
        Bash)
          case "$tool_command" in
            *"git switch"*|*"git checkout -b"*|*"worktree new"*|*"create-package"*|*"goals bootstrap"*)
              p0_new_work=true
              ;;
          esac
          ;;
      esac

      if [ "$p0_new_work" = true ]; then
        if [ "$incident_id" != "$row_id" ]; then
          state="$(printf '%s' "$state" | jq -c --arg id "$row_id" '.incidentId = $id')"
          write_state
        fi
        deny_context="[p0-new-work] Unacknowledged P0 work keeps this checkout in incident mode. Finish or acknowledge it before starting unrelated Agent/Task/spawn_agent or workspace/bootstrap work.
$context"
        jq -cn --arg context "$deny_context" \
          '{hookSpecificOutput:{hookEventName:"PreToolUse",additionalContext:$context}}'
      elif [ "$pretool_checkout_mutating" = true ] && [ "$incident_id" != "$row_id" ]; then
        state="$(printf '%s' "$state" | jq -c --arg id "$row_id" '.incidentId = $id')"
        write_state
        deny_context="[p0-attention] The first checkout-mutating tool after a new P0 gets an explicit reminder.
$context"
        jq -cn --arg context "$deny_context" \
          '{hookSpecificOutput:{hookEventName:"PreToolUse",additionalContext:$context}}'
      else
        jq -cn --arg context "$context" \
          '{hookSpecificOutput:{hookEventName:"PreToolUse",additionalContext:$context}}'
      fi
    else
      selected="$(unseen_for '["P1"]')"
      emit_context "$selected" || true
    fi
    ;;

  *:Stop|*:SubagentStop)
    if [ -n "$first_p0" ]; then
      stamp_first_seen_and_write "$entries"
      stop_hook_active="$(printf '%s' "$payload" | jq -r '.stop_hook_active == true' 2>/dev/null || printf 'false')"
      p0_ids="$(printf '%s' "$entries" | jq -c '[.[] | select(.severity == "P0") | .id] | sort')"
      stop_blocked_ids="$(printf '%s' "$state" | jq -c '.stopBlockedIds // []')"
      if [ "$stop_hook_active" = true ] && [ "$p0_ids" = "$stop_blocked_ids" ]; then
        context="$(printf '%s' "$p0_ids" | jq -r '"Open P0 rows: " + join(", ") + ". The Stop gate already fired once for them in this stop chain."')"
        jq -cn --arg context "$context" '{systemMessage:$context}'
      else
        state="$(printf '%s' "$state" | jq -c --argjson ids "$p0_ids" '.stopBlockedIds = $ids')"
        write_state
        context="$(render_context "$entries")"
        jq -cn --arg context "$context" '{decision:"block",reason:$context}'
      fi
    else
      printf '{}\n'
    fi
    ;;

  *)
    ;;
esac
