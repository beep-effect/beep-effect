import { expect, spyOn, test } from "bun:test";
import * as Effect from "effect/Effect";
import * as Fs from "node:fs";
import * as Os from "node:os";
import {
  URL_RE,
  ANSI,
  OK_RE,
  BAD_RE,
  PROMPT_RE,
  CODEX_OK_RE,
  HELPER,
  HOSTS,
  NO_CLI,
  sshArgv,
  loginCommand,
  codexLoginCommand,
  statusCommand,
  parseStatus,
  parseCodexStatus,
  codexDevicePrompt,
  REMOTE_PATH,
  CONNECT_TIMEOUT_SECONDS,
  HostUnreachable,
  type HostAuth,
  type Provider,
  main,
} from "./auth_env.ts";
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
  expect(statusCommand("codex")).toContain("exec codex login status 2>&1");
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
  expect(cmd.startsWith(REMOTE_PATH + " claude auth login")).toBe(true);
  expect(cmd.endsWith(`--email 'a'"'"'b;touch x@example.invalid'`)).toBe(true);
});
test("remote login opens no browser that could capture the pasted code", () => {
  expect(loginCommand("someone@example.invalid")).toMatch(/^env BROWSER=true PATH=\S+ claude auth login /);
});
test("every ssh route bounds the connect phase", () => {
  for (const host of Object.keys(HOSTS)) expect(sshArgv(host)).toContain(`ConnectTimeout=${CONNECT_TIMEOUT_SECONDS}`);
  expect(CONNECT_TIMEOUT_SECONDS).toBeLessThanOrEqual(15);
});
const run = async (
  argv: readonly string[],
  status: (host: string, provider: Provider) => Effect.Effect<HostAuth, HostUnreachable>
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
            return true;
          }),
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
    Effect.succeed(
      host === "grok-bot"
        ? { installed: false, ok: false, account: undefined }
        : { installed: true, ok: true, account: "ChatGPT" }
    )
  );
  expect(code).toBe(0);
  expect(logins).toEqual([]);
  expect(lines).toContain("[grok-bot] codex CLI not installed; skipped");
  expect(lines).toContain(`  ${"grok-bot".padEnd(14)} skipped (no codex CLI)`);
  expect(lines).toContain(`  ${"dankserver".padEnd(14)} ChatGPT (unchanged; --force signs in again)`);
});
test("codex login runs on a signed-out host and on --force, and reports the result", async () => {
  let signedIn = false;
  const { code, logins, lines } = await run(["login", "--provider", "codex", "tbk-worker"], () =>
    Effect.sync(() => {
      const state = { installed: true, ok: signedIn, account: signedIn ? "ChatGPT" : undefined };
      signedIn = true;
      return state;
    })
  );
  expect(code).toBe(0);
  expect(logins).toEqual(["codex:tbk-worker"]);
  expect(lines).toContain(`  ${"tbk-worker".padEnd(14)} ChatGPT`);
  const forced = await run(["login", "--provider", "codex", "--force", "tbk-worker"], () =>
    Effect.succeed({ installed: true, ok: true, account: "ChatGPT" })
  );
  expect(forced.logins).toEqual(["codex:tbk-worker"]);
});
test("a codex login that leaves the host signed out fails the run", async () => {
  const { code, lines } = await run(["login", "--provider", "codex", "tbk-worker"], () =>
    Effect.succeed({ installed: true, ok: false, account: undefined })
  );
  expect(code).toBe(1);
  expect(lines).toContain(`  ${"tbk-worker".padEnd(14)} not logged in  <-- login failed`);
});
