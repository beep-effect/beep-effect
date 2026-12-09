import * as Fs from "node:fs";
import * as NodePath from "node:path";
import {
  decodeAccountPoolManifestYaml,
  extractClaudeSetupToken,
  mergeT3Settings,
  parseClaudeAuthTier,
  redactKnownSecrets,
  redactSecretReference,
  renderClaudePlanWrapper,
  renderGrokcScript,
} from "@beep/repo-cli/test/Accounts";
import { it } from "@beep/test-runner";
import { expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";

const EXAMPLE_MANIFEST_PATH = NodePath.resolve(
  import.meta.dirname ?? process.cwd(),
  "../../../../../docs/examples/account-pool.example.yaml"
);

it.effect("decodes the committed example account pool manifest", () =>
  Effect.gen(function* () {
    const yamlText = Fs.readFileSync(EXAMPLE_MANIFEST_PATH, "utf8");
    const manifest = yield* decodeAccountPoolManifestYaml(yamlText);
    expect(manifest.claudePlans).toHaveLength(4);
    expect(manifest.consoleCredits).toHaveLength(4);
    expect(manifest.chatgptPlans).toHaveLength(2);
    expect(manifest.machines.map((m) => m.name)).toEqual(["local", "worker-1", "worker-2"]);
    expect(manifest.failover.pools.map((p) => p.name)).toEqual(["claude-plans", "console-credits", "chatgpt-plans"]);
    expect(manifest.failover.waitForReset).toBe(true);
  })
);

it.effect("rejects grok-bot, missing sshWrapper, and invalid op:// references", () =>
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
    expect(yield* decodeAccountPoolManifestYaml(withGrokBot).pipe(Effect.isFailure)).toBe(true);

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
    expect(yield* decodeAccountPoolManifestYaml(missingWrapper).pipe(Effect.isFailure)).toBe(true);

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
    expect(yield* decodeAccountPoolManifestYaml(badOpRef).pipe(Effect.isFailure)).toBe(true);
  })
);

it.effect("merges T3 Code settings idempotently, preserves existing keys, and skips missing Claude tokens", () =>
  Effect.gen(function* () {
    const yamlText = Fs.readFileSync(EXAMPLE_MANIFEST_PATH, "utf8");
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
    expect(instances["claude_acct-a"]).toEqual({
      driver: "claudeAgent",
      displayName: "Claude (acct-a)",
      enabled: true,
      environment: [{ name: "CLAUDE_CODE_OAUTH_TOKEN", value: "synthetic-claude-token-a", sensitive: true }],
    });
    expect(instances["claude_acct-d"]).toBeUndefined();
    expect(instances["credits_acct-a"]).toEqual({
      driver: "acpRegistry",
      displayName: "Console Credits (acct-a)",
      enabled: true,
      config: {
        source: "local",
        commandPath: "/home/tester/.local/bin/grokc",
        commandArgs: ["acct-a", "agent", "stdio"],
        customModels: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
      },
    });
    expect(instances["codex_acct-a"]).toEqual({
      driver: "codex",
      displayName: "ChatGPT (acct-a)",
      enabled: true,
      config: { setupMode: "managed" },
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
    expect(second.mcpServerChanges.every((entry) => entry.action === "unchanged")).toBe(true);
  })
);

it.effect("redacts secrets in plan mode and extracts only subscription tier from auth status", () =>
  Effect.gen(function* () {
    const yamlText = Fs.readFileSync(EXAMPLE_MANIFEST_PATH, "utf8");
    const manifest = yield* decodeAccountPoolManifestYaml(yamlText);
    const planMerge = mergeT3Settings({
      existing: {},
      manifest,
      remoteHome: "/home/tester",
      resolvedSecrets: new Map(),
      redactForPlan: true,
    });
    const serialized = JSON.stringify(planMerge.next);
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
    expect(JSON.stringify(parsed)).not.toContain("private@example.invalid");
    expect(JSON.stringify(parsed)).not.toContain("Private Org");

    expect(O.getOrUndefined(extractClaudeSetupToken("Token:\nsk-ant-oat01-abcdefghijklmnopqrstuvwxyz123456\n"))).toBe(
      "sk-ant-oat01-abcdefghijklmnopqrstuvwxyz123456"
    );

    const grokc = renderGrokcScript(manifest.consoleCredits);
    expect(grokc).toContain('key_file="$HOME/.config/beep/account-pool/console-${account}.key"');
    expect(grokc).toContain("op run --no-masking");

    const claudeWrap = renderClaudePlanWrapper("acct-a");
    expect(claudeWrap).toContain("claude-acct-a.token");
    expect(claudeWrap).toContain("-u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL");
  })
);
