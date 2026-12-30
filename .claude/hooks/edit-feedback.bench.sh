#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
if [[ $# == 1 && $1 == --scope ]]; then
  exec systemd-run --user --quiet --scope -p MemoryAccounting=yes bash -euo pipefail -c '
    group=$(sed -n "s/^0:://p" /proc/self/cgroup)
    [[ $group == /*.scope ]]
    counter="/sys/fs/cgroup$group/memory.peak"
    [[ -r $counter ]]
    "$1"
    read -r peak < "$counter"
    [[ $peak =~ ^[1-9][0-9]*$ ]]
    printf "Scope peak: %s bytes\n" "$peak"
    (( peak < 1073741824 ))
  ' bash "$root/.claude/hooks/edit-feedback.bench.sh"
fi
if (( $# )); then
  echo "Usage: edit-feedback.bench.sh [--scope]" >&2
  exit 2
fi
hook=.claude/hooks/edit-feedback.sh
scratch=$(mktemp -d /tmp/edit-feedback.XXXXXXXX)
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
mkdir -p .claude/hooks packages/tooling/policy-pack
cp "$root/$hook" .claude/hooks/
cp "$root/.oxfmtrc.json" "$root/oxlint.config.ts" .
ln -s "$root/node_modules" node_modules
ln -s "$root/packages/tooling/policy-pack/lint-rules" packages/tooling/policy-pack/lint-rules
sha256sum "$hook"
for file in packages/intake/domain/test/Docket.test.ts packages/tooling/tool/cli/src/commands/Quality/Quality.command.ts; do
  mkdir -p "$(dirname -- "$file")"
  cp "$root/$file" original
  jq -cn --arg file "$file" --rawfile content original \
    '{hook_event_name:"PreToolUse",tool_name:"Write",tool_input:{file_path:$file,content:("debugger;;\n"+$content)}}' > pre
  : > samples
  for run in {1..21}; do
    cp original "$file"
    /usr/bin/time -f '%e %M' -o time bash -euo pipefail -c '
      "$1" < pre > result
      jq -ec --slurpfile formatted result \
        ".hook_event_name=\"PostToolUse\" | .tool_input=\$formatted[0].hookSpecificOutput.updatedInput | select(.tool_input.content != null)" \
        pre > post
      jq -ej ".tool_input.content" post > "$2"
      "$1" < post > feedback
    ' bash "$hook" "$file"
    head -n 1 "$file" | grep -Fxq debugger
    if ! jq -es --arg file "$file" '
      length == 1 and (.[0].hookSpecificOutput |
        .hookEventName == "PostToolUse" and
        (.additionalContext |
          (test("stale|incomplete|redirected|skipped"; "i") | not) and
          (split("\n") | any(startswith($file + ":1:1 ") and contains("no-debugger")))))
    ' feedback >/dev/null; then
      printf 'Missing or incomplete lint feedback for %s on sample %s\n' "$file" "$run" >&2
      cat feedback >&2
      exit 1
    fi
    printf '%s %s %s\n' "$file" "$run" "$(cat time)"
    cat time >> samples
  done
  p95=$(tail -n 20 samples | sort -n | awk 'NR == 19 { print $1 }')
  peak=$(awk '$2 > peak { peak = $2 } END { print peak }' samples)
  printf '%s p95=%ss peak=%sKiB skipped=0\n' "$file" "$p95" "$peak"
  awk -v p95="$p95" -v peak="$peak" 'BEGIN { exit !(p95 < 5 && peak < 1048576) }'
done
