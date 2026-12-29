#!/usr/bin/env bash
# Codex runs the shared permission notice hook, which tags its rows as codex-cli.
exec "${BASH_SOURCE[0]%/*}/../../.claude/hooks/permission-notice.sh" codex-cli
