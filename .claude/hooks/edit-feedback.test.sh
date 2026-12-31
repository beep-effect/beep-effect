#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
cd "$sandbox"
mkdir -p .claude/hooks node_modules/.bin packages/example/src
cp "$root/.oxfmtrc.json" .
cp "$root/.claude/hooks/edit-feedback.sh" .claude/hooks/
ln -s "$root/node_modules/.bin/oxfmt" node_modules/.bin/oxfmt
hook=.claude/hooks/edit-feedback.sh
file=packages/example/src/Example.ts
printf 'export const x = 1\n' > "$file"
printf 'unrelated\n' > sibling
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
git init -q
git add "$file" sibling
index=$(git write-tree)
pre=$(jq -cn --arg file "$file" '{hook_event_name:"PreToolUse",tool_name:"Write",tool_input:{file_path:$file,content:"import \"z\"; import \"a\"; export const x=1;;"}}')
(
  cd packages/example
  "$sandbox/$hook" <<<"$pre" | jq -es 'length == 1 and (.[0].hookSpecificOutput |
    (has("updatedInput") | not) and (.additionalContext | contains("incomplete")))' >/dev/null
  jq --arg file "$sandbox/$file" '.tool_input.file_path=$file' <<<"$pre" |
    "$sandbox/$hook" | jq -es '.[0].hookSpecificOutput.updatedInput.content != null' >/dev/null
  jq --arg cwd "$sandbox" '.cwd=$cwd' <<<"$pre" |
    "$sandbox/$hook" | jq -es '.[0].hookSpecificOutput.updatedInput.content != null' >/dev/null
)
for event in PreToolUse PostToolUse; do
  for change in 'del(.tool_name)' 'del(.tool_input.content)' '.tool_input.content=false' '.cwd=false' '.cwd="."'; do
    jq --arg event "$event" ".hook_event_name=\$event | $change" <<<"$pre" |
      "$hook" | jq -es 'length == 1 and (.[0].hookSpecificOutput |
        (has("updatedInput") | not) and (.additionalContext | contains("incomplete")))' >/dev/null
  done
done
fixed=$("$hook" <<<"$pre")
jq -e --arg file "$file" '.hookSpecificOutput.updatedInput == {file_path:$file,content:"import \"z\"\nimport \"a\"\nexport const x = 1\n"}' <<<"$fixed" >/dev/null
again=$(jq -c --argjson fixed "$fixed" '.tool_input=$fixed.hookSpecificOutput.updatedInput' <<<"$pre")
[[ -z $("$hook" <<<"$again") ]]
[[ $(cat "$file") == 'export const x = 1' ]]
printf 'process.stdout.write("z")\n' > z.mjs
printf 'process.stdout.write("a")\n' > a.mjs
jq --arg source 'import "./z.mjs"; import "./a.mjs"; export const x=1;;' '.tool_input.content=$source' <<<"$pre" |
  "$hook" | jq -ej '.hookSpecificOutput.updatedInput.content' > formatted.mjs
[[ $(node formatted.mjs) == za ]]
jq '.tool_input.content="const ="' <<<"$pre" | "$hook" | grep -q incomplete
jq '.hook_event_name="PostToolUse"' <<<"$pre" | "$hook" | grep -q stale
ln -s "$sandbox/sibling" packages/example/src/Symlink.ts
ln -s "$sandbox/missing" packages/example/src/Dangling.ts
ln -s "$sandbox" packages/example/redirect
for redirected in src/Symlink.ts src/Dangling.ts redirect/New.ts; do
  request=$(jq --arg path "packages/example/$redirected" '.tool_input.file_path=$path' <<<"$pre")
  "$hook" <<<"$request" | jq -es 'length == 1 and (.[0].hookSpecificOutput |
    .permissionDecision == "deny" and (.permissionDecisionReason | contains("redirected")) and
    (has("updatedInput") | not))' >/dev/null
  jq '.hook_event_name="PostToolUse"' <<<"$request" | "$hook" |
    jq -es 'length == 1 and (.[0].hookSpecificOutput |
      (.additionalContext | contains("redirected")) and (has("permissionDecision") | not))' >/dev/null
done
[[ ! -e missing && ! -e New.ts && $(cat sibling) == unrelated && $(git write-tree) == "$index" ]]
ln sibling packages/example/src/Shared.ts
jq '.tool_input.file_path="packages/example/src/Shared.ts"' <<<"$pre" | "$hook" |
  jq -es 'length == 1 and (.[0].hookSpecificOutput |
    .permissionDecision == "deny" and (.permissionDecisionReason | contains("hard link")) and
    (has("updatedInput") | not))' >/dev/null
[[ packages/example/src/Shared.ts -ef sibling && $(cat sibling) == unrelated && $(git write-tree) == "$index" ]]
rm packages/example/src/Shared.ts
cat > node_modules/.bin/oxlint <<'LINT'
#!/usr/bin/env bash
set -eu
target=${!#}
case "$mode" in
  edit) echo newer > "$target" ;;
  replace) cp "$target" replacement && mv replacement "$target" ;;
  delete) rm "$target" ;;
  fail) exit 2 ;;
  skip) echo '{"diagnostics":[],"number_of_files":0}'; exit 0 ;;
  multiple) echo '{"diagnostics":[],"number_of_files":1}' ;;
  violation|wrong-file|missing-location|many)
    jq -cn --arg mode "$mode" --arg file "$target" '
      {filename:$file,code:"rule",message:"violation",help:"repair",labels:[{span:{line:2,column:4}}]} |
      if $mode == "wrong-file" then .filename="other.ts"
      elif $mode == "missing-location" then del(.labels)
      else . end |
      {number_of_files:1,diagnostics:(if $mode == "many" then [.,.,.,.,.,.,.] else [.] end)}'
    exit 1 ;;
esac
echo '{"diagnostics":[],"number_of_files":1}'
LINT
chmod +x node_modules/.bin/oxlint
post=$(jq -cn --arg file "$file" '{hook_event_name:"PostToolUse",tool_name:"apply_patch",tool_input:{patch:("*** Begin Patch\n*** Update File: "+$file+"\n*** End Patch")}}')
created=packages/example/src/Created.ts
proposal=$(jq --arg file "$created" '.tool_input.file_path=$file' <<<"$pre" | "$hook")
jq -ej '.hookSpecificOutput.updatedInput.content' <<<"$proposal" > candidate
submitted=$(jq -c --argjson proposal "$proposal" \
  '.hook_event_name="PostToolUse" | .tool_input=$proposal.hookSpecificOutput.updatedInput' <<<"$pre")
printf 'competing\n' > competitor
ln -T competitor "$created"
if ln -T candidate "$created" 2>/dev/null; then exit 1; fi
[[ $created -ef competitor && $(cat "$created") == competing ]]
rm "$created"
for late in edit replace delete; do
  ln -T candidate "$created"
  rm candidate
  [[ -z $(mode=clean "$hook" <<<"$submitted") ]]
  case "$late" in
    edit) printf 'newer\n' > "$created" ;;
    replace) mv competitor "$created" ;;
    delete) rm "$created" ;;
  esac
  mode=clean "$hook" <<<"$submitted" | jq -es 'length == 1 and (.[0].hookSpecificOutput |
    (.additionalContext | startswith("Edit feedback stale.")) and (has("updatedInput") | not))' >/dev/null
  case "$late" in
    edit) [[ $(cat "$created") == newer ]] ;;
    replace) [[ $(cat "$created") == competing ]] ;;
    delete) [[ ! -e $created && ! -L $created ]] ;;
  esac
  [[ $(git write-tree) == "$index" && $(cat sibling) == unrelated ]]
  if [[ $late != delete ]]; then
    rm "$created"
    jq -ej '.tool_input.content' <<<"$submitted" > candidate
  fi
done
echo 'Exclusive creation and post-write revision checks passed.'
dispatch_feedback() {
  local config=$1 request=$2 command
  command=$(jq -er --argjson request "$request" '
    [.hooks[$request.hook_event_name][] | .matcher as $matcher |
      select($matcher != null and ($request.tool_name | test($matcher))) |
      .hooks[] | select(.type == "command" and (.command | contains("edit-feedback.sh")))] |
    if length == 1 and .[0].timeout == 5 then .[0].command
    else error("Missing, duplicate or mistimed feedback hook for " + $request.tool_name) end
  ' "$config") || return 1
  CLAUDE_PROJECT_DIR="$sandbox" mode=violation timeout 5 bash -c "$command" <<<"$request"
}
for config in "$root/.claude/settings.json" "$root/.codex/hooks.json"; do
  dispatch_feedback "$config" "$pre" | jq -es --argjson fixed "$fixed" '. == [$fixed]' >/dev/null
  for tool in Edit Write apply_patch; do
    if [[ $tool == apply_patch ]]; then
      [[ $config == */.codex/hooks.json ]] || continue
      request=$post
    else
      request=$(jq -cn --arg tool "$tool" --arg path "$sandbox/$file" --rawfile content "$file" '
        {hook_event_name:"PostToolUse",tool_name:$tool,tool_input:({file_path:$path} +
          (if $tool == "Write" then {content:$content} else {old_string:"0",new_string:"1"} end))}')
    fi
    dispatch_feedback "$config" "$request" | jq -es --arg file "$file" '
      . == [{hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:
        ($file + ":2:4 rule violation repair")}}]' >/dev/null
  done
  [[ $(cat "$file") == 'export const x = 1' && $(git write-tree) == "$index" && $(cat sibling) == unrelated ]]
done
echo 'Configured feedback commands passed.'
[[ -z $(mode=clean "$hook" <<<"$post") ]]
mode=violation "$hook" <<<"$post" | grep -q 'Example.ts:2:4 rule violation repair'
for mode in fail skip wrong-file missing-location multiple; do
  mode="$mode" "$hook" <<<"$post" | grep -q incomplete
done
mode=many "$hook" <<<"$post" | grep -q 'Showing 6 of 7'
mkdir response-bin
cat > response-bin/jq <<'JQ'
#!/usr/bin/env bash
set -eu
"$real_jq" "$@"
case "$*" in
  *updatedInput*|*"Invalid lint report"*) printf 'competing\n' > packages/example/src/Example.ts ;;
esac
JQ
chmod +x response-bin/jq
for request in "$pre" "$post"; do
  real_jq=$(command -v jq) PATH="$sandbox/response-bin:$PATH" mode=clean "$hook" <<<"$request" |
    jq -es 'length == 1 and (.[0].hookSpecificOutput |
      (has("updatedInput") | not) and
      (if .hookEventName == "PreToolUse" then .permissionDecision == "deny"
       else .additionalContext | contains("stale") end))' >/dev/null
  [[ $(cat "$file") == competing && $(git write-tree) == "$index" ]]
  printf 'export const x = 1\n' > "$file"
done
echo 'Response construction races passed.'
for mode in replace edit delete; do
  mode="$mode" "$hook" <<<"$post" | grep -q stale
  case "$mode" in
    replace) [[ $(cat "$file") == 'export const x = 1' ]] ;;
    edit) [[ $(cat "$file") == newer ]] ;;
    delete) [[ ! -e $file ]] ;;
  esac
done
[[ $(git write-tree) == "$index" && $(cat sibling) == unrelated ]]
echo 'Edit feedback fixtures passed.'
for excluded in packages/example/vendor/Generated.ts apps/example/.next/types/App.ts \
  packages/example/__snapshots__/Item.tsx packages/example/coverage/Report.ts \
  packages/foundation/modeling/identity/registry/Entry.ts; do
  for event in PreToolUse PostToolUse; do
    jq --arg file "$excluded" --arg event "$event" '.hook_event_name=$event | .tool_input.file_path=$file' <<<"$pre" |
      "$hook" | jq -es 'length == 1 and (.[0].hookSpecificOutput |
        (has("updatedInput") | not) and (.additionalContext | startswith("Edit feedback skipped.")))' >/dev/null
  done
done
jq '.tool_input.file_path="packages/example/vendor-tools/Generated.ts"' <<<"$pre" |
  "$hook" | jq -es '.[0].hookSpecificOutput.updatedInput.content != null' >/dev/null
cp .oxfmtrc.json original-format.json
jq '.ignorePatterns += ["**/fixture-output/**"]' original-format.json > .oxfmtrc.json
jq '.tool_input.file_path="packages/example/fixture-output/Input.ts"' <<<"$pre" |
  "$hook" | grep -q 'Edit feedback skipped'
printf '{"ignorePatterns":[false]}\n' > .oxfmtrc.json
"$hook" <<<"$pre" | grep -q 'Cannot read formatter exclusions'
mv original-format.json .oxfmtrc.json
echo 'Formatter exclusions passed.'
mv node_modules/.bin/oxfmt node_modules/.bin/formatter
cat > node_modules/.bin/oxfmt <<'FORMAT'
#!/usr/bin/env bash
set -eu
node_modules/.bin/formatter "$@"
target=packages/example/src/Example.ts
case "$race" in
  edit|create) echo competing > "$target" ;;
  replace) cp "$target" replacement && mv replacement "$target" ;;
  delete) rm "$target" ;;
  redirect) ln -s "$PWD/sibling" "$target" ;;
  link) ln "$target" second-name ;;
esac
FORMAT
chmod +x node_modules/.bin/oxfmt
for race in edit replace delete create redirect link; do
  rm -f "$file"
  case "$race" in
    edit|replace|delete|link) printf 'original\n' > "$file" ;;
  esac
  race="$race" "$hook" <<<"$pre" | jq -es 'length == 1 and (.[0].hookSpecificOutput |
    .permissionDecision == "deny" and (has("updatedInput") | not))' >/dev/null
  case "$race" in
    edit|create) [[ $(cat "$file") == competing ]] ;;
    replace) [[ $(cat "$file") == original ]] ;;
    delete) [[ ! -e $file && ! -L $file ]] ;;
    redirect) [[ -L $file && $(readlink "$file") == "$sandbox/sibling" ]] ;;
    link) [[ $file -ef second-name && $(cat second-name) == original ]] ;;
  esac
  [[ $(git write-tree) == "$index" && $(cat sibling) == unrelated ]]
done
rm "$file"
echo 'Pre-write race passed.'
jq '.tool_input.patch += "\n*** Update File: packages/example/src/Second.ts"' <<<"$post" | "$hook" | grep -q incomplete
jq '.tool_input.file_path="packages/example/generated/Output.ts"' <<<"$pre" | "$hook" | grep -q skipped
jq '.cwd="/"' <<<"$pre" | "$hook" | grep -q incomplete
printf '#!/usr/bin/env bash\ncat >/dev/null\n' > node_modules/.bin/oxfmt
"$hook" <<<"$pre" | grep -q incomplete
echo 'Incomplete and excluded checks passed.'
