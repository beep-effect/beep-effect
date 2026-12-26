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
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Redacted from "effect/Redacted";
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
  presentationDiff,
  redactKnownSecrets,
  renderClaudePlanWrapper,
  renderCreditsAccountWrapper,
  renderGrokConsoleConfigToml,
  renderGrokcScript,
  renderGrokOpenAiConfigToml,
  renderGrokxScript,
} from "./AccountsPool.logic.ts";
import {
  AccountPoolHostPlan,
  AccountPoolHostStatus,
  AccountPoolPlanItem,
  ClaudeCommandStatus,
  collectManifestInstanceIds,
  PoolInstanceStatus,
} from "./AccountsPool.schemas.ts";
import type { AccountPoolItemAction, AccountPoolManifest, PoolMachineEntry } from "./AccountsPool.schemas.ts";

const $I = $RepoCliId.create("commands/Accounts/AccountsPool.service");

const CONNECT_TIMEOUT_SECONDS = 10;
const REMOTE_PATH_PREFIX =
  "PATH=$HOME/.local/bin:$HOME/.bun/bin:$HOME/.local/share/mise/shims:/usr/local/bin:/usr/bin:/bin:$PATH";
const URL_RE = /https:\/\/(?:[a-z0-9.-]+\.)?(?:claude\.(?:ai|com)|anthropic\.com)\/\S*oauth\/authorize\S+/;
const PROMPT_RE = /[Pp]aste\s*code/;
const OAUTH_ERROR_RE = /OAuth\s*error|Press\s*Enter\s*to\s*retry|wasn't\s*accepted/i;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\r/g;
const ANSI_TAIL = /\x1b(?:\[[0-9;?]*|\][^\x07\x1b]*\x1b?)?$/;
const ANSI_CARRY_LIMIT = 4096;

const UnknownJson = S.fromJsonString(S.Unknown);
const PrettyUnknownJson = S.fromJsonString(S.Unknown, { space: 2 });
const decodeUnknownJsonOption = S.decodeUnknownOption(UnknownJson);
const encodeUnknownJsonEffect = S.encodeUnknownEffect(UnknownJson);
const encodePrettyJsonEffect = S.encodeUnknownEffect(PrettyUnknownJson);

const localHomedir: Effect.Effect<string> = Effect.gen(function* () {
  const opt = yield* Config.option(Config.String("HOME"));
  return pipe(
    opt,
    O.filter((home) => home.length > 0),
    O.getOrElse(() => Os.homedir())
  );
}).pipe(Effect.orElseSucceed(() => Os.homedir()));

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
    env: options?.env ?? Bun.env,
  });
  return {
    status: result.exitCode ?? 1,
    stdout: result.stdout.toString("utf8"),
    stderr: result.stderr.toString("utf8"),
  };
};

const sshWrapperPath = (name: string, home: string): string =>
  Bun.which(name, { PATH: `${home}/.local/bin` }) ?? Bun.which(name) ?? name;

type HostError = AccountsError | Cause.TimeoutError;
const hostIoError = (detail: unknown): AccountsError => AccountsError.make({ reason: "io", message: String(detail) });

const runSsh = Effect.fn("AccountsPool.runSsh")((argv: ReadonlyArray<string>, stdin?: string, applying?: boolean) =>
  Effect.tryPromise({
    try: (signal) => {
      const child = Bun.spawn([...argv], {
        env: Bun.env,
        signal,
        killSignal: "SIGKILL",
        stdin: stdin === undefined ? "ignore" : Buffer.from(stdin, "utf8"),
        stdout: "pipe",
        stderr: "pipe",
      });
      return Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    },
    catch: (cause) => hostIoError(`SSH command failed: ${String(cause)}`),
  }).pipe(
    Effect.map(([status, stdout, stderr]) => ({ status, stdout, stderr })),
    Effect.timeoutOrElse({
      duration: "2 minutes",
      orElse: () =>
        Effect.fail(
          new Cause.TimeoutError(
            applying === true ? "SSH command timed out; remote enrollment outcome unknown" : "SSH command timed out"
          )
        ),
    })
  )
);

const sshArgvForMachine = (machine: PoolMachineEntry, home: string): ReadonlyArray<string> => [
  sshWrapperPath(machine.sshWrapper ?? "", home),
  "-o",
  `ConnectTimeout=${CONNECT_TIMEOUT_SECONDS}`,
  "-o",
  "ControlMaster=auto",
  "-o",
  "ControlPersist=1h",
  "-o",
  `ControlPath=${home}/.ssh/cm-pool-%C`,
];

const ensureSshMaster = Effect.fn("AccountsPool.ensureSshMaster")(
  (fs: FileSystem.FileSystem, machine: PoolMachineEntry, home: string): Effect.Effect<void, HostError> =>
    Effect.gen(function* () {
      const agentSock = `${home}/.ssh/agent-dankserver.sock`;
      if (machine.agent === "dankserver-agent") {
        const hasAgent = yield* fs.exists(agentSock).pipe(Effect.orElseSucceed(() => false));
        if (!hasAgent) {
          yield* runSsh([sshWrapperPath("ssh-dankserver-yubi", home), "-G"]);
        }
      }
      const check = yield* runSsh([...sshArgvForMachine(machine, home), "-O", "check"]);
      if (check.status === 0) return;
      const result = yield* runSsh([...sshArgvForMachine(machine, home), "-fN"]);
      if (result.status !== 0) {
        return yield* hostIoError(`ssh exited ${result.status}`);
      }
    })
);

const runRemoteNode = Effect.fn("AccountsPool.runRemoteNode")(
  (
    fs: FileSystem.FileSystem,
    machine: PoolMachineEntry,
    script: string,
    stdinJson: unknown
  ): Effect.Effect<unknown, HostError> =>
    localHomedir.pipe(
      Effect.flatMap((home) =>
        ensureSshMaster(fs, machine, home).pipe(
          Effect.flatMap(() => encodeUnknownJsonEffect(stdinJson).pipe(Effect.mapError(hostIoError))),
          Effect.flatMap(
            Effect.fnUntraced(function* (stdinPayload: string) {
              const encodedScript = Buffer.from(script, "utf8").toString("base64");
              const remoteCommand =
                `${REMOTE_PATH_PREFIX} sh -c '` +
                `if command -v node >/dev/null 2>&1; then R=node; elif command -v bun >/dev/null 2>&1; then R=bun; else echo "__NO_JS_RUNTIME__" >&2; exit 127; fi; ` +
                `S=$(printf "%s" "${encodedScript}" | base64 -d); ` +
                `exec "$R" -e "$S"'`;
              const result = yield* runSsh(
                [...sshArgvForMachine(machine, home), remoteCommand],
                stdinPayload,
                script === REMOTE_APPLY_SCRIPT
              );
              if (result.status === 255) return Result.fail(hostIoError("ssh exited 255 (unreachable)"));
              if (result.status !== 0) {
                const detail = Str.trim(result.stderr);
                return Result.fail(hostIoError(detail.length > 0 ? detail : `remote command exited ${result.status}`));
              }
              const parsed = decodeUnknownJsonOption(Str.trim(result.stdout));
              return O.match(parsed, {
                onNone: () =>
                  Result.fail(
                    AccountsError.make({ reason: "decode", message: "invalid JSON response from remote host" })
                  ),
                onSome: (value) => Result.succeed(value),
              });
            })
          ),
          Effect.flatMap(Effect.fromResult)
        )
      )
    )
);

const T3_SECRET_FINGERPRINTS_REL_PATH = ".config/beep/account-pool/t3-secret-fingerprints.json";

interface HostProbeResult {
  readonly cacheNames: ReadonlyArray<string>;
  readonly fileHashes: Record<string, string | null>;
  readonly grokPresent: boolean;
  readonly home: string;
  readonly secretFingerprints: Record<string, string>;
  readonly settings: Record<string, unknown>;
}

const REMOTE_PROBE_SCRIPT = `
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const cp = require("child_process");
if (os.hostname().split(".")[0].toLowerCase() === "grok-bot") throw new Error("grok-bot is excluded from enrollment");
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const home = os.homedir();
const settingsPath = path.join(home, ".t3", "userdata", "settings.json");
let settings = {};
let raw;
try {
  if (fs.lstatSync(settingsPath, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("settings.json is a symlink");
  raw = fs.readFileSync(settingsPath, "utf8");
} catch (err) {
  if (err.code !== "ENOENT" || fs.lstatSync(settingsPath, { throwIfNoEntry: false })) {
    process.stderr.write("Cannot read existing ~/.t3/userdata/settings.json: " + String(err) + "\\n");
    process.exit(1);
  }
}
if (raw !== undefined) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    process.stderr.write("Existing ~/.t3/userdata/settings.json is invalid JSON; refusing to overwrite it.\\n");
    process.exit(1);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    process.stderr.write("Existing ~/.t3/userdata/settings.json is not a JSON object; refusing to overwrite it.\\n");
    process.exit(1);
  }
  settings = parsed;
}
const fpPath = path.join(home, ".config", "beep", "account-pool", "t3-secret-fingerprints.json");
let secretFingerprints = {};
if (fs.existsSync(fpPath)) {
  try {
    const parsedFp = JSON.parse(fs.readFileSync(fpPath, "utf8"));
    if (parsedFp && typeof parsedFp === "object" && !Array.isArray(parsedFp)) {
      for (const [k, v] of Object.entries(parsedFp)) {
        if (typeof v === "string") secretFingerprints[k] = v;
      }
    }
  } catch {}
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
const cacheDir = path.dirname(fpPath);
const cacheNames = fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir) : [];
process.stdout.write(JSON.stringify({ home, cacheNames, grokPresent: grokCheck.status === 0, settings, secretFingerprints, fileHashes }));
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
    if (fs.lstatSync(settingsPath, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("settings.json is a symlink");
    if (fs.existsSync(settingsPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      fs.copyFileSync(settingsPath, settingsPath + ".bak." + stamp);
    }
    const tmpPath = path.join(settingsDir, ".settings.json.tmp." + process.pid);
    fs.writeFileSync(tmpPath, payload.settingsJson, { encoding: "utf8", mode: 0o600 });
    fs.rmSync(path.join(home, ".config", "beep", "account-pool", "t3-secret-fingerprints.json"), { force: true });
    fs.renameSync(tmpPath, settingsPath);
  }
  items.push({ item: "~/.t3/userdata/settings.json", action: payload.dryRun ? "would-change" : "changed", detail: payload.settingsDetail });
} else {
  items.push({ item: "~/.t3/userdata/settings.json", action: "unchanged", detail: payload.settingsDetail });
}

for (const file of payload.files || []) {
  const full = path.join(home, file.relativePath);
  const dir = path.dirname(full);
  const exists = fs.existsSync(full);
  const current = exists ? fs.readFileSync(full, "utf8") : null;
  if (current === file.content) {
    const fileModeActual = fs.statSync(full).mode & 0o777;
    const dirModeActual = fs.statSync(dir).mode & 0o777;
    const fileModeMismatch = fileModeActual !== file.fileMode;
    const dirModeMismatch = file.dirMode === 0o700 && dirModeActual !== 0o700;
    if (!fileModeMismatch && !dirModeMismatch) {
      items.push({ item: "~/" + file.relativePath, action: "unchanged", detail: "" });
      continue;
    }
    if (!payload.dryRun) {
      if (dirModeMismatch) fs.chmodSync(dir, 0o700);
      if (fileModeMismatch) fs.chmodSync(full, file.fileMode);
    }
    items.push({ item: "~/" + file.relativePath, action: payload.dryRun ? "would-change" : "changed", detail: "permissions" });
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

for (const rel of payload.retire) {
  if (!payload.dryRun) fs.rmSync(path.join(home, rel), {force:true});
  items.push({item: "~/" + rel, action: payload.dryRun ? "would-change" : "changed", detail: "retire cached key"});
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
  driver:providerInstances[id]?.driver,displayName:providerInstances[id]?.displayName,usageAccess:providerInstances[id]?.usageAccess,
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

const readExistingSettingsLocal = Effect.fn("AccountsPool.readExistingSettingsLocal")(
  (fs: FileSystem.FileSystem, settingsPath: string): Effect.Effect<Record<string, unknown>, HostError> =>
    Effect.gen(function* () {
      const entry = yield* fs
        .lstat(settingsPath)
        .pipe(Effect.catch((cause) => (cause.reason._tag === "NotFound" ? Effect.void : hostIoError(cause))));
      if (entry === undefined) return {};
      if (entry.type === "SymbolicLink") return yield* hostIoError("settings.json is a symlink");
      const raw = yield* fs
        .readFileString(settingsPath)
        .pipe(
          Effect.mapError((cause) => hostIoError(`Cannot read existing ~/.t3/userdata/settings.json: ${String(cause)}`))
        );
      const parsed = decodeUnknownJsonOption(raw);
      if (O.isNone(parsed) || !P.isObject(parsed.value) || A.isArray(parsed.value)) {
        return yield* AccountsError.make({
          reason: "decode",
          message: "Existing ~/.t3/userdata/settings.json is not a valid JSON object; refusing to overwrite it.",
        });
      }
      return parsed.value as Record<string, unknown>;
    })
);

const readSecretFingerprintsLocal = Effect.fn("AccountsPool.readSecretFingerprintsLocal")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  home: string
): Effect.fn.Return<Record<string, string>> {
  const fpPath = path.join(home, T3_SECRET_FINGERPRINTS_REL_PATH);
  const exists = yield* fs.exists(fpPath).pipe(Effect.orElseSucceed(() => false));
  if (!exists) return {};
  const raw = yield* fs.readFileString(fpPath).pipe(Effect.orElseSucceed(() => ""));
  const parsed = decodeUnknownJsonOption(raw);
  if (O.isNone(parsed) || !P.isObject(parsed.value) || A.isArray(parsed.value)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of R.toEntries(parsed.value as Record<string, unknown>)) {
    if (P.isString(value)) result[key] = value;
  }
  return result;
});

const probeLocal = Effect.fn("AccountsPool.probeLocal")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  relativeFiles: ReadonlyArray<string>
): Effect.fn.Return<HostProbeResult, HostError> {
  if (/^grok-bot(?:\.|$)/i.test(Os.hostname())) return yield* hostIoError("grok-bot is excluded from enrollment");
  const home = yield* localHomedir;
  const settingsPath = path.join(home, ".t3", "userdata", "settings.json");
  const settings = yield* readExistingSettingsLocal(fs, settingsPath);
  const secretFingerprints = yield* readSecretFingerprintsLocal(fs, path, home);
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
  const cacheNames = yield* fs
    .readDirectory(path.dirname(path.join(home, T3_SECRET_FINGERPRINTS_REL_PATH)))
    .pipe(Effect.catch((cause) => (cause.reason._tag === "NotFound" ? Effect.succeed([]) : hostIoError(cause))));
  return { home, cacheNames, grokPresent: grokCheck.status === 0, settings, secretFingerprints, fileHashes };
});

const applyLocalSettings = Effect.fn("AccountsPool.applyLocalSettings")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  home: string,
  payload: {
    readonly dryRun: boolean;
    readonly settingsChanged: boolean;
    readonly settingsJson: string | null;
    readonly settingsDetail: string;
  }
): Effect.fn.Return<AccountPoolPlanItem, HostError> {
  if (!payload.settingsChanged || payload.settingsJson === null) {
    return AccountPoolPlanItem.make({
      item: "~/.t3/userdata/settings.json",
      action: "unchanged",
      detail: payload.settingsDetail,
    });
  }
  const settingsDir = path.join(home, ".t3", "userdata");
  const settingsPath = path.join(settingsDir, "settings.json");
  if (!payload.dryRun) {
    yield* fs.makeDirectory(settingsDir, { recursive: true, mode: 0o700 }).pipe(Effect.mapError(hostIoError));
    const entry = yield* fs
      .lstat(settingsPath)
      .pipe(Effect.catch((cause) => (cause.reason._tag === "NotFound" ? Effect.void : hostIoError(cause))));
    if (entry?.type === "SymbolicLink") return yield* hostIoError("settings.json is a symlink");
    if (entry !== undefined) {
      const now = yield* DateTime.now;
      const stamp = pipe(DateTime.formatIso(now), Str.replace(/[:.]/g, "-"));
      yield* fs.copyFile(settingsPath, `${settingsPath}.bak.${stamp}`).pipe(Effect.mapError(hostIoError));
    }
    const tmpPath = path.join(settingsDir, `.settings.json.tmp.${process.pid}`);
    yield* fs.writeFileString(tmpPath, payload.settingsJson, { mode: 0o600 }).pipe(Effect.mapError(hostIoError));
    yield* fs
      .remove(path.join(home, T3_SECRET_FINGERPRINTS_REL_PATH), { force: true })
      .pipe(Effect.mapError(hostIoError));
    yield* fs.rename(tmpPath, settingsPath).pipe(Effect.mapError(hostIoError));
  }
  return AccountPoolPlanItem.make({
    item: "~/.t3/userdata/settings.json",
    action: payload.dryRun ? "would-change" : "changed",
    detail: payload.settingsDetail,
  });
});

const repairFileModesIfNeeded = Effect.fn("repairFileModesIfNeeded")(function* (
  fs: FileSystem.FileSystem,
  full: string,
  dir: string,
  fileMode: number,
  fileModeMismatch: boolean,
  dirModeMismatch: boolean
) {
  if (dirModeMismatch) yield* fs.chmod(dir, 0o700);
  if (fileModeMismatch) yield* fs.chmod(full, fileMode);
});

const checkAndRepairFileModes = (
  fs: FileSystem.FileSystem,
  full: string,
  dir: string,
  file: ManagedFileSpec,
  dryRun: boolean
): Effect.Effect<AccountPoolPlanItem, HostError> =>
  Effect.gen(function* () {
    const fileInfo = yield* fs.stat(full);
    const dirInfo = yield* fs.stat(dir);
    const fileModeMismatch = (fileInfo.mode & 0o777) !== file.fileMode;
    const dirModeMismatch = file.dirMode === 0o700 && (dirInfo.mode & 0o777) !== 0o700;
    if (!fileModeMismatch && !dirModeMismatch) {
      return AccountPoolPlanItem.make({ item: `~/${file.relativePath}`, action: "unchanged" as const, detail: "" });
    }
    if (!dryRun) {
      yield* repairFileModesIfNeeded(fs, full, dir, file.fileMode, fileModeMismatch, dirModeMismatch);
    }
    return AccountPoolPlanItem.make({
      item: `~/${file.relativePath}`,
      action: dryRun ? ("would-change" as const) : ("changed" as const),
      detail: "permissions",
    });
  }).pipe(Effect.mapError(hostIoError));

const applyLocalFile = Effect.fn("AccountsPool.applyLocalFile")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  home: string,
  file: ManagedFileSpec,
  dryRun: boolean
): Effect.fn.Return<AccountPoolPlanItem, HostError> {
  const full = path.join(home, file.relativePath);
  const dir = path.dirname(full);
  const exists = yield* fs.exists(full).pipe(Effect.orElseSucceed(() => false));
  const current = exists ? yield* fs.readFileString(full).pipe(Effect.orElseSucceed(() => null)) : null;
  if (current === file.content) {
    return yield* checkAndRepairFileModes(fs, full, dir, file, dryRun);
  }
  if (!dryRun) {
    yield* fs.makeDirectory(dir, { recursive: true, mode: file.dirMode }).pipe(Effect.mapError(hostIoError));
    if (file.dirMode === 0o700) {
      yield* fs.chmod(dir, 0o700).pipe(Effect.mapError(hostIoError));
    }
    const tmpPath = path.join(dir, `.${path.basename(full)}.tmp.${process.pid}`);
    yield* fs.writeFileString(tmpPath, file.content, { mode: file.fileMode }).pipe(Effect.mapError(hostIoError));
    yield* fs.chmod(tmpPath, file.fileMode).pipe(Effect.mapError(hostIoError));
    yield* fs.rename(tmpPath, full).pipe(Effect.mapError(hostIoError));
  }
  return AccountPoolPlanItem.make({
    item: `~/${file.relativePath}`,
    action: dryRun ? "would-change" : "changed",
    detail: "",
  });
});

const retiredKeyItems = (paths: ReadonlyArray<string>, dryRun: boolean): Array<AccountPoolPlanItem> =>
  A.map(paths, (rel) =>
    AccountPoolPlanItem.make({
      item: `~/${rel}`,
      action: dryRun ? "would-change" : "changed",
      detail: "retire cached key",
    })
  );

const applyLocal = Effect.fn("AccountsPool.applyLocal")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  payload: {
    readonly dryRun: boolean;
    readonly settingsChanged: boolean;
    readonly settingsJson: string | null;
    readonly settingsDetail: string;
    readonly retire: ReadonlyArray<string>;
    readonly files: ReadonlyArray<ManagedFileSpec>;
  }
): Effect.fn.Return<
  { readonly items: ReadonlyArray<AccountPoolPlanItem>; readonly warnings: ReadonlyArray<string> },
  HostError
> {
  const home = yield* localHomedir;
  const warnings: Array<string> = [];
  const grokCheck = runSpawnSync(["sh", "-c", "command -v grok >/dev/null 2>&1"]);
  if (grokCheck.status !== 0) {
    warnings.push("no grok binary found on host; Console and OpenAI credit wrappers require grok");
  }
  const settingsItem = yield* applyLocalSettings(fs, path, home, payload);
  const items: Array<AccountPoolPlanItem> = [settingsItem];
  for (const file of payload.files) {
    const fileItem = yield* applyLocalFile(fs, path, home, file, payload.dryRun);
    items.push(fileItem);
  }
  for (const rel of payload.retire) {
    if (!payload.dryRun) yield* fs.remove(path.join(home, rel), { force: true }).pipe(Effect.mapError(hostIoError));
  }
  items.push(...retiredKeyItems(payload.retire, payload.dryRun));
  return { items, warnings };
});

const readOpSecret = (reference: string): Effect.Effect<O.Option<Redacted.Redacted<string>>> =>
  Effect.sync(() => {
    const result = runSpawnSync(["op", "read", reference]);
    if (result.status !== 0) return O.none();
    const trimmed = Str.trim(result.stdout);
    return trimmed.length > 0 ? O.some(Redacted.make(trimmed)) : O.none();
  });

const collectMcpSecretRefs = (mcpServers: AccountPoolManifest["mcpServers"]): ReadonlyArray<string> =>
  A.flatMap(R.values(mcpServers), (server) => {
    const vars = server.transport.type === "stdio" ? server.transport.env : server.transport.headers;
    return A.filter(
      A.map(vars, (variable) => variable.secretRef),
      P.isString
    );
  });

const billingKeys = (manifest: AccountPoolManifest) => [
  ...A.flatMap(manifest.consoleCredits, (c) =>
    c.adminKeyRef !== undefined ? [{ kind: "anthropicadmin", name: c.name, ref: c.adminKeyRef }] : []
  ),
  ...A.flatMap(manifest.openaiCredits, (c) =>
    c.enabled && c.adminKeyRef !== undefined ? [{ kind: "openaiadmin", name: c.name, ref: c.adminKeyRef }] : []
  ),
  ...(manifest.venice !== undefined ? [{ kind: "venice", name: "default", ref: manifest.venice.keyRef }] : []),
];
const collectManifestSecretRefs = (manifest: AccountPoolManifest, local: boolean): ReadonlyArray<string> =>
  A.dedupe([
    ...A.map(manifest.claudePlans, (plan) => plan.tokenRef),
    ...A.map(manifest.consoleCredits, (credit) => credit.apiKeyRef),
    ...A.map(
      A.filter(manifest.openaiCredits, (credit) => credit.enabled),
      (credit) => credit.apiKeyRef
    ),
    ...(local ? A.map(billingKeys(manifest), (k) => k.ref) : []),
    ...collectMcpSecretRefs(manifest.mcpServers),
  ]);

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
  const byName = HashMap.fromIterable(A.map(manifest.machines, (machine) => [machine.name, machine] as const));
  const unknown = A.filter(requestedHosts, (host) => !HashMap.has(byName, host));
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
    const found = O.getOrUndefined(HashMap.get(byName, host));
    if (found !== undefined) selected.push(found);
  }
  return Effect.succeed(selected);
};

const creditKeyPath = (provider: string, name: string, reference: string): string =>
  `.config/beep/account-pool/${provider}-${name}-${sha256Hex(reference)}.key`;

const staleCreditKeys = (
  names: ReadonlyArray<string>,
  secretFilePaths: ReadonlyArray<string>,
  manifest: AccountPoolManifest
) => {
  const currentPaths = HashSet.fromIterable(secretFilePaths);
  const accounts = HashSet.fromIterable([
    ...A.map(manifest.consoleCredits, (entry) => `console-${entry.name}`),
    ...A.map(manifest.openaiCredits, (entry) => `openai-${entry.name}`),
  ]);
  return A.flatMap(names, (name) => {
    const match = /^((?:console|openai|anthropicadmin|openaiadmin|venice)-[a-z0-9-]+)-[0-9a-f]{64}\.key$/.exec(name);
    const rel = `.config/beep/account-pool/${name}`;
    if (match === null || HashSet.has(currentPaths, rel)) return [];
    return /^(?:anthropicadmin|openaiadmin|venice)-/.test(name) || HashSet.has(accounts, match[1] ?? "") ? [rel] : [];
  });
};

const billingFile = (
  key: ReturnType<typeof billingKeys>[number],
  value: Redacted.Redacted<string>
): ManagedFileSpec => ({
  relativePath: creditKeyPath(key.kind, key.name, key.ref),
  content: `${Redacted.value(value)}\n`,
  fileMode: 0o600,
  dirMode: 0o700,
  isSecret: true,
});

const appendCreditManagedFiles = (input: {
  readonly files: Array<ManagedFileSpec>;
  readonly skippedFiles: Array<AccountPoolPlanItem>;
  readonly base: "grokc" | "grokx";
  readonly keyPrefix: "console" | "openai";
  readonly name: string;
  readonly apiKeyRef: string;
  readonly resolvedSecrets: HashMap.HashMap<string, Redacted.Redacted<string>>;
  readonly includeSecretFiles: boolean;
}): void => {
  input.files.push({
    relativePath: `.local/bin/${input.base}-${input.name}`,
    content: renderCreditsAccountWrapper({ base: input.base, name: input.name }),
    fileMode: 0o755,
    dirMode: 0o755,
    isSecret: false,
  });
  if (!input.includeSecretFiles) return;
  const key = O.getOrUndefined(HashMap.get(input.resolvedSecrets, input.apiKeyRef));
  if (key !== undefined) {
    input.files.push({
      relativePath: creditKeyPath(input.keyPrefix, input.name, input.apiKeyRef),
      content: `${Redacted.value(key)}\n`,
      fileMode: 0o600,
      dirMode: 0o700,
      isSecret: true,
    });
    return;
  }
  input.skippedFiles.push(
    AccountPoolPlanItem.make({
      item: `~/${creditKeyPath(input.keyPrefix, input.name, input.apiKeyRef)}`,
      action: "skipped",
      detail: `key missing in 1Password (${input.apiKeyRef})`,
    })
  );
};

const appendClaudePlanFiles = (input: {
  readonly files: Array<ManagedFileSpec>;
  readonly skippedFiles: Array<AccountPoolPlanItem>;
  readonly manifest: AccountPoolManifest;
  readonly resolvedSecrets: HashMap.HashMap<string, Redacted.Redacted<string>>;
  readonly includeSecretFiles: boolean;
}): void => {
  for (const plan of input.manifest.claudePlans) {
    if (!input.includeSecretFiles) {
      input.files.push({
        relativePath: `.local/bin/claude-${plan.name}`,
        content: renderClaudePlanWrapper(plan.name),
        fileMode: 0o755,
        dirMode: 0o755,
        isSecret: false,
      });
      continue;
    }
    const token = O.getOrUndefined(HashMap.get(input.resolvedSecrets, plan.tokenRef));
    if (token === undefined) {
      input.skippedFiles.push(
        AccountPoolPlanItem.make({
          item: `~/.config/beep/account-pool/claude-${plan.name}.token`,
          action: "skipped",
          detail: `token missing in 1Password (${plan.tokenRef})`,
        })
      );
      continue;
    }
    input.files.push(
      {
        relativePath: `.config/beep/account-pool/claude-${plan.name}.token`,
        content: `${Redacted.value(token)}\n`,
        fileMode: 0o600,
        dirMode: 0o700,
        isSecret: true,
      },
      {
        relativePath: `.local/bin/claude-${plan.name}`,
        content: renderClaudePlanWrapper(plan.name),
        fileMode: 0o755,
        dirMode: 0o755,
        isSecret: false,
      }
    );
  }
};

/**
 * Report billing files skipped after successful token storage.
 *
 * **Example** (Inspect the staging function)
 *
 * ```ts
 * import { stageTokenBillingKeys } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(typeof stageTokenBillingKeys) // function
 * ```
 *
 * @returns The stored reference and individual staging failures.
 * @category services
 * @since 0.0.0
 */
export const stageTokenBillingKeys = Effect.fn("AccountsPool.stageTokenBillingKeys")(function* <E>(
  reference: string,
  manifest: AccountPoolManifest,
  stage: (key: ReturnType<typeof billingKeys>[number]) => Effect.Effect<boolean, E>
) {
  const skippedFiles: Array<AccountPoolPlanItem> = [];
  for (const key of billingKeys(manifest)) {
    const staged = yield* stage(key).pipe(Effect.option);
    if (!O.contains(staged, true))
      skippedFiles.push(
        AccountPoolPlanItem.make({
          item: creditKeyPath(key.kind, key.name, key.ref),
          action: "skipped",
          detail: O.isNone(staged) ? "could not stage billing key" : "billing key unavailable",
        })
      );
  }
  return { reference, skippedFiles };
});

const appendBillingKeys = (
  manifest: AccountPoolManifest,
  resolvedSecrets: HashMap.HashMap<string, Redacted.Redacted<string>>,
  files: Array<ManagedFileSpec>,
  skippedFiles: Array<AccountPoolPlanItem>
) => {
  for (const key of billingKeys(manifest)) {
    const value = HashMap.get(resolvedSecrets, key.ref);
    if (O.isSome(value)) files.push(billingFile(key, value.value));
    else
      skippedFiles.push(
        AccountPoolPlanItem.make({
          item: creditKeyPath(key.kind, key.name, key.ref),
          action: "skipped",
          detail: "billing key unavailable",
        })
      );
  }
};
const buildManagedFiles = (
  manifest: AccountPoolManifest,
  resolvedSecrets: HashMap.HashMap<string, Redacted.Redacted<string>>,
  options: { readonly includeSecretFiles: boolean; readonly local: boolean }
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
      content: renderGrokOpenAiConfigToml({
        openaiCredits: manifest.openaiCredits,
        failoverMembers: A.flatMap(manifest.failover.pools, (pool) => pool.members),
      }),
      fileMode: 0o644,
      dirMode: 0o755,
      isSecret: false,
    },
  ];
  const skippedFiles: Array<AccountPoolPlanItem> = [];
  if (options.includeSecretFiles && options.local) appendBillingKeys(manifest, resolvedSecrets, files, skippedFiles);
  for (const credit of manifest.consoleCredits) {
    appendCreditManagedFiles({
      files,
      skippedFiles,
      base: "grokc",
      keyPrefix: "console",
      name: credit.name,
      apiKeyRef: credit.apiKeyRef,
      resolvedSecrets,
      includeSecretFiles: options.includeSecretFiles,
    });
  }

  for (const credit of manifest.openaiCredits) {
    if (!credit.enabled) {
      skippedFiles.push(
        AccountPoolPlanItem.make({
          item: `~/.config/beep/account-pool/openai-${credit.name}.key`,
          action: "skipped",
          detail: "not claimed",
        })
      );
      continue;
    }
    appendCreditManagedFiles({
      files,
      skippedFiles,
      base: "grokx",
      keyPrefix: "openai",
      name: credit.name,
      apiKeyRef: credit.apiKeyRef,
      resolvedSecrets,
      includeSecretFiles: options.includeSecretFiles,
    });
  }

  appendClaudePlanFiles({
    files,
    skippedFiles,
    manifest,
    resolvedSecrets,
    includeSecretFiles: options.includeSecretFiles,
  });

  return { files, skippedFiles };
};

const probeMachine = Effect.fn("AccountsPool.probeMachine")(
  (
    fs: FileSystem.FileSystem,
    path: Path.Path,
    machine: PoolMachineEntry,
    relativeFiles: ReadonlyArray<string>
  ): Effect.Effect<HostProbeResult, HostError> =>
    machine.transport === "local"
      ? probeLocal(fs, path, relativeFiles)
      : runRemoteNode(fs, machine, REMOTE_PROBE_SCRIPT, { files: relativeFiles }).pipe(
          Effect.map((raw) => raw as HostProbeResult)
        )
);

const hasNonEmptyEnvVar = (env: NodeJS.ProcessEnv, key: string): boolean => {
  const value = env[key];
  return value !== undefined && value.length > 0;
};

const hasGuiSessionEnv = (env: NodeJS.ProcessEnv): boolean =>
  hasNonEmptyEnvVar(env, "DBUS_SESSION_BUS_ADDRESS") &&
  (hasNonEmptyEnvVar(env, "DISPLAY") || hasNonEmptyEnvVar(env, "WAYLAND_DISPLAY"));

const discoverUserBusEnv = Effect.fn("AccountsPool.discoverUserBusEnv")(function* (
  fs: FileSystem.FileSystem,
  env: NodeJS.ProcessEnv
): Effect.fn.Return<O.Option<NodeJS.ProcessEnv>> {
  const uid = process.geteuid?.();
  const ruid = process.getuid?.();
  if (uid === undefined || uid === 0 || uid !== ruid) return O.none();
  const runtime = `/run/user/${uid}`;
  const bus = `${runtime}/bus`;
  const hasBus = yield* fs.exists(bus).pipe(Effect.orElseSucceed(() => false));
  if (!hasBus) return O.none();
  return O.some({ ...env, XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}` });
});

const detectGuiEnv = Effect.fn("AccountsPool.detectGuiEnv")(
  (fs: FileSystem.FileSystem): Effect.Effect<O.Option<NodeJS.ProcessEnv>> =>
    Effect.gen(function* () {
      const baseEnv: NodeJS.ProcessEnv = { ...process.env };
      for (const key of ["DBUS_SESSION_BUS_ADDRESS", "DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR"]) {
        const configured = yield* Config.option(Config.String(key)).pipe(Effect.orElseSucceed(O.none<string>));
        if (O.isSome(configured)) baseEnv[key] = configured.value;
        else delete baseEnv[key];
      }
      const envOpt = hasGuiSessionEnv(baseEnv) ? O.some(baseEnv) : yield* discoverUserBusEnv(fs, baseEnv);
      if (O.isNone(envOpt)) return O.none();
      const check = runSpawnSync(["busctl", "--user", "status"], { env: envOpt.value });
      return check.status === 0 ? envOpt : O.none();
    })
);

const findPlasmaHelper = Effect.fn("AccountsPool.findPlasmaHelper")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path
): Effect.fn.Return<O.Option<string>> {
  const candidate = path.resolve(
    import.meta.dirname,
    "../../../../../../../.claude/skills/plasma-sensitive-entry/scripts/transport.ts"
  );
  const exists = yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false));
  return exists ? O.some(candidate) : O.none();
});

const requestCodeViaPlasmaDialog = Effect.fn("AccountsPool.requestCodeViaPlasmaDialog")(function* (
  helperPath: string,
  title: string,
  label: string,
  timeoutSeconds: number,
  env: NodeJS.ProcessEnv
): Effect.fn.Return<O.Option<Buffer>> {
  const mod = yield* Effect.tryPromise({
    try: () =>
      import(helperPath) as Promise<{
        readonly requestCode: (
          title: string,
          label: string,
          timeout: number,
          env: NodeJS.ProcessEnv
        ) => Effect.Effect<{ readonly status: number; readonly answer: Buffer }>;
      }>,
    catch: () => undefined,
  }).pipe(Effect.option);
  if (O.isNone(mod)) return O.none();
  const result = yield* mod.value
    .requestCode(title, label, timeoutSeconds, env)
    .pipe(Effect.catchCause(() => Effect.succeed({ status: 2, answer: Buffer.alloc(0) })));
  if (result.status === 0 && result.answer.length > 0) {
    return O.some(result.answer);
  }
  result.answer.fill(0);
  return O.none();
});

const upsertOpItemField = (
  existingFields: ReadonlyArray<Record<string, unknown>>,
  field: string,
  token: string
): Array<Record<string, unknown>> => {
  let updated = false;
  const nextFields: Array<Record<string, unknown>> = A.map(existingFields, (entry) => {
    if (entry.section == null && (entry.id === field || entry.label === field)) {
      updated = true;
      return { ...entry, value: token };
    }
    return entry;
  });
  if (!updated) {
    nextFields.push({ id: field, label: field, type: "CONCEALED", value: token });
  }
  return nextFields;
};

const updateExistingOpItem = Effect.fn("AccountsPool.updateExistingOpItem")(function* (input: {
  readonly reference: string;
  readonly vault: string;
  readonly item: string;
  readonly field: string;
  readonly token: string;
  readonly existingStdout: string;
}): Effect.fn.Return<void, AccountsError> {
  const decoded = yield* S.decodeEffect(UnknownJson)(input.existingStdout).pipe(
    Effect.mapError((cause) =>
      AccountsError.make({
        reason: "decode",
        message: `Failed to decode existing 1Password item for ${input.reference}.`,
        cause,
      })
    )
  );
  if (!P.isObject(decoded) || A.isArray(decoded)) {
    return yield* AccountsError.make({
      reason: "decode",
      message: `Existing 1Password item for ${input.reference} is not a JSON object.`,
    });
  }
  const itemJson = decoded as Record<string, unknown>;
  const existingFields = A.isArray(itemJson.fields) ? (itemJson.fields as ReadonlyArray<Record<string, unknown>>) : [];
  const nextFields = upsertOpItemField(existingFields, input.field, input.token);
  const editStdin = yield* encodeUnknownJsonEffect({ ...itemJson, fields: nextFields }).pipe(
    Effect.mapError((cause) =>
      AccountsError.make({
        reason: "decode",
        message: `Failed to encode 1Password edit payload for ${input.reference}.`,
        cause,
      })
    )
  );
  const editResult = runSpawnSync(["op", "item", "edit", input.item, "--vault", input.vault, "-"], {
    stdin: editStdin,
  });
  if (editResult.status !== 0) {
    return yield* AccountsError.make({
      reason: "io",
      message: `Failed to update 1Password item for ${input.reference}: ${redactKnownSecrets({
        text: Str.trim(editResult.stderr),
        secrets: [input.token],
      })}`,
    });
  }
});

const createNewOpItem = Effect.fn("AccountsPool.createNewOpItem")(function* (input: {
  readonly reference: string;
  readonly vault: string;
  readonly item: string;
  readonly field: string;
  readonly token: string;
}): Effect.fn.Return<void, AccountsError> {
  const template = {
    title: input.item,
    category: "API_CREDENTIAL",
    fields: [{ id: input.field, label: input.field, type: "CONCEALED", value: input.token }],
  };
  const createStdin = yield* encodeUnknownJsonEffect(template).pipe(
    Effect.mapError((cause) =>
      AccountsError.make({
        reason: "decode",
        message: `Failed to encode 1Password create payload for ${input.reference}.`,
        cause,
      })
    )
  );
  const createResult = runSpawnSync(["op", "item", "create", "--vault", input.vault, "--template", "/dev/stdin"], {
    stdin: createStdin,
  });
  if (createResult.status !== 0) {
    return yield* AccountsError.make({
      reason: "io",
      message: `Failed to create 1Password item for ${input.reference}: ${redactKnownSecrets({
        text: Str.trim(createResult.stderr),
        secrets: [input.token],
      })}`,
    });
  }
});

const storeTokenInOp = Effect.fn("AccountsPool.storeTokenInOp")(function* (
  reference: string,
  token: string
): Effect.fn.Return<void, AccountsError> {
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
    return yield* updateExistingOpItem({ reference, vault, item, field, token, existingStdout: existing.stdout });
  }
  const inventory = runSpawnSync(["op", "item", "list", "--vault", vault, "--format", "json"]);
  const listed = decodeUnknownJsonOption(inventory.stdout);
  if (
    inventory.status !== 0 ||
    O.isNone(listed) ||
    !A.isArray(listed.value) ||
    /^[a-z0-9]{26}$/i.test(item) ||
    A.some(
      listed.value,
      (row) => !P.isObject(row) || !("id" in row && "title" in row) || row.id === item || row.title === item
    )
  ) {
    return yield* AccountsError.make({
      reason: "io",
      message: `Could not confirm that the item for ${reference} is absent.`,
    });
  }
  return yield* createNewOpItem({ reference, vault, item, field, token });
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
    }) => Effect.Effect<
      { readonly reference: string; readonly skippedFiles: ReadonlyArray<AccountPoolPlanItem> },
      AccountsError
    >;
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

const unreachableHostPlan = (host: string, error: string): AccountPoolHostPlan =>
  AccountPoolHostPlan.make({
    host,
    reachable: false,
    items: [],
    warnings: [],
    error,
  });

const collectSecretFilePaths = (manifest: AccountPoolManifest, local: boolean): ReadonlyArray<string> => [
  ...(local ? A.map(billingKeys(manifest), (k) => creditKeyPath(k.kind, k.name, k.ref)) : []),
  ...A.map(manifest.consoleCredits, (credit) => creditKeyPath("console", credit.name, credit.apiKeyRef)),
  ...A.map(
    A.filter(manifest.openaiCredits, (credit) => credit.enabled),
    (credit) => creditKeyPath("openai", credit.name, credit.apiKeyRef)
  ),
  ...A.map(manifest.claudePlans, (plan) => `.config/beep/account-pool/claude-${plan.name}.token`),
];

const buildPlanItemsForProbe = (input: {
  readonly manifest: AccountPoolManifest;
  readonly disabledInstances: PoolMachineEntry["disabledInstances"];
  readonly probe: HostProbeResult;
  readonly managedFiles: {
    readonly files: ReadonlyArray<ManagedFileSpec>;
    readonly skippedFiles: ReadonlyArray<AccountPoolPlanItem>;
  };
  readonly secretFilePaths: ReadonlyArray<string>;
}): { readonly items: ReadonlyArray<AccountPoolPlanItem>; readonly warnings: ReadonlyArray<string> } => {
  const merged = mergeT3Settings({
    existing: input.probe.settings,
    manifest: input.manifest,
    disabledInstances: input.disabledInstances,
    remoteHome: input.probe.home,
    resolvedSecrets: HashMap.empty(),
    redactForPlan: true,
    knownSecretFingerprints: input.probe.secretFingerprints,
  });
  const warnings: Array<string> = input.probe.grokPresent
    ? []
    : ["no grok binary found on host; Console and OpenAI credit wrappers require grok"];
  const items: Array<AccountPoolPlanItem> = [
    ...A.map(merged.instanceChanges, (change) =>
      AccountPoolPlanItem.make({
        item: `settings.providerInstances.${change.instanceId}`,
        action: (change.action === "changed" ? "would-change" : change.action) as AccountPoolItemAction,
        detail: change.detail,
      })
    ),
    ...A.map(merged.mcpServerChanges, (mcp) =>
      AccountPoolPlanItem.make({
        item: `settings.mcpServers.${mcp.serverName}`,
        action: (mcp.action === "changed" ? "would-change" : mcp.action) as AccountPoolItemAction,
        detail: "secrets redacted",
      })
    ),
    AccountPoolPlanItem.make({
      item: "settings.usageLimitFailover",
      action: merged.failoverChanged ? "would-change" : "unchanged",
      detail: `${merged.failoverPoolCount} pools, waitForReset=${input.manifest.failover.waitForReset}`,
    }),
    ...A.map(input.managedFiles.files, (file) => {
      const currentHash = input.probe.fileHashes[file.relativePath] ?? null;
      const desiredHash = sha256Hex(file.content);
      return AccountPoolPlanItem.make({
        item: `~/${file.relativePath}`,
        action: (currentHash === desiredHash ? "unchanged" : "would-change") as AccountPoolItemAction,
        detail: `mode 0${file.fileMode.toString(8)}`,
      });
    }),
    ...A.map(input.secretFilePaths, (secretPath) => {
      const exists = (input.probe.fileHashes[secretPath] ?? null) !== null;
      return AccountPoolPlanItem.make({
        item: `~/${secretPath}`,
        action: exists ? ("unverified" as const) : ("would-change" as const),
        detail: exists ? "present (redacted; verified on enroll)" : "missing (redacted; written on enroll)",
      });
    }),
    ...retiredKeyItems(staleCreditKeys(input.probe.cacheNames, input.secretFilePaths, input.manifest), true),
    ...input.managedFiles.skippedFiles,
  ];
  return { items, warnings };
};

const planSingleMachine = Effect.fn("AccountsPool.planSingleMachine")(function* (input: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly manifest: AccountPoolManifest;
  readonly machine: PoolMachineEntry;
  readonly managedFiles: {
    readonly files: ReadonlyArray<ManagedFileSpec>;
    readonly skippedFiles: ReadonlyArray<AccountPoolPlanItem>;
  };
  readonly secretFilePaths: ReadonlyArray<string>;
  readonly probeFilePaths: ReadonlyArray<string>;
}): Effect.fn.Return<{ readonly plan: AccountPoolHostPlan; readonly failed: boolean }> {
  const probed = yield* probeMachine(input.fs, input.path, input.machine, input.probeFilePaths).pipe(Effect.result);
  if (Result.isFailure(probed)) {
    return { plan: unreachableHostPlan(input.machine.name, probed.failure.message), failed: true };
  }
  const { items, warnings } = buildPlanItemsForProbe({
    manifest: input.manifest,
    disabledInstances: input.machine.disabledInstances,
    probe: probed.success,
    managedFiles: input.managedFiles,
    secretFilePaths: input.secretFilePaths,
  });
  return {
    plan: AccountPoolHostPlan.make({ host: input.machine.name, reachable: true, items, warnings }),
    failed: false,
  };
});

const maybeOpenOauthUrl = Effect.fn("AccountsPool.openOauthUrl")(function* (seen: string, guiEnv: NodeJS.ProcessEnv) {
  const urlMatch = Str.match(URL_RE)(seen);
  if (O.isNone(urlMatch)) return false;
  const url = Str.replace(/[).,'"]+$/, "")(urlMatch.value[0]);
  const failed = () =>
    AccountsError.make({ reason: "login", message: "Could not open the authorization URL with xdg-open." });
  const status = yield* Effect.tryPromise({
    try: (signal) =>
      Bun.spawn(["xdg-open", url], { signal, env: guiEnv, stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited,
    catch: failed,
  }).pipe(Effect.timeoutOrElse({ duration: "30 seconds", orElse: failed }));
  if (status !== 0) return yield* failed();
  return true;
});

const promptAndWriteAuthCode = Effect.fn("AccountsPool.promptAndWriteAuthCode")(function* (input: {
  readonly helperPath: string;
  readonly planName: string;
  readonly guiEnv: NodeJS.ProcessEnv;
  readonly terminal: Bun.Terminal;
}): Effect.fn.Return<void, AccountsError> {
  const codeOpt = yield* requestCodeViaPlasmaDialog(
    input.helperPath,
    `Claude setup-token (${input.planName})`,
    `Paste the authorization code for Claude plan "${input.planName}"; it goes only to claude setup-token.`,
    300,
    input.guiEnv
  );
  if (O.isNone(codeOpt)) {
    return yield* AccountsError.make({
      reason: "login",
      message: `Cancelled or timed out waiting for authorization code for plan "${input.planName}".`,
    });
  }
  try {
    input.terminal.write(codeOpt.value);
    yield* Effect.sleep(Duration.millis(250));
    input.terminal.write("\r");
  } finally {
    codeOpt.value.fill(0);
  }
});

const pollSetupTokenTick = Effect.fn("AccountsPool.pollSetupTokenTick")(function* (input: {
  readonly pty: { seen: string; alive: boolean; carry: string };
  readonly terminal: Bun.Terminal;
  readonly helperPath: string;
  readonly planName: string;
  readonly guiEnv: NodeJS.ProcessEnv;
  readonly state: { openedUrl: boolean; promptedCode: boolean };
}): Effect.fn.Return<O.Option<string>, AccountsError> {
  const captured = extractClaudeSetupToken(input.pty.seen);
  if (O.isSome(captured)) {
    input.pty.seen = "";
    return captured;
  }
  if (!input.state.openedUrl) {
    input.state.openedUrl = yield* maybeOpenOauthUrl(input.pty.seen, input.guiEnv);
  }
  if (input.state.openedUrl && !input.state.promptedCode && PROMPT_RE.test(input.pty.seen)) {
    input.state.promptedCode = true;
    yield* promptAndWriteAuthCode({
      helperPath: input.helperPath,
      planName: input.planName,
      guiEnv: input.guiEnv,
      terminal: input.terminal,
    });
  }
  if (input.state.promptedCode && OAUTH_ERROR_RE.test(input.pty.seen)) {
    input.pty.seen = "";
    return yield* AccountsError.make({
      reason: "login",
      message: `claude setup-token rejected the authorization code for plan "${input.planName}" (expired, already used, or from an earlier tab).`,
    });
  }
  return O.none();
});

const pollSetupToken = Effect.fn("AccountsPool.pollSetupToken")(function* (input: {
  readonly pty: { seen: string; alive: boolean; carry: string };
  readonly terminal: Bun.Terminal;
  readonly helperPath: string;
  readonly planName: string;
  readonly guiEnv: NodeJS.ProcessEnv;
}): Effect.fn.Return<string, AccountsError> {
  const state = { openedUrl: false, promptedCode: false };
  const deadline = (yield* Clock.currentTimeMillis) + 300_000;

  while ((yield* Clock.currentTimeMillis) < deadline) {
    const captured = yield* pollSetupTokenTick({ ...input, state });
    if (O.isSome(captured)) return captured.value;
    if (!input.pty.alive) break;
    yield* Effect.sleep(Duration.millis(200));
  }

  const finalToken = extractClaudeSetupToken(input.pty.seen);
  input.pty.seen = "";
  if ((yield* Clock.currentTimeMillis) >= deadline) {
    return yield* AccountsError.make({ reason: "login", message: "Claude token capture timed out." });
  }
  if (O.isSome(finalToken)) return finalToken.value;
  return yield* AccountsError.make({
    reason: "login",
    message: `claude setup-token exited without emitting a token for plan "${input.planName}".`,
  });
});

const captureClaudeSetupToken = (input: {
  readonly helperPath: string;
  readonly planName: string;
  readonly guiEnv: NodeJS.ProcessEnv;
}): Effect.Effect<string, AccountsError> =>
  Effect.scoped(
    Effect.gen(function* () {
      const pty = { seen: "", alive: true, carry: "" };
      const decoder = new TextDecoder();
      const terminal = new Bun.Terminal({
        cols: 240,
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
        env: { ...input.guiEnv, BROWSER: "true" },
      });
      child.exited.then(() => {
        pty.alive = false;
      });
      yield* Effect.addFinalizer(
        Effect.fnUntraced(function* () {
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
      return yield* pollSetupToken({
        pty,
        terminal,
        helperPath: input.helperPath,
        planName: input.planName,
        guiEnv: input.guiEnv,
      }).pipe(
        Effect.timeoutOrElse({
          duration: "5 minutes",
          orElse: () =>
            Effect.fail(AccountsError.make({ reason: "login", message: "Claude token capture timed out." })),
        })
      );
    })
  );

const resolveManifestSecrets = Effect.fn("AccountsPool.resolveManifestSecrets")(
  (manifest: AccountPoolManifest, local: boolean): Effect.Effect<HashMap.HashMap<string, Redacted.Redacted<string>>> =>
    Effect.gen(function* () {
      const refs = collectManifestSecretRefs(manifest, local);
      let resolvedSecrets = HashMap.empty<string, Redacted.Redacted<string>>();
      for (const ref of refs) {
        const value = yield* readOpSecret(ref);
        if (O.isSome(value)) resolvedSecrets = HashMap.set(resolvedSecrets, ref, value.value);
      }
      return resolvedSecrets;
    })
);

const buildFingerprintFileSpec = Effect.fn("AccountsPool.buildFingerprintFileSpec")(function* (
  fingerprints: Readonly<Record<string, string>>
): Effect.fn.Return<O.Option<ManagedFileSpec>, AccountsError> {
  if (R.keys(fingerprints).length === 0) return O.none();
  const content = `${yield* encodePrettyJsonEffect(fingerprints).pipe(
    Effect.mapError((cause) =>
      AccountsError.make({ reason: "decode", message: "Failed to encode secret fingerprints JSON.", cause })
    )
  )}\n`;
  return O.some({
    relativePath: T3_SECRET_FINGERPRINTS_REL_PATH,
    content,
    fileMode: 0o600,
    dirMode: 0o700,
    isSecret: true,
  });
});

const applyHostPayload = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  machine: PoolMachineEntry,
  payload: {
    readonly dryRun: boolean;
    readonly settingsChanged: boolean;
    readonly settingsJson: string | null;
    readonly settingsDetail: string;
    readonly retire: ReadonlyArray<string>;
    readonly files: ReadonlyArray<ManagedFileSpec>;
  }
): Effect.Effect<
  { readonly items: ReadonlyArray<AccountPoolPlanItem>; readonly warnings: ReadonlyArray<string> },
  HostError
> =>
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

const enrollSingleMachine = Effect.fn("AccountsPool.enrollSingleMachine")(function* (input: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly manifest: AccountPoolManifest;
  readonly machine: PoolMachineEntry;
  readonly dryRun: boolean;
  readonly resolvedSecrets: HashMap.HashMap<string, Redacted.Redacted<string>>;
  readonly managed: {
    readonly files: ReadonlyArray<ManagedFileSpec>;
    readonly skippedFiles: ReadonlyArray<AccountPoolPlanItem>;
  };
}): Effect.fn.Return<{ readonly plan: AccountPoolHostPlan; readonly failed: boolean }, AccountsError> {
  const probed = yield* probeMachine(input.fs, input.path, input.machine, []).pipe(Effect.result);
  if (Result.isFailure(probed)) {
    return { plan: unreachableHostPlan(input.machine.name, probed.failure.message), failed: true };
  }

  const probe = probed.success;
  const merged = mergeT3Settings({
    existing: probe.settings,
    manifest: input.manifest,
    disabledInstances: input.machine.disabledInstances,
    remoteHome: probe.home,
    resolvedSecrets: input.resolvedSecrets,
    redactForPlan: false,
    knownSecretFingerprints: probe.secretFingerprints,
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

  const fingerprintFile = yield* buildFingerprintFileSpec(merged.secretFingerprints);
  const files = O.isSome(fingerprintFile) ? [...input.managed.files, fingerprintFile.value] : input.managed.files;
  const retire = staleCreditKeys(
    probe.cacheNames,
    collectSecretFilePaths(input.manifest, input.machine.transport === "local"),
    input.manifest
  );
  const payload = {
    retire,
    dryRun: input.dryRun,
    settingsChanged: merged.changed,
    settingsJson,
    settingsDetail,
    files,
  };

  const appliedResult = yield* applyHostPayload(input.fs, input.path, input.machine, payload).pipe(Effect.result);
  if (Result.isFailure(appliedResult)) {
    const scrubbed = redactKnownSecrets({
      text: appliedResult.failure.message,
      secrets: input.resolvedSecrets.pipe(HashMap.values, A.fromIterable, A.map(Redacted.value)),
    });
    return { plan: unreachableHostPlan(input.machine.name, scrubbed), failed: true };
  }

  const skippedInstanceItems: ReadonlyArray<AccountPoolPlanItem> = A.map(
    A.filter(merged.instanceChanges, (change) => change.action === "skipped"),
    (change) =>
      AccountPoolPlanItem.make({
        item: `settings.providerInstances.${change.instanceId}`,
        action: "skipped",
        detail: change.detail,
      })
  );
  const warnings = [
    ...appliedResult.success.warnings,
    ...A.flatMap(merged.instanceChanges, (change) =>
      change.literalFallback === undefined ? [] : [`${change.instanceId}: ${change.literalFallback}`]
    ),
    ...A.map(merged.skippedMcpSecrets, (key) => `MCP secret missing in 1Password: ${key}`),
  ];

  return {
    plan: AccountPoolHostPlan.make({
      host: input.machine.name,
      reachable: true,
      items: [...appliedResult.success.items, ...skippedInstanceItems, ...input.managed.skippedFiles],
      warnings,
    }),
    failed: false,
  };
});

interface RawHostStatus {
  readonly claudeRaw: ReadonlyArray<{
    readonly plan: string;
    readonly stdout: string;
    readonly wrapperInstalled: boolean;
  }>;
  readonly instances: ReadonlyArray<PoolInstanceStatus>;
  readonly t3Version: string | null;
}

const decodePresentation = S.decodeUnknownOption(
  S.Struct({
    driver: S.optionalKey(S.String),
    displayName: S.optionalKey(S.String),
    usageAccess: S.optionalKey(S.String),
  })
);
const probeLocalStatus = Effect.fn("AccountsPool.probeLocalStatus")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  instanceIds: ReadonlyArray<string>,
  claudePlans: ReadonlyArray<string>
): Effect.fn.Return<RawHostStatus, HostError> {
  const home = yield* localHomedir;
  const settings = yield* readExistingSettingsLocal(fs, path.join(home, ".t3", "userdata", "settings.json"));
  const providerInstances =
    P.isObject(settings.providerInstances) && !A.isArray(settings.providerInstances)
      ? (settings.providerInstances as Record<string, unknown>)
      : {};
  const instances: ReadonlyArray<PoolInstanceStatus> = A.map(instanceIds, (instanceId) =>
    PoolInstanceStatus.make({
      instanceId,
      ...O.getOrElse(decodePresentation(providerInstances[instanceId]), () => ({})),
      present: R.has(providerInstances, instanceId),
    })
  );
  const claudeRaw: Array<{ readonly plan: string; readonly wrapperInstalled: boolean; readonly stdout: string }> = [];
  for (const plan of claudePlans) {
    const wrapper = path.join(home, ".local", "bin", `claude-${plan}`);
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
});

const statusSingleMachine = Effect.fn("AccountsPool.statusSingleMachine")(function* (input: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly machine: PoolMachineEntry;
  readonly manifest: AccountPoolManifest;
  readonly instanceIds: ReadonlyArray<string>;
  readonly claudePlans: ReadonlyArray<string>;
}): Effect.fn.Return<{ readonly status: AccountPoolHostStatus; readonly failed: boolean }> {
  const rawStatus: Effect.Effect<RawHostStatus, HostError> =
    input.machine.transport === "local"
      ? probeLocalStatus(input.fs, input.path, input.instanceIds, input.claudePlans)
      : runRemoteNode(input.fs, input.machine, REMOTE_STATUS_SCRIPT, {
          instanceIds: input.instanceIds,
          claudePlans: input.claudePlans,
        }).pipe(Effect.map((raw) => raw as RawHostStatus));

  const resolved = yield* rawStatus.pipe(Effect.result);
  if (Result.isFailure(resolved)) {
    return {
      status: AccountPoolHostStatus.make({
        host: input.machine.name,
        reachable: false,
        instances: [],
        claudeCommands: [],
        error: resolved.failure.message,
      }),
      failed: true,
    };
  }

  const claudeCommands: ReadonlyArray<ClaudeCommandStatus> = A.map(resolved.success.claudeRaw, (entry) => {
    if (!entry.wrapperInstalled) {
      return ClaudeCommandStatus.make({
        plan: entry.plan,
        wrapperInstalled: false,
        signedIn: false,
        tier: "missing",
      });
    }
    const parsed = parseClaudeAuthTier(entry.stdout);
    return ClaudeCommandStatus.make({
      plan: entry.plan,
      wrapperInstalled: true,
      signedIn: parsed.signedIn,
      tier: parsed.tier,
    });
  });

  const t3Version =
    P.isString(resolved.success.t3Version) && Str.trim(resolved.success.t3Version).length > 0
      ? Str.trim(resolved.success.t3Version)
      : undefined;

  return {
    status: AccountPoolHostStatus.make({
      host: input.machine.name,
      reachable: true,
      ...(t3Version === undefined ? {} : { t3Version }),
      instances: A.map(resolved.success.instances, (row) => {
        const managed = A.findFirst(
          [...input.manifest.claudePlans, ...input.manifest.chatgptPlans],
          (p) => p.instanceId === row.instanceId
        );
        const credit = A.findFirst(
          [...input.manifest.consoleCredits, ...A.filter(input.manifest.openaiCredits, (c) => c.enabled)],
          (c) => c.instanceId === row.instanceId
        );
        const desired = {
          ...(O.isSome(credit) ? { displayName: credit.value.displayName } : {}),
          ...(O.isSome(managed) ? { displayName: managed.value.displayName, usageAccess: "allowed" as const } : {}),
          ...input.manifest.instances?.[row.instanceId],
        };
        const { detail } = presentationDiff({ current: { ...row }, desired });
        return row.present && detail.length > 0 ? PoolInstanceStatus.make({ ...row, drift: detail }) : row;
      }),
      claudeCommands,
    }),
    failed: false,
  };
});

const makeAccountsPool = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  return {
    plan: Effect.fn("AccountsPool.plan")(function* ({ hosts, manifestPath }) {
      const manifest = yield* loadManifestFromPath(fs, manifestPath);
      const machines = yield* selectMachines(manifest, hosts);
      const managedFiles = buildManagedFiles(manifest, HashMap.empty(), { includeSecretFiles: false, local: false });

      const results: Array<AccountPoolHostPlan> = [];
      let hadFailure = false;
      for (const machine of machines) {
        const secretFilePaths = collectSecretFilePaths(manifest, machine.transport === "local");
        const probeFilePaths = [...A.map(managedFiles.files, (file) => file.relativePath), ...secretFilePaths];
        const outcome = yield* planSingleMachine({
          fs,
          path,
          manifest,
          machine,
          managedFiles,
          secretFilePaths,
          probeFilePaths,
        });
        if (outcome.failed) hadFailure = true;
        results.push(outcome.plan);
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
      const reference = parseOpReference(plan.value.tokenRef);
      if (O.isNone(reference) || Str.includes(reference.value.field, "/")) {
        return yield* AccountsError.make({
          reason: "usage",
          message: "Token capture requires an unsectioned 1Password field.",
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
          message: "Cannot locate .claude/skills/plasma-sensitive-entry/scripts/transport.ts.",
        });
      }

      const tokenValue = yield* captureClaudeSetupToken({
        helperPath: helperOpt.value,
        planName,
        guiEnv: envOpt.value,
      });

      yield* storeTokenInOp(plan.value.tokenRef, tokenValue);
      const home = yield* localHomedir;
      return yield* stageTokenBillingKeys(
        plan.value.tokenRef,
        manifest,
        Effect.fnUntraced(function* (key) {
          const value = yield* readOpSecret(key.ref);
          if (O.isNone(value)) return false;
          yield* applyLocalFile(fs, path, home, billingFile(key, value.value), false);
          return true;
        })
      );
    }),

    enroll: Effect.fn("AccountsPool.enroll")(function* ({ hosts, dryRun, manifestPath }) {
      const manifest = yield* loadManifestFromPath(fs, manifestPath);
      const machines = yield* selectMachines(manifest, hosts);
      const resolvedSecrets = yield* resolveManifestSecrets(
        manifest,
        A.some(machines, (m) => m.transport === "local")
      );

      const results: Array<AccountPoolHostPlan> = [];
      let hadFailure = false;
      for (const machine of machines) {
        const managed = buildManagedFiles(manifest, resolvedSecrets, {
          includeSecretFiles: true,
          local: machine.transport === "local",
        });
        const outcome = yield* enrollSingleMachine({
          fs,
          path,
          manifest,
          machine,
          dryRun,
          resolvedSecrets,
          managed,
        });
        if (outcome.failed) hadFailure = true;
        results.push(outcome.plan);
      }
      return { hosts: results, hadFailure };
    }),

    status: Effect.fn("AccountsPool.status")(function* ({ hosts, manifestPath }) {
      const manifest = yield* loadManifestFromPath(fs, manifestPath);
      const machines = yield* selectMachines(manifest, hosts);
      const instanceIds = A.dedupe([
        ...collectManifestInstanceIds({ manifest, onlyEnabledOpenAi: true }),
        ...R.keys(manifest.instances ?? {}),
      ]);
      const claudePlans = A.map(manifest.claudePlans, (entry) => entry.name);

      const results: Array<AccountPoolHostStatus> = [];
      let hadFailure = false;
      for (const machine of machines) {
        const outcome = yield* statusSingleMachine({ fs, path, machine, manifest, instanceIds, claudePlans });
        if (outcome.failed) hadFailure = true;
        results.push(outcome.status);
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
