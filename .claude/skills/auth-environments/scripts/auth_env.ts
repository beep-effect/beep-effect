#!/usr/bin/env bun
/** Fleet Claude and Codex login; OAuth code bytes stay in the private FIFO and remote PTY. */
import * as Fs from "node:fs";
import * as Os from "node:os";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { runOwned } from "../../plasma-sensitive-entry/scripts/prompt.ts";
import { requestCode, runAdapter } from "../../plasma-sensitive-entry/scripts/transport.ts";

const bin = `${Os.homedir()}/.local/bin`;
export const HELPER = new URL("../../plasma-sensitive-entry/scripts/prompt.ts", import.meta.url).pathname;
/** `BROWSER=true` keeps xdg-open from starting a terminal browser that would capture the pasted code. */
export const REMOTE_PATH = "env BROWSER=true PATH=$HOME/.local/bin:$HOME/.bun/bin:/usr/local/bin:$PATH";
export const HOSTS: Record<string, readonly [string, boolean, string | undefined]> = {
  "grok-bot": ["ssh-grok-bot", false, undefined],
  "beep-worker": ["ssh-beep-worker-yubi", true, "dankserver-agent"],
  dankserver: ["ssh-dankserver-worker", true, "dankserver-agent"],
  "tbk-worker": ["ssh-tbk-worker", true, undefined],
  "tom-pc-1-wsl": ["ssh-tom-pc-1-wsl", true, undefined],
};
export const Provider = LiteralKit(["claude", "codex"]);
export type Provider = typeof Provider.Type;
export const HostAuth = S.Struct({
  installed: S.Boolean,
  ok: S.Boolean,
  account: S.UndefinedOr(S.String),
  version: S.optional(S.String),
  accountId: S.optional(S.String),
});
export const CodexAuthFile = S.fromJsonString(S.Struct({ tokens: S.Struct({ account_id: S.String }) }));
export type HostAuth = typeof HostAuth.Type;
export const URL_RE = /https:\/\/(?:[a-z0-9.-]+\.)?(?:claude\.(?:ai|com)|anthropic\.com)\/\S*oauth\/authorize\S+/;
export const OK_RE = /[Ll]ogin successful|[Ll]ogged in as|[Ss]uccessfully (?:logged|authenticated|signed)/;
export const BAD_RE = /[Ii]nvalid (?:code|grant)|[Aa]uthentication failed|OAuth error|Error:|error:/;
export const PROMPT_RE = /[Pp]aste code/;
export const CODEX_URL_RE = /https:\/\/(?:[a-z0-9-]+\.)*openai\.com\/[^\s'"<>]+/;
export const CODEX_CODE_RE = /one-time code[^\n]*\n\s*([A-Za-z0-9]{4,}(?:-[A-Za-z0-9]{3,})*)(?=[ \t]*\n)/;
export const CODEX_OK_RE = /Successfully logged in/;
export const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\r/g;
export const ANSI_TAIL = /\x1b(?:\[[0-9;?]*|\][^\x07\x1b]*\x1b?)?$/;
export const ANSI_CARRY_LIMIT = 4096;
/** Strips ANSI from a PTY chunk, carrying an unfinished escape sequence over to the next chunk. */
export const stripAnsiChunk = (carry: string, chunk: string) => {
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
export const NO_CLI = "__auth_env_no_cli__";
export const ACCOUNT_MARK = "__auth_env_account__=";
export const CODEX_MIN_VERSION = "0.174.0";
export const CONNECT_TIMEOUT_SECONDS = 10;
export const CODEX_APPROVAL_SECONDS = 15 * 60 + 30;
const log = (host: string, message: string) => console.log(`[${host}] ${message}`);
export class CodeRejected extends S.TaggedError<CodeRejected>()("CodeRejected", {}) {}
export class CodexRetry extends S.TaggedError<CodexRetry>()("CodexRetry", {
  reason: S.String,
}) {}
export class HostUnreachable extends S.TaggedError<HostUnreachable>()("HostUnreachable", {
  host: S.String,
  reason: S.String,
}) {}
/** POSIX single-word shell quoting, matching shlex.quote. */
export const quote = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'"'"'`)}'`;
/** Wrapper-only SSH route with a dedicated per-host control socket. */
export function sshArgv(host: string) {
  return [
    `${bin}/${HOSTS[host]?.[0]}`,
    "-o",
    `ConnectTimeout=${CONNECT_TIMEOUT_SECONDS}`,
    "-o",
    "ControlMaster=auto",
    "-o",
    "ControlPersist=1h",
    "-o",
    `ControlPath=${Os.homedir()}/.ssh/cm-auth-${host}`,
  ];
}
/** Quote email only; HOME and PATH expand on the remote host. */
export const loginCommand = (email: string) => `${REMOTE_PATH} claude auth login --claudeai --email ${quote(email)}`;
export const codexLoginCommand = () => `${REMOTE_PATH} codex login --device-auth`;
/** Prints `NO_CLI` instead of failing when the provider's CLI is absent on the host. */
export const statusCommand = (provider: Provider) => {
  const guard = (name: string) => `command -v ${name} >/dev/null 2>&1 || { echo ${NO_CLI}; exit 0; }`;
  const script = Provider.match(provider, {
    claude: () => `${guard("claude")}; exec claude auth status 2>&1`,
    codex: () =>
      `${guard("codex")}; codex --version 2>&1 | head -n 1; codex login status 2>&1; ` +
      `grep -o '"account_id": *"[0-9A-Za-z-]\\{6\\}' "\${CODEX_HOME:-$HOME/.codex}/auth.json" 2>/dev/null` +
      ` | head -n 1 | sed 's/.*"/${ACCOUNT_MARK}/'`,
  });
  return `${REMOTE_PATH} sh -c ${quote(script)}`;
};
const versionParts = (value: string) =>
  pipe(
    value,
    Str.split("."),
    A.map((part) => Number(part))
  );
/** True when `version` is older than `minimum`; both are dotted numbers such as `0.174.0`. */
export const versionBelow = (version: string, minimum: string) => {
  const have = versionParts(version);
  const need = versionParts(minimum);
  return pipe(
    A.makeBy(Math.max(have.length, need.length), (index) => (have[index] ?? 0) - (need[index] ?? 0)),
    A.findFirst((difference) => difference !== 0),
    O.match({ onNone: () => false, onSome: (difference) => difference < 0 })
  );
};
export const parseClaudeStatus = (text: string): Effect.Effect<HostAuth> =>
  Effect.gen(function* () {
    const data: unknown = yield* S.decodeEffect(S.fromJsonString(S.Unknown))(
      text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)
    );
    if (P.isObject(data))
      return {
        installed: true,
        account: "email" in data && P.isString(data.email) ? data.email : undefined,
        ok: "loggedIn" in data && Boolean(data.loggedIn),
      };
    return { installed: true, account: undefined, ok: false };
  }).pipe(Effect.catchCause(() => Effect.succeed({ installed: true, account: undefined, ok: false })));
const firstGroup = (text: string, pattern: RegExp) =>
  pipe(
    text,
    Str.match(pattern),
    O.flatMap((found) => O.fromUndefinedOr(found[1])),
    O.getOrUndefined
  );
/** Keeps only the login method; the masked key fragment after " - " is dropped. */
export const parseCodexStatus = (text: string): HostAuth => {
  const clean = pipe(text, Str.replace(ANSI, ""));
  const method = firstGroup(clean, /Logged in using (?:an? )?([^\n]+)/);
  const version = firstGroup(clean, /codex-cli (\d+(?:\.\d+)+)/);
  const accountId = firstGroup(clean, new RegExp(`${ACCOUNT_MARK}([0-9A-Za-z-]{6})`));
  return {
    installed: true,
    ok: method !== undefined,
    account: method === undefined ? undefined : pipe(method, Str.split(" - "), A.headNonEmpty, Str.trim) || "unknown",
    ...(version === undefined ? {} : { version }),
    ...(accountId === undefined ? {} : { accountId }),
  };
};
export const parseStatus = (provider: Provider, text: string): Effect.Effect<HostAuth> =>
  text.includes(NO_CLI)
    ? Effect.succeed({ installed: false, account: undefined, ok: false })
    : Provider.match(provider, {
        claude: () => parseClaudeStatus(text),
        codex: () => Effect.succeed(parseCodexStatus(text)),
      });
/** The URL must be an openai.com page and the code must follow the one-time-code line. */
export const codexDevicePrompt = (text: string) => {
  const url = pipe(
    text,
    Str.match(CODEX_URL_RE),
    O.map((found) => pipe(found[0], Str.replace(/[).,]+$/, ""))),
    O.getOrUndefined
  );
  const code = firstGroup(text, CODEX_CODE_RE);
  return url && code ? { url, code } : undefined;
};

const remote = Effect.fn("Auth.remote")(function* (host: string, argv: readonly string[], timeout: number) {
  const result = yield* runOwned(argv, process.env, timeout).pipe(
    Effect.mapError(
      (error) =>
        new HostUnreachable({
          host,
          reason: error._tag === "TimeoutError" ? `no answer within ${timeout} s` : error.message,
        })
    )
  );
  if (result.status === 255) return yield* new HostUnreachable({ host, reason: "ssh exited 255" });
  return result;
});
const openMaster = Effect.fn("Auth.openMaster")(function* (host: string) {
  if (HOSTS[host]?.[2] === "dankserver-agent" && !Fs.existsSync(`${Os.homedir()}/.ssh/agent-dankserver.sock`))
    yield* remote(host, [`${bin}/ssh-dankserver-yubi`, "-G"], 60);
  if (Fs.existsSync(`${Os.homedir()}/.ssh/cm-auth-${host}`)) return;
  if (HOSTS[host]?.[1]) log(host, "touch the YubiKey now");
  const result = yield* remote(host, [...sshArgv(host), "-fN"], 120);
  if (result.status !== 0) return yield* new HostUnreachable({ host, reason: `ssh exited ${result.status}` });
});
const status = Effect.fn("Auth.status")(function* (host: string, provider: Provider) {
  yield* openMaster(host);
  const result = yield* remote(host, [...sshArgv(host), statusCommand(provider)], 120);
  return yield* parseStatus(provider, result.output.toString("utf8"));
});
const workstationAccount = Effect.fn("Auth.workstationAccount")(function* () {
  const file = `${process.env.CODEX_HOME ?? `${Os.homedir()}/.codex`}/auth.json`;
  const text = yield* Effect.try(() => Fs.readFileSync(file, "utf8")).pipe(Effect.option);
  if (text._tag === "None") return undefined;
  const decoded = yield* S.decodeEffect(CodexAuthFile)(text.value).pipe(Effect.option);
  return decoded._tag === "Some" ? decoded.value.tokens.account_id.slice(0, 6) : undefined;
});
const guiEnv = Effect.fn("Auth.guiEnv")(function* () {
  let env: NodeJS.ProcessEnv = { ...process.env };
  // A complete selected session remains intact. Discovery is current-user-only.
  if (!(env.DBUS_SESSION_BUS_ADDRESS && (env.DISPLAY || env.WAYLAND_DISPLAY))) {
    const uid = process.geteuid?.();
    if (!uid || uid !== process.getuid?.()) return undefined;
    const runtime = `/run/user/${uid}`;
    const bus = `${runtime}/bus`;
    const ownership = yield* Effect.try(() => [Fs.lstatSync(runtime), Fs.lstatSync(bus)]).pipe(Effect.option);
    if (ownership._tag === "None") return undefined;
    const [directory, socket] = ownership.value;
    if (
      !directory?.isDirectory() ||
      directory.uid !== uid ||
      directory.mode & 0o077 ||
      !socket?.isSocket() ||
      socket.uid !== uid
    )
      return undefined;
    const metadata = { XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}` };
    if (Object.entries(metadata).some(([key, value]) => env[key] !== undefined && env[key] !== value)) return undefined;
    env = { ...env, ...metadata };
  }
  const result = yield* runOwned(["busctl", "--user", "status"], env, 5);
  return result.status === 0 ? env : undefined;
});

const remotePty = Effect.fn("Auth.remotePty")(function* (host: string, command: string) {
  const pty = { seen: "", alive: true, carry: "" };
  const decoder = new TextDecoder();
  // Bun's Linux PTY API supplies the same controlling terminal as openpty + SSH -tt.
  const terminal = new Bun.Terminal({
    cols: 80,
    rows: 24,
    data(_terminal, bytes) {
      const next = stripAnsiChunk(pty.carry, decoder.decode(bytes, { stream: true }));
      pty.carry = next.carry;
      pty.seen += next.clean;
      if (pty.seen.length > 65536) pty.seen = pty.seen.slice(-65536);
    },
  });
  const child = Bun.spawn([...sshArgv(host), "-tt", command], { terminal });
  child.exited.then(() => {
    pty.alive = false;
  });
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      if (pty.alive) child.kill("SIGTERM");
      yield* Effect.tryPromise(() => child.exited).pipe(
        Effect.timeout("10 seconds"),
        Effect.catchCause(() =>
          Effect.gen(function* () {
            child.kill("SIGKILL");
            yield* Effect.tryPromise(() => child.exited).pipe(Effect.timeout("5 seconds"), Effect.ignore);
          })
        )
      );
      terminal.close();
      pty.seen = "";
    })
  );
  return { pty, terminal };
});

const login = Effect.fn("Auth.login")((host: string, email: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* openMaster(host);
      const { pty, terminal } = yield* remotePty(host, loginCommand(email));
      const found = yield* pollUntil(
        () =>
          pipe(
            pty.seen,
            Str.match(URL_RE),
            O.map((found) => pipe(found[0], Str.replace(/[).,'"]+$/, ""))),
            O.getOrUndefined
          ) ?? (pty.alive ? undefined : ("exited" as const)),
        "200 millis"
      ).pipe(Effect.timeoutOption(Duration.seconds(120)));
      if (O.isNone(found) || found.value === "exited") {
        log(host, "no OAuth URL within 120 s");
        return false;
      }
      const url = found.value;
      const env = yield* guiEnv();
      if (!env) {
        log(host, "dialog unavailable");
        return false;
      }
      let attempt = 0;
      const once = Effect.gen(function* () {
        attempt++;
        // xdg-open is intentionally short-lived; scoped process cleanup covers cancellation.
        yield* Effect.forkChild(runOwned(["xdg-open", url], env, 30));
        log(host, `browser + KDE code dialog opened (attempt ${attempt})`);
        const result = yield* requestCode(
          `${host}: Claude Code sign-in`,
          `Paste the authorization code from the browser; it goes only to \`claude auth login\` on ${host}`,
          300,
          env
        ).pipe(
          Effect.raceFirst(
            Effect.gen(function* () {
              while (pty.alive) yield* Effect.sleep("200 millis");
              return { status: 2, answer: Buffer.alloc(0) };
            })
          )
        );
        if (!pty.alive) {
          result.answer.fill(0);
          log(host, "remote login exited before the code arrived");
          return false;
        }
        if (!result.answer.length || result.answer.some((byte) => byte < 0x20 || byte === 0x7f)) {
          result.answer.fill(0);
          log(
            host,
            result.status === 1
              ? "cancelled"
              : result.status === 3 || result.status === -3
                ? "timed out"
                : "dialog unavailable"
          );
          return false;
        }
        pty.seen = "";
        try {
          terminal.write(result.answer);
          terminal.write("\n");
        } finally {
          result.answer.fill(0);
        }
        const verdict = yield* pollUntil(
          () =>
            OK_RE.test(pty.seen)
              ? ("ok" as const)
              : BAD_RE.test(pty.seen) || PROMPT_RE.test(pty.seen)
                ? ("bad" as const)
                : pty.alive
                  ? undefined
                  : ("eof" as const),
          "200 millis"
        ).pipe(Effect.timeoutOption(Duration.seconds(120)));
        pty.seen = "";
        if (O.isSome(verdict) && verdict.value === "ok") {
          log(host, "login successful");
          return true;
        }
        if (O.isSome(verdict) && verdict.value === "bad") {
          log(host, "code rejected; reopening");
          return yield* new CodeRejected();
        }
        log(host, `no confirmation (${O.isSome(verdict) ? verdict.value : "timeout"})`);
        return false;
      });
      return yield* once.pipe(
        Effect.retry({ times: 2, while: (error) => error instanceof CodeRejected }),
        Effect.catchTag("CodeRejected", () => Effect.succeed(false))
      );
    })
  )
);

const pollUntil = Effect.fn("Auth.pollUntil")(function* <A>(probe: () => A | undefined, every: Duration.Input) {
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    yield* Effect.sleep(every);
  }
});
const codexAttempt = Effect.fn("Auth.codexAttempt")((host: string, env: NodeJS.ProcessEnv, attempt: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { pty } = yield* remotePty(host, codexLoginCommand());
      const found = yield* pollUntil(
        () => codexDevicePrompt(pty.seen) ?? (pty.alive ? undefined : ("exited" as const)),
        "200 millis"
      ).pipe(Effect.timeoutOption(Duration.seconds(120)));
      if (O.isNone(found)) return yield* new CodexRetry({ reason: "no device code within 120 s" });
      if (found.value === "exited")
        return yield* new CodexRetry({ reason: "codex login exited before printing a device code" });
      const prompt = found.value;
      yield* Effect.forkChild(runOwned(["xdg-open", prompt.url], env, 30));
      const shown = yield* runOwned(
        [
          "notify-send",
          "--app-name=auth-environments",
          "--urgency=critical",
          "--icon=dialog-password",
          `${host}: Codex sign-in`,
          `Enter ${prompt.code} on the OpenAI page that just opened (expires in 15 minutes). Cancel if you did not start this.`,
        ],
        env,
        15
      ).pipe(Effect.catchCause(() => Effect.succeed({ status: 1, output: Buffer.alloc(0) })));
      if (shown.status !== 0) {
        log(host, "notification unavailable");
        return false;
      }
      log(host, `browser + code notification opened (attempt ${attempt}); waiting for approval`);
      const verdict = yield* pollUntil(
        () => (CODEX_OK_RE.test(pty.seen) ? ("ok" as const) : pty.alive ? undefined : ("exited" as const)),
        "500 millis"
      ).pipe(Effect.timeoutOption(Duration.seconds(CODEX_APPROVAL_SECONDS)));
      if (O.isNone(verdict)) {
        log(host, "no approval within 15 minutes");
        return false;
      }
      if (verdict.value === "exited") return yield* new CodexRetry({ reason: "codex login exited without success" });
      log(host, "login successful");
      return true;
    })
  )
);
const codexLogin = Effect.fn("Auth.codexLogin")(function* (host: string) {
  yield* openMaster(host);
  const env = yield* guiEnv();
  if (!env) {
    log(host, "desktop session unavailable");
    return false;
  }
  let attempt = 0;
  return yield* Effect.suspend(() => codexAttempt(host, env, ++attempt)).pipe(
    Effect.tapError((error) =>
      Effect.sync(() => log(host, error instanceof CodexRetry ? error.reason : String(error)))
    ),
    Effect.retry({ times: 2, while: (error) => error instanceof CodexRetry }),
    Effect.catchTag("CodexRetry", () => Effect.succeed(false))
  );
});

export interface HostOps<R> {
  readonly status: (host: string, provider: Provider) => Effect.Effect<HostAuth, HostUnreachable, R>;
  readonly login: (host: string, provider: Provider, email: string) => Effect.Effect<boolean, unknown, R>;
  readonly workstationAccount: () => Effect.Effect<string | undefined, never, R>;
}
/** One summary phrase per host: login method, masked account and CLI version. */
export const describeCodex = (state: HostAuth, home: string | undefined) =>
  [
    state.ok ? state.account || "unknown" : "not logged in",
    ...(state.accountId === undefined
      ? []
      : [
          `account ${state.accountId}…${home !== undefined && state.accountId !== home ? " (not this workstation's)" : ""}`,
        ]),
    ...(state.version === undefined ? [] : [`codex ${state.version}`]),
  ].join(", ");
export const USAGE = "usage: auth_env.ts {status,login} [--provider claude|codex] [--email EMAIL] [--force] [HOST ...]";
export const main = Effect.fn("Auth.main")(function* <R>(argv: readonly string[], ops: HostOps<R>) {
  const args = [...argv];
  const action = args.shift();
  if (action !== "status" && action !== "login") {
    console.error(USAGE);
    return 2;
  }
  let email: string | undefined;
  let providerArg: string | undefined = Provider.Enum.claude;
  let force = false;
  const hosts: string[] = [];
  while (args.length) {
    const arg = args.shift();
    if (arg === "--email") email = args.shift();
    else if (arg === "--provider") providerArg = args.shift();
    else if (arg === "--force") force = true;
    else if (arg) hosts.push(arg);
  }
  if (!S.is(Provider)(providerArg)) {
    console.error(`unknown provider: ${providerArg ?? "(missing)"}; known: ${Provider.literals.join(", ")}`);
    return 2;
  }
  const provider = providerArg;
  if (!hosts.length) hosts.push(...Object.keys(HOSTS));
  const unknown = hosts.filter((host) => !(host in HOSTS));
  if (unknown.length) {
    console.error(`unknown host(s): ${unknown.join(", ")}; known: ${Object.keys(HOSTS).join(", ")}`);
    return 1;
  }
  if (action === "login" && provider === "claude" && !email) {
    console.error("login needs --email");
    return 1;
  }
  if (provider === "codex" && email) {
    console.error("codex login takes no --email: the browser's ChatGPT session decides the account");
    return 1;
  }
  const summary: Record<string, string> = {};
  const failed: string[] = [];
  const home = provider === "codex" ? yield* ops.workstationAccount() : undefined;
  for (const host of hosts) {
    summary[host] = yield* Effect.gen(function* () {
      const before = yield* ops.status(host, provider);
      if (!before.installed) {
        log(host, `${provider} CLI not installed; skipped`);
        return `skipped (no ${provider} CLI)`;
      }
      if (provider === "codex") {
        log(host, `currently ${describeCodex(before, home)}`);
        if (before.version !== undefined && versionBelow(before.version, CODEX_MIN_VERSION)) {
          failed.push(host);
          return `${describeCodex(before, home)}  <-- needs codex ${CODEX_MIN_VERSION} or newer: upgrade the CLI on this host${action === "login" ? "; login skipped" : " before logging in"}`;
        }
        if (action === "status") return describeCodex(before, home);
        const comparable = home !== undefined && before.accountId !== undefined;
        if (before.ok && !force && (!comparable || before.accountId === home))
          return `${describeCodex(before, home)} (unchanged${comparable ? "" : "; account not compared"}; --force signs in again)`;
        const signedIn = yield* ops.login(host, provider, "");
        const after = yield* ops.status(host, provider);
        const sameAccount = home === undefined || after.accountId === undefined || after.accountId === home;
        const landed = signedIn && after.ok && sameAccount;
        if (!landed) failed.push(host);
        return `${describeCodex(after, home)}${landed ? "" : !signedIn || !after.ok ? "  <-- login failed" : `  <-- expected account ${home}…`}`;
      }
      log(host, `currently ${before.account || "unknown"}${before.ok ? "" : " (not logged in)"}`);
      if (action === "status") return before.ok ? before.account || "unknown" : "not logged in";
      if (before.account === email && !force) return `${before.account} (unchanged)`;
      const signedIn = yield* ops.login(host, provider, email ?? "");
      const after = yield* ops.status(host, provider);
      if (!signedIn || after.account !== email) failed.push(host);
      return `${after.account || "unknown"}${!signedIn ? "  <-- login failed" : after.account === email ? "" : `  <-- expected ${email}`}`;
    }).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          failed.push(host);
          if (error instanceof HostUnreachable) {
            log(host, `unreachable: ${error.reason}`);
            return "unreachable";
          }
          log(host, `failed: ${String(error)}`);
          return "failed";
        })
      )
    );
  }
  console.log("\nsummary:");
  for (const [host, line] of Object.entries(summary)) console.log(`  ${host.padEnd(14)} ${line}`);
  return failed.length ? 1 : 0;
});
export const hostOps = {
  status: (host: string, provider: Provider) => status(host, provider),
  login: (host: string, provider: Provider, email: string) =>
    Provider.match(provider, { claude: () => login(host, email), codex: () => codexLogin(host) }),
  workstationAccount: () => workstationAccount(),
};
if (import.meta.main)
  process.exitCode = await runAdapter(main(process.argv.slice(2), hostOps).pipe(Effect.provide(BunServices.layer)), 1);
