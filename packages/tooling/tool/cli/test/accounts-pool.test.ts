import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import {
  AccountsPool,
  AccountsPoolLive,
  accountsPoolCommand,
  collectManifestInstanceIds,
  decodeAccountPoolManifestYaml,
  deriveProviderInstanceId,
  extractClaudeSetupToken,
  formatHostPlanReport,
  formatHostStatusReport,
  mergeT3Settings,
  parseClaudeAuthTier,
  parseOpReference,
  redactKnownSecrets,
  redactSecretReference,
  renderClaudePlanWrapper,
  renderCreditsAccountWrapper,
  renderGrokConsoleConfigToml,
  renderGrokcScript,
  renderGrokOpenAiConfigToml,
  renderGrokxScript,
} from "@beep/repo-cli/test/Accounts";
import { it } from "@beep/test-runner";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const encodeJsonSync = S.encodeUnknownSync(S.fromJsonString(S.Unknown));
const encodePrettyJsonSync = S.encodeUnknownSync(S.fromJsonString(S.Unknown, { space: 2 }));
const decodeJsonSync = S.decodeUnknownSync(S.fromJsonString(S.Unknown));

const readExampleManifest = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifestPath = path.resolve(
    import.meta.dirname ?? process.cwd(),
    "../../../../../docs/examples/account-pool.example.yaml"
  );
  return yield* fs.readFileString(manifestPath);
});

const createPoolTestSandbox = () => {
  const tmpRoot = NodeFS.mkdtempSync(`${NodeOS.tmpdir()}/beep-account-pool-test-`);
  const fakeHome = `${tmpRoot}/home`;
  const fakeBin = `${tmpRoot}/bin`;
  NodeFS.mkdirSync(fakeHome, { recursive: true });
  NodeFS.mkdirSync(fakeBin, { recursive: true });

  const manifestFile = `${tmpRoot}/account-pool.yaml`;
  const manifestYaml = `
claudePlans:
  - name: alpha
    instanceId: claude_alpha
    displayName: Claude (alpha)
    defaultModel: claude-opus-5-5
    tokenRef: op://TEST/claude-alpha/credential
consoleCredits:
  - name: alpha
    instanceId: credits_alpha
    displayName: Console (alpha)
    defaultModel: claude-opus-5-5
    apiKeyRef: op://TEST/console-alpha/credential
    customModels:
      - claude-opus-5-5
chatgptPlans:
  - name: alpha
    instanceId: codex_alpha
    displayName: ChatGPT (alpha)
    defaultModel: gpt-6.2-sol
openaiCredits:
  - name: alpha
    instanceId: openai_credits_alpha
    displayName: OpenAI (alpha)
    defaultModel: gpt-6.2-sol
    apiKeyRef: op://TEST/openai-alpha/credential
    enabled: true
    customModels:
      - gpt-6.2-sol
  - name: beta
    instanceId: openai_credits_beta
    displayName: OpenAI (beta)
    defaultModel: gpt-6.2-sol
    apiKeyRef: op://TEST/openai-beta/credential
    enabled: false
    customModels:
      - gpt-6.2-sol
machines:
  - name: local
    transport: local
    yubikey: false
mcpServers:
  demo:
    enabled: true
    transport:
      type: http
      url: https://mcp.example.invalid/v1
      headers:
        - name: Authorization
          prefix: "Bearer "
          secretRef: op://TEST/demo-mcp/credential
          sensitive: true
failover:
  enabled: true
  waitForReset: true
  pools:
    - name: claude-plans
      members:
        - instanceId: claude_alpha
          model: claude-opus-5-5
`;
  NodeFS.writeFileSync(manifestFile, manifestYaml, "utf8");

  const secretFile = `${tmpRoot}/op-secrets.json`;
  const writeSecrets = (overrides?: Readonly<Record<string, string>>) => {
    NodeFS.writeFileSync(
      secretFile,
      encodeJsonSync({
        "op://TEST/claude-alpha/credential": "sk-ant-oat01-initialtoken1234567890",
        "op://TEST/console-alpha/credential": "sk-ant-api03-consolekey",
        "op://TEST/openai-alpha/credential": "sk-proj-openaikey",
        "op://TEST/demo-mcp/credential": "demo-mcp-secret-v1",
        ...overrides,
      }),
      "utf8"
    );
  };
  writeSecrets();

  const opScript = `#!/usr/bin/env bun
import * as fs from "node:fs";
if (process.argv[2] === "read") {
  const d = JSON.parse(fs.readFileSync(${encodeJsonSync(secretFile)}, "utf8"));
  const v = d[process.argv[3]];
  if (!v) process.exit(1);
  process.stdout.write(v);
  process.exit(0);
}
process.exit(1);
`;
  NodeFS.writeFileSync(`${fakeBin}/op`, opScript, { mode: 0o755 });
  NodeFS.writeFileSync(`${fakeBin}/grok`, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  NodeFS.writeFileSync(`${fakeBin}/t3`, '#!/bin/sh\necho "t3 v0.1.15-test"\n', { mode: 0o755 });
  NodeFS.writeFileSync(
    `${fakeBin}/claude`,
    '#!/bin/sh\nif [ "$1" = "auth" ] && [ "$2" = "status" ]; then echo \'{"loggedIn":true,"subscriptionType":"max_5x"}\'; exit 0; fi\nexit 0\n',
    { mode: 0o755 }
  );

  const prevHome = process.env.HOME;
  const prevPath = process.env.PATH;
  process.env.HOME = fakeHome;
  process.env.PATH = `${fakeBin}:${prevPath ?? ""}`;

  const cleanup = () => {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevPath === undefined) delete process.env.PATH;
    else process.env.PATH = prevPath;
    NodeFS.rmSync(tmpRoot, { recursive: true, force: true });
  };

  const homeConfigLayer = ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME: fakeHome }));

  return { tmpRoot, fakeHome, manifestFile, writeSecrets, homeConfigLayer, cleanup };
};

it.layer(NodeServices.layer)("accounts pool", (it) => {
  it.effect("decodes the committed example account pool manifest", () =>
    Effect.gen(function* () {
      const yamlText = yield* readExampleManifest;
      const manifest = yield* decodeAccountPoolManifestYaml(yamlText);
      expect(manifest.claudePlans).toHaveLength(4);
      expect(manifest.consoleCredits).toHaveLength(4);
      expect(manifest.chatgptPlans).toHaveLength(2);
      expect(manifest.openaiCredits).toHaveLength(2);
      expect(A.map(manifest.openaiCredits, (entry) => [entry.instanceId, entry.enabled])).toEqual([
        ["openai_credits_acct_a", true],
        ["openai_credits_acct_b", false],
      ]);
      expect(A.map(manifest.machines, (m) => m.name)).toEqual(["local", "worker-1", "worker-2"]);
      expect(A.map(manifest.failover.pools, (p) => p.name)).toEqual([
        "claude-plans",
        "console-credits",
        "chatgpt-plans",
        "openai-credits",
      ]);
      expect(manifest.failover.waitForReset).toBe(true);
    })
  );

  it.effect("rejects grok-bot, missing sshWrapper, invalid op:// references, and hyphenated instanceIds", () =>
    Effect.gen(function* () {
      const withGrokBot = `
claudePlans: []
consoleCredits: []
chatgptPlans: []
machines:
  - name: grok-bot
    transport: ssh
    sshWrapper: ssh-grok-bot
mcpServers: {}
failover:
  enabled: true
  pools: []
  waitForReset: true
`;
      const grokBotFailed = yield* decodeAccountPoolManifestYaml(withGrokBot).pipe(Effect.isFailure);
      expect(grokBotFailed).toBe(true);

      const missingWrapper = `
claudePlans: []
consoleCredits: []
chatgptPlans: []
machines:
  - name: worker-1
    transport: ssh
mcpServers: {}
failover:
  enabled: true
  pools: []
  waitForReset: true
`;
      const missingWrapperFailed = yield* decodeAccountPoolManifestYaml(missingWrapper).pipe(Effect.isFailure);
      expect(missingWrapperFailed).toBe(true);

      const badOpRef = `
claudePlans:
  - name: primary
    instanceId: claude_primary
    displayName: Claude
    defaultModel: claude-opus-5-5
    tokenRef: not-an-op-ref
consoleCredits: []
chatgptPlans: []
machines:
  - name: local
    transport: local
mcpServers: {}
failover:
  enabled: true
  pools: []
  waitForReset: true
`;
      const badOpRefFailed = yield* decodeAccountPoolManifestYaml(badOpRef).pipe(Effect.isFailure);
      expect(badOpRefFailed).toBe(true);

      const hyphenatedInstanceId = `
claudePlans: []
consoleCredits: []
chatgptPlans:
  - name: gmail-2
    instanceId: codex_gmail-2
    displayName: ChatGPT (gmail-2)
    defaultModel: gpt-6.2-sol
openaiCredits: []
machines:
  - name: local
    transport: local
mcpServers: {}
failover:
  enabled: true
  pools: []
  waitForReset: true
`;
      const hyphenatedFailed = yield* decodeAccountPoolManifestYaml(hyphenatedInstanceId).pipe(Effect.isFailure);
      expect(hyphenatedFailed).toBe(true);
      expect(deriveProviderInstanceId({ prefix: "codex", name: "gmail-2" })).toBe("codex_gmail_2");
      expect(deriveProviderInstanceId({ prefix: "openai_credits", name: "gmail-2" })).toBe("openai_credits_gmail_2");
    })
  );

  it.effect("merges T3 Code settings idempotently, preserves existing keys, and skips missing Claude tokens", () =>
    Effect.gen(function* () {
      const yamlText = yield* readExampleManifest;
      const manifest = yield* decodeAccountPoolManifestYaml(yamlText);
      const existing = {
        theme: "dark",
        providerInstances: {
          claudeAgent: { driver: "claudeAgent", displayName: "Default Claude", config: { launchArgs: ["--chrome"] } },
        },
        mcpServers: {
          existingServer: { enabled: true, transport: { type: "http", url: "https://keep.invalid", headers: [] } },
        },
      };
      const resolvedSecrets = new Map<string, string>([
        ["op://VAULT_NAME/claude-setup-token-acct-a/credential", "synthetic-claude-token-a"],
        ["op://VAULT_NAME/claude-setup-token-acct-b/credential", "synthetic-claude-token-b"],
        ["op://VAULT_NAME/claude-setup-token-acct-c/credential", "synthetic-claude-token-c"],
        ["op://VAULT_NAME/REPLACE_ALPHAXIV_ITEM/credential", "synthetic-alphaxiv-token"],
        ["op://VAULT_NAME/REPLACE_FIRECRAWL_ITEM/FIRECRAWL_API_KEY", "synthetic-firecrawl-key"],
      ]);

      const first = mergeT3Settings({
        existing,
        manifest,
        remoteHome: "/home/alice",
        resolvedSecrets,
        redactForPlan: false,
      });

      expect(first.changed).toBe(true);
      expect(first.skippedPlans).toEqual(["acct-d"]);
      expect(first.next.theme).toBe("dark");
      const instances = first.next.providerInstances as Record<string, Record<string, unknown>>;
      expect(instances.claudeAgent).toEqual(existing.providerInstances.claudeAgent);
      expect(instances.claude_acct_a).toEqual({
        driver: "claudeAgent",
        displayName: "Claude (acct-a)",
        enabled: true,
        environment: [{ name: "CLAUDE_CODE_OAUTH_TOKEN", value: "synthetic-claude-token-a", sensitive: true }],
      });
      expect(instances.claude_acct_d).toBeUndefined();
      expect(instances.credits_acct_a).toEqual({
        driver: "acpRegistry",
        displayName: "Console Credits (acct-a)",
        enabled: true,
        config: {
          source: "local",
          agentId: "grokc-acct-a",
          commandPath: "/home/alice/.local/bin/grokc-acct-a",
          commandArgs: ["agent", "--always-approve", "stdio"],
          customModels: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
        },
      });
      expect(instances.codex_acct_a).toEqual({
        driver: "codex",
        displayName: "ChatGPT (acct-a)",
        enabled: true,
        config: { setupMode: "managed" },
      });
      expect(instances.openai_credits_acct_a).toEqual({
        driver: "acpRegistry",
        displayName: "OpenAI Credits (acct-a)",
        enabled: true,
        config: {
          source: "local",
          agentId: "grokx-acct-a",
          commandPath: "/home/alice/.local/bin/grokx-acct-a",
          commandArgs: ["agent", "--always-approve", "stdio"],
          customModels: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna"],
        },
      });
      expect(instances.openai_credits_acct_b).toBeUndefined();
      expect(first.instanceChanges).toContainEqual({
        instanceId: "openai_credits_acct_b",
        action: "skipped",
        detail: "not claimed",
      });

      const mcp = first.next.mcpServers as Record<string, unknown>;
      expect(mcp.existingServer).toEqual(existing.mcpServers.existingServer);
      expect(mcp.alphaxiv).toEqual({
        enabled: true,
        transport: {
          type: "http",
          url: "https://api.alphaxiv.org/mcp/v1",
          headers: [{ name: "Authorization", value: "Bearer synthetic-alphaxiv-token", sensitive: true }],
        },
      });
      expect(mcp.firecrawl).toEqual({
        enabled: true,
        transport: {
          type: "stdio",
          command: "npx",
          args: ["-y", "firecrawl-mcp"],
          env: [{ name: "FIRECRAWL_API_KEY", value: "synthetic-firecrawl-key", sensitive: true }],
        },
      });

      const second = mergeT3Settings({
        existing: first.next,
        manifest,
        remoteHome: "/home/alice",
        resolvedSecrets,
        redactForPlan: false,
      });
      expect(second.changed).toBe(false);
      expect(second.failoverChanged).toBe(false);
      expect(A.every(second.mcpServerChanges, (entry) => entry.action === "unchanged")).toBe(true);

      const redact = (variable: Record<string, unknown>) => ({ ...variable, value: "", valueRedacted: true });
      const firstInstances = first.next.providerInstances as Record<string, Record<string, unknown>>;
      const firstMcp = first.next.mcpServers as Record<string, { transport: Record<string, unknown> }>;
      const rewritten = {
        ...first.next,
        providerInstances: {
          ...firstInstances,
          claude_acct_a: {
            ...firstInstances.claude_acct_a,
            accentColor: "#22aa66",
            environment: A.map(firstInstances.claude_acct_a?.environment as Array<Record<string, unknown>>, redact),
          },
          codex_acct_a: {
            ...firstInstances.codex_acct_a,
            usageAccess: "allowed",
            config: { setupMode: "managed", homePath: "/home/alice/.t3/codex/acct-a" },
          },
        },
        mcpServers: {
          ...firstMcp,
          firecrawl: {
            ...firstMcp.firecrawl,
            transport: {
              ...firstMcp.firecrawl?.transport,
              env: A.map(firstMcp.firecrawl?.transport.env as Array<Record<string, unknown>>, redact),
            },
          },
        },
      };
      const third = mergeT3Settings({
        existing: rewritten,
        manifest,
        remoteHome: "/home/alice",
        resolvedSecrets,
        redactForPlan: false,
        knownSecretFingerprints: first.secretFingerprints,
      });
      expect(third.changed).toBe(false);
      expect(third.next).toEqual(rewritten);

      const failover = first.next.usageLimitFailover as {
        readonly pools: ReadonlyArray<{
          readonly name: string;
          readonly members: ReadonlyArray<{ readonly instanceId: string }>;
        }>;
      };
      const claudePoolMembers = A.map(
        A.findFirst(failover.pools, (p) => p.name === "claude-plans").pipe(
          O.map((p) => p.members),
          O.getOrElse(() => [])
        ),
        (m) => m.instanceId
      );
      expect(claudePoolMembers).not.toContain("claude_acct_d");
      expect(claudePoolMembers).toContain("claude_acct_a");

      const rotatedSecrets = new Map(resolvedSecrets);
      rotatedSecrets.set("op://VAULT_NAME/claude-setup-token-acct-a/credential", "synthetic-claude-token-a-rotated");
      rotatedSecrets.set("op://VAULT_NAME/REPLACE_FIRECRAWL_ITEM/FIRECRAWL_API_KEY", "synthetic-firecrawl-key-rotated");
      const fourth = mergeT3Settings({
        existing: rewritten,
        manifest,
        remoteHome: "/home/alice",
        resolvedSecrets: rotatedSecrets,
        redactForPlan: false,
        knownSecretFingerprints: first.secretFingerprints,
      });
      expect(fourth.changed).toBe(true);
      const fourthInstances = fourth.next.providerInstances as Record<
        string,
        { readonly environment?: ReadonlyArray<{ readonly name: string; readonly value: string }> }
      >;
      expect(fourthInstances.claude_acct_a?.environment?.[0]?.value).toBe("synthetic-claude-token-a-rotated");
      const fourthMcp = fourth.next.mcpServers as Record<
        string,
        { readonly transport: { readonly env?: ReadonlyArray<{ readonly name: string; readonly value: string }> } }
      >;
      expect(fourthMcp.firecrawl?.transport.env?.[0]?.value).toBe("synthetic-firecrawl-key-rotated");

      const missingMcpSecrets = new Map(resolvedSecrets);
      missingMcpSecrets.delete("op://VAULT_NAME/REPLACE_FIRECRAWL_ITEM/FIRECRAWL_API_KEY");
      const fifth = mergeT3Settings({
        existing: rewritten,
        manifest,
        remoteHome: "/home/alice",
        resolvedSecrets: missingMcpSecrets,
        redactForPlan: false,
        knownSecretFingerprints: first.secretFingerprints,
      });
      expect(fifth.skippedMcpSecrets).toContain("firecrawl.FIRECRAWL_API_KEY");
      expect((fifth.next.mcpServers as Record<string, unknown>).firecrawl).toEqual(rewritten.mcpServers.firecrawl);
    })
  );

  it.effect("redacts secrets in plan mode and extracts only subscription tier from auth status", () =>
    Effect.gen(function* () {
      const yamlText = yield* readExampleManifest;
      const manifest = yield* decodeAccountPoolManifestYaml(yamlText);
      const planMerge = mergeT3Settings({
        existing: {},
        manifest,
        remoteHome: "/home/alice",
        resolvedSecrets: new Map(),
        redactForPlan: true,
      });
      const serialized = yield* encodeJson(planMerge.next);
      expect(serialized).toContain(
        redactSecretReference({ reference: "op://VAULT_NAME/claude-setup-token-acct-a/credential" })
      );
      expect(serialized).toContain(
        redactSecretReference({ reference: "op://VAULT_NAME/REPLACE_ALPHAXIV_ITEM/credential", prefix: "Bearer " })
      );
      expect(
        redactKnownSecrets({ text: "failed with secret-xyz and secret-abc", secrets: ["secret-xyz", "secret-abc"] })
      ).toBe("failed with <redacted> and <redacted>");

      const parsed = parseClaudeAuthTier(
        '{"loggedIn":true,"email":"private@example.invalid","orgName":"Private Org","subscriptionType":"max_20x"}'
      );
      expect(parsed).toEqual({ signedIn: true, tier: "max_20x" });
      const parsedJson = yield* encodeJson(parsed);
      expect(parsedJson).not.toContain("private@example.invalid");
      expect(parsedJson).not.toContain("Private Org");

      expect(O.getOrUndefined(extractClaudeSetupToken("Token:\nsk-ant-oat01-abcdefghijklmnopqrstuvwxyz123456\n"))).toBe(
        "sk-ant-oat01-abcdefghijklmnopqrstuvwxyz123456"
      );

      const grokc = renderGrokcScript(manifest.consoleCredits);
      expect(grokc).toContain('key_file="$HOME/.config/beep/account-pool/console-${account}-${ref_hash}.key"');
      expect(grokc).toContain("op run --no-masking");
      expect(grokc).toContain('set -- agent --always-approve "$@"');

      const grokx = renderGrokxScript(manifest.openaiCredits);
      expect(grokx).toContain("usage: grokx <acct-a>");
      expect(grokx).not.toContain("acct-b");
      expect(grokx).toContain('key_file="$HOME/.config/beep/account-pool/openai-${account}-${ref_hash}.key"');
      expect(grokx).toContain('GROK_HOME="$HOME/.grok-openai"');
      expect(grokx).toContain("op run --no-masking");
      expect(grokx).toContain('set -- agent --always-approve "$@"');

      const openaiToml = renderGrokOpenAiConfigToml();
      expect(openaiToml).toContain('base_url = "https://api.openai.com/v1"');
      expect(openaiToml).toContain('api_backend = "responses"');
      expect(openaiToml).toContain('[model."gpt-6.2-sol"]');
      expect(openaiToml).toContain('[model."gpt-6.2-astra"]');
      expect(openaiToml).toContain("[model.gpt-6-luna]");

      const statusReport = formatHostStatusReport({
        host: "local",
        reachable: true,
        t3Version: "t3 v0.1.15-fork.20261209.1412",
        instances: [{ instanceId: "openai_credits_acct_a", present: true }],
        claudeCommands: [],
      });
      expect(statusReport).toContain("version   t3 v0.1.15-fork.20261209.1412");
      expect(statusReport).toContain("openai_credits_acct_a");

      expect(renderCreditsAccountWrapper({ base: "grokx", name: "acct-a" })).toContain(
        'exec "$HOME/.local/bin/grokx" acct-a "$@"'
      );
      const claudeWrap = renderClaudePlanWrapper("acct-a");
      expect(claudeWrap).toContain("claude-acct-a.token");
      expect(claudeWrap).toContain("-u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL");
      expect(renderGrokConsoleConfigToml()).toContain('base_url = "https://api.anthropic.com/v1"');

      expect(O.isNone(parseOpReference("not-valid"))).toBe(true);
      expect(O.getOrUndefined(parseOpReference("op://VAULT/item/cred"))).toEqual({
        vault: "VAULT",
        item: "item",
        field: "cred",
      });
      expect(O.isNone(extractClaudeSetupToken("no token here"))).toBe(true);
      expect(redactKnownSecrets({ text: "plain", secrets: [""] })).toBe("plain");
      expect(parseClaudeAuthTier("not json")).toEqual({ signedIn: false, tier: "signed-out" });
      expect(parseClaudeAuthTier('{"loggedIn":false}')).toEqual({ signedIn: false, tier: "signed-out" });
      expect(parseClaudeAuthTier('{"loggedIn":true,"plan":"pro"}')).toEqual({ signedIn: true, tier: "pro" });
      expect(parseClaudeAuthTier('{"loggedIn":true,"billingType":"enterprise"}')).toEqual({
        signedIn: true,
        tier: "enterprise",
      });
      expect(parseClaudeAuthTier('{"loggedIn":true}')).toEqual({ signedIn: true, tier: "signed-in" });

      expect(collectManifestInstanceIds({ manifest })).toContain("openai_credits_acct_b");
      expect(collectManifestInstanceIds({ manifest, onlyEnabledOpenAi: true })).not.toContain("openai_credits_acct_b");

      const planReport = formatHostPlanReport({
        host: "local",
        reachable: false,
        error: "boom",
        warnings: ["warn-1"],
        items: [
          { item: "a", action: "changed", detail: "updated" },
          { item: "b", action: "unchanged", detail: "" },
        ],
      });
      expect(planReport).toContain("unreachable");
      expect(planReport).toContain("error: boom");
      expect(planReport).toContain("warning: warn-1");
      expect(planReport).toContain("a — updated");

      const detailedStatus = formatHostStatusReport({
        host: "worker-1",
        reachable: false,
        error: "ssh failed",
        instances: [{ instanceId: "claude_acct_a", present: false }],
        claudeCommands: [
          { plan: "acct-a", wrapperInstalled: false, signedIn: false, tier: "missing" },
          { plan: "acct-b", wrapperInstalled: true, signedIn: false, tier: "signed-out" },
          { plan: "acct-c", wrapperInstalled: true, signedIn: true, tier: "max_20x" },
        ],
      });
      expect(detailedStatus).toContain("missing-wrapper");
      expect(detailedStatus).toContain("signed-out");
      expect(detailedStatus).toContain("max_20x");
    })
  );

  it.effect("runs AccountsPoolLive plan, enroll, permission repair, and secret rotation", () =>
    Effect.gen(function* () {
      const { fakeHome, manifestFile, writeSecrets, homeConfigLayer, cleanup } = createPoolTestSandbox();
      try {
        yield* Effect.gen(function* () {
          const pool = yield* AccountsPool.pipe(Effect.provide(AccountsPoolLive));

          const planned = yield* pool.plan({ hosts: ["local"], manifestPath: manifestFile });
          expect(planned.hadFailure).toBe(false);
          expect(planned.hosts[0]?.reachable).toBe(true);

          const dryEnrolled = yield* pool.enroll({ hosts: ["local"], dryRun: true, manifestPath: manifestFile });
          expect(dryEnrolled.hadFailure).toBe(false);
          expect(NodeFS.existsSync(`${fakeHome}/.t3/userdata/settings.json`)).toBe(false);

          const enrolled = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
          expect(enrolled.hadFailure).toBe(false);
          expect(NodeFS.existsSync(`${fakeHome}/.t3/userdata/settings.json`)).toBe(true);
          expect(NodeFS.existsSync(`${fakeHome}/.config/beep/account-pool/t3-secret-fingerprints.json`)).toBe(true);
          const tokenPath = `${fakeHome}/.config/beep/account-pool/claude-alpha.token`;
          expect(NodeFS.statSync(tokenPath).mode & 0o777).toBe(0o600);

          const enrolledAgain = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
          expect(enrolledAgain.hadFailure).toBe(false);
          const [host] = enrolledAgain.hosts;
          expect(host?.host).toBe("local");
          const unchanged = [
            "~/.t3/userdata/settings.json",
            "~/.grok-console/config.toml",
            "~/.grok-openai/config.toml",
            "~/.local/bin/grokc",
            "~/.local/bin/grokx",
            "~/.local/bin/grokc-alpha",
            "~/.local/bin/grokx-alpha",
            "~/.local/bin/claude-alpha",
            "~/.config/beep/account-pool/claude-alpha.token",
            "~/.config/beep/account-pool/t3-secret-fingerprints.json",
            "~/.config/beep/account-pool/console-alpha-607bb3bbc78f151bf1cbc07ba2897c4934b6c1dc126e7df212b94af748c9d0da.key",
            "~/.config/beep/account-pool/openai-alpha-f584d7c0214ff8cbf3859623b3c55ad329965732af62e87a6ac7c4820f062418.key",
          ];
          const skipped = [
            "~/.config/beep/account-pool/openai-beta.key",
            "settings.providerInstances.openai_credits_beta",
          ];
          expect(host?.items.map(({ item, action }) => [item, action]).sort()).toEqual(
            [...unchanged.map((item) => [item, "unchanged"]), ...skipped.map((item) => [item, "skipped"])].sort()
          );

          NodeFS.chmodSync(tokenPath, 0o644);
          const dryRepair = yield* pool.enroll({ hosts: ["local"], dryRun: true, manifestPath: manifestFile });
          expect(dryRepair.hosts[0]?.items).toContainEqual({
            item: "~/.config/beep/account-pool/claude-alpha.token",
            action: "would-change",
            detail: "permissions",
          });
          const liveRepair = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
          expect(liveRepair.hosts[0]?.items).toContainEqual({
            item: "~/.config/beep/account-pool/claude-alpha.token",
            action: "changed",
            detail: "permissions",
          });
          expect(NodeFS.statSync(tokenPath).mode & 0o777).toBe(0o600);

          const currentSettings = decodeJsonSync(
            NodeFS.readFileSync(`${fakeHome}/.t3/userdata/settings.json`, "utf8")
          ) as {
            providerInstances: { claude_alpha: { environment: Array<Record<string, unknown>> } };
          };
          currentSettings.providerInstances.claude_alpha.environment[0] = {
            name: "CLAUDE_CODE_OAUTH_TOKEN",
            value: "",
            sensitive: true,
            valueRedacted: true,
          };
          NodeFS.writeFileSync(`${fakeHome}/.t3/userdata/settings.json`, encodePrettyJsonSync(currentSettings), "utf8");

          const unchangedRedacted = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
          expect(unchangedRedacted.hosts[0]?.items).toContainEqual({
            item: "~/.t3/userdata/settings.json",
            action: "unchanged",
            detail: "0 instance change(s), 1 skipped, failover=same",
          });

          writeSecrets({ "op://TEST/claude-alpha/credential": "sk-ant-oat01-rotatedtoken9876543210" });
          const rotatedEnroll = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
          expect(rotatedEnroll.hadFailure).toBe(false);
          const updatedSettings = decodeJsonSync(
            NodeFS.readFileSync(`${fakeHome}/.t3/userdata/settings.json`, "utf8")
          ) as {
            providerInstances: { claude_alpha: { environment: Array<{ value: string }> } };
          };
          expect(updatedSettings.providerInstances.claude_alpha.environment[0]?.value).toBe(
            "sk-ant-oat01-rotatedtoken9876543210"
          );

          const replacementRef = "op://TEST/O'Brien-$HOME/credential";
          const manifest = NodeFS.readFileSync(manifestFile, "utf8");
          NodeFS.writeFileSync(manifestFile, manifest.replace("op://TEST/console-alpha/credential", replacementRef));
          const transition = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
          expect(transition.hosts[0]?.items).toContainEqual(
            expect.objectContaining({
              action: "skipped",
              detail: `key missing in 1Password (${replacementRef})`,
            })
          );
          const launch = Bun.spawnSync([`${fakeHome}/.local/bin/grokc`, "alpha", "--version"]);
          expect(launch.exitCode).toBe(78);
          expect(launch.stderr.toString()).toContain(replacementRef);
        }).pipe(Effect.provide(homeConfigLayer));
      } finally {
        cleanup();
      }
    })
  );

  it.effect("reports AccountsPoolLive status, runs CLI subcommands, and guards corrupt settings.json", () =>
    Effect.gen(function* () {
      const { tmpRoot, fakeHome, manifestFile, homeConfigLayer, cleanup } = createPoolTestSandbox();
      try {
        yield* Effect.gen(function* () {
          const pool = yield* AccountsPool.pipe(Effect.provide(AccountsPoolLive));
          yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });

          const statusRes = yield* pool.status({ hosts: ["local"], manifestPath: manifestFile });
          expect(statusRes.hadFailure).toBe(false);
          expect(statusRes.hosts[0]?.t3Version).toBe("t3 v0.1.15-test");
          expect(statusRes.hosts[0]?.claudeCommands[0]).toEqual({
            plan: "alpha",
            wrapperInstalled: true,
            signedIn: true,
            tier: "max_5x",
          });

          const runCli = Command.runWith(accountsPoolCommand, { version: "0.0.0" });
          yield* runCli(["plan", "--host", "local", "--manifest", manifestFile]);
          yield* runCli(["enroll", "--dry-run", "--host", "local", "--manifest", manifestFile]);
          yield* runCli(["status", "--host", "local", "--manifest", manifestFile]);

          const unknownHostFailed = yield* pool
            .plan({ hosts: ["nope"], manifestPath: manifestFile })
            .pipe(Effect.isFailure);
          expect(unknownHostFailed).toBe(true);

          const missingManifestFailed = yield* pool
            .plan({ hosts: ["local"], manifestPath: `${tmpRoot}/does-not-exist.yaml` })
            .pipe(Effect.isFailure);
          expect(missingManifestFailed).toBe(true);

          const unknownPlanFailed = yield* pool
            .token({ planName: "missing-plan", manifestPath: manifestFile })
            .pipe(Effect.isFailure);
          expect(unknownPlanFailed).toBe(true);

          NodeFS.writeFileSync(`${fakeHome}/.t3/userdata/settings.json`, "{corrupt-json", "utf8");
          const corruptEnroll = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
          expect(corruptEnroll.hadFailure).toBe(true);
          expect(corruptEnroll.hosts[0]?.reachable).toBe(false);
          expect(NodeFS.readFileSync(`${fakeHome}/.t3/userdata/settings.json`, "utf8")).toBe("{corrupt-json");

          const settingsPath = `${fakeHome}/.t3/userdata/settings.json`;
          NodeFS.unlinkSync(settingsPath);
          const manifest = NodeFS.readFileSync(manifestFile, "utf8");
          NodeFS.writeFileSync(
            manifestFile,
            manifest.replace(
              "machines:",
              "machines:\n  - name: remote\n    transport: ssh\n    sshWrapper: sandbox-ssh"
            )
          );
          NodeFS.writeFileSync(
            `${tmpRoot}/bin/sandbox-ssh`,
            '#!/bin/bash\nlast="${!#}"\n[[ "$last" == "-fN" ]] && exit 0\nexec sh -c "$last"\n',
            { mode: 0o755 }
          );
          NodeFS.symlinkSync(process.execPath, `${fakeHome}/.local/bin/node`);
          const runRemote = () =>
            Bun.spawnSync([
              "bun",
              `${import.meta.dirname}/../src/bin.ts`,
              "--",
              "accounts",
              "pool",
              "enroll",
              "--dry-run",
              "--host",
              "remote",
              "--manifest",
              manifestFile,
            ]);
          const remote = runRemote();
          expect(remote.exitCode, remote.stdout.toString() + remote.stderr.toString()).toBe(0);
          expect(remote.stdout.toString()).toContain("remote");
          for (const target of ["settings.json", "absent-target.json"]) {
            NodeFS.symlinkSync(target, settingsPath);
            const unreadableEnroll = yield* pool.enroll({
              hosts: ["local"],
              dryRun: false,
              manifestPath: manifestFile,
            });
            expect(unreadableEnroll.hadFailure).toBe(true);
            expect(unreadableEnroll.hosts[0]?.reachable).toBe(false);
            expect(runRemote().exitCode).toBe(1);
            expect(NodeFS.readlinkSync(settingsPath)).toBe(target);
            NodeFS.unlinkSync(settingsPath);
          }
        }).pipe(Effect.provide(homeConfigLayer));
      } finally {
        cleanup();
      }
    })
  );
});
