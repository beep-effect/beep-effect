import { coverageNodeVersion } from "@beep/repo-cli/test/Quality";
import { it } from "@beep/test-runner";
import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as R from "effect/Record";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

// Hermetic denied-host proof for scripts/cloud/bootstrap.sh (cloud-agent-readiness
// D2/D42). Every download tool is a stub on a fixture PATH, HOME and the cache
// live in a scoped temp directory, and `ln` is stubbed so link_global can never
// touch /usr/local/bin even when the runner is root. No request leaves the host.

// Delegates to the real timeout, except that a named fetch worker reports a
// deadline expiry (exit 124) at once, so the attribution path runs in ms.
const timeoutStub = `#!/bin/sh
real=/usr/bin/gnutimeout
[ -x "$real" ] || real=/usr/bin/timeout
if [ -n "$FIXTURE_TIMEOUT_KIND" ]; then
  case " $* " in *"--fetch-worker $FIXTURE_TIMEOUT_KIND "*) exit 124 ;; esac
fi
if [ "$FIXTURE_HANG_OPTIONAL" = 1 ]; then
  case "$*" in
    "--kill-after=5s 60s bun add -g portless"|"--kill-after=5s 60s bun run beep history notes sync")
      shift 2; exec "$real" --kill-after=1s 0.3s "$@" ;;
  esac
fi
exec "$real" "$@"
`;

const stubs = {
  curl: `#!/bin/sh
case "$*" in
  *"--connect-timeout 15 --max-time 120 --retry-max-time 120"*) ;;
  *) echo 'missing download bounds' >&2; exit 86;;
esac
output=""; url=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --output|-o) shift; output="$1" ;;
    https://*) url="$1" ;;
  esac
  shift
done
host=\${url#https://}; host=\${host%%/*}
printf 'curl %s\\n' "$host" >> "$FIXTURE/events"
case " $FIXTURE_DENY_LATE " in
  *" $host "*)
    # Deny only after the other required worker has already failed, so the
    # denial is recorded strictly later than the Bun failure.
    tries=0
    until [ -f "$FIXTURE/failed.$FIXTURE_DENY_LATE_AFTER" ]; do
      tries=$((tries + 1)); [ "$tries" -ge 500 ] && break; sleep 0.01
    done
    sleep 0.5
    printf '000 403 %s' "$url"
    echo 'curl: (56) CONNECT tunnel failed, response 403' >&2
    exit 56
    ;;
esac
case " $FIXTURE_DENY " in
  *" $host "*)
    printf '000 403 %s' "$url"
    echo 'curl: (56) CONNECT tunnel failed, response 403' >&2
    exit 56
    ;;
esac
case " $FIXTURE_REDIRECT_DENY " in
  *" $host "*)
    # The caller's host answered with a redirect; the proxy refused the hop.
    printf '000 403 https://release-assets.fixture.test/asset'
    echo 'curl: (56) CONNECT tunnel failed, response 403' >&2
    exit 56
    ;;
esac
case " $FIXTURE_PROXY_DOWN " in
  *" $host "*) printf '000 000 %s' "$url"; echo 'curl: (5) Could not resolve proxy' >&2; exit 5 ;;
esac
case " $FIXTURE_ORIGIN_403 " in
  *" $host "*) printf '403 200 %s' "$url"; echo 'curl: (22) The requested URL returned error: 403' >&2; exit 22 ;;
esac
case " $FIXTURE_UNRESOLVED " in
  *" $host "*) printf '000 000 %s' "$url"; echo "curl: (6) Could not resolve host: $host" >&2; exit 6 ;;
esac
case " $FIXTURE_UNREACHABLE " in
  *" $host "*) printf '000 000 %s' "$url"; echo 'curl: (7) Failed to connect' >&2; exit 7 ;;
esac
case " $FIXTURE_MISSING " in
  *" $host "*)
    # Order a mixed failure deterministically: let the other worker record its
    # denial before this one fails (bounded, so a regression cannot hang).
    if [ -n "$FIXTURE_FAIL_AFTER_DENIAL" ]; then
      tries=0
      until ls "$FIXTURE"/cache/beep/cloud-bootstrap/run.*/"$FIXTURE_FAIL_AFTER_DENIAL".denied >/dev/null 2>&1; do
        tries=$((tries + 1)); [ "$tries" -ge 500 ] && break; sleep 0.01
      done
    fi
    : > "$FIXTURE/failed.$host"
    printf '404 000 %s' "$url"; echo 'curl: (22) The requested URL returned error: 404' >&2; exit 22 ;;
esac
case "$url" in
  *crate-ci/typos/*|*gitleaks/gitleaks/*)
    tool=gitleaks; case "$url" in *crate-ci/typos/*) tool=typos ;; esac
    printf 'fetch %s\\n' "$url" >> "$FIXTURE/events"
    case " $FIXTURE_TOOL_404 " in
      *" $tool "*) printf '404 000 %s' "$url"; echo 'curl: (22) The requested URL returned error: 404' >&2; exit 22 ;;
    esac
    cp "$FIXTURE/$tool.tar.gz" "$output"
    printf '200 200 %s' "$url"
    exit 0
    ;;
esac
case "$url" in
  *index.tab)
    for directory in "$FIXTURE"/node-src/node-v*-linux-x64; do
      version=\${directory##*/node-}; printf '%s\\t2026-01-01\\n' "\${version%-linux-x64}"
    done > "$output"
    ;;
  *.tar.xz)
    version=\${url%/node-v*-linux-x64.tar.xz}; version=\${version##*/v}
    tar -cJf "$output" -C "$FIXTURE/node-src" "node-v$version-linux-x64"
    cp "$output" "$FIXTURE/node-$version.tar.xz"
    ;;
  *SHASUMS256.txt)
    version=\${url%/SHASUMS256.txt}; version=\${version##*/v}
    if [ -n "$FIXTURE_BAD_SUM" ]; then sum=$(printf '0%.0s' $(seq 64)); else sum=$(sha256sum "$FIXTURE/node-$version.tar.xz" | cut -d' ' -f1); fi
    printf '%s  node-v%s-linux-x64.tar.xz\\n' "$sum" "$version" > "$output"
    ;;
  *) exit 22 ;;
esac
printf '200 200 %s' "$url"
`,
  bun: `#!/bin/sh
case "$1" in
  --version) if [ "$FIXTURE_BUN" = pinned ]; then cat .bun-version; else printf '0.0.0\\n'; fi ;;
  install) printf 'bun-install\\n' >> "$FIXTURE/events"; mkdir -p node_modules; [ "$FIXTURE_BUN_FAIL" != install ] || exit 1 ;;
  add)
    printf 'bun-add\\n' >> "$FIXTURE/events"
    case "$FIXTURE_HANG_OPTIONAL" in
      1) exec sleep 20 ;;
      term)
        exec 9> "$FIXTURE/optional.lock"
        flock 9
        sleep 60 &
        printf '%s %s' "$$" "$!" > "$FIXTURE/optional.pids"
        kill -TERM "$FIXTURE_BOOTSTRAP_PID"
        wait
        ;;
    esac
    exit 1
    ;;
  run)
    printf 'bun-run-%s\\n' "$2" >> "$FIXTURE/events"
    [ "$FIXTURE_BUN_FAIL" != "$2" ] || exit 1
    case "$FIXTURE_HANG_OPTIONAL:$*" in 1:*"history notes sync") exec sleep 20 ;; esac
    ;;
esac
`,
  node: `#!/bin/sh
if [ "$FIXTURE_NODE" = pinned ]; then printf 'v%s\\n' "$(cat .nvmrc)"; else printf 'v0.0.0\\n'; fi
`,
  sleep: `#!/bin/sh
case "$1" in 15|30) exit 0 ;; esac
exec /usr/bin/sleep "$@"
`,
  ln: `#!/bin/sh
printf 'ln %s\\n' "$*" >> "$FIXTURE/events"
if [ -n "$FIXTURE_LN_FAIL" ]; then
  case "$*" in *"/$FIXTURE_LN_FAIL "*) echo 'ln: failed to create symbolic link' >&2; exit 1 ;; esac
fi
`,
  mktemp: `#!/bin/sh
case "$FIXTURE_MKTEMP_FAIL:$*" in
  term:*"/.bun/bin/.typos."*)
    stage=$(/usr/bin/mktemp "$@") || exit "$?"
    kill -TERM "$FIXTURE_BOOTSTRAP_PID"
    printf '%s\\n' "$stage"
    exit 0
    ;;
esac
exec /usr/bin/mktemp "$@"
`,
  // Fault injection for the publication-tool install path; anything not named
  // by the scenario runs the real tool. "copy" writes partial bytes to its
  // destination first, so a non-staged install would corrupt the old binary.
  install: `#!/bin/sh
for arg in "$@"; do last="$arg"; done
case "$FIXTURE_INSTALL_FAIL" in
  dir) case " $* " in *" -d "*"/.bun/bin "*) echo 'install: cannot create directory' >&2; exit 1 ;; esac ;;
  copy) case "$*" in *"/typos/typos "*) printf 'PARTIAL' > "$last"; echo 'install: write error' >&2; exit 1 ;; esac ;;
esac
exec /usr/bin/install "$@"
`,
  rm: `#!/bin/sh
if [ "$FIXTURE_RM_FAIL" = staged ]; then
  case "$*" in *"/.bun/bin/.typos."*) echo 'rm: cannot remove' >&2; exit 1 ;; esac
fi
exec /usr/bin/rm "$@"
`,
  mv: `#!/bin/sh
case "$FIXTURE_MV_FAIL" in
  typos) case "$*" in *"/.bun/bin/typos"*) echo 'mv: cannot move' >&2; exit 1 ;; esac ;;
  # Interrupt the bootstrap shell (this stub's parent) at the rename itself.
  term) case "$*" in *"/.bun/bin/typos"*) kill -TERM "$PPID"; exit 1 ;; esac ;;
esac
exec /usr/bin/mv "$@"
`,
  tar: `#!/bin/sh
case "$*" in *typos.tar.gz*|*gitleaks.tar.gz*) printf 'tar %s\\n' "$*" >> "$FIXTURE/events" ;; esac
exec /usr/bin/tar "$@"
`,
  // No sudo by default. With FIXTURE_SUDO=capable it answers `sudo -n true` and
  // re-dispatches `sudo -n ln ...` to the ln stub above, so link_global reaches
  // the same stubbed ln whether /usr/local/bin is writable (a root runner) or
  // not (a non-root runner). Nothing is ever run with real privilege.
  sudo: `#!/bin/sh
[ "$FIXTURE_SUDO" = capable ] || exit 1
[ "$1" = -n ] && shift
case "$1" in
  true) exit 0 ;;
  ln) shift; exec "$FIXTURE/bin/ln" "$@" ;;
  *) echo "sudo stub: unexpected $1" >&2; exit 1 ;;
esac
`,
  // Pre-existing publication tools: pinned unless the scenario marks them stale.
  typos: `#!/bin/sh
v=$(cat "$FIXTURE/typos.version"); [ "\${FIXTURE_TYPOS:-pinned}" = stale ] && v=0.0.1
printf 'typos-cli %s\\n' "$v"
[ "\${FIXTURE_TYPOS:-pinned}" != failing ] || exit 3
`,
  gitleaks: `#!/bin/sh
v=$(cat "$FIXTURE/gitleaks.version"); [ "\${FIXTURE_GITLEAKS:-pinned}" = stale ] && v=0.0.1
printf '%s\\n' "$v"
[ "\${FIXTURE_GITLEAKS:-pinned}" != failing ] || exit 3
`,
  timeout: timeoutStub,
  gnutimeout: timeoutStub,
  uname: '#!/bin/sh\ncase "$1" in -s) echo Linux;; -m) echo x86_64;; esac\n',
} as const;

type Scenario = {
  readonly bun: "pinned" | "stale";
  readonly node: "pinned" | "stale";
  readonly deny?: string;
  readonly unresolved?: string;
  readonly missing?: string;
  readonly failAfterDenial?: string;
  readonly denyLate?: string;
  readonly denyLateAfter?: string;
  readonly redirectDeny?: string;
  readonly proxyDown?: string;
  readonly origin403?: string;
  readonly unreachable?: string;
  readonly proxy?: string;
  readonly badSum?: "1";
  // "failing" prints the pinned version but exits non-zero.
  readonly typos?: "pinned" | "stale" | "failing";
  readonly gitleaks?: "pinned" | "stale" | "failing";
  readonly tool404?: string;
  readonly timeoutKind?: string;
  readonly hangOptional?: "1" | "term";
  readonly bunFail?: "install" | "prepare";
  readonly installFail?: "dir" | "copy";
  readonly mvFail?: "typos" | "term";
  readonly mktempFail?: "term";
  readonly lnFail?: string;
  readonly sudo?: "capable";
  readonly rmFail?: "staged";
};

// Each scenario field becomes one stub-facing environment variable; fields a
// scenario omits stay unset, which the stubs read as empty.
const scenarioEnvKeys: { readonly [K in keyof Scenario]-?: string } = {
  bun: "FIXTURE_BUN",
  node: "FIXTURE_NODE",
  deny: "FIXTURE_DENY",
  unresolved: "FIXTURE_UNRESOLVED",
  missing: "FIXTURE_MISSING",
  failAfterDenial: "FIXTURE_FAIL_AFTER_DENIAL",
  denyLate: "FIXTURE_DENY_LATE",
  denyLateAfter: "FIXTURE_DENY_LATE_AFTER",
  redirectDeny: "FIXTURE_REDIRECT_DENY",
  proxyDown: "FIXTURE_PROXY_DOWN",
  origin403: "FIXTURE_ORIGIN_403",
  unreachable: "FIXTURE_UNREACHABLE",
  proxy: "HTTPS_PROXY",
  badSum: "FIXTURE_BAD_SUM",
  typos: "FIXTURE_TYPOS",
  gitleaks: "FIXTURE_GITLEAKS",
  tool404: "FIXTURE_TOOL_404",
  timeoutKind: "FIXTURE_TIMEOUT_KIND",
  hangOptional: "FIXTURE_HANG_OPTIONAL",
  bunFail: "FIXTURE_BUN_FAIL",
  installFail: "FIXTURE_INSTALL_FAIL",
  mvFail: "FIXTURE_MV_FAIL",
  mktempFail: "FIXTURE_MKTEMP_FAIL",
  lnFail: "FIXTURE_LN_FAIL",
  sudo: "FIXTURE_SUDO",
  rmFail: "FIXTURE_RM_FAIL",
};

const scenarioEnv = (scenario: Scenario): Record<string, string> =>
  R.fromEntries(
    A.map(
      R.toEntries(scenario as Record<keyof Scenario, string>),
      ([key, value]) => [scenarioEnvKeys[key], value] as const
    )
  );

// Expected pins, stated independently of the script under test so that a base
// script without provisioning still runs the fixture and fails on behavior.
const TYPOS_VERSION = "1.50.3";
const GITLEAKS_VERSION = "8.30.1";

// Builds the fixture release archives (each holds a stub binary that reports
// the pinned version) and, when `fixturePins` is set, rewrites only the copied
// fetch-worker digests in bootstrap.sh to those archives' hashes. The repo's
// bootstrap.sh is untouched.
const tarballScript = `set -eu
for tool in typos gitleaks; do
  v=$(cat "$tool.version")
  mkdir -p "$tool-src"
  if [ "$tool" = typos ]; then printf '#!/bin/sh\\nprintf "typos-cli %s\\\\n"\\n' "$v" > typos-src/typos; member=./typos
  else printf '#!/bin/sh\\nprintf "%s\\\\n"\\n' "$v" > gitleaks-src/gitleaks; member=gitleaks; fi
  chmod 0755 "$tool-src/$tool"
  tar -czf "$tool.tar.gz" -C "$tool-src" "$member"
  if [ "$FIXTURE_PINS" = 1 ]; then
    sum=$(sha256sum "$tool.tar.gz" | cut -d' ' -f1)
    esc=$(printf '%s' "$v" | sed 's/\\./\\\\./g')
    sed -i "s/\\($esc) sha=.\\)[0-9a-f]\\{64\\}/\\1$sum/" scripts/cloud/bootstrap.sh
  fi
done
`;

const prepareFixture = Effect.fn("CloudBootstrapDeniedHostTest.prepareFixture")(function* (
  options: { readonly fixturePins?: boolean; readonly provisionCoverageNode?: boolean } = {}
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "cloud-denied-host-" });
  const repoRoot = yield* path.fromFileUrl(new URL("../../../../../", import.meta.url));
  const bin = path.join(root, "bin");
  const home = path.join(root, "home");
  yield* fs.makeDirectory(path.join(root, "scripts/cloud"), { recursive: true });
  yield* fs.makeDirectory(bin);
  yield* fs.makeDirectory(home);
  for (const file of ["scripts/cloud/bootstrap.sh", ".bun-version", ".nvmrc", ".bun-linux-x64.sha256", "mise.toml"]) {
    yield* fs.copyFile(path.join(repoRoot, file), path.join(root, file));
  }
  // Stand-ins for the files the install and prepare stamps hash.
  yield* fs.writeFileString(path.join(root, "bun.lock"), "fixture lock\n");
  yield* fs.writeFileString(path.join(root, "package.json"), "{}\n");
  const pruneSource = path.join(root, "packages/tooling/tool/cli/src/commands/Toolchain/Toolchain.prune.ts");
  yield* fs.makeDirectory(path.dirname(pruneSource), { recursive: true });
  yield* fs.writeFileString(pruneSource, "\n");
  const readFileString1 = yield* fs.readFileString(path.join(root, ".nvmrc"));
  const nodeVersion = Str.trim(readFileString1);
  const coveragePinFile = "packages/tooling/tool/cli/src/commands/Quality/internal/CoverageEnvironment.ts";
  const coveragePinTarget = path.join(root, coveragePinFile);
  yield* fs.makeDirectory(path.dirname(coveragePinTarget), { recursive: true });
  if (options.provisionCoverageNode === true) {
    yield* fs.copyFile(path.join(repoRoot, coveragePinFile), coveragePinTarget);
    const coverageBin = path.join(root, "node-src", `node-v${coverageNodeVersion}-linux-x64`, "bin");
    yield* fs.makeDirectory(coverageBin, { recursive: true });
    yield* fs.writeFileString(path.join(coverageBin, "node"), `#!/bin/sh\nprintf 'v${coverageNodeVersion}\\n'\n`);
    yield* fs.chmod(path.join(coverageBin, "node"), 0o755);
  } else {
    yield* fs.writeFileString(coveragePinTarget, `export const coverageNodeVersion = "${nodeVersion}";\n`);
  }
  const nodeBin = path.join(root, "node-src", `node-v${nodeVersion}-linux-x64`, "bin");
  yield* fs.makeDirectory(nodeBin, { recursive: true });
  for (const name of ["node", "npm", "npx"]) {
    yield* fs.writeFileString(path.join(nodeBin, name), `#!/bin/sh\nprintf 'v${nodeVersion}\\n'\n`);
    yield* fs.chmod(path.join(nodeBin, name), 0o755);
  }
  for (const [name, source] of R.toEntries(stubs)) {
    yield* fs.writeFileString(path.join(bin, name), source);
    yield* fs.chmod(path.join(bin, name), 0o755);
  }
  yield* fs.writeFileString(path.join(root, "events"), "");
  yield* fs.writeFileString(path.join(root, "typos.version"), TYPOS_VERSION);
  yield* fs.writeFileString(path.join(root, "gitleaks.version"), GITLEAKS_VERSION);
  const archives = yield* ChildProcess.make("sh", ["-c", tarballScript], {
    cwd: root,
    env: { FIXTURE_PINS: options.fixturePins === true ? "1" : "0", PATH: "/usr/bin:/bin" },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "inherit",
  });
  const exitCode2 = yield* archives.exitCode;
  expect(exitCode2).toBe(0);
  return { root, bin, home };
});

const runBootstrap = Effect.fn("CloudBootstrapDeniedHostTest.runBootstrap")(function* (
  fixture: { readonly root: string; readonly bin: string; readonly home: string },
  scenario: Scenario,
  // A run ended by a signal has no exit code for ChildProcess to report; the
  // reporting wrapper prints the shell's status for it instead (143 for TERM).
  options: { readonly reportStatus?: boolean } = {}
) {
  const path = yield* Path.Path;
  const script = path.join(fixture.root, "scripts/cloud/bootstrap.sh");
  const [command, args] =
    options.reportStatus === true
      ? ([
          "/bin/sh",
          [
            "-c",
            `bash -c 'export FIXTURE_BOOTSTRAP_PID=$$; exec bash "$1"' bash "$1"; echo "bootstrap-status=$?" >&2`,
            "sh",
            script,
          ],
        ] as const)
      : (["bash", [script]] as const);
  const handle = yield* ChildProcess.make(command, args, {
    cwd: fixture.root,
    env: {
      BEEP_CLOUD_SKIP_OP: "1",
      BEEP_CLOUD_VENDOR: "fixture",
      FIXTURE: fixture.root,
      ...scenarioEnv(scenario),
      HOME: fixture.home,
      NVM_DIR: path.join(fixture.home, ".nvm"),
      PATH: `${fixture.bin}:/usr/bin:/bin`,
      XDG_CACHE_HOME: path.join(fixture.root, "cache"),
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = yield* Effect.all(
    [
      handle.exitCode,
      handle.stdout.pipe(Stream.decodeText, Stream.mkString),
      handle.stderr.pipe(Stream.decodeText, Stream.mkString),
    ],
    { concurrency: "unbounded" }
  );
  return { exitCode, stdout, stderr };
}, Effect.scoped);

const expectUntouched = Effect.fn("CloudBootstrapDeniedHostTest.expectUntouched")(function* (
  fixture: { readonly root: string; readonly home: string },
  stderr: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const events = yield* fs.readFileString(path.join(fixture.root, "events"));
  for (const mutation of ["bun-install", "bun-add", "bun-run-prepare", "ln "]) {
    expect(events, stderr).not.toContain(mutation);
  }
  for (const target of [
    path.join(fixture.home, ".bun"),
    path.join(fixture.home, ".local"),
    path.join(fixture.home, ".bashrc"),
    path.join(fixture.root, "node_modules"),
  ]) {
    const exists3 = yield* fs.exists(target);
    expect(exists3, target).toBe(false);
  }
  const readDirectory4 = yield* fs.readDirectory(path.join(fixture.root, "cache/beep/cloud-bootstrap"));
  expect(readDirectory4).toEqual([]);
});

const remedy = (hosts: string) =>
  `ERROR: required download host denied: ${hosts}; remedy: add ${hosts} to the environment's allowed domains (docs/runbooks/cloud-environments.md).`;

it.layer(NodeServices.layer, { timeout: "30 seconds" })("cloud bootstrap required-host denial", (it) => {
  it.effect("provisions coverage Node beside the default Node without creating an nvm default alias", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture({ provisionCoverageNode: true });
      const nvm = path.join(fixture.home, ".nvm");
      const aliasPath = path.join(nvm, "alias", "default");
      yield* fs.makeDirectory(path.dirname(aliasPath), { recursive: true });
      yield* fs.writeFileString(
        path.join(nvm, "nvm.sh"),
        'nvm() { printf "%s\\n" "$2" > "$NVM_DIR/alias/default"; }\n'
      );
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned" });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stdout).toContain(`coverage Node ${coverageNodeVersion}: prepend`);
      const coverageNodeInstalled = yield* fs.exists(
        path.join(fixture.home, ".local", `node${coverageNodeVersion}`, "bin/node")
      );
      expect(coverageNodeInstalled).toBe(true);
      const defaultAliasExists = yield* fs.exists(aliasPath);
      expect(defaultAliasExists).toBe(false);
      const defaultPin = yield* fs.readFileString(path.join(fixture.root, ".nvmrc"));
      const defaultVersion = Str.trim(defaultPin);
      expect(result.stdout).toContain(`node v${defaultVersion}`);
    })
  );

  for (const [name, scenario, cause] of [
    ["proxy denial", { deny: "nodejs.org" }, "download host denied: nodejs.org"],
    [
      "download failure",
      { missing: "nodejs.org" },
      "could not download https://nodejs.org/dist/index.tab (curl exit 22)",
    ],
  ] as const) {
    it.effect(`finishes core bootstrap after a coverage Node ${name}`, () =>
      Effect.gen(function* () {
        const fixture = yield* prepareFixture({ provisionCoverageNode: true });
        const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", ...scenario });
        expect(result.exitCode, result.stderr).toBe(0);
        expect(result.stderr).toContain(`Coverage Node ${coverageNodeVersion} provisioning failed: ${cause}.`);
        expect(result.stderr).toContain(`Coverage will refuse until Node ${coverageNodeVersion} is first on PATH.`);
        expect(result.stdout).toContain("ready: bun");
      })
    );
  }

  for (const [name, scenario, hosts] of [
    ["proxy-denied Bun host", { bun: "stale", node: "pinned", deny: "github.com" }, "github.com"],
    ["unresolvable Node host", { bun: "pinned", node: "stale", unresolved: "nodejs.org" }, "nodejs.org"],
    [
      "both required hosts proxy-denied",
      { bun: "stale", node: "stale", deny: "github.com nodejs.org" },
      "github.com nodejs.org",
    ],
  ] as const) {
    it.effect(`exits 78 naming the host before any mutation for a ${name}`, () =>
      Effect.gen(function* () {
        const fixture = yield* prepareFixture();
        const result = yield* runBootstrap(fixture, scenario);
        expect(result.exitCode, result.stderr).toBe(78);
        expect(result.stderr).toContain(remedy(hosts));
        yield* expectUntouched(fixture, result.stderr);
      })
    );
  }

  it.effect("keeps a non-denial download failure on the plain exit 1 path", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, { bun: "stale", node: "pinned", missing: "github.com" });
      expect(result.exitCode, result.stderr).toBe(1);
      expect(result.stderr).toContain("download or checksum failed");
      expect(result.stderr).not.toContain("required download host denied");
      yield* expectUntouched(fixture, result.stderr);
    })
  );

  it.effect("does not let a Bun 404 mask an already recorded Node denial", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, {
        bun: "stale",
        node: "stale",
        missing: "github.com",
        deny: "nodejs.org",
        failAfterDenial: "node",
      });
      expect(result.exitCode, result.stderr).toBe(78);
      expect(result.stderr).toContain("download or checksum failed");
      expect(result.stderr).toContain(remedy("nodejs.org"));
      yield* expectUntouched(fixture, result.stderr);
    })
  );

  it.effect("waits for a Node denial that is recorded only after Bun has failed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, {
        bun: "stale",
        node: "stale",
        missing: "github.com",
        denyLate: "nodejs.org",
        denyLateAfter: "github.com",
      });
      const exists5 = yield* fs.exists(path.join(fixture.root, "failed.github.com"));
      expect(exists5).toBe(true);
      expect(result.exitCode, result.stderr).toBe(78);
      expect(result.stderr).toContain("download or checksum failed");
      expect(result.stderr).toContain(remedy("nodejs.org"));
      yield* expectUntouched(fixture, result.stderr);
    })
  );

  it.effect("keeps a Bun denial named when Node fails without a denial", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, {
        bun: "stale",
        node: "stale",
        deny: "github.com",
        missing: "nodejs.org",
      });
      expect(result.exitCode, result.stderr).toBe(78);
      expect(result.stderr).toContain("Node");
      expect(result.stderr).toContain(remedy("github.com"));
      yield* expectUntouched(fixture, result.stderr);
    })
  );

  it.effect("keeps a Node checksum mismatch a hard non-78 failure", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "stale", badSum: "1" });
      expect(result.exitCode, result.stderr).toBe(1);
      expect(result.stderr).toContain("Node");
      expect(result.stderr).not.toContain("required download host denied");
      yield* expectUntouched(fixture, result.stderr);
    })
  );

  for (const [name, scenario, cause] of [
    [
      "a failed download",
      { missing: "nodejs.org" },
      "could not download https://nodejs.org/dist/index.tab (curl exit 22)",
    ],
    ["a checksum mismatch", { badSum: "1" }, "checksum verification failed for node-v"],
    ["a worker deadline expiry", { timeoutKind: "node" }, "download timed out (exit 124)"],
  ] as const) {
    it.effect(`names ${name} as the cause in the fatal Node error`, () =>
      Effect.gen(function* () {
        const fixture = yield* prepareFixture();
        const result = yield* runBootstrap(fixture, { bun: "pinned", node: "stale", ...scenario });
        expect(result.exitCode, result.stderr).toBe(1);
        const fatal = A.filter(Str.split("\n")(result.stderr), Str.includes("ERROR: Node"));
        expect(fatal.length, result.stderr).toBe(1);
        expect(fatal[0]).toContain(`Cause: ${cause}`);
        yield* expectUntouched(fixture, result.stderr);
      })
    );
  }

  it.effect("ends hung optional steps at their deadline and still finishes after the required work", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", hangOptional: "1" });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stderr).toContain("portless install timed out (exit 124)");
      expect(result.stderr).toContain("history notes sync timed out (exit 124)");
      expect(result.stdout).toContain("ready: bun");
      const events = yield* fs.readFileString(path.join(fixture.root, "events"));
      expect(A.filter(Str.split("\n")(events), Str.startsWith("bun-"))).toEqual([
        "bun-install",
        "bun-run-prepare",
        "bun-add",
        "bun-run-beep",
      ]);
    })
  );

  const optionalStepShell = Effect.fn("CloudBootstrapDeniedHostTest.optionalStepShell")(function* (
    root: string,
    script: string
  ) {
    const handle = yield* ChildProcess.make("bash", ["-c", script], {
      cwd: root,
      env: { PATH: "/usr/bin:/bin" },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "inherit",
    });
    return yield* handle.exitCode;
  }, Effect.scoped);
  const killLockHolders = `[ -f optional.pids ] || exit 0
for pid in $(cat optional.pids); do
  if [ "/proc/$pid/fd/9" -ef optional.lock ]; then kill -KILL "$pid"; fi
done`;

  it.effect("stops an optional command and its child when TERM cancels the bootstrap", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture();
      yield* Effect.addFinalizer(() => Effect.ignore(optionalStepShell(fixture.root, killLockHolders)));
      const result = yield* runBootstrap(
        fixture,
        { bun: "pinned", node: "pinned", hangOptional: "term" },
        { reportStatus: true }
      );
      expect(result.stderr).toContain("bootstrap-status=143");
      const pids = yield* fs.readFileString(path.join(fixture.root, "optional.pids"));
      expect(pids).toMatch(/^\d+ \d+$/);
      const lockReleased = yield* optionalStepShell(fixture.root, "flock --timeout 5 optional.lock true");
      expect(lockReleased, "the command and its child each hold the lock until they exit").toBe(0);
      const events = yield* fs.readFileString(path.join(fixture.root, "events"));
      expect(events).not.toContain("bun-run-beep");
      const runDirectories = yield* fs.readDirectory(path.join(fixture.root, "cache/beep/cloud-bootstrap"));
      expect(runDirectories).toEqual([]);
    })
  );

  for (const [step, input, redone] of [
    ["install", "bun.lock", ["bun-install", "bun-run-prepare"]],
    ["prepare", "package.json", ["bun-run-prepare"]],
  ] as const) {
    it.effect(`repeats ${step} on commit A after it failed on commit B`, () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* prepareFixture();
        const inputPath = path.join(fixture.root, input);
        const commitA = yield* fs.readFileString(inputPath);
        const first = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned" });
        expect(first.exitCode, first.stderr).toBe(0);

        yield* fs.writeFileString(inputPath, `${commitA}\n`);
        const failed = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", bunFail: step });
        expect(failed.exitCode, failed.stderr).toBe(1);

        yield* fs.writeFileString(inputPath, commitA);
        yield* fs.writeFileString(path.join(fixture.root, "events"), "");
        const rolledBack = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned" });
        expect(rolledBack.exitCode, rolledBack.stderr).toBe(0);
        const events = yield* fs.readFileString(path.join(fixture.root, "events"));
        const required = A.filter(
          Str.split("\n")(events),
          (event) => event === "bun-install" || event === "bun-run-prepare"
        );
        expect(required).toEqual(redone);
      })
    );
  }

  it.effect("names the denied redirect hop, not the caller's already allowed host", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, { bun: "stale", node: "pinned", redirectDeny: "github.com" });
      expect(result.exitCode, result.stderr).toBe(78);
      expect(result.stderr).toContain(remedy("release-assets.fixture.test"));
      expect(result.stderr).not.toContain("add github.com");
      yield* expectUntouched(fixture, result.stderr);
    })
  );

  for (const [name, scenario] of [
    ["an unresolvable egress proxy (curl 5)", { bun: "stale", node: "pinned", proxyDown: "github.com" }],
    ["an origin 403 through an open tunnel", { bun: "stale", node: "pinned", origin403: "github.com" }],
    [
      "a connect failure through a configured proxy (curl 7)",
      { bun: "stale", node: "pinned", unreachable: "github.com", proxy: "http://proxy.fixture.test:3128" },
    ],
    [
      "an unresolvable host through a configured proxy (curl 6)",
      { bun: "stale", node: "pinned", unresolved: "github.com", proxy: "http://proxy.fixture.test:3128" },
    ],
  ] as const) {
    it.effect(`does not call ${name} a host denial`, () =>
      Effect.gen(function* () {
        const fixture = yield* prepareFixture();
        const result = yield* runBootstrap(fixture, scenario);
        expect(result.exitCode, result.stderr).toBe(1);
        expect(result.stderr).toContain("download or checksum failed");
        expect(result.stderr).not.toContain("required download host denied");
        yield* expectUntouched(fixture, result.stderr);
      })
    );
  }

  it.effect("invalidates cached preparation before reinstall can stop at stamp cleanup", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture();
      const first = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned" });
      expect(first.exitCode, first.stderr).toBe(0);
      const prepareStamp = path.join(fixture.root, "node_modules/.beep-cloud-bootstrap.prepare.sha256");
      const preparedBeforeReinstall = yield* fs.exists(prepareStamp);
      expect(preparedBeforeReinstall).toBe(true);
      // A cache may retain preparation while its install stamp is missing.
      yield* fs.remove(path.join(fixture.root, "node_modules/.beep-cloud-bootstrap.lock.sha256"));
      yield* fs.writeFileString(path.join(fixture.root, "events"), "");
      // Fail only a late invalidation, after the fake installer replaced the
      // compiler. An early invalidation succeeds; no real installer runs.
      yield* fs.writeFileString(
        path.join(fixture.bin, "rm"),
        `#!/bin/sh
case "$*" in
  *".beep-cloud-bootstrap.prepare.sha256"*)
    if grep -qx 'bun-install' "$FIXTURE/events"; then
      echo 'fixture: preparation invalidated after reinstall' >&2
      exit 95
    fi
    ;;
esac
exec /usr/bin/rm "$@"
`
      );
      const second = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned" });
      expect(second.exitCode, second.stderr).toBe(0);
      const events = yield* fs.readFileString(path.join(fixture.root, "events"));
      expect(events).toContain("bun-install");
      expect(events).toContain("bun-run-prepare");
      const preparedAfterReinstall = yield* fs.exists(prepareStamp);
      expect(preparedAfterReinstall).toBe(true);
    })
  );

  it.effect("continues through install on an allowed host and is a no-op on re-run", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture();
      const first = yield* runBootstrap(fixture, { bun: "pinned", node: "stale" });
      expect(first.exitCode, first.stderr).toBe(0);
      expect(first.stdout).toContain("ready: bun");
      const argument = Str.split("\n");
      const readFileString2 = yield* fs.readFileString(path.join(fixture.root, "events"));
      const events = A.filter(argument(readFileString2), Str.isNonEmpty);
      expect(events).toContain("curl nodejs.org");
      expect(events).toContain("bun-install");
      expect(events).toContain("bun-run-prepare");
      expect(A.some(events, Str.startsWith("curl github.com"))).toBe(false);
      const exists6 = yield* fs.exists(path.join(fixture.root, "node_modules/.beep-cloud-bootstrap.lock.sha256"));
      expect(exists6).toBe(true);

      yield* fs.writeFileString(path.join(fixture.root, "events"), "");
      const second = yield* runBootstrap(fixture, { bun: "pinned", node: "stale" });
      expect(second.exitCode, second.stderr).toBe(0);
      expect(second.stdout).toContain("dependencies already match bun.lock; skipping install");
      const rerun = yield* fs.readFileString(path.join(fixture.root, "events"));
      expect(rerun).not.toContain("curl ");
      expect(rerun).not.toContain("bun-install");
    })
  );
});

it.layer(NodeServices.layer, { timeout: "30 seconds" })("cloud bootstrap publication hook tools", (it) => {
  const readEvents = Effect.fn("CloudBootstrapDeniedHostTest.readEvents")(function* (root: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.readFileString(path.join(root, "events"));
  });

  it.effect("fetches nothing and reports ready when the pinned tools are already on PATH", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned" });
      expect(result.exitCode, result.stderr).toBe(0);
      const readEvents7 = yield* readEvents(fixture.root);
      expect(readEvents7).not.toContain("fetch ");
      expect(result.stdout).toContain(
        `publication tools: ready (typos ${TYPOS_VERSION}, gitleaks ${GITLEAKS_VERSION})`
      );
    })
  );

  it.effect("refuses readiness when a tool prints the pinned version but exits non-zero", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture();
      // The probe fails, so the tool counts as missing and is re-fetched; the
      // fetch then 404s, leaving only the failing binary on PATH.
      const result = yield* runBootstrap(fixture, {
        bun: "pinned",
        node: "pinned",
        typos: "failing",
        tool404: "typos",
      });
      expect(result.exitCode, result.stderr).toBe(0);
      const readEvents8 = yield* readEvents(fixture.root);
      expect(readEvents8).toContain("fetch https://github.com/crate-ci/typos/");
      expect(result.stderr).toMatch(/typos \S+ download or checksum failed \(exit 22\); not installed\./);
      expect(result.stdout).toContain("typos missing");
      expect(result.stderr).toContain(`publication tools: NOT ready (missing typos ${TYPOS_VERSION})`);
      expect(result.stdout).not.toContain("publication tools: ready");
    })
  );

  it.effect("refuses to fetch a hook scanner that mise.toml does not pin", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture({ fixturePins: true });
      yield* fs.writeFileString(path.join(fixture.root, "mise.toml"), `[tools]\ngitleaks = "${GITLEAKS_VERSION}"\n`);
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned" });
      const events = yield* fs.readFileString(path.join(fixture.root, "events"));
      expect(events).not.toContain("crate-ci/typos");
      expect(result.stderr).toContain("publication tools: NOT ready (missing typos unpinned)");
    })
  );

  it.effect("acquires stale typos and gitleaks from the pinned release URLs, installs them, then no-ops", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture({ fixturePins: true });
      const typosVersion = TYPOS_VERSION;
      const gitleaksVersion = GITLEAKS_VERSION;
      const first = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", typos: "stale", gitleaks: "stale" });
      expect(first.exitCode, first.stderr).toBe(0);
      const events = yield* readEvents(fixture.root);
      expect(events).toContain(
        `fetch https://github.com/crate-ci/typos/releases/download/v${typosVersion}/typos-v${typosVersion}-x86_64-unknown-linux-musl.tar.gz`
      );
      expect(events).toContain(
        `fetch https://github.com/gitleaks/gitleaks/releases/download/v${gitleaksVersion}/gitleaks_${gitleaksVersion}_linux_x64.tar.gz`
      );
      for (const tool of ["typos", "gitleaks"]) {
        const exists9 = yield* fs.exists(path.join(fixture.home, ".bun/bin", tool));
        expect(exists9, tool).toBe(true);
      }
      expect(first.stdout).toContain(`publication tools: ready (typos ${typosVersion}, gitleaks ${gitleaksVersion})`);

      // The installed binaries now precede the stale stubs on PATH.
      yield* fs.writeFileString(path.join(fixture.root, "events"), "");
      const second = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", typos: "stale", gitleaks: "stale" });
      expect(second.exitCode, second.stderr).toBe(0);
      const readEvents10 = yield* readEvents(fixture.root);
      expect(readEvents10).not.toContain("fetch ");
      expect(second.stdout).toContain("publication tools: ready");
    })
  );

  it.effect("refuses an archive whose digest does not match the recorded pin", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      // Real pins against fixture archives: both digests mismatch.
      const fixture = yield* prepareFixture();
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", typos: "stale", gitleaks: "stale" });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stderr).toMatch(/typos \S+ download or checksum failed \(exit 1\); not installed\./);
      expect(result.stderr).toMatch(/gitleaks \S+ download or checksum failed \(exit 1\); not installed\./);
      expect(result.stderr).toContain("publication tools: NOT ready");
      expect(result.stdout).not.toContain("publication tools: ready");
      for (const tool of ["typos", "gitleaks"]) {
        const exists11 = yield* fs.exists(path.join(fixture.home, ".bun/bin", tool));
        expect(exists11, tool).toBe(false);
      }
    })
  );

  it.effect("names a denied host for a publication tool but keeps it a warning, not exit 78", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture({ fixturePins: true });
      const result = yield* runBootstrap(fixture, {
        bun: "pinned",
        node: "pinned",
        typos: "stale",
        deny: "github.com",
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stderr).toMatch(/typos \S+ download host denied: github\.com; not installed\./);
      expect(result.stderr).not.toContain("required download host denied");
      expect(result.stderr).toContain("publication tools: NOT ready (missing typos");
      expect(result.stdout).toContain("ready: bun");
    })
  );

  it.effect("attributes a 404 and a worker deadline expiry separately", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture({ fixturePins: true });
      const result = yield* runBootstrap(fixture, {
        bun: "pinned",
        node: "pinned",
        typos: "stale",
        gitleaks: "stale",
        tool404: "typos",
        timeoutKind: "gitleaks",
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stderr).toMatch(/typos \S+ download or checksum failed \(exit 22\); not installed\./);
      expect(result.stderr).toMatch(/gitleaks \S+ download timed out \(exit 124\); not installed\./);
      expect(result.stderr).toContain("publication tools: NOT ready (missing typos");
    })
  );

  // A previously installed, stale typos: the run must try to replace it.
  const OLD_TYPOS = "#!/bin/sh\nprintf 'typos-cli 0.0.9\\n'\n";
  const placeOldTypos = Effect.fn("CloudBootstrapDeniedHostTest.placeOldTypos")(function* (home: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.join(home, ".bun/bin"), { recursive: true });
    yield* fs.writeFileString(path.join(home, ".bun/bin/typos"), OLD_TYPOS);
    yield* fs.chmod(path.join(home, ".bun/bin/typos"), 0o755);
  });
  const expectCorePrepared = Effect.fn("CloudBootstrapDeniedHostTest.expectCorePrepared")(function* (
    fixture: { readonly root: string; readonly home: string },
    result: { readonly exitCode: number; readonly stdout: string; readonly stderr: string }
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    expect(result.exitCode, result.stderr).toBe(0);
    const events = yield* readEvents(fixture.root);
    expect(events).toContain("bun-install");
    expect(events).toContain("bun-run-prepare");
    const exists12 = yield* fs.exists(path.join(fixture.home, ".bashrc"));
    expect(exists12).toBe(true);
    expect(result.stdout).toContain("ready: bun");
  });
  const stagedLeftovers = Effect.fn("CloudBootstrapDeniedHostTest.stagedLeftovers")(function* (home: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const readDirectory13 = yield* fs.readDirectory(path.join(home, ".bun/bin"));
    return A.filter(readDirectory13, Str.startsWith(".typos."));
  });

  for (const [name, scenario, warning] of [
    ["a partial-write copy failure", { installFail: "copy" }, "typos: copy into"],
    ["a failed rename into place", { mvFail: "typos" }, "typos: rename into"],
  ] as const) {
    it.effect(`keeps the previous binary and finishes core preparation after ${name}`, () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* prepareFixture({ fixturePins: true });
        yield* placeOldTypos(fixture.home);
        const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", ...scenario });
        yield* expectCorePrepared(fixture, result);
        expect(result.stderr).toContain(warning);
        const readFileString14 = yield* fs.readFileString(path.join(fixture.home, ".bun/bin/typos"));
        expect(readFileString14).toBe(OLD_TYPOS);
        const stagedLeftovers15 = yield* stagedLeftovers(fixture.home);
        expect(stagedLeftovers15).toEqual([]);
        expect(result.stderr).toContain(`publication tools: NOT ready (missing typos ${TYPOS_VERSION})`);
      })
    );
  }

  it.effect("finishes core preparation and reports NOT ready when the tool directory cannot be created", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture({ fixturePins: true });
      const result = yield* runBootstrap(fixture, {
        bun: "pinned",
        node: "pinned",
        typos: "stale",
        installFail: "dir",
      });
      yield* expectCorePrepared(fixture, result);
      expect(result.stderr).toContain("typos: cannot create");
      expect(result.stderr).toContain(`publication tools: NOT ready (missing typos ${TYPOS_VERSION})`);
    })
  );

  it.effect("keeps an installed tool and names a failed global link without aborting", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture({ fixturePins: true });
      const result = yield* runBootstrap(fixture, {
        bun: "pinned",
        node: "pinned",
        typos: "stale",
        lnFail: "typos",
        sudo: "capable",
      });
      yield* expectCorePrepared(fixture, result);
      // The link was attempted on either branch (direct ln or sudo -n ln).
      const readEvents16 = yield* readEvents(fixture.root);
      expect(readEvents16).toMatch(/^ln -sf \S+\/\.bun\/bin\/typos \/usr\/local\/bin\/typos$/m);
      expect(result.stderr).toContain("typos: installed in");
      expect(result.stderr).toContain("but the global link failed");
      const readFileString17 = yield* fs.readFileString(path.join(fixture.home, ".bun/bin/typos"));
      expect(readFileString17).not.toBe(OLD_TYPOS);
      expect(result.stdout).toContain("publication tools: ready");
    })
  );

  it.effect("extracts verified archives without the archive's owner or mode bits", () =>
    Effect.gen(function* () {
      const fixture = yield* prepareFixture({ fixturePins: true });
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", typos: "stale", gitleaks: "stale" });
      expect(result.exitCode, result.stderr).toBe(0);
      const argument1 = Str.split("\n");
      const readEvents3 = yield* readEvents(fixture.root);
      const extractions = A.filter(argument1(readEvents3), Str.startsWith("tar -xzf"));
      expect(extractions.length).toBe(2);
      for (const line of extractions) {
        expect(line).toContain("--no-same-owner --no-same-permissions");
      }
    })
  );

  it.effect("names a staging directory it cannot remove, retries it at exit, and finishes core preparation", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture({ fixturePins: true });
      yield* placeOldTypos(fixture.home);
      const result = yield* runBootstrap(fixture, {
        bun: "pinned",
        node: "pinned",
        installFail: "copy",
        rmFail: "staged",
      });
      yield* expectCorePrepared(fixture, result);
      const leftovers = yield* stagedLeftovers(fixture.home);
      expect(leftovers.length).toBe(1);
      expect(result.stderr).toContain("typos: copy into");
      expect(result.stderr).toMatch(/typos: could not remove staging directory \S+\/\.typos\.\S+; retrying at exit\./);
      expect(result.stderr).toMatch(/WARN: could not remove staging directory \S+\/\.typos\./);
      const readFileString18 = yield* fs.readFileString(path.join(fixture.home, ".bun/bin/typos"));
      expect(readFileString18).toBe(OLD_TYPOS);
      expect(result.stderr).toContain(`publication tools: NOT ready (missing typos ${TYPOS_VERSION})`);
      // The trap's failed retry did not skip the run-directory cleanup.
      const readDirectory19 = yield* fs.readDirectory(path.join(fixture.root, "cache/beep/cloud-bootstrap"));
      expect(readDirectory19).toEqual([]);
    })
  );

  it.effect("refuses to move the tool into a directory that sits at its target path", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture({ fixturePins: true });
      const target = path.join(fixture.home, ".bun/bin/typos");
      yield* fs.makeDirectory(target, { recursive: true });
      yield* fs.writeFileString(path.join(target, "keep"), "kept\n");
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", typos: "stale" });
      yield* expectCorePrepared(fixture, result);
      expect(result.stderr).toContain("typos: rename into");
      const readDirectory20 = yield* fs.readDirectory(target);
      expect(readDirectory20).toEqual(["keep"]);
      const stagedLeftovers21 = yield* stagedLeftovers(fixture.home);
      expect(stagedLeftovers21).toEqual([]);
      expect(result.stderr).toContain(`publication tools: NOT ready (missing typos ${TYPOS_VERSION})`);
    })
  );

  it.effect("replaces a symlink to a directory at the target path without writing into that directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* prepareFixture({ fixturePins: true });
      const linkedDir = path.join(fixture.home, "linked-dir");
      yield* fs.makeDirectory(linkedDir, { recursive: true });
      yield* fs.makeDirectory(path.join(fixture.home, ".bun/bin"), { recursive: true });
      yield* fs.symlink(linkedDir, path.join(fixture.home, ".bun/bin/typos"));
      const result = yield* runBootstrap(fixture, { bun: "pinned", node: "pinned", typos: "stale" });
      yield* expectCorePrepared(fixture, result);
      const readDirectory22 = yield* fs.readDirectory(linkedDir);
      expect(readDirectory22).toEqual([]);
      const info = yield* fs.stat(path.join(fixture.home, ".bun/bin/typos"));
      expect(info.type).toBe("File");
      expect(result.stdout).toContain("publication tools: ready");
    })
  );

  for (const [boundary, scenario] of [
    ["as mktemp creates the staging path", { mktempFail: "term" }],
    ["just before the rename", { mvFail: "term" }],
  ] as const) {
    it.effect(`removes staging and keeps the old binary when interrupted ${boundary}`, () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* prepareFixture({ fixturePins: true });
        yield* placeOldTypos(fixture.home);
        const result = yield* runBootstrap(
          fixture,
          { bun: "pinned", node: "pinned", ...scenario },
          { reportStatus: true }
        );
        expect(result.stderr).toContain("bootstrap-status=143");
        expect(result.stderr).not.toContain("typos: rename into");
        const leftovers = yield* stagedLeftovers(fixture.home);
        expect(leftovers).toEqual([]);
        const installedTypos = yield* fs.readFileString(path.join(fixture.home, ".bun/bin/typos"));
        expect(installedTypos).toBe(OLD_TYPOS);
        const runDirectories = yield* fs.readDirectory(path.join(fixture.root, "cache/beep/cloud-bootstrap"));
        expect(runDirectories).toEqual([]);
      })
    );
  }
});
