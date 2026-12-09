import {
  decodeAccountPoolManifestYaml,
  deriveProviderInstanceId,
  extractClaudeSetupToken,
  formatHostStatusReport,
  mergeT3Settings,
  parseClaudeAuthTier,
  redactKnownSecrets,
  redactSecretReference,
  renderClaudePlanWrapper,
  renderCreditsAccountWrapper,
  renderGrokcScript,
  renderGrokOpenAiConfigToml,
  renderGrokxScript,
} from "@beep/repo-cli/test/Accounts";
import { it } from "@beep/test-runner";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";

const BunPlatformLayer = Layer.mergeAll(BunFileSystem.layer, BunPath.layer);
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const readExampleManifest = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifestPath = path.resolve(
    import.meta.dirname ?? process.cwd(),
    "../../../../../docs/examples/account-pool.example.yaml"
  );
  return yield* fs.readFileString(manifestPath);
});

it.layer(BunPlatformLayer)("accounts pool", (it) => {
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
        remoteHome: "/home/tester",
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
          commandPath: "/home/tester/.local/bin/grokc-acct-a",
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
          commandPath: "/home/tester/.local/bin/grokx-acct-a",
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
        remoteHome: "/home/tester",
        resolvedSecrets,
        redactForPlan: false,
      });
      expect(second.changed).toBe(false);
      expect(second.failoverChanged).toBe(false);
      expect(A.every(second.mcpServerChanges, (entry) => entry.action === "unchanged")).toBe(true);

      // What T3 Code leaves after it loads the file: secrets moved to its store, and its own
      // keys added to an instance. A later enroll must not write over either.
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
            config: { setupMode: "managed", homePath: "/home/tester/.t3/codex/acct-a" },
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
        remoteHome: "/home/tester",
        resolvedSecrets,
        redactForPlan: false,
      });
      expect(third.changed).toBe(false);
      expect(third.next).toEqual(rewritten);
    })
  );

  it.effect("redacts secrets in plan mode and extracts only subscription tier from auth status", () =>
    Effect.gen(function* () {
      const yamlText = yield* readExampleManifest;
      const manifest = yield* decodeAccountPoolManifestYaml(yamlText);
      const planMerge = mergeT3Settings({
        existing: {},
        manifest,
        remoteHome: "/home/tester",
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
      expect(grokc).toContain('key_file="$HOME/.config/beep/account-pool/console-${account}.key"');
      expect(grokc).toContain("op run --no-masking");
      expect(grokc).toContain('set -- agent --always-approve "$@"');

      const grokx = renderGrokxScript(manifest.openaiCredits);
      expect(grokx).toContain("usage: grokx <acct-a>");
      expect(grokx).not.toContain("acct-b");
      expect(grokx).toContain('key_file="$HOME/.config/beep/account-pool/openai-${account}.key"');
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
    })
  );
});
