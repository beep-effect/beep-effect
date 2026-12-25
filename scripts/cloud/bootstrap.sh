#!/usr/bin/env bash
# Cloud environment bootstrap for beep-effect.
#
# One repo-owned script behind every vendor cloud environment (Claude Code cloud
# sessions, Codex cloud, Cursor Cloud Agents). Each vendor UI gets a one-line
# setup script that calls this file, so the eight per-account environments stay
# thin and every later toolchain change flows through git instead of eight
# dashboards. Runbook: docs/runbooks/cloud-environments.md.
#
# Contract
#   - Reuses matching toolchain/install/prepare state for cached setup and
#     per-session hooks. Optional fetches and version probes can still run;
#     matching stamps are not a full dependency-content audit or a timing promise.
#   - Durable preparation only: toolchain + workspace dependencies + the tsgo
#     patch. No dev servers, secrets or persistent background services.
#   - Fail loud on the core toolchain (bun, pinned Node, dependencies, tsgo patch);
#     best-effort on the optional tools (coverage Node, portless, 1Password CLI, and the
#     publication hook tools typos + gitleaks, whose absence is reported as
#     "publication tools: NOT ready" rather than hidden).
#   - Scoped to cloud VMs: without a cloud marker the script exits 0 untouched,
#     so a SessionStart hook can call it unconditionally. BEEP_CLOUD_FORCE=1
#     bypasses that guard for a real setup run, not a dry run. Forced tests need
#     disposable filesystem isolation; scratch HOME alone does not confine writes.
#
# Vendor detection (BEEP_CLOUD_VENDOR wins when set):
#   claude  CLAUDE_CODE_REMOTE=true   (Claude cloud sessions set it on the VM)
#   codex   CODEX_ENV_* or CODEX_PROXY_CERT (codex-universal image markers);
#           the Codex setup script also passes BEEP_CLOUD_VENDOR=codex explicitly
#   cursor  CURSOR_AGENT is set, or .cursor/install.sh passes BEEP_CLOUD_VENDOR=cursor
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${REPO_ROOT}"

# Cancelling a worker relies on GNU timeout passing the signal to the whole process
# group. Ubuntu 25.10 and later run uutils as `timeout`, which signals only the direct
# child, and keep the GNU one as `gnutimeout`.
gnu_timeout="$(command -v gnutimeout || command -v timeout || printf timeout)"

# ---------------------------------------------------------------------------
# Download worker: `bootstrap.sh --fetch-worker <kind> <run_dir> <version>`
# ---------------------------------------------------------------------------
# Section 1 re-invokes this file as one synchronous worker per download, owned
# through GNU timeout. A worker keeps its descendants in its process group and
# prevents optional GPG daemons; it runs before the cloud guard and writes only
# under <run_dir>. Exit 78 is the network-policy denial contract read below.
fetch_worker() {
  # Bash defers this trap until its foreground child exits. If a child ignores
  # TERM, timeout remains alive to send KILL to the whole group after its grace.
  trap 'exit 143' TERM

  local kind="$1" run_dir="$2"
  BUN_VERSION="$3"
  NODE_VERSION="$3"
  OP_PINNED_VERSION="$3"
  TOOL_VERSION="$3"
  download_limits=(--connect-timeout 15 --max-time 120 --retry-max-time 120)

  # Required-host download. Only a network-policy denial exits 78: the egress
  # proxy refusing the CONNECT tunnel (%{http_connect} 403) or, with no proxy
  # configured, the target not resolving or connecting (curl 6/7). Proxy faults
  # (curl 5, or 6/7 through a proxy), an origin 403, timeouts, 404 and 5xx keep
  # their plain non-zero exit. The recorded host is the one curl reports it was
  # fetching when it stopped (%{url_effective}, so a denied redirect hop is named
  # rather than the caller's host), falling back to the caller's literal; it is
  # never parsed from curl's error text.
  fetch_required() {
    local host="$1" output="$2" url="$3" report http_connect effective proxy rc=0
    report="$(curl "${download_limits[@]}" --proto '=https' --tlsv1.2 --fail --silent --show-error --location --retry 3 \
      --write-out '%{http_code} %{http_connect} %{url_effective}' --output "${output}" "${url}")" || rc=$?
    [ "${rc}" -eq 0 ] && return 0
    read -r _ http_connect effective <<< "${report}"
    proxy="${HTTPS_PROXY:-${https_proxy:-${ALL_PROXY:-${all_proxy:-}}}}"
    if [ "${http_connect:-}" = 403 ] || { [ -z "${proxy}" ] && { [ "${rc}" -eq 6 ] || [ "${rc}" -eq 7 ]; }; }; then
      effective="${effective#*://}"; effective="${effective%%/*}"; effective="${effective##*@}"; effective="${effective%%:*}"
      printf '%s\n' "${effective:-${host}}" > "${run_dir}/${kind}.denied"
      exit 78
    fi
    return "${rc}"
  }

  fetch_bun() {
    local sha work archive
    IFS= read -r sha < .bun-linux-x64.sha256 || [ -n "${sha}" ]
    sha="${sha//[[:space:]]/}"
    work="${run_dir}/bun"
    mkdir -p "${work}"
    archive="${work}/bun-linux-x64.zip"
    fetch_required github.com "${archive}" \
      "https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/bun-linux-x64.zip"
    printf '%s  %s\n' "${sha}" "${archive}" | sha256sum --check --strict - >/dev/null
    unzip -oq "${archive}" -d "${work}"
  }

  fetch_node() {
    # Core Node can use nvm on Cursor. Coverage uses the bounded tarball worker
    # so it leaves the nvm default alias intact.
    if [ "${kind}" = "node" ] && [ -s "${NVM_DIR:-${HOME}/.nvm}/nvm.sh" ]; then
      printf 'nvm' > "${run_dir}/${kind}.mode"
      return 0
    fi
    local version work
    work="${run_dir}/${kind}"
    mkdir -p "${work}"
    # The parent only sees an exit status, so each failure records its cause.
    fetch_node_file() {
      local rc=0
      fetch_required nodejs.org "${work}/$1" "$2" || rc=$?
      [ "${rc}" -eq 0 ] && return 0
      printf 'could not download %s (curl exit %s)' "$2" "${rc}" > "${run_dir}/${kind}.cause"
      return "${rc}"
    }
    fetch_node_file index.tab "https://nodejs.org/dist/index.tab"
    awk -v requested="v${NODE_VERSION}" '$1 == requested { print $1; exit }' "${work}/index.tab" > "${work}/version"
    IFS= read -r version < "${work}/version" || version=""
    if [ -z "${version}" ]; then
      printf 'nodejs.org lists no release v%s' "${NODE_VERSION}" > "${run_dir}/${kind}.cause"
      return 1
    fi
    fetch_node_file node.tar.xz "https://nodejs.org/dist/${version}/node-${version}-linux-x64.tar.xz"
    fetch_node_file SHASUMS256.txt "https://nodejs.org/dist/${version}/SHASUMS256.txt"
    pushd "${work}" >/dev/null
    if ! grep " node-${version}-linux-x64.tar.xz\$" SHASUMS256.txt | sed 's# .*# node.tar.xz#' | sha256sum --check --strict - >/dev/null; then
      printf 'checksum verification failed for node-%s-linux-x64.tar.xz' "${version}" > "${run_dir}/${kind}.cause"
      return 1
    fi
    popd >/dev/null
    printf 'tarball' > "${run_dir}/${kind}.mode"
  }

  # 1Password CLI: always download + GPG-verify the pinned release; never trust an
  # `op` already on PATH (a reused snapshot could carry an unverified binary that
  # would then handle OP_SERVICE_ACCOUNT_TOKEN). Best-effort: op-backed runs are
  # optional, the toolchain is not.
  OP_GPG_FINGERPRINT="3FEF9748469ADBE15DA7CA80AC2D62742012EA22"
  OP_GPG_KEY_URL="https://downloads.1password.com/linux/keys/1password.asc"
  fetch_op() {
    local work ver
    work="${run_dir}/op"
    mkdir -p "${work}"
    ver="v${OP_PINNED_VERSION}"
    curl "${download_limits[@]}" -fsSLo "${work}/op.zip" "https://cache.agilebits.com/dist/1P/op2/pkg/${ver}/op_linux_amd64_${ver}.zip" || return 1
    unzip -oq "${work}/op.zip" op op.sig -d "${work}" || return 1
    [ -f "${work}/op" ] && [ -f "${work}/op.sig" ] || return 1
    export GNUPGHOME="${work}/gnupg"
    mkdir -p "${GNUPGHOME}" && chmod 700 "${GNUPGHOME}"
    curl "${download_limits[@]}" -fsSL "${OP_GPG_KEY_URL}" | gpg --no-autostart --batch --import >/dev/null 2>&1 || return 1
    gpg --no-autostart --batch --with-colons --fingerprint 2>/dev/null | grep -q "^fpr:::::::::${OP_GPG_FINGERPRINT}:" || return 1
    gpg --no-autostart --batch --status-fd=1 --verify "${work}/op.sig" "${work}/op" 2>/dev/null \
      | grep -q "^\[GNUPG:\] VALIDSIG ${OP_GPG_FINGERPRINT} " || return 1
    unset GNUPGHOME
    : > "${run_dir}/op.verified"
  }

  # Publication hook tools (lefthook pre-commit runs `typos` and `gitleaks`).
  # Each pin is a version plus the sha256 of its x86_64 Linux release archive;
  # a version without a recorded digest is refused, never fetched unverified.
  # Sources (read 2026-11-02, digests re-hashed from the downloaded archives):
  #   typos 1.50.3: taiki-e/install-action@1e29709c (the pin CI installs typos
  #     through) manifests/typos.json, key 1.50.3 / x86_64_linux_musl.
  #   gitleaks 8.30.1: the release's own gitleaks_8.30.1_checksums.txt, the
  #     version CI pins in check.yml.
  fetch_release_binary() {
    local name="$1" url="$2" sha="$3" member="$4" work archive
    work="${run_dir}/${name}"
    mkdir -p "${work}"
    archive="${work}/${name}.tar.gz"
    fetch_required github.com "${archive}" "${url}"
    printf '%s  %s\n' "${sha}" "${archive}" | sha256sum --check --strict - >/dev/null
    # Root would otherwise apply the archive's recorded owner and mode bits; the
    # binary's final 0755 mode is set by bootstrap.sh when it is installed.
    tar -xzf "${archive}" --no-same-owner --no-same-permissions -C "${work}" "${member}"
    [ -f "${work}/${name}" ]
  }

  fetch_typos() {
    local sha
    case "${TOOL_VERSION}" in
      1.50.3) sha="aca6b5d546307092b8d0a8e0a89dd80f9da51f2f7617c5e45c5607c1684ffbf2" ;;
      *) printf 'No verified checksum recorded for typos %s\n' "${TOOL_VERSION}" >&2; return 1 ;;
    esac
    fetch_release_binary typos \
      "https://github.com/crate-ci/typos/releases/download/v${TOOL_VERSION}/typos-v${TOOL_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
      "${sha}" ./typos
  }

  fetch_gitleaks() {
    local sha
    case "${TOOL_VERSION}" in
      8.30.1) sha="551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb" ;;
      *) printf 'No verified checksum recorded for gitleaks %s\n' "${TOOL_VERSION}" >&2; return 1 ;;
    esac
    fetch_release_binary gitleaks \
      "https://github.com/gitleaks/gitleaks/releases/download/v${TOOL_VERSION}/gitleaks_${TOOL_VERSION}_linux_x64.tar.gz" \
      "${sha}" gitleaks
  }

  case "${kind}" in
    bun) fetch_bun ;;
    node|coverage-node) fetch_node ;;
    op) fetch_op ;;
    typos) fetch_typos ;;
    gitleaks) fetch_gitleaks ;;
    *) printf 'Unknown bootstrap download: %s\n' "${kind}" >&2; exit 2 ;;
  esac
}
if [ "${1:-}" = "--fetch-worker" ]; then
  shift
  fetch_worker "$@"
  exit 0
fi

# ---------------------------------------------------------------------------
# 0. Cloud guard + vendor detection
# ---------------------------------------------------------------------------
detect_vendor() {
  if [ -n "${BEEP_CLOUD_VENDOR:-}" ]; then
    printf '%s' "${BEEP_CLOUD_VENDOR}"
  elif [ "${CLAUDE_CODE_REMOTE:-}" = "true" ]; then
    printf 'claude'
  elif [ -n "${CODEX_PROXY_CERT:-}" ] || env | grep -q '^CODEX_ENV_'; then
    printf 'codex'
  elif [ -n "${CURSOR_AGENT:-}" ]; then
    printf 'cursor'
  else
    printf ''
  fi
}

VENDOR="$(detect_vendor)"
if [ -z "${VENDOR}" ] && [ "${BEEP_CLOUD_FORCE:-0}" != "1" ]; then
  # Not a cloud VM (a developer workstation running the SessionStart hook).
  exit 0
fi
VENDOR="${VENDOR:-forced}"
log() { printf '[beep-cloud:%s] %s\n' "${VENDOR}" "$*"; }
warn() { printf '[beep-cloud:%s] WARN: %s\n' "${VENDOR}" "$*" >&2; }
die() { printf '[beep-cloud:%s] ERROR: %s\n' "${VENDOR}" "$*" >&2; exit 1; }

[ "$(uname -s)" = "Linux" ] || die "Linux only (cloud VMs are Ubuntu x86_64); got $(uname -s)."
[ "$(uname -m)" = "x86_64" ] || die "x86_64 only; got $(uname -m)."

BUN_VERSION="$(tr -d '[:space:]' < .bun-version)"
NODE_VERSION="$(tr -d '[:space:]' < .nvmrc 2>/dev/null || echo 24.22.1)"
COVERAGE_NODE_VERSION="$(sed -nE 's/^export const coverageNodeVersion = "([0-9]+\.[0-9]+\.[0-9]+)";$/\1/p' packages/tooling/tool/cli/src/commands/Quality/internal/CoverageEnvironment.ts 2>/dev/null || true)"
if ! [[ "${COVERAGE_NODE_VERSION}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  warn "Invalid coverage Node pin; skipping coverage runtime provisioning."
  COVERAGE_NODE_VERSION=""
fi
COVERAGE_NODE_PREFIX="${HOME}/.local/node${COVERAGE_NODE_VERSION}"
COVERAGE_NODE_BIN_DIR="${COVERAGE_NODE_PREFIX}/bin"
export BUN_INSTALL="${BUN_INSTALL:-${HOME}/.bun}"
NODE_PREFIX="${HOME}/.local/node${NODE_VERSION}"
# Directory holding the Node this script provisioned. The tarball path fills
# NODE_PREFIX; the nvm path repoints this at nvm's versioned bin directory.
NODE_BIN_DIR="${NODE_PREFIX}/bin"
export PATH="${BUN_INSTALL}/bin:${NODE_BIN_DIR}:${PATH}"

bootstrap_cache="${XDG_CACHE_HOME:-${HOME}/.cache}/beep/cloud-bootstrap"
install -d -m 0700 "${bootstrap_cache}"
# Each run holds a lock for its whole lifetime. Sweep only old runs whose
# recorded lock can be acquired; age alone does not prove a run is abandoned.
# Legacy runs without a lock are retained because their ownership is unknown.
while IFS= read -r -d '' stale_run; do
  [ -f "${stale_run}/.lock" ] || continue
  flock --exclusive --nonblock "${stale_run}/.lock" rm -rf -- "${stale_run}" 2>/dev/null || true
done < <(find "${bootstrap_cache}" -mindepth 1 -maxdepth 1 -type d -name 'run.*' -mmin +60 -print0)
run_dir="$(mktemp -d "${bootstrap_cache}/run.XXXXXX")"
exec {run_lock}> "${run_dir}/.lock"
flock --exclusive "${run_lock}"
pids=()
cleanup_run_dir() {
  local pid
  trap '' INT TERM HUP
  # Only active jobs owned by this shell are timeout supervisors. TERM cancels
  # their process groups; their kill-after grace handles unresponsive children.
  for pid in $(jobs -pr); do
    kill -TERM "${pid}" 2>/dev/null || true
  done
  # Bare wait also joins a worker interrupted between launch and PID recording.
  wait || true
  # Remove the current publication staging directory and retry earlier failed
  # removals. Report any failures before removing the run directory.
  local leftover
  for leftover in ${publish_stage_dir:+"${publish_stage_dir}"} ${publish_leftovers[@]+"${publish_leftovers[@]}"}; do
    if ! rm -rf -- "${leftover}" 2>/dev/null; then
      printf '[beep-cloud:%s] WARN: could not remove staging directory %s\n' "${VENDOR}" "${leftover}" >&2
    fi
  done
  rm -rf -- "${run_dir}"
}
cancel_bootstrap() {
  trap '' INT TERM HUP
  trap - EXIT
  cleanup_run_dir
  exit "$1"
}
# Run an optional command with a deadline and return its status (124 or 137 when
# the deadline expired). It runs as a background job so that a cancellation
# reaches the command's whole process group through cleanup_run_dir.
run_optional() {
  local limit="$1" status=0
  shift
  trap 'cancel_bootstrap 130' INT
  trap 'cancel_bootstrap 143' TERM
  trap 'cancel_bootstrap 129' HUP
  "${gnu_timeout}" --kill-after=5s "${limit}" "$@" &
  wait "$!" || status=$?
  trap - INT TERM HUP
  return "${status}"
}
# Reason text for a non-zero run_optional status.
optional_failure() {
  case "$1" in
    124|137) printf 'timed out (exit %s)' "$1" ;;
    *) printf 'failed (exit %s)' "$1" ;;
  esac
}
trap cleanup_run_dir EXIT
trap 'cancel_bootstrap 130' INT
trap 'cancel_bootstrap 143' TERM
trap 'cancel_bootstrap 129' HUP

# Symlink into /usr/local/bin when we can, so tools resolve for every shell the
# vendor spawns (login, non-login, the agent's own exec daemon). Claude and
# Codex setup scripts run as root; Cursor has passwordless sudo.
link_global() {
  local target="$1" name="$2"
  if [ -w /usr/local/bin ]; then
    ln -sf "${target}" "/usr/local/bin/${name}"
  elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
    sudo -n ln -sf "${target}" "/usr/local/bin/${name}"
  fi
}

# Setup and agent phases run in separate shells on Codex and Claude, so PATH
# exported here does not reach the agent. Persist it where each vendor's agent
# shell reads it: ~/.bashrc (Codex, Cursor) and $CLAUDE_ENV_FILE (Claude
# SessionStart hooks).
persist_path() {
  local line="export PATH=\"${BUN_INSTALL}/bin:${NODE_BIN_DIR}:\$PATH\""
  local marker="# beep-cloud-bootstrap PATH"
  # Keyed on the exact line, not the marker alone: a re-run that resolves a
  # different Node directory (an nvm patch bump) appends the new one, and the
  # later export wins.
  if ! { [ -f "${HOME}/.bashrc" ] && grep -qxF "${line}" "${HOME}/.bashrc"; }; then
    printf '\n%s\n%s\n' "${marker}" "${line}" >> "${HOME}/.bashrc"
  fi
  if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
    printf '%s\n' "${line}" >> "${CLAUDE_ENV_FILE}"
  fi
}

# ---------------------------------------------------------------------------
# 1. Downloads (parallel; each writes into its own workdir)
# ---------------------------------------------------------------------------
# Claude caches a setup script only when it finishes in roughly five minutes,
# so independent network fetches run concurrently and the install step waits.
# Each whole worker has a four-minute deadline, including retries and local
# verification/extraction, with five seconds to terminate unresponsive children.
OP_PINNED_VERSION="2.39.0"
# Publication hook tools: lefthook pre-commit runs both, and a commit fails with
# exit 127 when either is missing. mise.toml holds the versions for every host;
# the fetch worker above holds the verified archive digests and refuses the rest.
# A tool without a pin reads "unpinned", which no installed version equals.
mise_pin() {
  local pin
  pin="$(sed -nE "s/^$1 = \"([0-9]+\.[0-9]+\.[0-9]+)\"$/\1/p" mise.toml 2>/dev/null || true)"
  printf '%s' "${pin:-unpinned}"
}
TYPOS_PINNED_VERSION="$(mise_pin typos)"
GITLEAKS_PINNED_VERSION="$(mise_pin gitleaks)"
# Last whitespace-separated token of a tool's first version line, without a
# leading "v". A probe that is absent, hangs, prints nothing or exits non-zero
# yields "": a failing command is never read as a version, whatever it printed.
tool_version() {
  local out status=0
  out="$("${gnu_timeout}" --kill-after=1s 5s "$@" 2>/dev/null)" || status=$?
  [ "${status}" -eq 0 ] || return 0
  out="${out%%$'\n'*}"
  out="${out##* }"
  printf '%s' "${out#v}"
}

need_bun=0
if ! command -v bun >/dev/null 2>&1 || [ "$("${gnu_timeout}" --kill-after=1s 5s bun --version 2>/dev/null)" != "${BUN_VERSION}" ]; then
  need_bun=1
fi

need_node=0
if ! command -v node >/dev/null 2>&1 || [ "$("${gnu_timeout}" --kill-after=1s 5s node --version 2>/dev/null | sed 's/^v//')" != "${NODE_VERSION}" ]; then
  need_node=1
fi

need_typos=0
if ! command -v typos >/dev/null 2>&1 || [ "$(tool_version typos --version)" != "${TYPOS_PINNED_VERSION}" ]; then
  need_typos=1
fi

need_gitleaks=0
if ! command -v gitleaks >/dev/null 2>&1 || [ "$(tool_version gitleaks version)" != "${GITLEAKS_PINNED_VERSION}" ]; then
  need_gitleaks=1
fi

if [ "${need_bun}" = "1" ]; then
  log "fetching bun ${BUN_VERSION}"
  "${gnu_timeout}" --kill-after=5s 240s bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh" --fetch-worker bun "${run_dir}" "${BUN_VERSION}" & pids+=("$!:bun")
fi
if [ "${need_node}" = "1" ]; then
  log "fetching node ${NODE_VERSION}"
  "${gnu_timeout}" --kill-after=5s 240s bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh" --fetch-worker node "${run_dir}" "${NODE_VERSION}" & pids+=("$!:node")
fi
need_coverage_node=0
coverage_nvm_bin_dir="${NVM_DIR:-${HOME}/.nvm}/versions/node/v${COVERAGE_NODE_VERSION}/bin"
if [ -n "${COVERAGE_NODE_VERSION}" ] && [ "${COVERAGE_NODE_VERSION}" != "${NODE_VERSION}" ] && [ "$(tool_version "${COVERAGE_NODE_BIN_DIR}/node" --version)" != "${COVERAGE_NODE_VERSION}" ]; then
  if [ "$(tool_version "${coverage_nvm_bin_dir}/node" --version)" = "${COVERAGE_NODE_VERSION}" ]; then
    COVERAGE_NODE_BIN_DIR="${coverage_nvm_bin_dir}"
  else
    need_coverage_node=1
    log "fetching coverage Node ${COVERAGE_NODE_VERSION}"
    "${gnu_timeout}" --kill-after=5s 240s bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh" --fetch-worker coverage-node "${run_dir}" "${COVERAGE_NODE_VERSION}" & pids+=("$!:coverage-node")
  fi
fi
if [ "${BEEP_CLOUD_SKIP_OP:-0}" != "1" ]; then
  log "fetching 1Password CLI ${OP_PINNED_VERSION}"
  "${gnu_timeout}" --kill-after=5s 240s bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh" --fetch-worker op "${run_dir}" "${OP_PINNED_VERSION}" & pids+=("$!:op")
fi

if [ "${need_typos}" = "1" ]; then
  log "fetching typos ${TYPOS_PINNED_VERSION}"
  "${gnu_timeout}" --kill-after=5s 240s bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh" --fetch-worker typos "${run_dir}" "${TYPOS_PINNED_VERSION}" & pids+=("$!:typos")
fi
if [ "${need_gitleaks}" = "1" ]; then
  log "fetching gitleaks ${GITLEAKS_PINNED_VERSION}"
  "${gnu_timeout}" --kill-after=5s 240s bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh" --fetch-worker gitleaks "${run_dir}" "${GITLEAKS_PINNED_VERSION}" & pids+=("$!:gitleaks")
fi

# Optional workers never decide the exit status; their failures are warnings.
is_optional() { case "$1" in coverage-node|op|typos|gitleaks) return 0 ;; *) return 1 ;; esac; }

op_ok=1
typos_ok=1
gitleaks_ok=1
node_ok=1
node_cause=""
coverage_node_ok=1
denied_hosts=""
# Stable configuration-error exit, before any toolchain or dependency change.
exit_denied() {
  printf "[beep-cloud:%s] ERROR: required download host denied: %s; remedy: add %s to the environment's allowed domains (docs/runbooks/cloud-environments.md).\n" \
    "${VENDOR}" "${denied_hosts}" "${denied_hosts}" >&2
  exit 78
}
bun_failed=0
# Wait every required worker (each is bounded by its own timeout) so a Bun
# failure cannot hide a denial another required worker reports later. Once Bun
# has failed, the run is fatal, so the optional workers are not awaited: the
# EXIT trap cancels them.
for entry in "${pids[@]:-}"; do
  [ -n "${entry}" ] || continue
  pid="${entry%%:*}"; name="${entry##*:}"
  [ "${bun_failed}" = 1 ] && is_optional "${name}" && continue
  worker_status=0
  wait "${pid}" || worker_status=$?
  if [ "${worker_status}" -ne 0 ]; then
    # 78: the fetch worker found a required host denied by the network policy and
    # recorded the host curl was fetching in <worker>.denied.
    if [ "${worker_status}" -eq 78 ] && ! is_optional "${name}" && [ -s "${run_dir}/${name}.denied" ]; then
      denied_hosts="${denied_hosts:+${denied_hosts} }$(cat "${run_dir}/${name}.denied")"
      continue
    fi
    # An optional worker's denial names its host but stays a warning.
    worker_cause="download or checksum failed (exit ${worker_status})"
    if [ "${worker_status}" -eq 78 ] && [ -s "${run_dir}/${name}.denied" ]; then
      worker_cause="download host denied: $(cat "${run_dir}/${name}.denied")"
    elif [ "${worker_status}" -eq 124 ] || [ "${worker_status}" -eq 137 ]; then
      worker_cause="download timed out (exit ${worker_status})"
    elif [ -s "${run_dir}/${name}.cause" ]; then
      worker_cause="$(cat "${run_dir}/${name}.cause")"
    fi
    case "${name}" in
      bun) bun_failed=1 ;;
      node) node_ok=0; node_cause="${worker_cause}"; warn "Node ${NODE_VERSION} provisioning failed: ${node_cause}." ;;
      coverage-node) coverage_node_ok=0; warn "Coverage Node ${COVERAGE_NODE_VERSION} provisioning failed: ${worker_cause}." ;;
      op) op_ok=0; warn "1Password CLI download or signature verification failed; skipping op (op-backed secret runs unavailable)." ;;
      typos) typos_ok=0; warn "typos ${TYPOS_PINNED_VERSION} ${worker_cause}; not installed." ;;
      gitleaks) gitleaks_ok=0; warn "gitleaks ${GITLEAKS_PINNED_VERSION} ${worker_cause}; not installed." ;;
    esac
  fi
done
# A recorded denial takes precedence (exit 78); a Bun failure is still reported.
if [ "${bun_failed}" = 1 ]; then
  printf '[beep-cloud:%s] ERROR: bun %s download or checksum failed.\n' "${VENDOR}" "${BUN_VERSION}" >&2
fi
[ -z "${denied_hosts}" ] || exit_denied
[ "${bun_failed}" = 0 ] || exit 1

# ---------------------------------------------------------------------------
# 2. Place the toolchain
# ---------------------------------------------------------------------------
# Download jobs are settled; retain the vendor shell's foreground signal behavior
# for installation rather than deferring cancellation behind an install command.
trap - INT TERM HUP
if [ "${need_bun}" = "1" ]; then
  install -d -m 0755 "${BUN_INSTALL}/bin"
  install -m 0755 "${run_dir}/bun/bun-linux-x64/bun" "${BUN_INSTALL}/bin/bun"
  ln -sfn bun "${BUN_INSTALL}/bin/bunx"
fi
# Link only a Bun this script placed. An image that already ships the pinned
# Bun elsewhere (for example at /usr/local/bin/bun) keeps its own executable;
# linking unconditionally would replace it with a dangling symlink.
if [ -x "${BUN_INSTALL}/bin/bun" ]; then
  link_global "${BUN_INSTALL}/bin/bun" bun
  link_global "${BUN_INSTALL}/bin/bunx" bunx
fi

if [ "${need_node}" = "1" ] && [ "${node_ok}" = "1" ]; then
  case "$(cat "${run_dir}/node.mode" 2>/dev/null || true)" in
    nvm)
      export NVM_DIR="${NVM_DIR:-${HOME}/.nvm}"
      set +e
      . "${NVM_DIR}/nvm.sh"
      nvm install "${NODE_VERSION}" >/dev/null
      nvm_status=$?
      nvm alias default "${NODE_VERSION}" >/dev/null
      nvm use "${NODE_VERSION}" >/dev/null
      nvm_node="$(nvm which "${NODE_VERSION}" 2>/dev/null)"
      set -e
      # `nvm use` only changes this shell. Agent shells that never source
      # nvm.sh would fall back to the image's older Node, so resolve nvm's
      # versioned bin directory and persist and link that.
      if [ -n "${nvm_node}" ] && [ -x "${nvm_node}" ]; then
        NODE_BIN_DIR="$(dirname "${nvm_node}")"
      else
        node_ok=0
        node_cause="nvm did not yield a Node ${NODE_VERSION} binary (nvm install exit ${nvm_status})"
        warn "${node_cause}."
      fi
      ;;
    tarball)
      rm -rf "${NODE_PREFIX}"
      install -d -m 0755 "${NODE_PREFIX}"
      tar -xJf "${run_dir}/node/node.tar.xz" -C "${NODE_PREFIX}" --strip-components=1
      ;;
  esac
  if [ "${node_ok}" = "1" ] && [ -x "${NODE_BIN_DIR}/node" ]; then
    export PATH="${NODE_BIN_DIR}:${PATH}"
    link_global "${NODE_BIN_DIR}/node" node
    link_global "${NODE_BIN_DIR}/npm" npm
    link_global "${NODE_BIN_DIR}/npx" npx
  fi
fi

if [ "${node_ok}" = "1" ]; then
  node_found="$(tool_version node --version)"
  if [ "${node_found}" != "${NODE_VERSION}" ]; then
    node_ok=0
    node_cause="$(command -v node || echo 'no node on PATH') reports version ${node_found:-unknown}"
  fi
fi
if [ "${node_ok}" != "1" ]; then
  die "Node ${NODE_VERSION} is required; refusing to continue with an unverified or older runtime. Cause: ${node_cause}."
fi

if [ "${need_coverage_node}" = "1" ] && [ "${coverage_node_ok}" = "1" ]; then
  if ! { install -d -m 0755 "${COVERAGE_NODE_PREFIX}" &&
    tar -xJf "${run_dir}/coverage-node/node.tar.xz" -C "${COVERAGE_NODE_PREFIX}" --strip-components=1; }; then
    warn "Could not place coverage Node ${COVERAGE_NODE_VERSION}."
  fi
fi
if [ -n "${COVERAGE_NODE_VERSION}" ]; then
  if [ "${COVERAGE_NODE_VERSION}" = "${NODE_VERSION}" ]; then
    COVERAGE_NODE_BIN_DIR="$(dirname "$(command -v node)")"
  fi
  if [ "$(tool_version "${COVERAGE_NODE_BIN_DIR}/node" --version)" = "${COVERAGE_NODE_VERSION}" ]; then
    log "coverage Node ${COVERAGE_NODE_VERSION}: prepend ${COVERAGE_NODE_BIN_DIR} to PATH for coverage"
  else
    warn "Coverage will refuse until Node ${COVERAGE_NODE_VERSION} is first on PATH."
  fi
fi

op_path=""
if [ "${op_ok}" = "1" ] && [ -f "${run_dir}/op.verified" ]; then
  op_work="${run_dir}/op"
  if [ -w /usr/local/bin ]; then
    install -m 0755 "${op_work}/op" /usr/local/bin/op
    op_path=/usr/local/bin/op
  elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
    sudo -n install -m 0755 "${op_work}/op" /usr/local/bin/op
    op_path=/usr/local/bin/op
  else
    install -m 0755 "${op_work}/op" "${BUN_INSTALL}/bin/op"
    op_path="${BUN_INSTALL}/bin/op"
  fi
fi

# Publication hook tools land beside bun (already on the persisted PATH). Every
# step is checked explicitly: an optional tool never aborts core preparation,
# whatever errexit context the caller is in. The new bytes are staged in a
# private directory on the destination filesystem and renamed in one step, so a
# failed or interrupted install leaves the previous binary intact.
publish_stage_dir=""
publish_leftovers=()
# Removes the current staging directory; on failure keeps its path for the EXIT trap's
# retry and names it, instead of aborting under errexit.
discard_publish_stage() {
  local tool="$1"
  if ! rm -rf -- "${publish_stage_dir}"; then
    warn "${tool}: could not remove staging directory ${publish_stage_dir}; retrying at exit."
    publish_leftovers+=("${publish_stage_dir}")
  fi
  publish_stage_dir=""
}
install_publish_tool() {
  local tool="$1" needed="$2" fetched_ok="$3" dest="${BUN_INSTALL}/bin"
  local staged
  if [ "${needed}" != "1" ] || [ "${fetched_ok}" != "1" ] || [ ! -f "${run_dir}/${tool}/${tool}" ]; then
    return 0
  fi
  if ! install -d -m 0755 "${dest}"; then
    warn "${tool}: cannot create ${dest}; not installed."
    return 0
  fi
  # Keep allocation and path reporting together even on a process-group signal.
  # The main shell handles the signal after assigning the directory to clean up.
  if ! publish_stage_dir="$(trap '' INT TERM HUP; exec mktemp -d "${dest}/.${tool}.XXXXXX")"; then
    warn "${tool}: cannot stage in ${dest}; not installed."
    return 0
  fi
  staged="${publish_stage_dir}/${tool}"
  if ! install -m 0755 "${run_dir}/${tool}/${tool}" "${staged}"; then
    warn "${tool}: copy into ${dest} failed; previous binary, if any, kept."
    discard_publish_stage "${tool}"
    return 0
  fi
  # -T: the target is the exact file path. A directory at that path is refused
  # instead of receiving the staged file inside it; a symlink there (even one to
  # a directory) is itself replaced, and its referent is left untouched.
  if ! mv -fT -- "${staged}" "${dest}/${tool}"; then
    warn "${tool}: rename into ${dest} failed; previous binary, if any, kept."
    discard_publish_stage "${tool}"
    return 0
  fi
  discard_publish_stage "${tool}"
  if ! link_global "${dest}/${tool}" "${tool}"; then
    warn "${tool}: installed in ${dest}, but the global link failed."
  fi
}
trap 'cancel_bootstrap 130' INT
trap 'cancel_bootstrap 143' TERM
trap 'cancel_bootstrap 129' HUP
install_publish_tool typos "${need_typos}" "${typos_ok}"
install_publish_tool gitleaks "${need_gitleaks}" "${gitleaks_ok}"
trap - INT TERM HUP

persist_path

# ---------------------------------------------------------------------------
# 3. Workspace dependencies (lockfile-keyed, so a resumed VM skips it)
# ---------------------------------------------------------------------------
# --ignore-scripts skips the root lifecycle scripts and those of the three
# packages in trustedDependencies (esbuild, lefthook, workerd). Those three only
# check or shortcut the platform binary that is installed beside them, so
# nothing dependency-side is lost. The root postinstall (`lefthook install` +
# GHA-runner prep) is not needed to build or run anything here, and lefthook
# fails whenever the vendor overrides git core.hooksPath. The one root script
# that matters, `prepare` (the Effect tsgo patch), runs explicitly below.
# Two stamps, because a cached VM can resume on a newer commit that changes one
# without the other: the install stamp is keyed on bun.lock, the prepare stamp
# on everything `bun run prepare` reads (the script text in package.json, the
# prune command source, and the lockfile that pins the tsgo and TypeScript versions).
lock_stamp="node_modules/.beep-cloud-bootstrap.lock.sha256"
prepare_stamp="node_modules/.beep-cloud-bootstrap.prepare.sha256"
lock_hash="$(sha256sum bun.lock | cut -d' ' -f1)"
prepare_hash="$(cat bun.lock package.json packages/tooling/tool/cli/src/commands/Toolchain/Toolchain.prune.ts | sha256sum | cut -d' ' -f1)"
need_install=1
need_prepare=1
if [ -d node_modules ] && [ "$(cat "${lock_stamp}" 2>/dev/null || true)" = "${lock_hash}" ]; then
  need_install=0
  if [ "$(cat "${prepare_stamp}" 2>/dev/null || true)" = "${prepare_hash}" ]; then
    need_prepare=0
  fi
fi
# Invalidate each stamp before the work it describes starts. A stamp left over
# from commit A would otherwise survive a failed or interrupted run on commit B
# and vouch for the half-changed tree once the checkout returns to A. An install
# also replaces the patched compiler, so it invalidates both.
if [ "${need_install}" = "1" ]; then
  rm -f "${lock_stamp}" "${prepare_stamp}"
elif [ "${need_prepare}" = "1" ]; then
  rm -f "${prepare_stamp}"
fi

if [ "${need_install}" = "0" ]; then
  log "dependencies already match bun.lock; skipping install"
else
  install_attempts=3
  attempt=1
  while :; do
    if bun install --frozen-lockfile --ignore-scripts; then
      break
    fi
    if [ "${attempt}" -ge "${install_attempts}" ]; then
      die "bun install --frozen-lockfile failed after ${install_attempts} attempts (on Claude cloud check the environment's Custom allowlist carries buf.build and cdn.sheetjs.com; see docs/runbooks/cloud-environments.md)."
    fi
    warn "bun install failed (attempt ${attempt}/${install_attempts}); retrying in $((attempt * 15))s"
    sleep $((attempt * 15))
    attempt=$((attempt + 1))
  done
  printf '%s' "${lock_hash}" > "${lock_stamp}"
fi

if [ "${need_prepare}" = "0" ]; then
  log "tsgo patch already matches its inputs; skipping prepare"
else
  bun run prepare
  printf '%s' "${prepare_hash}" > "${prepare_stamp}"
fi

# ---------------------------------------------------------------------------
# 4. Optional steps (bounded, never fatal, after all required work)
# ---------------------------------------------------------------------------
# portless: dev servers run only through portless-wrapped package scripts and it
# is not a workspace dependency, so it has to be on PATH.
if ! command -v portless >/dev/null 2>&1; then
  optional_status=0
  run_optional 60s bun add -g portless >/dev/null 2>&1 || optional_status=$?
  if [ "${optional_status}" -ne 0 ]; then
    warn "portless install $(optional_failure "${optional_status}"); dev servers will not start until it is on PATH."
  fi
fi
if [ -x "${BUN_INSTALL}/bin/portless" ] && ! link_global "${BUN_INSTALL}/bin/portless" portless; then
  warn "portless: installed in ${BUN_INSTALL}/bin, but the global link failed."
fi

# Commit-message overlay (refs/notes/history).
# Adds the notes fetch refspec and display ref to this clone's config (each only
# when absent) and fetches the ref, so `git log` shows the corrected messages.
# Idempotent and never fatal: a VM without the ref or the network still boots.
optional_status=0
run_optional 60s bun run beep history notes sync || optional_status=$?
if [ "${optional_status}" -ne 0 ]; then
  warn "history notes sync $(optional_failure "${optional_status}"); git log will not show refs/notes/history until it runs."
fi

op_version=missing
if [ -n "${op_path}" ]; then
  op_version="$(tool_version "${op_path}" --version)"
fi
# Publication readiness is re-read from PATH, so a failed fetch, a refused
# checksum or a wrong version is reported here instead of a false ready.
portless_version="$(tool_version portless --version)"
typos_version="$(tool_version typos --version)"
gitleaks_version="$(tool_version gitleaks version)"
publish_missing=""
[ "${typos_version}" = "${TYPOS_PINNED_VERSION}" ] || publish_missing="typos ${TYPOS_PINNED_VERSION}"
[ "${gitleaks_version}" = "${GITLEAKS_PINNED_VERSION}" ] || publish_missing="${publish_missing:+${publish_missing}, }gitleaks ${GITLEAKS_PINNED_VERSION}"
log "ready: bun $(bun --version), node $(node --version 2>/dev/null || echo missing), portless ${portless_version:-missing}, op ${op_version:-missing}, typos ${typos_version:-missing}, gitleaks ${gitleaks_version:-missing}"
if [ -n "${publish_missing}" ]; then
  warn "publication tools: NOT ready (missing ${publish_missing}); lefthook pre-commit will fail until they are on PATH."
else
  log "publication tools: ready (typos ${typos_version}, gitleaks ${gitleaks_version})"
fi
