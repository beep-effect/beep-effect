#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
event=PostToolUse
report() {
  if [[ $event == PreToolUse && $1 == "Edit feedback stale."* ]]; then
    jq -cn --arg message "$1" \
      '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$message}}'
    exit 0
  fi
  jq -cn --arg event "$event" --arg message "$1" \
    '{hookSpecificOutput:{hookEventName:$event,additionalContext:$message}}'
  exit 0
}
payload=$(cat)
event=$(jq -er '.hook_event_name | select(. == "PreToolUse" or . == "PostToolUse")' <<<"$payload") || exit 0
file=$(jq -er '
  if .tool_name == "apply_patch" then
    [(.tool_input | if type == "string" then . else .patch // .input end) |
      strings | split("\n")[] | capture("^\\*\\*\\* (?:Add File|Update File|Delete File|Move to): (?<path>.+)$").path] |
      if length == 1 then .[0] else empty end
  else .tool_input.file_path end |
  strings | select(length > 0 and (test("[[:cntrl:]]") | not))' <<<"$payload") ||
  report "Edit feedback incomplete. No single file path was supplied."
if [[ $file != /* ]]; then
  cwd=$(jq -er --arg caller "$PWD" '
    if has("cwd") then .cwd else $caller end |
    strings | select(startswith("/") and (test("[[:cntrl:]]") | not))' <<<"$payload") ||
    report "Edit feedback incomplete. Relative path needs an absolute working directory."
  [[ $(realpath -e -- "$cwd") == "$root" ]] || report "Edit feedback incomplete. Relative path outside the checkout root."
fi
cd "$root"
relative=${file#"$root/"}
case "$relative" in
  apps/*.ts|apps/*.tsx|packages/*.ts|packages/*.tsx) ;;
  *) exit 0 ;;
esac
case "/$relative" in
  */../*|*/./*|*//*|*/coverage/*|*/node_modules/*|*/generated/*|*/fixtures/*|*/dist/*|*/build/*|*/public/*|*/__golden__/*|*.gen.*|*.generated.*|*.d.ts)
    report "Edit feedback skipped. Path is outside the owned source set." ;;
esac
exclusions=$(jq -er '.ignorePatterns | select(type == "array" and all(.[]; type == "string")) | .[]' .oxfmtrc.json) ||
  report "Edit feedback incomplete. Cannot read formatter exclusions."
while IFS= read -r pattern; do
  case "$relative" in
    ${pattern#/}) report "Edit feedback skipped. Path is outside the owned source set." ;;
  esac
done <<<"$exclusions"
target="$root/$relative"
tool=$(jq -er '.tool_name | strings' <<<"$payload") || report "Edit feedback incomplete. Missing tool name."
if [[ $(realpath -m -- "$target") != "$target" ]]; then
  if [[ $event == PreToolUse && $tool == Write ]]; then
    report "Edit feedback stale. Cannot write through a redirected path."
  fi
  report "Edit feedback skipped a redirected path."
fi
if [[ $tool == Write ]]; then
  jq -e '.tool_input.content | type == "string"' <<<"$payload" >/dev/null ||
    report "Edit feedback incomplete. Missing Write content."
fi
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
format_input() {
  jq -e '{printWidth,semi,singleQuote,trailingComma,embeddedLanguageFormatting}' .oxfmtrc.json > "$scratch/format.json" || return 1
  node_modules/.bin/oxfmt --threads=1 -c "$scratch/format.json" --stdin-filepath="$relative" \
    < "$scratch/input" > "$scratch/output" 2>/dev/null || return 1
  [[ -s "$scratch/output" ]] || ! grep -q '[^[:space:]]' "$scratch/input"
}
revision() {
  [[ -f "$target" && ! -L "$target" && $(realpath -e -- "$target") == "$target" ]] &&
    stat -c '%d:%i:%s:%y:%z' -- "$target" && sha256sum < "$target"
}
pending_revision() {
  if [[ ! -e "$target" && ! -L "$target" ]]; then
    [[ $(realpath -m -- "$target") == "$target" ]] && printf 'absent'
  else
    [[ $(stat -c '%h' -- "$target") == 1 ]] || return 1
    revision
  fi
}
if [[ $event == PreToolUse ]]; then
  [[ $tool == Write ]] || exit 0
  before=$(pending_revision) || report "Edit feedback stale. Cannot verify a single file. Check for hard links or redirects."
  jq -j '.tool_input.content' <<<"$payload" > "$scratch/input"
  formatted=true
  format_input || formatted=false
  response=""
  if [[ $formatted == true ]] && ! cmp -s "$scratch/input" "$scratch/output"; then
    response=$(jq -c --rawfile content "$scratch/output" \
      '{hookSpecificOutput:{hookEventName:"PreToolUse",updatedInput:(.tool_input | .content=$content)}}' <<<"$payload") || formatted=false
  fi
  after=$(pending_revision) || report "Edit feedback stale. Cannot verify a single file after formatting. Check for hard links or redirects."
  [[ $before == "$after" ]] || report "Edit feedback stale. File changed during formatting."
  [[ $formatted == true ]] || report "Formatting incomplete. Check the syntax of the pending write."
  [[ -z $response ]] || printf '%s\n' "$response"
  exit 0
fi
before=$(revision) || report "Edit feedback stale. File removed or replaced."
cat -- "$target" > "$scratch/input" || report "Edit feedback stale. File removed during read."
if [[ $tool == Write ]]; then
  jq -j '.tool_input.content' <<<"$payload" | cmp -s - "$scratch/input" || report "Edit feedback stale. The submitted bytes changed."
fi
format_note=""
if ! format_input; then
  format_note="Formatting incomplete. Check syntax and formatter availability."
elif ! cmp -s "$scratch/input" "$scratch/output"; then
  line=$(diff -U0 "$scratch/input" "$scratch/output" | awk '/^@@ / && !seen++ {print substr($2,2)+0}' || true)
  format_note="$relative:$line:1 oxfmt Review formatting on this revision. No write was attempted."
fi
status=0
result=$(node_modules/.bin/oxlint --threads=2 -c oxlint.config.ts --format=json -- "$relative" 2>/dev/null) || status=$?
complete=true
[[ $status -le 1 ]] && summary=$(jq -rs --argjson status "$status" --arg file "$relative" '
  def position: type == "number" and . >= 1 and . == floor;
  if length == 1 and (.[0] |
    .number_of_files == 1 and (.diagnostics | type == "array") and
    ($status == 0 or (.diagnostics | length > 0)) and
    all(.diagnostics[];
      .filename == $file and (.message | type == "string" and length > 0) and
      (.labels[0].span | (.line | position) and (.column | position))))
  then
    .[0].diagnostics |
    (.[:6][] | "\(.filename):\(.labels[0].span.line):\(.labels[0].span.column) \(.code // "syntax") \(.message) \(.help // "")"),
    (if length > 6 then "Showing 6 of \(length). Run oxlint on the edited file for all findings." else empty end)
  else error("Invalid lint report") end
' <<<"$result" 2>/dev/null) || complete=false
after=$(revision) || report "Edit feedback stale. File removed or replaced."
[[ $before == "$after" ]] || report "Edit feedback stale. File changed during lint."
[[ $complete == true ]] || report "Edit feedback incomplete. Run oxlint on the edited file."
if [[ -n $format_note || -n $summary ]]; then
  report "${format_note:+$format_note$'\n'}$summary"
fi
