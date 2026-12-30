#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname -- "${BASH_SOURCE[0]}")/../.."
hook=.claude/hooks/edit-feedback.sh
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
sha256sum "$hook"
for file in packages/intake/domain/test/Docket.test.ts packages/tooling/tool/cli/src/commands/Quality/Quality.command.ts; do
  jq -cn --arg file "$file" --rawfile content "$file" \
    '{hook_event_name:"PreToolUse",tool_name:"Write",tool_input:{file_path:$file,content:($content+"\n")}}' > "$scratch/pre"
  for run in {1..21}; do
    /usr/bin/time -f '%e %M' -o "$scratch/time" bash -euo pipefail -c '
      "$1" < "$2/pre" > "$2/result"
      jq -e -c --slurpfile formatted "$2/result" \
        ".hook_event_name=\"PostToolUse\" | .tool_input=\$formatted[0].hookSpecificOutput.updatedInput | select(.tool_input.content != null)" \
        "$2/pre" > "$2/post"
      "$1" < "$2/post" > "$2/feedback"
      if grep -Eiq "stale|incomplete|redirected" "$2/feedback"; then cat "$2/feedback" >&2; exit 1; fi
    ' bash "$hook" "$scratch"
    printf '%s %s %s\n' "$file" "$run" "$(cat "$scratch/time")"
  done
done
