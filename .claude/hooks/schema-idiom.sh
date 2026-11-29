#!/usr/bin/env bash
# Forwards the PostToolUse entry that .claude/settings.json still registers
# under this name to the combined idiom-hints.sh. Delete it together with
# the settings change that names idiom-hints.sh.
exec "$(dirname "${BASH_SOURCE[0]}")/idiom-hints.sh"
