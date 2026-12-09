/**
 * Effect service for `beep accounts pool` (plan, token, enroll, status).
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Os from "node:os";
import { $RepoCliId } from "@beep/identity/packages";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { AccountsError } from "./Accounts.errors.ts";
import {
  decodeAccountPoolManifestYaml,
  extractClaudeSetupToken,
  mergeT3Settings,
  parseClaudeAuthTier,
  parseOpReference,
  redactKnownSecrets,
  renderClaudePlanWrapper,
  renderCreditsAccountWrapper,
  renderGrokConsoleConfigToml,
  renderGrokcScript,
  renderGrokOpenAiConfigToml,
  renderGrokxScript,
} from "./AccountsPool.logic.ts";
import type {
  AccountPoolHostPlan,
  AccountPoolHostStatus,
  AccountPoolItemAction,
  AccountPoolManifest,
  AccountPoolPlanItem,
  ClaudeCommandStatus,
  PoolInstanceStatus,
  PoolMachineEntry,
} from "./AccountsPool.schemas.ts";

const $I = $RepoCliId.create("commands/Accounts/AccountsPool.service");

const CONNECT_TIMEOUT_SECONDS = 10;
const REMOTE_PATH_PREFIX =
  "PATH=$HOME/.local/bin:$HOME/.bun/bin:$HOME/.local/share/mise/shims:/usr/local/bin:/usr/bin:/bin:$PATH";
const URL_RE = /https:\/\/(?:[a-z0-9.-]+\.)?(?:claude\.(?:ai|com)|anthropic\.com)\/\S*oauth\/authorize\S+/;
const PROMPT_RE = /[Pp]aste code/;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\r/g;
const ANSI_TAIL = /\x1b(?:\[[0-9;?]*|\][^\x07\x1b]*\x1b?)?$/;
const ANSI_CARRY_LIMIT = 4096;

const UnknownJson = S.fromJsonString(S.Unknown);
const PrettyUnknownJson = S.fromJsonString(S.Unknown, { space: 2 });
const decodeUnknownJsonOption = S.decodeUnknownOption(UnknownJson);
const encodeUnknownJsonEffect = S.encodeUnknownEffect(UnknownJson);
const encodePrettyJsonEffect = S.encodeUnknownEffect(PrettyUnknownJson);

/**
 * Default path to the private account pool manifest.
 *
 * **Example** (Read the default manifest path)
 *
 * ```ts
 * import { DEFAULT_ACCOUNT_POOL_MANIFEST_PATH } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(DEFAULT_ACCOUNT_POOL_MANIFEST_PATH.endsWith("account-pool.yaml")) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DEFAULT_ACCOUNT_POOL_MANIFEST_PATH = `${Os.homedir()}/.config/beep/account-pool.yaml`;

const stripAnsiChunk = (carry: string, chunk: string): { readonly clean: string; readonly carry: string } => {
  const text = carry + chunk;
  return pipe(
    text,
    Str.match(ANSI_TAIL),
    O.filter((tail) => tail[0].length <= ANSI_CARRY_LIMIT),
    O.match({
      onNone: () => ({ clean: pipe(text, Str.replace(ANSI, "")), carry: "" }),
      onSome: (tail) => ({
        clean: pipe(text, Str.slice(0, tail.index ?? text.length), Str.replace(ANSI, "")),
        carry: tail[0],
      }),
    })
  );
};

const sha256Hex = (content: string): string => {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(content);
  return hasher.digest("hex");
};

const runSpawnSync = (
  argv: ReadonlyArray<string>,
  options?: {
    readonly stdin?: string;
    readonly env?: NodeJS.ProcessEnv;
  }
): { readonly status: number; readonly stdout: string; readonly stderr: string } => {
  if (argv.length === 0) return { status: 1, stdout: "", stderr: "empty command" };
  const result = Bun.spawnSync({
    cmd: [...argv],
    stdin: options?.stdin === undefined ? "ignore" : Buffer.from(options.stdin, "utf8"),
    stdout: "pipe",
    stderr: "pipe",
    env: options?.env ?? process.env,
  });
  return {
    status: result.exitCode,
    stdout: result.stdout.toString("utf8"),
    stderr: result.stderr.toString("utf8"),
  };
};

const sshArgvForMachine = (machine: PoolMachineEntry): ReadonlyArray<string> => [
  `${Os.homedir()}/.local/bin/${machine.sshWrapper ?? ""}`,
  "-o",
  `ConnectTimeout=${CONNECT_TIMEOUT_SECONDS}`,
  "-o",
  "ControlMaster=auto",
  "-o",
  "ControlPersist=1h",
  "-o",
  `ControlPath=${Os.homedir()}/.ssh/cm-pool-${machine.name}`,
];

const ensureSshMaster = (fs: FileSystem.FileSystem, machine: PoolMachineEntry): Effect.Effect<void, string> =>
  Effect.gen(function* () {
    const agentSock = `${Os.homedir()}/.ssh/agent-dankserver.sock`;
    if (machine.agent === "dankserver-agent") {
      const hasAgent = yield* fs.exists(agentSock).pipe(Effect.orElseSucceed(() => false));
      if (!hasAgent) {
        runSpawnSync([`${Os.homedir()}/.local/bin/ssh-dankserver-yubi`, "-G"]);
      }
    }
    const controlPath = `${Os.homedir()}/.ssh/cm-pool-${machine.name}`;
    const hasControl = yield* fs.exists(controlPath).pipe(Effect.orElseSucceed(() => false));
    if (hasControl) return;
    const result = runSpawnSync([...sshArgvForMachine(machine), "-fN"]);
    if (result.status !== 0) {
      return yield* Effect.fail(`ssh exited ${result.status}`);
    }
  });

const runRemoteNode = (
  fs: FileSystem.FileSystem,
  machine: PoolMachineEntry,
  script: string,
  stdinJson: unknown
): Effect.Effect<unknown, string> =>
  ensureSshMaster(fs, machine).pipe(
    Effect.flatMap(() => encodeUnknownJsonEffect(stdinJson).pipe(Effect.mapError(String))),
    Effect.flatMap((stdinPayload) =>
      Effect.sync(() => {
        const encodedScript = Buffer.from(script, "utf8").toString("base64");
        const remoteCommand =
          `${REMOTE_PATH_PREFIX} sh -c '` +
          `if command -v node >/dev/null 2>&1; then R=node; elif command -v bun >/dev/null 2>&1; then R=bun; else echo "__NO_JS_RUNTIME__" >&2; exit 127; fi; ` +
          `S=$(printf "%s" "${encodedScript}" | base64 -d); ` +
          `exec "$R" -e "$S"'`;
        const result = runSpawnSync([...sshArgvForMachine(machine), remoteCommand], {
          stdin: stdinPayload,
        });
        if (result.status === 255) return Result.fail("ssh exited 255 (unreachable)");
        if (result.status !== 0) {
          const detail = Str.trim(result.stderr);
          return Result.fail(detail.length > 0 ? detail : `remote command exited ${result.status}`);
        }
        const parsed = decodeUnknownJsonOption(Str.trim(result.stdout));
        return O.match(parsed, {
          onNone: () => Result.fail("invalid JSON response from remote host"),
          onSome: (value) => Result.succeed(value),
        });
      })
    ),
    Effect.flatMap(Effect.fromResult)
  );

interface HostProbeResult {
  readonly fileHashes: Record<string, string | null>;
  readonly grokPresent: boolean;
  readonly home: string;
  readonly settings: Record<string, unknown>;
}

const REMOTE_PROBE_SCRIPT = `
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const cp = require("child_process");
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const home = os.homedir();
const settingsPath = path.join(home, ".t3", "userdata", "settings.json");
let settings = {};
if (fs.existsSync(settingsPath)) {
  try { settings = JSON.parse(fs.readFileSync(settingsPath, "utf8")); } catch { settings = {}; }
}
const grokCheck = cp.spawnSync("sh", ["-c", "command -v grok >/dev/null 2>&1"]);
const fileHashes = {};
for (const rel of input.files || []) {
  const full = path.join(home, rel);
  if (fs.existsSync(full)) {
    fileHashes[rel] = crypto.createHash("sha256").update(fs.readFileSync(full, "utf8"), "utf8").digest("hex");
  } else {
    fileHashes[rel] = null;
  }
}
process.stdout.write(JSON.stringify({ home, grokPresent: grokCheck.status === 0, settings, fileHashes }));
`;

interface ManagedFileSpec {
  readonly content: string;
  readonly dirMode: number;
  readonly fileMode: number;
  readonly isSecret: boolean;
  readonly relativePath: string;
}

const REMOTE_APPLY_SCRIPT = `
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const payload = JSON.parse(fs.readFileSync(0, "utf8"));
const home = os.homedir();
const items = [];
const warnings = [];
const grokCheck = cp.spawnSync("sh", ["-c", "command -v grok >/dev/null 2>&1"]);
const grokPresent = grokCheck.status === 0;
if (!grokPresent) warnings.push("no grok binary found on host; Console and OpenAI credit wrappers require grok");

if (payload.settingsChanged && payload.settingsJson !== null) {
  const settingsDir = path.join(home, ".t3", "userdata");
  const settingsPath = path.join(settingsDir, "settings.json");
  if (!payload.dryRun) {
    fs.mkdirSync(settingsDir, { recursive: true, mode: 0o700 });
    if (fs.existsSync(settingsPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      fs.copyFileSync(settingsPath, settingsPath + ".bak." + stamp);
    }
    const tmpPath = path.join(settingsDir, ".settings.json.tmp." + process.pid);
    fs.writeFileSync(tmpPath, payload.settingsJson, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, settingsPath);
  }
  items.push({ item: "~/.t3/userdata/settings.json", action: payload.dryRun ? "would-change" : "changed", detail: payload.settingsDetail });
} else {
  items.push({ item: "~/.t3/userdata/settings.json", action: "unchanged", detail: payload.settingsDetail });
}

for (const file of payload.files || []) {
  const full = path.join(home, file.relativePath);
  const dir = path.dirname(full);
  const current = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
  if (current === file.content) {
    items.push({ item: "~/" + file.relativePath, action: "unchanged", detail: "" });
    continue;
  }
  if (!payload.dryRun) {
    fs.mkdirSync(dir, { recursive: true, mode: file.dirMode });
    if (file.dirMode === 0o700) fs.chmodSync(dir, 0o700);
    const tmpPath = path.join(dir, "." + path.basename(full) + ".tmp." + process.pid);
    fs.writeFileSync(tmpPath, file.content, { encoding: "utf8", mode: file.fileMode });
    fs.chmodSync(tmpPath, file.fileMode);
    fs.renameSync(tmpPath, full);
  }
  items.push({ item: "~/" + file.relativePath, action: payload.dryRun ? "would-change" : "changed", detail: "" });
}

process.stdout.write(JSON.stringify({ items, warnings, grokPresent }));
`;

const REMOTE_STATUS_SCRIPT = `
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const home = os.homedir();
const settingsPath = path.join(home, ".t3", "userdata", "settings.json");
let providerInstances = {};
if (fs.existsSync(settingsPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    if (parsed && typeof parsed.providerInstances === "object" && parsed.providerInstances !== null) {
      providerInstances = parsed.providerInstances;
    }
  } catch {}
}
const instances = (input.instanceIds || []).map((id) => ({
  instanceId: id,
  present: Object.prototype.hasOwnProperty.call(providerInstances, id),
}));
const claudeRaw = (input.claudePlans || []).map((plan) => {
  const wrapper = path.join(home, ".local", "bin", "claude-" + plan);
  if (!fs.existsSync(wrapper)) return { plan, wrapperInstalled: false, stdout: "" };
  const res = cp.spawnSync(wrapper, ["auth", "status"], { encoding: "utf8", timeout: 15000 });
  return { plan, wrapperInstalled: true, stdout: (res.stdout || "") + (res.stderr || "") };
});
const t3Res = cp.spawnSync("t3", ["--version"], { encoding: "utf8", timeout: 10000 });
const t3Line = t3Res.status === 0 ? ((t3Res.stdout || "") + (t3Res.stderr || "")).trim().split(/\\r?\\n/)[0] || "" : "";
const t3Version = t3Line.length > 0 ? t3Line : null;
process.stdout.write(JSON.stringify({ instances, claudeRaw, t3Version }));
`;

const probeLocal = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  relativeFiles: ReadonlyArray<string>
): Effect.Effect<HostProbeResult> =>
  Effect.gen(function* () {
    const home = Os.homedir();
    const settingsPath = path.join(home, ".t3", "userdata", "settings.json");
    let settings: Record<string, unknown> = {};
    const settingsExists = yield* fs.exists(settingsPath).pipe(Effect.orElseSucceed(() => false));
    if (settingsExists) {
      const raw = yield* fs.readFileString(settingsPath).pipe(Effect.orElseSucceed(() => ""));
      const parsed = decodeUnknownJsonOption(raw);
      if (O.isSome(parsed) && P.isObject(parsed.value) && !A.isArray(parsed.value)) {
        settings = parsed.value as Record<string, unknown>;
      }
    }
    const grokCheck = runSpawnSync(["sh", "-c", "command -v grok >/dev/null 2>&1"]);
    const fileHashes: Record<string, string | null> = {};
    for (const rel of relativeFiles) {
      const full = path.join(home, rel);
      const exists = yield* fs.exists(full).pipe(Effect.orElseSucceed(() => false));
      if (exists) {
        const text = yield* fs.readFileString(full).pipe(Effect.orElseSucceed(() => ""));
        fileHashes[rel] = sha256Hex(text);
      } else {
        fileHashes[rel] = null;
      }
    }
    return { home, grokPresent: grokCheck.status === 0, settings, fileHashes };
  });

const applyLocal = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  payload: {
    readonly dryRun: boolean;
    readonly settingsChanged: boolean;
    readonly settingsJson: string | null;
    readonly settingsDetail: string;
    readonly files: ReadonlyArray<ManagedFileSpec>;
  }
): Effect.Effect<
  { readonly items: ReadonlyArray<AccountPoolPlanItem>; readonly warnings: ReadonlyArray<string> },
  string
> =>
  Effect.gen(function* () {
    const home = Os.homedir();
    const items: Array<AccountPoolPlanItem> = [];
    const warnings: Array<string> = [];
    const grokCheck = runSpawnSync(["sh", "-c", "command -v grok >/dev/null 2>&1"]);
    if (grokCheck.status !== 0)
      warnings.push("no grok binary found on host; Console and OpenAI credit wrappers require grok");

    if (payload.settingsChanged && payload.settingsJson !== null) {
      const settingsDir = path.join(home, ".t3", "userdata");
      const settingsPath = path.join(settingsDir, "settings.json");
      if (!payload.dryRun) {
        yield* fs.makeDirectory(settingsDir, { recursive: true, mode: 0o700 }).pipe(Effect.mapError(String));
        const hasSettings = yield* fs.exists(settingsPath).pipe(Effect.orElseSucceed(() => false));
        if (hasSettings) {
          const now = yield* DateTime.now;
          const stamp = pipe(DateTime.formatIso(now), Str.replace(/[:.]/g, "-"));
          yield* fs.copyFile(settingsPath, `${settingsPath}.bak.${stamp}`).pipe(Effect.mapError(String));
        }
        const tmpPath = path.join(settingsDir, `.settings.json.tmp.${process.pid}`);
        yield* fs.writeFileString(tmpPath, payload.settingsJson, { mode: 0o600 }).pipe(Effect.mapError(String));
        yield* fs.rename(tmpPath, settingsPath).pipe(Effect.mapError(String));
      }
      items.push({
        item: "~/.t3/userdata/settings.json",
        action: payload.dryRun ? "would-change" : "changed",
        detail: payload.settingsDetail,
      });
    } else {
      items.push({
        item: "~/.t3/userdata/settings.json",
        action: "unchanged",
        detail: payload.settingsDetail,
      });
    }

    for (const file of payload.files) {
      const full = path.join(home, file.relativePath);
      const dir = path.dirname(full);
      const exists = yield* fs.exists(full).pipe(Effect.orElseSucceed(() => false));
      const current = exists ? yield* fs.readFileString(full).pipe(Effect.orElseSucceed(() => null)) : null;
      if (current === file.content) {
        items.push({ item: `~/${file.relativePath}`, action: "unchanged", detail: "" });
        continue;
      }
      if (!payload.dryRun) {
        yield* fs.makeDirectory(dir, { recursive: true, mode: file.dirMode }).pipe(Effect.mapError(String));
        if (file.dirMode === 0o700) {
          yield* fs.chmod(dir, 0o700).pipe(Effect.mapError(String));
        }
        const tmpPath = path.join(dir, `.${path.basename(full)}.tmp.${process.pid}`);
        yield* fs.writeFileString(tmpPath, file.content, { mode: file.fileMode }).pipe(Effect.mapError(String));
        yield* fs.chmod(tmpPath, file.fileMode).pipe(Effect.mapError(String));
        yield* fs.rename(tmpPath, full).pipe(Effect.mapError(String));
      }
      items.push({
        item: `~/${file.relativePath}`,
        action: payload.dryRun ? "would-change" : "changed",
        detail: "",
      });
    }

    return { items, warnings };
  });

const readOpSecret = (reference: string): Effect.Effect<O.Option<string>> =>
  Effect.sync(() => {
    const result = runSpawnSync(["op", "read", reference]);
    if (result.status !== 0) return O.none();
    const trimmed = Str.trim(result.stdout);
    return trimmed.length > 0 ? O.some(trimmed) : O.none();
  });

const collectManifestSecretRefs = (manifest: AccountPoolManifest): ReadonlyArray<string> => {
  const refs = new Set<string>();
  for (const plan of manifest.claudePlans) refs.add(plan.tokenRef);
  for (const credit of manifest.consoleCredits) refs.add(credit.apiKeyRef);
  for (const credit of manifest.openaiCredits) {
    if (credit.enabled) refs.add(credit.apiKeyRef);
  }
  for (const server of R.values(manifest.mcpServers)) {
    const vars = server.transport.type === "stdio" ? server.transport.env : server.transport.headers;
    for (const variable of vars) {
      if (variable.secretRef !== undefined) refs.add(variable.secretRef);
    }
  }
  return Array.from(refs);
};

const loadManifestFromPath = (
  fs: FileSystem.FileSystem,
  manifestPath: string
): Effect.Effect<AccountPoolManifest, AccountsError> =>
  fs.readFileString(manifestPath).pipe(
    Effect.mapError((cause) =>
      AccountsError.make({
        reason: "io",
        message: `Cannot read account pool manifest at ${manifestPath}.`,
        cause,
      })
    ),
    Effect.flatMap(decodeAccountPoolManifestYaml)
  );

const selectMachines = (
  manifest: AccountPoolManifest,
  requestedHosts: ReadonlyArray<string>
): Effect.Effect<ReadonlyArray<PoolMachineEntry>, AccountsError> => {
  if (requestedHosts.length === 0) return Effect.succeed(manifest.machines);
  const byName = new Map(A.map(manifest.machines, (machine) => [machine.name, machine] as const));
  const unknown = A.filter(requestedHosts, (host) => !byName.has(host));
  if (unknown.length > 0) {
    return Effect.fail(
      AccountsError.make({
        reason: "usage",
        message: `Unknown host(s): ${A.join(unknown, ", ")}. Known: ${A.join(
          A.map(manifest.machines, (machine) => machine.name),
          ", "
        )}`,
      })
    );
  }
  const selected: Array<PoolMachineEntry> = [];
  for (const host of requestedHosts) {
    const found = byName.get(host);
    if (found !== undefined) selected.push(found);
  }
  return Effect.succeed(selected);
};

const buildManagedFiles = (
  manifest: AccountPoolManifest,
  resolvedSecrets: ReadonlyMap<string, string>,
  options: { readonly includeSecretFiles: boolean }
): { readonly files: ReadonlyArray<ManagedFileSpec>; readonly skippedFiles: ReadonlyArray<AccountPoolPlanItem> } => {
  const files: Array<ManagedFileSpec> = [
    {
      relativePath: ".local/bin/grokc",
      content: renderGrokcScript(manifest.consoleCredits),
      fileMode: 0o755,
      dirMode: 0o755,
      isSecret: false,
    },
    {
      relativePath: ".grok-console/config.toml",
      content: renderGrokConsoleConfigToml(),
      fileMode: 0o644,
      dirMode: 0o755,
      isSecret: false,
    },
    {
      relativePath: ".local/bin/grokx",
      content: renderGrokxScript(manifest.openaiCredits),
      fileMode: 0o755,
      dirMode: 0o755,
      isSecret: false,
    },
    {
      relativePath: ".grok-openai/config.toml",
      content: renderGrokOpenAiConfigToml(),
      fileMode: 0o644,
      dirMode: 0o755,
      isSecret: false,
    },
  ];
  const skippedFiles: Array<AccountPoolPlanItem> = [];

  for (const credit of manifest.consoleCredits) {
    files.push({
      relativePath: `.local/bin/grokc-${credit.name}`,
      content: renderCreditsAccountWrapper({ base: "grokc", name: credit.name }),
      fileMode: 0o755,
      dirMode: 0o755,
      isSecret: false,
    });
    const key = resolvedSecrets.get(credit.apiKeyRef);
    if (options.includeSecretFiles && key !== undefined) {
      files.push({
        relativePath: `.config/beep/account-pool/console-${credit.name}.key`,
        content: `${key}\n`,
        fileMode: 0o600,
        dirMode: 0o700,
        isSecret: true,
      });
    } else if (options.includeSecretFiles) {
      skippedFiles.push({
        item: `~/.config/beep/account-pool/console-${credit.name}.key`,
        action: "skipped",
        detail: `key missing in 1Password (${credit.apiKeyRef})`,
      });
    }
  }

  for (const credit of manifest.openaiCredits) {
    if (!credit.enabled) {
      skippedFiles.push({
        item: `~/.config/beep/account-pool/openai-${credit.name}.key`,
        action: "skipped",
        detail: "not claimed",
      });
      continue;
    }
    files.push({
      relativePath: `.local/bin/grokx-${credit.name}`,
      content: renderCreditsAccountWrapper({ base: "grokx", name: credit.name }),
      fileMode: 0o755,
      dirMode: 0o755,
      isSecret: false,
    });
    const key = resolvedSecrets.get(credit.apiKeyRef);
    if (options.includeSecretFiles && key !== undefined) {
      files.push({
        relativePath: `.config/beep/account-pool/openai-${credit.name}.key`,
        content: `${key}\n`,
        fileMode: 0o600,
        dirMode: 0o700,
        isSecret: true,
      });
    } else if (options.includeSecretFiles) {
      skippedFiles.push({
        item: `~/.config/beep/account-pool/openai-${credit.name}.key`,
        action: "skipped",
        detail: `key missing in 1Password (${credit.apiKeyRef})`,
      });
    }
  }

  for (const plan of manifest.claudePlans) {
    const token = resolvedSecrets.get(plan.tokenRef);
    if (options.includeSecretFiles && token !== undefined) {
      files.push({
        relativePath: `.config/beep/account-pool/claude-${plan.name}.token`,
        content: `${token}\n`,
        fileMode: 0o600,
        dirMode: 0o700,
        isSecret: true,
      });
      files.push({
        relativePath: `.local/bin/claude-${plan.name}`,
        content: renderClaudePlanWrapper(plan.name),
        fileMode: 0o755,
        dirMode: 0o755,
        isSecret: false,
      });
    } else if (options.includeSecretFiles) {
      skippedFiles.push({
        item: `~/.config/beep/account-pool/claude-${plan.name}.token`,
        action: "skipped",
        detail: `token missing in 1Password (${plan.tokenRef})`,
      });
    } else {
      files.push({
        relativePath: `.local/bin/claude-${plan.name}`,
        content: renderClaudePlanWrapper(plan.name),
        fileMode: 0o755,
        dirMode: 0o755,
        isSecret: false,
      });
    }
  }

  return { files, skippedFiles };
};

const probeMachine = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  machine: PoolMachineEntry,
  relativeFiles: ReadonlyArray<string>
): Effect.Effect<HostProbeResult, string> =>
  machine.transport === "local"
    ? probeLocal(fs, path, relativeFiles)
    : runRemoteNode(fs, machine, REMOTE_PROBE_SCRIPT, { files: relativeFiles }).pipe(
        Effect.map((raw) => raw as HostProbeResult)
      );

const detectGuiEnv = (fs: FileSystem.FileSystem): Effect.Effect<O.Option<NodeJS.ProcessEnv>> =>
  Effect.gen(function* () {
    let env: NodeJS.ProcessEnv = { ...process.env };
    const hasDbus = env.DBUS_SESSION_BUS_ADDRESS !== undefined && env.DBUS_SESSION_BUS_ADDRESS.length > 0;
    const hasDisplay =
      (env.DISPLAY !== undefined && env.DISPLAY.length > 0) ||
      (env.WAYLAND_DISPLAY !== undefined && env.WAYLAND_DISPLAY.length > 0);
    if (!(hasDbus && hasDisplay)) {
      const uid = process.geteuid?.();
      const ruid = process.getuid?.();
      if (uid === undefined || uid === 0 || uid !== ruid) return O.none();
      const runtime = `/run/user/${uid}`;
      const bus = `${runtime}/bus`;
      const hasBus = yield* fs.exists(bus).pipe(Effect.orElseSucceed(() => false));
      if (!hasBus) return O.none();
      env = { ...env, XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}` };
    }
    const check = runSpawnSync(["busctl", "--user", "status"], { env });
    return check.status === 0 ? O.some(env) : O.none();
  });

const findPlasmaHelper = (fs: FileSystem.FileSystem, path: Path.Path): Effect.Effect<O.Option<string>> =>
  Effect.gen(function* () {
    const candidates = [
      path.resolve(process.cwd(), ".claude/skills/plasma-sensitive-entry/scripts/prompt.ts"),
      path.resolve(
        import.meta.dirname ?? process.cwd(),
        "../../../../../../.claude/skills/plasma-sensitive-entry/scripts/prompt.ts"
      ),
    ];
    for (const candidate of candidates) {
      const exists = yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false));
      if (exists) return O.some(candidate);
    }
    return O.none();
  });

const requestCodeViaPlasmaDialog = (
  helperPath: string,
  title: string,
  label: string,
  timeoutSeconds: number,
  env: NodeJS.ProcessEnv
): Effect.Effect<O.Option<Buffer>> =>
  Effect.sync(() => {
    const result = Bun.spawnSync({
      cmd: [
        process.execPath,
        "--no-env-file",
        "--config=/dev/null",
        helperPath,
        "--write-fd",
        "1",
        "--title",
        title,
        "--label",
        label,
        "--timeout",
        `${timeoutSeconds}`,
      ],
      env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    });
    if (result.exitCode === 0 && result.stdout.length > 0) {
      return O.some(Buffer.from(result.stdout));
    }
    return O.none();
  });

const storeTokenInOp = (reference: string, token: string): Effect.Effect<void, AccountsError> =>
  Effect.gen(function* () {
    const parsed = parseOpReference(reference);
    if (O.isNone(parsed)) {
      return yield* AccountsError.make({
        reason: "decode",
        message: `Invalid 1Password reference: ${reference}`,
      });
    }
    const { vault, item, field } = parsed.value;
    const existing = runSpawnSync(["op", "item", "get", item, "--vault", vault, "--format", "json"]);
    if (existing.status === 0) {
      const decoded = yield* S.decodeEffect(UnknownJson)(existing.stdout).pipe(
        Effect.mapError((cause) =>
          AccountsError.make({
            reason: "decode",
            message: `Failed to decode existing 1Password item for ${reference}.`,
            cause,
          })
        )
      );
      if (!P.isObject(decoded) || A.isArray(decoded)) {
        return yield* AccountsError.make({
          reason: "decode",
          message: `Existing 1Password item for ${reference} is not a JSON object.`,
        });
      }
      const itemJson = decoded as Record<string, unknown>;
      const existingFields = A.isArray(itemJson.fields)
        ? (itemJson.fields as ReadonlyArray<Record<string, unknown>>)
        : [];
      let updated = false;
      const nextFields: Array<Record<string, unknown>> = A.map(existingFields, (entry) => {
        if (entry.id === field || entry.label === field) {
          updated = true;
          return { ...entry, value: token };
        }
        return entry;
      });
      if (!updated) {
        nextFields.push({ id: field, label: field, type: "CONCEALED", value: token });
      }
      const editStdin = yield* encodeUnknownJsonEffect({ ...itemJson, fields: nextFields }).pipe(
        Effect.mapError((cause) =>
          AccountsError.make({
            reason: "decode",
            message: `Failed to encode 1Password edit payload for ${reference}.`,
            cause,
          })
        )
      );
      const editResult = runSpawnSync(["op", "item", "edit", item, "--vault", vault, "-"], {
        stdin: editStdin,
      });
      if (editResult.status !== 0) {
        return yield* AccountsError.make({
          reason: "io",
          message: `Failed to update 1Password item for ${reference}: ${redactKnownSecrets({
            text: Str.trim(editResult.stderr),
            secrets: [token],
          })}`,
        });
      }
      return;
    }

    const template = {
      title: item,
      category: "API_CREDENTIAL",
      fields: [{ id: field, label: field, type: "CONCEALED", value: token }],
    };
    const createStdin = yield* encodeUnknownJsonEffect(template).pipe(
      Effect.mapError((cause) =>
        AccountsError.make({
          reason: "decode",
          message: `Failed to encode 1Password create payload for ${reference}.`,
          cause,
        })
      )
    );
    const createResult = runSpawnSync(["op", "item", "create", "--vault", vault, "-"], {
      stdin: createStdin,
    });
    if (createResult.status !== 0) {
      return yield* AccountsError.make({
        reason: "io",
        message: `Failed to create 1Password item for ${reference}: ${redactKnownSecrets({
          text: Str.trim(createResult.stderr),
          secrets: [token],
        })}`,
      });
    }
  });

/**
 * Service contract for `beep accounts pool`.
 *
 * **Example** (Plan the local machine)
 *
 * ```ts
 * import { AccountsPool, DEFAULT_ACCOUNT_POOL_MANIFEST_PATH } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function* () {
 *   const pool = yield* AccountsPool
 *   return yield* pool.plan({ hosts: ["local"], manifestPath: DEFAULT_ACCOUNT_POOL_MANIFEST_PATH })
 * })
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class AccountsPool extends Context.Service<
  AccountsPool,
  {
    readonly plan: (options: {
      readonly hosts: ReadonlyArray<string>;
      readonly manifestPath: string;
    }) => Effect.Effect<
      { readonly hosts: ReadonlyArray<AccountPoolHostPlan>; readonly hadFailure: boolean },
      AccountsError
    >;
    readonly token: (options: {
      readonly planName: string;
      readonly manifestPath: string;
    }) => Effect.Effect<{ readonly reference: string }, AccountsError>;
    readonly enroll: (options: {
      readonly hosts: ReadonlyArray<string>;
      readonly dryRun: boolean;
      readonly manifestPath: string;
    }) => Effect.Effect<
      { readonly hosts: ReadonlyArray<AccountPoolHostPlan>; readonly hadFailure: boolean },
      AccountsError
    >;
    readonly status: (options: {
      readonly hosts: ReadonlyArray<string>;
      readonly manifestPath: string;
    }) => Effect.Effect<
      { readonly hosts: ReadonlyArray<AccountPoolHostStatus>; readonly hadFailure: boolean },
      AccountsError
    >;
  }
>()($I`AccountsPool`) {}

const makeAccountsPool = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  return {
    plan: Effect.fn("AccountsPool.plan")(function* ({ hosts, manifestPath }) {
      const manifest = yield* loadManifestFromPath(fs, manifestPath);
      const machines = yield* selectMachines(manifest, hosts);
      const managedFiles = buildManagedFiles(manifest, new Map(), { includeSecretFiles: false });
      const secretFilePaths = [
        ...A.map(manifest.consoleCredits, (credit) => `.config/beep/account-pool/console-${credit.name}.key`),
        ...A.map(
          A.filter(manifest.openaiCredits, (credit) => credit.enabled),
          (credit) => `.config/beep/account-pool/openai-${credit.name}.key`
        ),
        ...A.map(manifest.claudePlans, (plan) => `.config/beep/account-pool/claude-${plan.name}.token`),
      ];
      const probeFilePaths = [...A.map(managedFiles.files, (file) => file.relativePath), ...secretFilePaths];

      const results: Array<AccountPoolHostPlan> = [];
      let hadFailure = false;

      for (const machine of machines) {
        const probed = yield* probeMachine(fs, path, machine, probeFilePaths).pipe(Effect.result);
        if (Result.isFailure(probed)) {
          hadFailure = true;
          results.push({
            host: machine.name,
            reachable: false,
            items: [],
            warnings: [],
            error: probed.failure,
          });
          continue;
        }

        const probe = probed.success;
        const merged = mergeT3Settings({
          existing: probe.settings,
          manifest,
          remoteHome: probe.home,
          resolvedSecrets: new Map(),
          redactForPlan: true,
        });

        const items: Array<AccountPoolPlanItem> = [];
        const warnings: Array<string> = [];
        if (!probe.grokPresent) {
          warnings.push("no grok binary found on host; Console and OpenAI credit wrappers require grok");
        }

        for (const change of merged.instanceChanges) {
          const action: AccountPoolItemAction = change.action === "changed" ? "would-change" : change.action;
          items.push({ item: `settings.providerInstances.${change.instanceId}`, action, detail: change.detail });
        }
        for (const mcp of merged.mcpServerChanges) {
          items.push({
            item: `settings.mcpServers.${mcp.serverName}`,
            action: mcp.action === "changed" ? "would-change" : "unchanged",
            detail: "secrets redacted",
          });
        }
        items.push({
          item: "settings.usageLimitFailover",
          action: merged.failoverChanged ? "would-change" : "unchanged",
          detail: `${manifest.failover.pools.length} pools, waitForReset=${manifest.failover.waitForReset}`,
        });

        for (const file of managedFiles.files) {
          const currentHash = probe.fileHashes[file.relativePath] ?? null;
          const desiredHash = sha256Hex(file.content);
          items.push({
            item: `~/${file.relativePath}`,
            action: currentHash === desiredHash ? "unchanged" : "would-change",
            detail: `mode 0${file.fileMode.toString(8)}`,
          });
        }
        for (const secretPath of secretFilePaths) {
          const exists = (probe.fileHashes[secretPath] ?? null) !== null;
          items.push({
            item: `~/${secretPath}`,
            action: "would-change",
            detail: exists ? "present (redacted; verified on enroll)" : "missing (redacted; written on enroll)",
          });
        }
        for (const skipped of managedFiles.skippedFiles) {
          items.push(skipped);
        }

        results.push({ host: machine.name, reachable: true, items, warnings });
      }

      return { hosts: results, hadFailure };
    }),

    token: Effect.fn("AccountsPool.token")(function* ({ planName, manifestPath }) {
      const manifest = yield* loadManifestFromPath(fs, manifestPath);
      const plan = A.findFirst(manifest.claudePlans, (entry) => entry.name === planName);
      if (O.isNone(plan)) {
        return yield* AccountsError.make({
          reason: "usage",
          message: `Unknown Claude plan "${planName}". Known: ${A.join(
            A.map(manifest.claudePlans, (entry) => entry.name),
            ", "
          )}`,
        });
      }
      const envOpt = yield* detectGuiEnv(fs);
      if (O.isNone(envOpt)) {
        return yield* AccountsError.make({
          reason: "io",
          message: "Desktop GUI session unavailable; pool token requires KDE Plasma and xdg-open.",
        });
      }
      const helperOpt = yield* findPlasmaHelper(fs, path);
      if (O.isNone(helperOpt)) {
        return yield* AccountsError.make({
          reason: "io",
          message: "Cannot locate .claude/skills/plasma-sensitive-entry/scripts/prompt.ts.",
        });
      }

      const tokenValue = yield* Effect.scoped(
        Effect.gen(function* () {
          const pty = { seen: "", alive: true, carry: "" };
          const decoder = new TextDecoder();
          const terminal = new Bun.Terminal({
            cols: 120,
            rows: 32,
            data(_terminal, bytes) {
              const next = stripAnsiChunk(pty.carry, decoder.decode(bytes, { stream: true }));
              pty.carry = next.carry;
              pty.seen += next.clean;
              if (pty.seen.length > 65_536) pty.seen = Str.slice(-65_536)(pty.seen);
            },
          });
          const child = Bun.spawn(["claude", "setup-token"], {
            terminal,
            env: { ...process.env, BROWSER: "true" },
          });
          child.exited.then(() => {
            pty.alive = false;
          });
          yield* Effect.addFinalizer(() =>
            Effect.gen(function* () {
              if (pty.alive) child.kill("SIGTERM");
              yield* Effect.tryPromise({
                try: () => child.exited,
                catch: () => undefined,
              }).pipe(
                Effect.timeout("5 seconds"),
                Effect.catchCause(() =>
                  Effect.sync(() => {
                    child.kill("SIGKILL");
                  })
                )
              );
              terminal.close();
              pty.seen = "";
            })
          );

          let openedUrl = false;
          let promptedCode = false;
          const startedAt = yield* Clock.currentTimeMillis;
          const deadline = startedAt + 300_000;

          while ((yield* Clock.currentTimeMillis) < deadline) {
            const captured = extractClaudeSetupToken(pty.seen);
            if (O.isSome(captured)) {
              pty.seen = "";
              return captured.value;
            }
            if (!openedUrl) {
              const urlMatch = Str.match(URL_RE)(pty.seen);
              if (O.isSome(urlMatch)) {
                openedUrl = true;
                const url = Str.replace(/[).,'"]+$/, "")(urlMatch.value[0]);
                Bun.spawn(["xdg-open", url], {
                  env: envOpt.value,
                  stdin: "ignore",
                  stdout: "ignore",
                  stderr: "ignore",
                });
              }
            }
            if (openedUrl && !promptedCode && PROMPT_RE.test(pty.seen)) {
              promptedCode = true;
              const codeOpt = yield* requestCodeViaPlasmaDialog(
                helperOpt.value,
                `Claude setup-token (${planName})`,
                `Paste the authorization code for Claude plan "${planName}"; it goes only to claude setup-token.`,
                300,
                envOpt.value
              );
              if (O.isNone(codeOpt)) {
                return yield* AccountsError.make({
                  reason: "login",
                  message: `Cancelled or timed out waiting for authorization code for plan "${planName}".`,
                });
              }
              try {
                terminal.write(codeOpt.value);
                terminal.write("\n");
              } finally {
                codeOpt.value.fill(0);
              }
            }
            if (!pty.alive) break;
            yield* Effect.sleep(Duration.millis(200));
          }

          const finalToken = extractClaudeSetupToken(pty.seen);
          pty.seen = "";
          if (O.isSome(finalToken)) return finalToken.value;
          return yield* AccountsError.make({
            reason: "login",
            message: `claude setup-token exited without emitting a token for plan "${planName}".`,
          });
        })
      );

      yield* storeTokenInOp(plan.value.tokenRef, tokenValue);
      return { reference: plan.value.tokenRef };
    }),

    enroll: Effect.fn("AccountsPool.enroll")(function* ({ hosts, dryRun, manifestPath }) {
      const manifest = yield* loadManifestFromPath(fs, manifestPath);
      const machines = yield* selectMachines(manifest, hosts);

      const refs = collectManifestSecretRefs(manifest);
      const resolvedSecrets = new Map<string, string>();
      for (const ref of refs) {
        const value = yield* readOpSecret(ref);
        if (O.isSome(value)) resolvedSecrets.set(ref, value.value);
      }

      const managed = buildManagedFiles(manifest, resolvedSecrets, { includeSecretFiles: true });
      const results: Array<AccountPoolHostPlan> = [];
      let hadFailure = false;

      for (const machine of machines) {
        const probed = yield* probeMachine(fs, path, machine, []).pipe(Effect.result);
        if (Result.isFailure(probed)) {
          hadFailure = true;
          results.push({
            host: machine.name,
            reachable: false,
            items: [],
            warnings: [],
            error: probed.failure,
          });
          continue;
        }

        const probe = probed.success;
        const merged = mergeT3Settings({
          existing: probe.settings,
          manifest,
          remoteHome: probe.home,
          resolvedSecrets,
          redactForPlan: false,
        });

        const changedCount = A.filter(merged.instanceChanges, (change) => change.action === "changed").length;
        const skippedCount = A.filter(merged.instanceChanges, (change) => change.action === "skipped").length;
        const settingsDetail = `${changedCount} instance change(s), ${skippedCount} skipped, failover=${merged.failoverChanged ? "update" : "same"}`;
        const settingsJson = merged.changed
          ? `${yield* encodePrettyJsonEffect(merged.next).pipe(
              Effect.mapError((cause) =>
                AccountsError.make({ reason: "decode", message: "Failed to encode merged T3 settings JSON.", cause })
              )
            )}\n`
          : null;
        const payload = {
          dryRun,
          settingsChanged: merged.changed,
          settingsJson,
          settingsDetail,
          files: managed.files,
        };

        const applied =
          machine.transport === "local"
            ? applyLocal(fs, path, payload)
            : runRemoteNode(fs, machine, REMOTE_APPLY_SCRIPT, payload).pipe(
                Effect.map(
                  (raw) =>
                    raw as {
                      readonly items: ReadonlyArray<AccountPoolPlanItem>;
                      readonly warnings: ReadonlyArray<string>;
                    }
                )
              );

        const appliedResult = yield* applied.pipe(Effect.result);
        if (Result.isFailure(appliedResult)) {
          hadFailure = true;
          results.push({
            host: machine.name,
            reachable: false,
            items: [],
            warnings: [],
            error: redactKnownSecrets({
              text: appliedResult.failure,
              secrets: Array.from(resolvedSecrets.values()),
            }),
          });
          continue;
        }

        const skippedInstanceItems: ReadonlyArray<AccountPoolPlanItem> = A.map(
          A.filter(merged.instanceChanges, (change) => change.action === "skipped"),
          (change) => ({
            item: `settings.providerInstances.${change.instanceId}`,
            action: "skipped",
            detail: change.detail,
          })
        );
        const warnings = [
          ...appliedResult.success.warnings,
          ...A.map(merged.skippedMcpSecrets, (key) => `MCP secret missing in 1Password: ${key}`),
        ];

        results.push({
          host: machine.name,
          reachable: true,
          items: [...appliedResult.success.items, ...skippedInstanceItems, ...managed.skippedFiles],
          warnings,
        });
      }

      return { hosts: results, hadFailure };
    }),

    status: Effect.fn("AccountsPool.status")(function* ({ hosts, manifestPath }) {
      const manifest = yield* loadManifestFromPath(fs, manifestPath);
      const machines = yield* selectMachines(manifest, hosts);
      const instanceIds = [
        ...A.map(manifest.claudePlans, (entry) => entry.instanceId),
        ...A.map(manifest.consoleCredits, (entry) => entry.instanceId),
        ...A.map(manifest.chatgptPlans, (entry) => entry.instanceId),
        ...A.map(
          A.filter(manifest.openaiCredits, (entry) => entry.enabled),
          (entry) => entry.instanceId
        ),
      ];
      const claudePlans = A.map(manifest.claudePlans, (entry) => entry.name);

      const results: Array<AccountPoolHostStatus> = [];
      let hadFailure = false;

      for (const machine of machines) {
        const rawStatus =
          machine.transport === "local"
            ? Effect.gen(function* () {
                const probe = yield* probeLocal(fs, path, []);
                const providerInstances =
                  P.isObject(probe.settings.providerInstances) && !A.isArray(probe.settings.providerInstances)
                    ? (probe.settings.providerInstances as Record<string, unknown>)
                    : {};
                const instances: ReadonlyArray<PoolInstanceStatus> = A.map(instanceIds, (instanceId) => ({
                  instanceId,
                  present: R.has(providerInstances, instanceId),
                }));
                const claudeRaw: Array<{
                  readonly plan: string;
                  readonly wrapperInstalled: boolean;
                  readonly stdout: string;
                }> = [];
                for (const plan of claudePlans) {
                  const wrapper = path.join(probe.home, ".local", "bin", `claude-${plan}`);
                  const hasWrapper = yield* fs.exists(wrapper).pipe(Effect.orElseSucceed(() => false));
                  if (!hasWrapper) {
                    claudeRaw.push({ plan, wrapperInstalled: false, stdout: "" });
                  } else {
                    const res = runSpawnSync([wrapper, "auth", "status"]);
                    claudeRaw.push({ plan, wrapperInstalled: true, stdout: `${res.stdout}${res.stderr}` });
                  }
                }
                const t3Res = runSpawnSync(["t3", "--version"]);
                const t3Version =
                  t3Res.status === 0
                    ? pipe(
                        `${t3Res.stdout}${t3Res.stderr}`,
                        Str.trim,
                        Str.split(/\r?\n/),
                        A.head,
                        O.map(Str.trim),
                        O.filter((line) => line.length > 0),
                        O.getOrUndefined
                      )
                    : undefined;
                return { instances, claudeRaw, t3Version: t3Version ?? null };
              })
            : runRemoteNode(fs, machine, REMOTE_STATUS_SCRIPT, { instanceIds, claudePlans }).pipe(
                Effect.map(
                  (raw) =>
                    raw as {
                      readonly instances: ReadonlyArray<PoolInstanceStatus>;
                      readonly claudeRaw: ReadonlyArray<{
                        readonly plan: string;
                        readonly wrapperInstalled: boolean;
                        readonly stdout: string;
                      }>;
                      readonly t3Version: string | null;
                    }
                )
              );

        const resolved = yield* rawStatus.pipe(Effect.result);
        if (Result.isFailure(resolved)) {
          hadFailure = true;
          results.push({
            host: machine.name,
            reachable: false,
            instances: [],
            claudeCommands: [],
            error: resolved.failure,
          });
          continue;
        }

        const claudeCommands: ReadonlyArray<ClaudeCommandStatus> = A.map(resolved.success.claudeRaw, (entry) => {
          if (!entry.wrapperInstalled) {
            return { plan: entry.plan, wrapperInstalled: false, signedIn: false, tier: "missing" };
          }
          const parsed = parseClaudeAuthTier(entry.stdout);
          return {
            plan: entry.plan,
            wrapperInstalled: true,
            signedIn: parsed.signedIn,
            tier: parsed.tier,
          };
        });

        const t3Version =
          typeof resolved.success.t3Version === "string" && Str.trim(resolved.success.t3Version).length > 0
            ? Str.trim(resolved.success.t3Version)
            : undefined;

        results.push({
          host: machine.name,
          reachable: true,
          ...(t3Version === undefined ? {} : { t3Version }),
          instances: resolved.success.instances,
          claudeCommands,
        });
      }

      return { hosts: results, hadFailure };
    }),
  };
});

/**
 * Live implementation of `AccountsPool`.
 *
 * **Example** (Provide the live service)
 *
 * ```ts
 * import { AccountsPool, AccountsPoolLive } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function* () {
 *   return yield* AccountsPool
 * }).pipe(Effect.provide(AccountsPoolLive))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const AccountsPoolLive: Layer.Layer<AccountsPool> = Layer.effect(AccountsPool, makeAccountsPool).pipe(
  Layer.provide(Layer.mergeAll(BunFileSystem.layer, BunPath.layer))
);
