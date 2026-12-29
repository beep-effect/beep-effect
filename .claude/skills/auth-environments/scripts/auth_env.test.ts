import { expect, spyOn, test } from "bun:test";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Effect from "effect/Effect";
import {
  ACCOUNT_MARK,
  ANSI,
  BAD_RE,
  CODEX_MIN_VERSION,
  CODEX_OK_RE,
  CONNECT_TIMEOUT_SECONDS,
  codexDevicePrompt,
  codexLoginCommand,
  describeCodex,
  HELPER,
  HOSTS,
  HostUnreachable,
  loginCommand,
  main,
  NO_CLI,
  OK_RE,
  PROMPT_RE,
  parseCodexStatus,
  parseStatus,
  REMOTE_PATH,
  sshArgv,
  statusCommand,
  stripAnsiChunk,
  URL_RE,
  versionBelow,
} from "./auth_env.ts";
import type { HostAuth, Provider } from "./auth_env.ts";

const sample =
  "Opening browser to sign in…\r\nIf the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&client_id=x&state=y&login_hint=a%40example.invalid\r\nPaste code here if prompted > ";
const codexSample =
  "\r\nFollow these steps to sign in with ChatGPT using device code authorization:\r\n\r\n1. Open this link in your browser and sign in to your account\r\n   \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m\r\n\r\n2. Enter this one-time code \x1b[90m(expires in 15 minutes)\x1b[0m\r\n   \x1b[94mWXYZ-12AB9\x1b[0m\r\n\r\n\x1b[90mDevice codes are a common phishing target. Never share this code.\x1b[0m\r\n";
test("recorded OAuth URL output", () => {
  const url = URL_RE.exec(sample.replace(ANSI, ""))?.[0];
  expect(url?.startsWith("https://claude.com/cai/oauth/authorize?")).toBe(true);
  expect(url).not.toContain("Paste");
});
test("recorded prompt and outcome strings", () => {
  expect(PROMPT_RE.test(sample)).toBe(true);
  expect(OK_RE.test("Login successful.")).toBe(true);
  expect(BAD_RE.test("OAuth error: invalid_grant")).toBe(true);
  expect(OK_RE.test(sample)).toBe(false);
});
test("codex device-auth output yields the openai.com URL and the one-time code", () => {
  expect(codexDevicePrompt(codexSample.replace(ANSI, ""))).toEqual({
    url: "https://auth.openai.com/codex/device",
    code: "WXYZ-12AB9",
  });
});
test("codex device-auth output is not read before the code line arrives", () => {
  const partial = codexSample.slice(0, codexSample.indexOf("2. Enter")).replace(ANSI, "");
  expect(codexDevicePrompt(partial)).toBeUndefined();
});
test("a codex URL on any other host is never opened", () => {
  const forged = codexSample.replace("https://auth.openai.com", "https://auth.openai.com.example.invalid");
  expect(codexDevicePrompt(forged.replace(ANSI, ""))).toBeUndefined();
  const lookalike = codexSample.replace("https://auth.openai.com", "https://evilopenai.com");
  expect(codexDevicePrompt(lookalike.replace(ANSI, ""))).toBeUndefined();
  expect(codexDevicePrompt("one-time code\n   ABCD-EFGH\nhttps://evil.example.invalid/device")).toBeUndefined();
});
test("codex success line", () => {
  expect(CODEX_OK_RE.test("Successfully logged in\r\n")).toBe(true);
  expect(CODEX_OK_RE.test(codexSample)).toBe(false);
});
test("codex status keeps the login method and drops any key fragment", () => {
  expect(parseCodexStatus("Logged in using ChatGPT\n")).toEqual({ installed: true, ok: true, account: "ChatGPT" });
  const apiKey = parseCodexStatus("Logged in using an API key - sk-proj-***ABCDE\n");
  expect(apiKey).toEqual({ installed: true, ok: true, account: "API key" });
  expect(JSON.stringify(apiKey)).not.toContain("sk-");
  expect(parseCodexStatus("Not logged in\n")).toEqual({ installed: true, ok: false, account: undefined });
});
test("a host without the provider's CLI reads as not installed", async () => {
  for (const provider of ["claude", "codex"] as const)
    expect(await Effect.runPromise(parseStatus(provider, `${NO_CLI}\n`))).toEqual({
      installed: false,
      ok: false,
      account: undefined,
    });
});
test("claude status JSON still parses through the provider switch", async () => {
  expect(
    await Effect.runPromise(parseStatus("claude", 'noise {"loggedIn": true, "email": "a@example.invalid"} tail'))
  ).toEqual({ installed: true, ok: true, account: "a@example.invalid" });
});
test("status commands run the provider's own CLI and guard its absence", () => {
  expect(statusCommand("claude")).toContain("exec claude auth status 2>&1");
  expect(statusCommand("codex")).toContain("; codex login status 2>&1;");
  for (const provider of ["claude", "codex"] as const) {
    expect(statusCommand(provider).startsWith(`${REMOTE_PATH} sh -c '`)).toBe(true);
    expect(statusCommand(provider)).toContain(`echo ${NO_CLI}`);
  }
  expect(codexLoginCommand()).toBe(`${REMOTE_PATH} codex login --device-auth`);
});
test("helper resolves to sibling TypeScript skill", () => expect(Fs.existsSync(HELPER)).toBe(true));
test("hosts use canonical wrappers and dedicated control paths", () => {
  for (const [host, [wrapper]] of Object.entries(HOSTS)) {
    expect(wrapper.startsWith("ssh-")).toBe(true);
    expect(sshArgv(host)).toContain(`ControlPath=${Os.homedir()}/.ssh/cm-auth-${host}`);
  }
});
test("recorded hostile email remains one remote shell word", () => {
  const cmd = loginCommand("a'b;touch x@example.invalid");
  expect(cmd.startsWith(`${REMOTE_PATH} claude auth login`)).toBe(true);
  expect(cmd.endsWith(`--email 'a'"'"'b;touch x@example.invalid'`)).toBe(true);
});
test("remote login opens no browser that could capture the pasted code", () => {
  expect(loginCommand("someone@example.invalid")).toMatch(/^env BROWSER=true PATH=\S+ claude auth login /);
});
test("every ssh route bounds the connect phase", () => {
  for (const host of Object.keys(HOSTS)) expect(sshArgv(host)).toContain(`ConnectTimeout=${CONNECT_TIMEOUT_SECONDS}`);
  expect(CONNECT_TIMEOUT_SECONDS).toBeLessThanOrEqual(15);
});
const HOME = "d5f8aa";
const current = { installed: true, ok: true, account: "ChatGPT", accountId: HOME, version: "0.175.0" };
const run = async (
  argv: readonly string[],
  status: (host: string, provider: Provider) => Effect.Effect<HostAuth, HostUnreachable>,
  options: { readonly noHome?: boolean; readonly loginResult?: boolean } = {}
) => {
  const lines: string[] = [];
  const errors: string[] = [];
  const logins: string[] = [];
  const spy = spyOn(console, "log").mockImplementation((line: string) => {
    lines.push(line);
  });
  const errorSpy = spyOn(console, "error").mockImplementation((line: string) => {
    errors.push(line);
  });
  try {
    const code = await Effect.runPromise(
      main(argv, {
        status,
        login: (host, provider) =>
          Effect.sync(() => {
            logins.push(`${provider}:${host}`);
            return options.loginResult ?? true;
          }),
        workstationAccount: () => Effect.succeed<string | undefined>(options.noHome ? undefined : HOME),
      })
    );
    return { code, lines, errors, logins };
  } finally {
    spy.mockRestore();
    errorSpy.mockRestore();
  }
};
const runStatus = (argv: readonly string[], offline: string) =>
  run(argv, (host) =>
    host === offline
      ? Effect.fail(new HostUnreachable({ host, reason: "ssh exited 255" }))
      : Effect.succeed({ installed: true, ok: true, account: `${host}@example.invalid` })
  );
test("an unreachable host is reported while the other hosts still are", async () => {
  const { code, lines } = await runStatus(["status"], "grok-bot");
  expect(code).toBe(1);
  expect(lines).toContain("[grok-bot] unreachable: ssh exited 255");
  for (const host of Object.keys(HOSTS).filter((host) => host !== "grok-bot"))
    expect(lines).toContain(`[${host}] currently ${host}@example.invalid`);
  const summary = lines.slice(lines.indexOf("\nsummary:") + 1);
  expect(summary).toHaveLength(Object.keys(HOSTS).length);
  expect(summary).toContain(`  ${"grok-bot".padEnd(14)} unreachable`);
  expect(summary).toContain(`  ${"dankserver".padEnd(14)} dankserver@example.invalid`);
});
test("a single unreachable host still prints its summary and exits nonzero", async () => {
  const { code, lines } = await runStatus(["status", "grok-bot"], "grok-bot");
  expect(code).toBe(1);
  expect(lines.slice(-2)).toEqual(["\nsummary:", `  ${"grok-bot".padEnd(14)} unreachable`]);
});
test("all reachable hosts exit zero", async () => {
  const { code } = await runStatus(["status"], "none");
  expect(code).toBe(0);
});
test("the provider defaults to claude and --provider selects codex", async () => {
  const seen: string[] = [];
  const record = (host: string, provider: Provider) =>
    Effect.sync(() => {
      seen.push(provider);
      return { installed: true, ok: true, account: host };
    });
  await run(["status", "grok-bot"], record);
  await run(["status", "--provider", "codex", "grok-bot"], record);
  expect(seen).toEqual(["claude", "codex"]);
});
test("an unknown or missing provider is a usage error", async () => {
  const ok = () => Effect.succeed({ installed: true, ok: true, account: "x" });
  expect((await run(["status", "--provider", "gemini"], ok)).code).toBe(2);
  expect((await run(["status", "--provider"], ok)).code).toBe(2);
});
test("codex login takes no --email and claude login still needs one", async () => {
  const ok = () => Effect.succeed({ installed: true, ok: true, account: "x" });
  expect((await run(["login", "--provider", "codex", "--email", "a@example.invalid"], ok)).code).toBe(1);
  expect((await run(["login"], ok)).code).toBe(1);
});
test("a host without the codex CLI is skipped and said, not failed", async () => {
  const { code, lines, logins } = await run(["login", "--provider", "codex", "grok-bot", "dankserver"], (host) =>
    Effect.succeed(host === "grok-bot" ? { installed: false, ok: false, account: undefined } : current)
  );
  expect(code).toBe(0);
  expect(logins).toEqual([]);
  expect(lines).toContain("[grok-bot] codex CLI not installed; skipped");
  expect(lines).toContain(`  ${"grok-bot".padEnd(14)} skipped (no codex CLI)`);
  expect(lines).toContain(
    `  ${"dankserver".padEnd(14)} ChatGPT, account d5f8aa…, codex 0.175.0 (unchanged; --force signs in again)`
  );
});
test("codex login runs on a signed-out host and on --force, and reports the result", async () => {
  let signedIn = false;
  const { code, logins, lines } = await run(["login", "--provider", "codex", "tbk-worker"], () =>
    Effect.sync(() => {
      const state = signedIn ? current : { installed: true, ok: false, account: undefined, version: "0.175.0" };
      signedIn = true;
      return state;
    })
  );
  expect(code).toBe(0);
  expect(logins).toEqual(["codex:tbk-worker"]);
  expect(lines).toContain(`  ${"tbk-worker".padEnd(14)} ChatGPT, account d5f8aa…, codex 0.175.0`);
  const forced = await run(["login", "--provider", "codex", "--force", "tbk-worker"], () => Effect.succeed(current));
  expect(forced.logins).toEqual(["codex:tbk-worker"]);
});
test("a codex login that leaves the host signed out fails the run", async () => {
  const { code, lines } = await run(["login", "--provider", "codex", "tbk-worker"], () =>
    Effect.succeed({ installed: true, ok: false, account: undefined })
  );
  expect(code).toBe(1);
  expect(lines).toContain(`  ${"tbk-worker".padEnd(14)} not logged in  <-- login failed`);
});
test("codex status reads the CLI version and the masked account id", () => {
  const text = `codex-cli 0.174.0\nLogged in using ChatGPT\n${ACCOUNT_MARK}e3541b\n`;
  expect(parseCodexStatus(text)).toEqual({
    installed: true,
    ok: true,
    account: "ChatGPT",
    version: "0.174.0",
    accountId: "e3541b",
  });
  expect(parseCodexStatus("codex-cli 0.117.0\nError: default_permissions requires a [permissions] table\n")).toEqual({
    installed: true,
    ok: false,
    account: undefined,
    version: "0.117.0",
  });
});
test("the codex status script prints the version and only an account-id prefix", () => {
  const command = statusCommand("codex");
  expect(command).toContain("codex --version");
  expect(command).toContain("codex login status");
  expect(command).toContain("[0-9A-Za-z-]\\{6\\}");
  expect(command).not.toMatch(/\bcat\b|access_token|refresh_token|id_token/);
});
test("version comparison is numeric, part by part", () => {
  expect(versionBelow("0.117.0", CODEX_MIN_VERSION)).toBe(true);
  expect(versionBelow("0.174.0", CODEX_MIN_VERSION)).toBe(false);
  expect(versionBelow("0.175.0", CODEX_MIN_VERSION)).toBe(false);
  expect(versionBelow("0.99.9", "0.100.0")).toBe(true);
  expect(versionBelow("1.0", "0.174.0")).toBe(false);
});
test("a host on another account is marked, one on this workstation's is not", () => {
  expect(describeCodex({ ...current, accountId: "e3541b" }, HOME)).toBe(
    "ChatGPT, account e3541b… (not this workstation's), codex 0.175.0"
  );
  expect(describeCodex(current, HOME)).toBe("ChatGPT, account d5f8aa…, codex 0.175.0");
});
test("status flags a codex CLI below the minimum and says what it needs", async () => {
  const { code, lines } = await run(["status", "--provider", "codex", "dankserver"], () =>
    Effect.succeed({ installed: true, ok: false, account: undefined, version: "0.117.0" })
  );
  expect(code).toBe(1);
  expect(lines).toContain(
    `  ${"dankserver".padEnd(14)} not logged in, codex 0.117.0  <-- needs codex ${CODEX_MIN_VERSION} or newer: upgrade the CLI on this host before logging in`
  );
});
test("login skips an outdated codex CLI instead of signing it in", async () => {
  const { code, logins, lines } = await run(["login", "--provider", "codex", "dankserver"], () =>
    Effect.succeed({ installed: true, ok: true, account: "ChatGPT", version: "0.117.0", accountId: "e3541b" })
  );
  expect(code).toBe(1);
  expect(logins).toEqual([]);
  expect(lines.at(-1)).toContain("upgrade the CLI on this host; login skipped");
});
test("a host signed in to another account gets a fresh login without --force", async () => {
  let calls = 0;
  const { code, logins, lines } = await run(["login", "--provider", "codex", "beep-worker"], () =>
    Effect.sync(() => (calls++ === 0 ? { ...current, accountId: "e3541b" } : current))
  );
  expect(code).toBe(0);
  expect(logins).toEqual(["codex:beep-worker"]);
  expect(lines).toContain(`  ${"beep-worker".padEnd(14)} ChatGPT, account d5f8aa…, codex 0.175.0`);
});
test("a login that lands on another account fails the run", async () => {
  const { code, lines } = await run(["login", "--provider", "codex", "beep-worker"], () =>
    Effect.succeed({ ...current, accountId: "e3541b" })
  );
  expect(code).toBe(1);
  expect(lines.at(-1)).toContain("<-- expected account d5f8aa…");
});
test("a device code cut off mid-line is never shown", () => {
  const clean = codexSample.replace(ANSI, "");
  const full = clean.indexOf("WXYZ-12AB9") + "WXYZ-12AB9".length;
  expect(codexDevicePrompt(clean.slice(0, full - 2))).toBeUndefined();
  expect(codexDevicePrompt(clean.slice(0, full))).toBeUndefined();
  expect(codexDevicePrompt(clean.slice(0, full + 1))?.code).toBe("WXYZ-12AB9");
});
test("a forced codex login that never ran fails even though the host stays signed in", async () => {
  const { code, lines } = await run(
    ["login", "--provider", "codex", "--force", "tbk-worker"],
    () => Effect.succeed(current),
    {
      loginResult: false,
    }
  );
  expect(code).toBe(1);
  expect(lines.at(-1)).toContain("<-- login failed");
});
test("a failed claude login fails the run even when the account already matched", async () => {
  const { code, lines } = await run(
    ["login", "--force", "--email", "a@example.invalid", "tbk-worker"],
    () => Effect.succeed({ installed: true, ok: true, account: "a@example.invalid" }),
    { loginResult: false }
  );
  expect(code).toBe(1);
  expect(lines.at(-1)).toContain("<-- login failed");
});
test("with no workstation account, signed-in hosts are left alone and said so", async () => {
  const { code, logins, lines } = await run(
    ["login", "--provider", "codex", "beep-worker"],
    () => Effect.succeed({ ...current, accountId: "e3541b" }),
    { noHome: true }
  );
  expect(code).toBe(0);
  expect(logins).toEqual([]);
  expect(lines.at(-1)).toContain("(unchanged; account not compared; --force signs in again)");
  const forced = await run(["login", "--provider", "codex", "--force", "beep-worker"], () => Effect.succeed(current), {
    noHome: true,
  });
  expect(forced.code).toBe(0);
  expect(forced.logins).toEqual(["codex:beep-worker"]);
});
test("a host whose account id cannot be read is not signed in again and not failed after a login", async () => {
  const unreadable = { installed: true, ok: true, account: "ChatGPT", version: "0.175.0" };
  const skipped = await run(["login", "--provider", "codex", "beep-worker"], () => Effect.succeed(unreadable));
  expect(skipped.logins).toEqual([]);
  expect(skipped.lines.at(-1)).toContain("account not compared");
  const forced = await run(["login", "--provider", "codex", "--force", "beep-worker"], () =>
    Effect.succeed(unreadable)
  );
  expect(forced.code).toBe(0);
});
test("an escape sequence split across PTY chunks is still removed", () => {
  const chunks = ["2. Enter this one-time code (expires in 15 minutes)\r\n   \x1b[9", "4mWXYZ-12AB9\x1b[0", "m\r\n"];
  let carry = "";
  let seen = "";
  for (const chunk of chunks) {
    const next = stripAnsiChunk(carry, chunk);
    carry = next.carry;
    seen += next.clean;
  }
  expect(carry).toBe("");
  expect(seen).not.toContain("\x1b");
  expect(seen).toContain("   WXYZ-12AB9\n");
  expect(codexDevicePrompt(`https://auth.openai.com/codex/device\n${seen}`)?.code).toBe("WXYZ-12AB9");
});
test("a lone escape at a chunk end waits for the next chunk", () => {
  expect(stripAnsiChunk("", "code\x1b")).toEqual({ clean: "code", carry: "\x1b" });
  expect(stripAnsiChunk("\x1b", "[0mdone")).toEqual({ clean: "done", carry: "" });
});
test("an ST-terminated OSC 8 link split across chunks keeps its visible text", () => {
  const link = "https://claude.ai/oauth/authorize?code=true";
  const raw = `Open: \x1b]8;;${link}\x1b\\${link}\x1b]8;;\x1b\\\r\nPaste code here if prompted > `;
  let carry = "";
  let seen = "";
  let from = 0;
  for (const to of [9, 30, 47, 48, 80, raw.length]) {
    const next = stripAnsiChunk(carry, raw.slice(from, to));
    from = to;
    carry = next.carry;
    seen += next.clean;
  }
  expect(carry).toBe("");
  expect(seen).toBe(`Open: ${link}\nPaste code here if prompted > `);
  expect(URL_RE.exec(seen)?.[0]).toBe(link);
});
test("an escape that never ends is flushed once it passes the carry limit", () => {
  const open = `\x1b]0;${"x".repeat(5000)}`;
  const next = stripAnsiChunk("", `${open}tail`);
  expect(next.carry).toBe("");
  expect(next.clean).toContain("tail");
});
