import {
  AccountsPool,
  AccountsPoolLive,
  accountsPoolCommand,
  collectManifestInstanceIds,
  decodeAccountPoolManifestYaml,
  deriveProviderInstanceId,
  extractClaudeSetupToken,
  FailoverMember,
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
  stageTokenBillingKeys,
} from "@beep/repo-cli/test/Accounts";
import { it } from "@beep/test-runner";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, expect, vi } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const encodePrettyJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown, { space: 2 }));
const decodeJson = S.decodeUnknownEffect(S.fromJsonString(S.Unknown));

const readExampleManifest = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifestPath = path.resolve(
    import.meta.dirname ?? process.cwd(),
    "../../../../../docs/examples/account-pool.example.yaml"
  );
  return yield* fs.readFileString(manifestPath);
});

const poolSandboxLayer = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const original = yield* Config.String("HOME");
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "pool-suite-" });
    const pool = yield* AccountsPool;
    const checkHome = Effect.gen(function* () {
      const home = yield* Config.String("HOME").pipe(Effect.orDie);
      const resolved = path.resolve(home);
      const activeHome = yield* Config.String("HOME").pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv()),
        Effect.orDie
      );
      if (
        resolved === path.resolve(original) ||
        !Str.startsWith(resolved, root + path.sep) ||
        resolved !== activeHome
      ) {
        return yield* Effect.die(new Error("Account pool test refused to write outside the active temporary HOME"));
      }
    });
    const guarded = AccountsPool.of({
      ...pool,
      enroll: Effect.fnUntraced(function* (options) {
        yield* checkHome;
        return yield* pool.enroll(options);
      }),
      token: Effect.fnUntraced(function* (options) {
        yield* checkHome;
        return yield* pool.token(options);
      }),
    });
    return Layer.merge(
      Layer.succeed(AccountsPool, guarded),
      ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME: root }))
    );
  })
).pipe(Layer.provide(AccountsPoolLive), Layer.provideMerge(NodeServices.layer));

const createPoolTestSandbox = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* Config.String("HOME");
  const tmpRoot = yield* fs.makeTempDirectoryScoped({ directory, prefix: "beep-account-pool-test-" });
  const fakeHome = `${tmpRoot}/home`;
  const fakeBin = `${tmpRoot}/bin`;
  yield* fs.makeDirectory(fakeHome, { recursive: true });
  yield* fs.makeDirectory(fakeBin, { recursive: true });

  const manifestFile = `${tmpRoot}/account-pool.yaml`;
  const manifestYaml = `
claudePlans:
  - name: alpha
    instanceId: claude_alpha
    displayName: Claude (alpha)
    defaultModel: claude-opus-5-6
    tokenRef: op://TEST/claude-alpha/credential
consoleCredits:
  - name: alpha
    instanceId: credits_alpha
    displayName: Console (alpha)
    defaultModel: claude-opus-5-6
    apiKeyRef: op://TEST/console-alpha/credential
    customModels:
      - claude-opus-5-5
chatgptPlans:
  - name: alpha
    instanceId: codex_alpha
    displayName: ChatGPT (alpha)
    defaultModel: gpt-6.3-astra
openaiCredits:
  - name: alpha
    instanceId: openai_credits_alpha
    displayName: OpenAI (alpha)
    defaultModel: gpt-6.3-astra
    apiKeyRef: op://TEST/openai-alpha/credential
    enabled: true
    customModels:
      - gpt-6.3-astra
  - name: beta
    instanceId: openai_credits_beta
    displayName: OpenAI (beta)
    defaultModel: gpt-6.3-astra
    apiKeyRef: op://TEST/openai-beta/credential
    enabled: false
    customModels:
      - gpt-6.3-astra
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
          model: claude-opus-5-6
`;
  yield* fs.writeFileString(manifestFile, manifestYaml);

  const secretFile = `${tmpRoot}/op-secrets.json`;
  const writeSecrets = Effect.fn("writeSecrets")(function* (overrides?: Readonly<Record<string, string>>) {
    const contents = yield* encodeJson({
      "op://TEST/claude-alpha/credential": "sk-ant-oat01-initialtoken1234567890",
      "op://TEST/console-alpha/credential": "sk-ant-api03-consolekey",
      "op://TEST/openai-alpha/credential": "sk-proj-openaikey",
      "op://TEST/demo-mcp/credential": "demo-mcp-secret-v1",
      ...overrides,
    });
    yield* fs.writeFileString(secretFile, contents);
  });
  yield* writeSecrets();

  const opScript = `#!/usr/bin/env bun
import * as fs from "node:fs";
if (process.argv[2] === "read") {
  const d = JSON.parse(fs.readFileSync(${yield* encodeJson(secretFile)}, "utf8"));
  const v = d[process.argv[3]];
  if (!v) process.exit(1);
  process.stdout.write(v);
  process.exit(0);
}
process.exit(1);
`;
  yield* fs.writeFileString(`${fakeBin}/op`, opScript, { mode: 0o755 });
  for (const runtime of ["bun", "node"]) {
    const installed = Str.trim(Bun.spawnSync(["sh", "-c", `${runtime} -p process.execPath`]).stdout.toString());
    if (Str.isNonEmpty(installed)) yield* fs.symlink(installed, `${fakeBin}/${runtime}`);
  }
  yield* fs.writeFileString(`${fakeBin}/grok`, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  yield* fs.writeFileString(`${fakeBin}/t3`, '#!/bin/sh\necho "t3 v0.1.15-test"\n', { mode: 0o755 });
  yield* fs.writeFileString(
    `${fakeBin}/claude`,
    '#!/bin/sh\nif [ "$1" = "auth" ] && [ "$2" = "status" ]; then echo \'{"loggedIn":true,"subscriptionType":"max_5x"}\'; exit 0; fi\nexit 0\n',
    { mode: 0o755 }
  );

  const priorPath = yield* Config.String("PATH").pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv())
  );
  yield* Effect.addFinalizer(() => Effect.sync(() => vi.unstubAllEnvs()));
  vi.stubEnv("HOME", fakeHome);
  vi.stubEnv("PATH", `${fakeBin}:${priorPath}`);
  return {
    tmpRoot,
    fakeHome,
    manifestFile,
    writeSecrets,
    fs,
    sandboxEnv: { HOME: fakeHome, PATH: `${fakeBin}:${priorPath}` },
  };
});

it.layer(poolSandboxLayer, { timeout: "30 seconds" })("accounts pool", (it) => {
  it.effect("keeps the stored token and reports missing and unwritable billing keys separately", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const manifest = yield* decodeAccountPoolManifestYaml(
        `${yaml}\nvenice: {keyRef: op://TEST/venice/credential, monthlyAmount: 200}\n`
      );
      const attempted: Array<string> = [];
      const result = yield* stageTokenBillingKeys("op://TEST/demo/credential", manifest, ({ kind }) => {
        attempted.push(kind);
        return kind === "openaiadmin" ? Effect.fail("write failed") : Effect.succeed(kind === "venice");
      });
      expect(attempted).toEqual(["anthropicadmin", "openaiadmin", "venice"]);
      expect(result.reference).toBe("op://TEST/demo/credential");
      expect(A.map(result.skippedFiles, (item) => item.detail)).toEqual([
        "billing key unavailable",
        "could not stage billing key",
      ]);
    })
  );

  it.effect("rejects an empty grant list", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const empty = Str.replace(yaml, "    grants:", "    grants: []\n    ignored:");
      const rejected = yield* decodeAccountPoolManifestYaml(empty).pipe(Effect.isFailure);
      expect(rejected).toBe(true);
    })
  );
  it.effect("rejects enrollment before reading a manifest outside the active sandbox", () =>
    Effect.gen(function* () {
      const pool = yield* AccountsPool;
      const result = yield* pool
        .enroll({ hosts: ["local"], manifestPath: "/fixture/missing.yaml", dryRun: true })
        .pipe(Effect.exit);
      expect(String(result)).toContain("refused to write outside the active temporary HOME");
    })
  );
  it.effect("overrides every presentation driver while leaving ACP permissions and absent instances alone", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const drivers = [
        "codex",
        "claudeAgent",
        "grok",
        "cursor",
        "opencode",
        "pi",
        "antigravity",
        "muse",
        "acpRegistry",
      ];
      const entries = A.join(
        A.map(drivers, (d) => `  ${d}: {displayName: Example, usageAccess: allowed}`),
        "\n"
      );
      const manifest = yield* decodeAccountPoolManifestYaml(
        yaml +
          "\ninstances:\n" +
          entries +
          "\n  absent: {usageAccess: allowed}\n  codex_acct_a: {usageAccess: denied}\n"
      );
      const existing = { providerInstances: R.fromEntries(A.map(drivers, (d) => [d, { driver: d }] as const)) };
      const result = mergeT3Settings({ existing, manifest, remoteHome: "/fixture", resolvedSecrets: HashMap.empty() });
      const next = result.next.providerInstances as Record<string, Record<string, unknown>>;
      for (const driver of drivers) {
        expect(next[driver]?.displayName).toBe("Example");
        expect(next[driver]?.usageAccess).toBe(driver === "acpRegistry" ? undefined : "allowed");
      }
      expect(next.codex_acct_a?.usageAccess).toBe("denied");
      expect(next.absent).toBeUndefined();
      expect(result.instanceChanges).toContainEqual({
        instanceId: "absent",
        action: "skipped",
        detail: "instance missing on host",
      });
    })
  );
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
    defaultModel: claude-opus-5-6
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
    defaultModel: gpt-6.3-astra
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
      const yamlText = yield* readExampleManifest;
      const invalidOverride = yield* decodeAccountPoolManifestYaml(
        `${yamlText}\ninstances:\n  invalid-id: {displayName: Demo}\n`
      ).pipe(Effect.isFailure);
      expect(invalidOverride).toBe(true);
      expect(deriveProviderInstanceId({ prefix: "codex", name: "gmail-2" })).toBe("codex_gmail_2");
      expect(deriveProviderInstanceId({ prefix: "openai_credits", name: "gmail-2" })).toBe("openai_credits_gmail_2");
    })
  );

  const reference = "op://VAULT_NAME/claude-setup-token-acct-a/credential";
  const resolvedSecrets = HashMap.make([reference, "updated"]);
  const remoteHome = "/home/alice";
  const todo = { name: "CLAUDE_CODE_ENABLE_TODO_TOOLS", value: "1", sensitive: false };
  const local = { name: "LOCAL", value: "", sensitive: true, valueRedacted: true };
  const token = { name: "CLAUDE_CODE_OAUTH_TOKEN", value: "updated", sensitive: true };
  const redacted = { ...token, value: "", valueRedacted: true };
  const secretProviders = { work: { kind: "one_password", label: "Work", config: { account: "work" } } };
  const stored = { driver: "claudeAgent", environment: [todo, redacted, local] };
  const referenceYaml = Effect.map(
    readExampleManifest,
    Str.replace("    tokenRef:", "    t3SecretProvider: work\n    tokenRef:")
  );
  const referenceManifest = Effect.flatMap(referenceYaml, decodeAccountPoolManifestYaml);
  const claudeInstance = (settings: Readonly<Record<string, unknown>>) =>
    (settings.providerInstances as Record<string, { readonly environment?: ReadonlyArray<unknown> }>).claude_acct_a;

  it.effect("updates only managed variables in place and retains a matching redacted token", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const manifest = yield* decodeAccountPoolManifestYaml(yaml);
      const input = { manifest: { ...manifest, mcpServers: {} }, remoteHome, resolvedSecrets };
      const existing = (environment?: ReadonlyArray<unknown>) => ({
        providerInstances: { claude_acct_a: { driver: "claudeAgent", environment } },
      });
      const old = { ...token, value: "old" };
      const first = mergeT3Settings({ ...input, existing: existing([todo, old, local]) });
      expect(claudeInstance(first.next)?.environment).toEqual([todo, token, local]);
      expect(first.next.mcpServers).toEqual({});
      const second = mergeT3Settings({
        ...input,
        existing: existing(stored.environment),
        knownSecretFingerprints: first.secretFingerprints,
      });
      expect(claudeInstance(second.next)?.environment).toEqual(stored.environment);
      for (const [prior, expected] of [
        [undefined, [token]],
        [[todo], [todo, token]],
        [
          [old, local, old],
          [token, local],
        ],
      ] as const) {
        const result = mergeT3Settings({ ...input, existing: existing(prior) });
        expect(claudeInstance(result.next)?.environment).toEqual(expected);
      }
    })
  );

  it.effect("replaces a matching redacted token with a reference and verifies the next preview", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const literal = yield* decodeAccountPoolManifestYaml(yaml);
      const manifest = yield* referenceManifest;
      const first = mergeT3Settings({ manifest: literal, remoteHome, resolvedSecrets, existing: { secretProviders } });
      const input = { manifest, remoteHome, resolvedSecrets, knownSecretFingerprints: first.secretFingerprints };
      const existing = {
        ...first.next,
        providerInstances: {
          ...(first.next.providerInstances as Record<string, unknown>),
          claude_acct_a: { ...claudeInstance(first.next), environment: stored.environment },
        },
      };
      const migrationPreview = mergeT3Settings({
        ...input,
        existing,
        resolvedSecrets: HashMap.empty(),
        redactForPlan: true,
      });
      expect(migrationPreview.instanceChanges).toContainEqual(
        expect.objectContaining({ instanceId: "claude_acct_a", action: "changed" })
      );
      const migrated = mergeT3Settings({ ...input, existing });
      expect(claudeInstance(migrationPreview.next)?.environment).toEqual(claudeInstance(migrated.next)?.environment);
      expect(claudeInstance(migrated.next)?.environment).toEqual([
        todo,
        { ...token, value: "", secret: { provider: "work", reference } },
        local,
      ]);
      expect(migrated.instanceChanges).toContainEqual(
        expect.objectContaining({ instanceId: "claude_acct_a", action: "changed" })
      );
      const repeat = mergeT3Settings({ ...input, existing: migrated.next });
      expect(repeat.changed).toBe(false);
      const preview = mergeT3Settings({
        ...input,
        existing: migrated.next,
        resolvedSecrets: HashMap.empty(),
        redactForPlan: true,
      });
      expect(preview.instanceChanges).toContainEqual(
        expect.objectContaining({ instanceId: "claude_acct_a", action: "unchanged" })
      );
    })
  );

  const failoverIds = (settings: Readonly<Record<string, unknown>>) => {
    const failover = settings.usageLimitFailover as { pools: Array<{ members: Array<{ instanceId: string }> }> };
    return A.flatMap(failover.pools, (pool) => A.map(pool.members, (member) => member.instanceId));
  };

  it.effect("previews and refreshes literal tokens in failover when the host cannot use its T3 provider", () =>
    Effect.gen(function* () {
      const manifest = yield* referenceManifest;
      const invalidAccount = "T3 secret provider work has an invalid 1Password account on this host";
      for (const [providers, reason] of [
        [{}, "T3 secret provider work not configured on this host"],
        [{ work: { config: { account: "work" } } }, "T3 secret provider work is not a 1Password provider on this host"],
        [
          { work: { kind: "other", config: { account: "work" } } },
          "T3 secret provider work is not a 1Password provider on this host",
        ],
        [{ work: { kind: "one_password" } }, invalidAccount],
        [{ work: { kind: "one_password", config: { account: "-bad" } } }, invalidAccount],
        [{ work: { kind: "one_password", config: { account: Str.repeat(254)("a") } } }, invalidAccount],
      ] as const) {
        const existing = { secretProviders: providers, providerInstances: { claude_acct_a: stored } };
        const input = { manifest, remoteHome, existing };
        const preview = mergeT3Settings({ ...input, resolvedSecrets: HashMap.empty(), redactForPlan: true });
        const result = mergeT3Settings({ ...input, resolvedSecrets });
        for (const merged of [preview, result]) {
          expect(merged.skippedPlans).not.toContain("acct-a");
          expect(merged.instanceChanges).toContainEqual(
            expect.objectContaining({
              instanceId: "claude_acct_a",
              action: "changed",
              detail: expect.stringContaining(`${reason}, using literal token`),
            })
          );
          expect(failoverIds(merged.next)).toContain("claude_acct_a");
        }
        expect(claudeInstance(preview.next)?.environment).toEqual(stored.environment);
        expect(claudeInstance(result.next)?.environment).toEqual([todo, token, local]);
        const repeat = mergeT3Settings({
          ...input,
          existing: result.next,
          resolvedSecrets: HashMap.empty(),
          redactForPlan: true,
        });
        expect(repeat.instanceChanges).toContainEqual(
          expect.objectContaining({ instanceId: "claude_acct_a", action: "unverified" })
        );
      }
    })
  );

  it.effect("preserves the instance and excludes it from failover when the token is unavailable", () =>
    Effect.gen(function* () {
      const manifest = yield* referenceManifest;
      for (const providers of [secretProviders, {}]) {
        const existing = { secretProviders: providers, providerInstances: { claude_acct_a: stored } };
        const result = mergeT3Settings({ manifest, remoteHome, existing, resolvedSecrets: HashMap.empty() });
        expect(result.skippedPlans).toContain("acct-a");
        expect(result.instanceChanges).toContainEqual({
          instanceId: "claude_acct_a",
          action: "skipped",
          detail: `token missing in 1Password (${reference})`,
        });
        expect(claudeInstance(result.next)).toEqual(stored);
        expect(failoverIds(result.next)).not.toContain("claude_acct_a");
      }
    })
  );

  it.effect("checks the T3 1Password grammar and length only for opted-in plans", () =>
    Effect.gen(function* () {
      const yaml = yield* referenceYaml;
      const literal = yield* readExampleManifest;
      const limit = `op://v/i/${Str.repeat(1015)("x")}`;
      yield* decodeAccountPoolManifestYaml(Str.replace(yaml, reference, limit));
      for (const invalid of [`${limit}x`, "op://v/i/s/f/extra", "op://v/i/{field}"]) {
        const rejected = yield* Effect.isFailure(decodeAccountPoolManifestYaml(Str.replace(yaml, reference, invalid)));
        expect(rejected).toBe(true);
        yield* decodeAccountPoolManifestYaml(Str.replace(literal, reference, invalid));
      }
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
        usageAccess: "allowed",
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
          customModels: [
            "claude-opus-5-6",
            "claude-opus-5-5",
            "claude-sonnet-5-5",
            "claude-haiku-5-5",
            "claude-fable-5-2",
          ],
        },
      });
      expect(instances.codex_acct_a).toEqual({
        usageAccess: "allowed",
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
          customModels: ["gpt-6.3-astra", "gpt-6-luna"],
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

      const preview = mergeT3Settings({
        existing: first.next,
        manifest,
        remoteHome: "/home/alice",
        resolvedSecrets: new Map(),
        redactForPlan: true,
      });
      expect(preview.instanceChanges).toContainEqual(
        expect.objectContaining({ instanceId: "claude_acct_a", action: "unverified" })
      );
      expect(preview.mcpServerChanges).toContainEqual({ serverName: "firecrawl", action: "unverified" });
      const withdrawn = mergeT3Settings({
        existing: first.next,
        manifest: {
          ...manifest,
          openaiCredits: A.map(manifest.openaiCredits, (credit) => ({ ...credit, enabled: false })),
        },
        remoteHome: "/home/alice",
        resolvedSecrets,
      });
      expect(withdrawn.next.providerInstances).toMatchObject({ openai_credits_acct_a: { enabled: false } });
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
      const server = manifest.mcpServers.firecrawl;
      assert.isDefined(server);
      const disabled = mergeT3Settings({
        existing: rewritten,
        manifest: { ...manifest, mcpServers: { ...manifest.mcpServers, firecrawl: { ...server, enabled: false } } },
        resolvedSecrets: missingMcpSecrets,
        remoteHome: "/home/alice",
      });
      expect(disabled.next.mcpServers).toMatchObject({ firecrawl: { enabled: false } });
    })
  );

  it.effect("distinguishes changed, unchanged and redacted MCP literals in plan output", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const literalYaml = Str.replace(
        yaml,
        "secretRef: op://VAULT_NAME/REPLACE_ALPHAXIV_ITEM/credential",
        "value: first"
      );
      const manifest = yield* decodeAccountPoolManifestYaml(literalYaml);
      const options = { manifest, remoteHome: "/home/fixture", resolvedSecrets: new Map<string, string>() };
      const installed = mergeT3Settings({ ...options, existing: {} }).next;
      const preview = { ...options, existing: installed, redactForPlan: true };
      expect(mergeT3Settings(preview).mcpServerChanges).toContainEqual({ serverName: "alphaxiv", action: "unchanged" });
      const rotated = yield* decodeAccountPoolManifestYaml(Str.replace(literalYaml, "value: first", "value: second"));
      expect(mergeT3Settings({ ...preview, manifest: rotated }).mcpServerChanges).toContainEqual({
        serverName: "alphaxiv",
        action: "changed",
      });
      const transport = {
        type: "http",
        url: "https://api.alphaxiv.org/mcp/v1",
        headers: [{ name: "Authorization", sensitive: true, value: "", valueRedacted: true }],
      };
      const redacted = { ...installed, mcpServers: { alphaxiv: { enabled: true, transport } } };
      expect(mergeT3Settings({ ...preview, existing: redacted }).mcpServerChanges).toContainEqual({
        serverName: "alphaxiv",
        action: "unverified",
      });
      const plain = yield* decodeAccountPoolManifestYaml(
        Str.replace(literalYaml, "sensitive: true", "sensitive: false")
      );
      const plainSettings = mergeT3Settings({ ...options, manifest: plain, existing: {} }).next;
      expect(mergeT3Settings({ ...preview, manifest: plain, existing: plainSettings }).mcpServerChanges).toContainEqual(
        {
          serverName: "alphaxiv",
          action: "unchanged",
        }
      );
    })
  );

  it.effect("withdraws only the managed OpenAI provider and reports repeat withdrawal as unchanged", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const manifest = yield* decodeAccountPoolManifestYaml(yaml);
      const options = { manifest, remoteHome: "/home/fixture", resolvedSecrets: new Map<string, string>() };
      const id = "openai_credits_acct_b";
      for (const prior of [
        { driver: "codex" },
        { driver: "acpRegistry", config: null },
        { driver: "acpRegistry", config: { agentId: "unrelated" } },
      ]) {
        const result = mergeT3Settings({ ...options, existing: { providerInstances: { [id]: prior } } });
        expect(result.next.providerInstances).toMatchObject({ [id]: prior });
        expect(result.instanceChanges).toContainEqual({ instanceId: id, action: "skipped", detail: "not claimed" });
      }
      const prior = { driver: "acpRegistry", config: { agentId: "grokx-acct-b" }, enabled: false };
      const repeat = mergeT3Settings({ ...options, existing: { providerInstances: { [id]: prior } } });
      expect(repeat.instanceChanges).toContainEqual({ instanceId: id, action: "unchanged", detail: "disabled" });
    })
  );

  it.effect("rejects a machine that disables an instance the manifest does not declare", () =>
    Effect.gen(function* () {
      const yaml = yield* readExampleManifest;
      const misspelled = Str.replace(yaml, "      - credits_acct_a\n", "      - credits_acct_z\n");
      expect(misspelled).not.toBe(yaml);
      const rejected = yield* decodeAccountPoolManifestYaml(misspelled).pipe(Effect.flip);
      expect(String(rejected.cause)).toContain("disable unknown provider instances: credits_acct_z");
    })
  );

  it.effect("turns disabled instances off, never creates them and drops only the pools they empty", () =>
    Effect.gen(function* () {
      const manifest = yield* readExampleManifest.pipe(Effect.flatMap(decodeAccountPoolManifestYaml));
      const paid = { driver: "acpRegistry", displayName: "Console Credits (acct-a)", enabled: true, extra: "kept" };
      const input = {
        manifest,
        remoteHome,
        resolvedSecrets,
        existing: { providerInstances: { credits_acct_a: paid } },
      };
      const poolNames = (settings: Readonly<Record<string, unknown>>) =>
        A.map((settings.usageLimitFailover as { pools: Array<{ name: string }> }).pools, (pool) => pool.name);

      const everywhere = mergeT3Settings(input);
      expect(everywhere.next.providerInstances).toMatchObject({ credits_acct_a: { enabled: true } });
      expect(poolNames(everywhere.next)).toContain("console-credits");

      const partly = mergeT3Settings({ ...input, disabledInstances: ["credits_acct_a", "codex_acct_a"] });
      expect(partly.next.providerInstances).toMatchObject({
        credits_acct_a: { ...paid, enabled: false },
        credits_acct_b: { enabled: true },
      });
      expect(partly.next.providerInstances).not.toHaveProperty("codex_acct_a");
      expect(partly.instanceChanges).toContainEqual({
        instanceId: "codex_acct_a",
        action: "skipped",
        detail: "disabled on this machine",
      });
      expect(failoverIds(partly.next)).not.toContain("credits_acct_a");
      expect(failoverIds(partly.next)).toEqual(expect.arrayContaining(["credits_acct_b", "codex_acct_b"]));
      expect(poolNames(partly.next)).toEqual(["claude-plans", "console-credits", "chatgpt-plans", "openai-credits"]);

      const worker = O.getOrThrow(A.findFirst(manifest.machines, (machine) => machine.name === "worker-2"));
      const off = { ...input, disabledInstances: worker.disabledInstances };
      const first = mergeT3Settings(off);
      expect(poolNames(first.next)).toEqual(["claude-plans", "chatgpt-plans"]);
      expect(first.failoverPoolCount).toBe(2);
      const second = mergeT3Settings({
        ...off,
        existing: first.next,
        knownSecretFingerprints: first.secretFingerprints,
      });
      expect(second.changed).toBe(false);
      expect(second.next).toEqual(first.next);
    })
  );

  it.effect("keeps a disabled instance off through plan and a second enroll", () =>
    Effect.gen(function* () {
      const { fakeHome, manifestFile, fs } = yield* createPoolTestSandbox;
      yield* Effect.gen(function* () {
        const pool = yield* AccountsPool;
        const options = { hosts: ["local"], manifestPath: manifestFile };
        const settingsPath = `${fakeHome}/.t3/userdata/settings.json`;
        const readSettings = fs.readFileString(settingsPath).pipe(
          Effect.flatMap(decodeJson),
          Effect.map((settings) => settings as Readonly<Record<string, unknown>>)
        );
        const original = yield* fs.readFileString(manifestFile);
        const withCreditPool = `${original}    - name: console-credits
      members:
        - instanceId: credits_alpha
          model: claude-opus-5-6
`;
        yield* fs.writeFileString(manifestFile, withCreditPool);
        yield* pool.enroll({ ...options, dryRun: false });
        const enabled = yield* readSettings;
        expect(enabled.providerInstances).toMatchObject({ credits_alpha: { enabled: true } });
        expect(failoverIds(enabled)).toEqual(["claude_alpha", "credits_alpha"]);

        yield* fs.writeFileString(
          manifestFile,
          Str.replace(
            withCreditPool,
            "    yubikey: false\n",
            "    yubikey: false\n    disabledInstances: [credits_alpha, openai_credits_alpha]\n"
          )
        );
        const planned = yield* pool.plan(options);
        expect(planned.hosts[0]?.items).toContainEqual({
          item: "settings.providerInstances.credits_alpha",
          action: "would-change",
          detail: "disabled on this machine",
        });
        expect(planned.hosts[0]?.items).toContainEqual({
          item: "settings.usageLimitFailover",
          action: "would-change",
          detail: "1 pools, waitForReset=true",
        });

        for (const action of ["changed", "unchanged"]) {
          const enrolled = yield* pool.enroll({ ...options, dryRun: false });
          expect(enrolled.hosts[0]?.items).toContainEqual(
            expect.objectContaining({ item: "~/.t3/userdata/settings.json", action })
          );
          const settings = yield* readSettings;
          expect(settings.providerInstances).toMatchObject({
            claude_alpha: { enabled: true },
            credits_alpha: { enabled: false },
            openai_credits_alpha: { enabled: false },
          });
          expect(settings.usageLimitFailover).toMatchObject({ pools: [{ name: "claude-plans" }] });
          expect(failoverIds(settings)).toEqual(["claude_alpha"]);
        }
      }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ HOME: fakeHome })));
    })
  );

  it.effect("refuses token capture for an unavailable desktop or a section-qualified write reference", () =>
    Effect.gen(function* () {
      const { tmpRoot, fakeHome, fs, manifestFile } = yield* createPoolTestSandbox;
      yield* fs.writeFileString(`${tmpRoot}/bin/busctl`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      const pool = yield* AccountsPool;
      const capture = pool.token({ manifestPath: manifestFile, planName: "alpha" }).pipe(
        Effect.flip,
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown({
            HOME: fakeHome,
            DISPLAY: ":fixture",
            DBUS_SESSION_BUS_ADDRESS: "unix:path=/fixture",
          })
        )
      );
      expect((yield* capture).message).toContain("Desktop GUI session unavailable");
      const yaml = yield* fs.readFileString(manifestFile);
      yield* fs.writeFileString(
        manifestFile,
        Str.replace(yaml, "claude-alpha/credential", "claude-alpha/Auth/credential")
      );
      expect((yield* capture).message).toContain("unsectioned 1Password field");
    })
  );

  it.effect("defines every advertised OpenAI credit model in the shared Grok runtime", () =>
    Effect.gen(function* () {
      const yamlText = yield* readExampleManifest;
      const legacy = pipe(
        yamlText,
        Str.replaceAll("gpt-6.3-astra", "gpt-6.2-sol"),
        Str.replace(
          "      - gpt-6-luna\n    enabled: true",
          "      - gpt-6.2-astra\n      - gpt-6-luna\n    enabled: true"
        )
      );
      const manifest = yield* decodeAccountPoolManifestYaml(legacy);
      const openaiToml = renderGrokOpenAiConfigToml({ openaiCredits: manifest.openaiCredits, failoverMembers: [] });
      expect(openaiToml).toContain('default = "gpt-6.2-sol"');
      expect(openaiToml).toContain('[model."gpt-6.2-sol"]');
      expect(openaiToml).toContain('[model."gpt-6.2-astra"]');
      expect(openaiToml).toContain("[model.gpt-6-luna]");
      expect(openaiToml).not.toContain("gpt-6.3-astra");
      const escaped = renderGrokOpenAiConfigToml({
        openaiCredits: A.map(manifest.openaiCredits, (entry) => ({ ...entry, defaultModel: 'odd"\\id\n\u0001' })),
        failoverMembers: [],
      });
      expect(escaped).toContain('default = "odd\\"\\\\id\\n\\u0001"');
      expect(escaped).toContain('[model."odd\\"\\\\id\\n\\u0001"]');
      const withFailover = renderGrokOpenAiConfigToml({
        openaiCredits: manifest.openaiCredits,
        failoverMembers: [
          FailoverMember.make({ instanceId: "openai_credits_acct_a", model: "gpt-6.1-sol" }),
          FailoverMember.make({ instanceId: "openai_credits_acct_b", model: "gpt-disabled-only" }),
        ],
      });
      expect(withFailover).toContain('[model."gpt-6.1-sol"]');
      expect(withFailover).not.toContain("gpt-disabled-only");
      const fallback = renderGrokOpenAiConfigToml({ openaiCredits: [], failoverMembers: [] });
      expect(fallback).toContain('default = "gpt-6.3-astra"');
      expect(fallback).toContain("[model.gpt-6-luna]");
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

      const openaiToml = renderGrokOpenAiConfigToml({ openaiCredits: manifest.openaiCredits, failoverMembers: [] });
      expect(openaiToml).toContain('base_url = "https://api.openai.com/v1"');
      expect(openaiToml).toContain('api_backend = "responses"');
      expect(openaiToml).toContain('default = "gpt-6.3-astra"');
      expect(openaiToml).toContain('[model."gpt-6.3-astra"]');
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
      expect(renderGrokConsoleConfigToml()).toContain('default = "claude-opus-5-6"');
      expect(renderGrokConsoleConfigToml()).toContain("[model.claude-opus-5-6]");

      assertNone(parseOpReference("not-valid"));
      expect(O.getOrUndefined(parseOpReference("op://VAULT/item/cred"))).toEqual({
        vault: "VAULT",
        item: "item",
        field: "cred",
      });
      assertNone(extractClaudeSetupToken("no token here"));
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
      const { fakeHome, manifestFile, writeSecrets, fs, sandboxEnv } = yield* createPoolTestSandbox;
      yield* Effect.gen(function* () {
        const pool = yield* AccountsPool;

        const initialManifest = yield* fs.readFileString(manifestFile);
        yield* fs.writeFileString(
          manifestFile,
          Str.replace(initialManifest, "    tokenRef:", "    t3SecretProvider: work\n    tokenRef:")
        );
        const planned = yield* pool.plan({ hosts: ["local"], manifestPath: manifestFile });
        expect(planned.hadFailure).toBe(false);
        expect(planned.hosts[0]?.reachable).toBe(true);

        const dryEnrolled = yield* pool.enroll({ hosts: ["local"], dryRun: true, manifestPath: manifestFile });
        expect(dryEnrolled.hadFailure).toBe(false);
        const settingsAfterDryRun = yield* fs.exists(`${fakeHome}/.t3/userdata/settings.json`);
        expect(settingsAfterDryRun).toBe(false);

        const enrolled = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        expect(enrolled.hadFailure).toBe(false);
        expect(enrolled.hosts[0]?.warnings).toContain(
          "claude_alpha: T3 secret provider work not configured on this host, using literal token"
        );
        const settingsAfterEnrollment = yield* fs.exists(`${fakeHome}/.t3/userdata/settings.json`);
        expect(settingsAfterEnrollment).toBe(true);
        const fingerprintsExist = yield* fs.exists(`${fakeHome}/.config/beep/account-pool/t3-secret-fingerprints.json`);
        expect(fingerprintsExist).toBe(true);
        const tokenPath = `${fakeHome}/.config/beep/account-pool/claude-alpha.token`;
        expect((yield* fs.stat(tokenPath)).mode & 0o777).toBe(0o600);

        const enrolledAgain = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        expect(enrolledAgain.hadFailure).toBe(false);
        const [host] = enrolledAgain.hosts;
        assert.isDefined(host);
        expect(host.host).toBe("local");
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
        const actual = A.map(host.items, ({ item, action }) => [item, action]);
        const expected = [
          ...A.map(unchanged, (item) => [item, "unchanged"]),
          ...A.map(skipped, (item) => [item, "skipped"]),
        ];
        const byItemAndAction = Order.Array(Order.String);
        expect(A.sort(actual, byItemAndAction)).toEqual(A.sort(expected, byItemAndAction));

        yield* fs.chmod(tokenPath, 0o644);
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
        expect((yield* fs.stat(tokenPath)).mode & 0o777).toBe(0o600);

        const currentSettings = (yield* fs
          .readFileString(`${fakeHome}/.t3/userdata/settings.json`)
          .pipe(Effect.flatMap(decodeJson))) as {
          providerInstances: { claude_alpha: { environment: Array<Record<string, unknown>> } };
        };
        currentSettings.providerInstances.claude_alpha.environment[0] = {
          name: "CLAUDE_CODE_OAUTH_TOKEN",
          value: "",
          sensitive: true,
          valueRedacted: true,
        };
        const withProvider = yield* encodePrettyJson({ ...currentSettings, secretProviders });
        yield* fs.writeFileString(`${fakeHome}/.t3/userdata/settings.json`, withProvider);
        const migration = yield* pool.plan({ hosts: ["local"], manifestPath: manifestFile });
        expect(migration.hosts[0]?.items).toContainEqual(
          expect.objectContaining({ item: "settings.providerInstances.claude_alpha", action: "would-change" })
        );
        const settingsJson = yield* encodePrettyJson(currentSettings);
        yield* fs.writeFileString(`${fakeHome}/.t3/userdata/settings.json`, settingsJson);

        const unchangedRedacted = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        expect(unchangedRedacted.hosts[0]?.items).toContainEqual({
          item: "~/.t3/userdata/settings.json",
          action: "unchanged",
          detail: "0 instance change(s), 1 skipped, failover=same",
        });

        yield* writeSecrets({ "op://TEST/claude-alpha/credential": "sk-ant-oat01-rotatedtoken9876543210" });
        const rotatedEnroll = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        expect(rotatedEnroll.hadFailure).toBe(false);
        const updatedSettings = (yield* fs
          .readFileString(`${fakeHome}/.t3/userdata/settings.json`)
          .pipe(Effect.flatMap(decodeJson))) as {
          providerInstances: { claude_alpha: { environment: Array<{ value: string }> } };
        };
        expect(updatedSettings.providerInstances.claude_alpha.environment[0]?.value).toBe(
          "sk-ant-oat01-rotatedtoken9876543210"
        );

        const oldKey = `${fakeHome}/.config/beep/account-pool/console-alpha-607bb3bbc78f151bf1cbc07ba2897c4934b6c1dc126e7df212b94af748c9d0da.key`;
        const cached = yield* fs.readFileString(oldKey);
        yield* writeSecrets({ "op://TEST/console-alpha/credential": "" });
        const unavailable = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        expect(unavailable.hadFailure).toBe(false);
        const preserved = yield* fs.readFileString(oldKey);
        expect(preserved).toBe(cached);

        const replacementRef = "op://TEST/O'Brien-$HOME/credential";
        const manifest = yield* fs.readFileString(manifestFile);
        yield* fs.writeFileString(
          manifestFile,
          Str.replace(manifest, "op://TEST/console-alpha/credential", replacementRef)
        );
        yield* pool.enroll({ hosts: ["local"], dryRun: true, manifestPath: manifestFile });
        const keptInDryRun = yield* fs.exists(oldKey);
        expect(keptInDryRun).toBe(true);
        const transition = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        expect(transition.hosts[0]?.items).toContainEqual(
          expect.objectContaining({
            action: "skipped",
            detail: `key missing in 1Password (${replacementRef})`,
          })
        );
        const keptAfterApply = yield* fs.exists(oldKey);
        expect(keptAfterApply).toBe(false);
        const launch = Bun.spawnSync([`${fakeHome}/.local/bin/grokc`, "alpha", "--version"], { env: sandboxEnv });
        expect(launch.exitCode).toBe(78);
        expect(launch.stderr.toString()).toContain(replacementRef);
      }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ HOME: fakeHome })));
    })
  );

  it.effect("retires billing files on a simulated remote but keeps inference keys", () =>
    Effect.gen(function* () {
      const { fakeHome, tmpRoot, manifestFile, fs, writeSecrets, sandboxEnv } = yield* createPoolTestSandbox;
      yield* Effect.gen(function* () {
        const original = yield* fs.readFileString(manifestFile);
        const billingRef = "op://TEST/billing/credential";
        yield* writeSecrets({ [billingRef]: "fixture-billing" });
        const remote = pipe(
          original,
          Str.replace("machines:", "machines:\n  - name: remote\n    transport: ssh\n    sshWrapper: sandbox-ssh"),
          Str.replaceAll("    apiKeyRef:", `    adminKeyRef: ${billingRef}\n    apiKeyRef:`)
        );
        yield* fs.writeFileString(manifestFile, `${remote}\nvenice: {keyRef: ${billingRef}, monthlyAmount: 200}\n`);
        yield* fs.writeFileString(
          `${tmpRoot}/bin/sandbox-ssh`,
          '#!/bin/bash\nlast="${!#}"\n[[ "$last" == "check" ]] && exit 1\n[[ "$last" == "-fN" ]] && exit 0\nexec sh -c "$last"\n',
          { mode: 0o755 }
        );
        const dir = `${fakeHome}/.config/beep/account-pool`;
        yield* fs.makeDirectory(dir, { recursive: true });
        yield* fs.makeDirectory(`${fakeHome}/.local/bin`, { recursive: true });
        yield* fs.symlink(process.execPath, `${fakeHome}/.local/bin/node`);
        const digest = new Bun.CryptoHasher("sha256").update(billingRef).digest("hex");
        for (const base of ["anthropicadmin-alpha", "openaiadmin-removed", "venice-default"]) {
          yield* fs.writeFileString(`${dir}/${base}-${digest}.key`, "previous");
        }
        const runRemote = (action: string) =>
          Bun.spawnSync(
            [
              "bun",
              `${import.meta.dirname}/../src/bin.ts`,
              "--",
              "accounts",
              "pool",
              action,
              "--host",
              "remote",
              "--manifest",
              manifestFile,
            ],
            { env: sandboxEnv }
          );
        const plan = runRemote("plan");
        expect(plan.exitCode, plan.stderr.toString()).toBe(0);
        expect(Str.split(plan.stdout.toString(), "retire cached key")).toHaveLength(4);
        const enrolled = runRemote("enroll");
        expect(enrolled.exitCode, enrolled.stderr.toString()).toBe(0);
        const after = runRemote("plan");
        expect(after.exitCode, after.stderr.toString()).toBe(0);
        expect(after.stdout.toString()).not.toMatch(/anthropicadmin-|openaiadmin-|venice-default-|retire cached key/);
        const files = yield* fs.readDirectory(dir);
        const keys = A.filter(files, Str.endsWith(".key"));
        expect(keys).toHaveLength(2);
        expect(keys).toContainEqual(expect.stringMatching(/^console-alpha-/));
        expect(keys).toContainEqual(expect.stringMatching(/^openai-alpha-/));
      }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ HOME: fakeHome })));
    })
  );

  it.effect("stages billing keys privately and reports presentation drift", () =>
    Effect.gen(function* () {
      const { fakeHome, manifestFile, fs, writeSecrets } = yield* createPoolTestSandbox;
      yield* Effect.gen(function* () {
        const pool = yield* AccountsPool;
        const original = yield* fs.readFileString(manifestFile);
        const billingRef = "op://TEST/billing/credential";
        const billingManifest = pipe(
          original,
          Str.replace(
            "    apiKeyRef: op://TEST/console-alpha/credential",
            `    adminKeyRef: ${billingRef}\n    apiKeyRef: op://TEST/console-alpha/credential`
          ),
          Str.replace(
            "    apiKeyRef: op://TEST/openai-alpha/credential",
            `    adminKeyRef: ${billingRef}\n    apiKeyRef: op://TEST/openai-alpha/credential`
          )
        );
        yield* fs.writeFileString(
          manifestFile,
          `${billingManifest}\nvenice: {keyRef: ${billingRef}, monthlyAmount: 200}\n`
        );
        yield* writeSecrets({ [billingRef]: "fixture" });
        yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        const digest = new Bun.CryptoHasher("sha256").update(billingRef).digest("hex");
        for (const base of ["anthropicadmin-alpha", "openaiadmin-alpha", "venice-default"]) {
          const info = yield* fs.stat(`${fakeHome}/.config/beep/account-pool/${base}-${digest}.key`);
          expect(info.mode & 0o777).toBe(0o600);
        }
        yield* fs.writeFileString(
          manifestFile,
          `${pipe(billingManifest, Str.replace("Console (alpha)", "New Console"), Str.replace("OpenAI (alpha)", "New OpenAI"))}\ninstances:\n  codex_alpha: {displayName: New, usageAccess: denied}\n`
        );
        const drift = yield* pool.status({ hosts: ["local"], manifestPath: manifestFile });
        const codex = A.findFirst(drift.hosts[0]?.instances ?? [], (i) => i.instanceId === "codex_alpha");
        expect(O.getOrUndefined(codex)?.drift).toContain("usageAccess allowed → denied");
        expect(O.getOrUndefined(codex)?.drift).toContain("displayName ChatGPT (alpha) → New");
        for (const [instanceId, provider] of [
          ["credits_alpha", "Console"],
          ["openai_credits_alpha", "OpenAI"],
        ]) {
          expect(drift.hosts[0]?.instances).toContainEqual(
            expect.objectContaining({ instanceId, drift: `displayName ${provider} (alpha) → New ${provider}` })
          );
        }
        expect(drift.hosts[0]?.instances).not.toContainEqual(
          expect.objectContaining({ instanceId: "openai_credits_beta" })
        );
        yield* fs.writeFileString(manifestFile, original);
      }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ HOME: fakeHome })));
    })
  );
  it.effect(
    "reports command failures for an unknown plan and unreadable host settings without replacing the file",
    () =>
      Effect.gen(function* () {
        const { fakeHome, manifestFile, fs } = yield* createPoolTestSandbox;
        yield* Effect.gen(function* () {
          const run = Command.runWith(accountsPoolCommand, { version: "0.0.0" });
          const missing = yield* run(["token", "absent", "--manifest", manifestFile]).pipe(Effect.flip);
          expect(missing).toMatchObject({ exitCode: 1, message: expect.stringContaining("absent") });
          const dir = `${fakeHome}/.t3/userdata`;
          yield* fs.makeDirectory(dir, { recursive: true });
          const file = `${dir}/settings.json`;
          yield* fs.writeFileString(file, "{invalid");
          for (const action of ["plan", "enroll", "status"]) {
            const args = action === "enroll" ? [action, "--dry-run"] : [action];
            const failure = yield* run([...args, "--host", "local", "--manifest", manifestFile]).pipe(Effect.flip);
            expect(failure).toMatchObject({ exitCode: 1, message: expect.stringContaining(`during ${action}`) });
          }
          const preserved = yield* fs.readFileString(file);
          expect(preserved).toBe("{invalid");
        }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ HOME: fakeHome })));
      })
  );

  it.effect("reports AccountsPoolLive status, runs CLI subcommands, and guards corrupt settings.json", () =>
    Effect.gen(function* () {
      const { tmpRoot, fakeHome, manifestFile, fs, sandboxEnv } = yield* createPoolTestSandbox;
      yield* Effect.gen(function* () {
        const pool = yield* AccountsPool;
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

        yield* fs.writeFileString(`${fakeHome}/.t3/userdata/settings.json`, "{corrupt-json");
        const corruptEnroll = yield* pool.enroll({ hosts: ["local"], dryRun: false, manifestPath: manifestFile });
        expect(corruptEnroll.hadFailure).toBe(true);
        expect(corruptEnroll.hosts[0]?.reachable).toBe(false);
        const preservedContents = yield* fs.readFileString(`${fakeHome}/.t3/userdata/settings.json`);
        expect(preservedContents).toBe("{corrupt-json");

        const settingsPath = `${fakeHome}/.t3/userdata/settings.json`;
        yield* fs.remove(settingsPath);
        const manifest = yield* fs.readFileString(manifestFile);
        yield* fs.writeFileString(
          manifestFile,
          Str.replace(
            manifest,
            "machines:",
            "machines:\n  - name: remote\n    transport: ssh\n    sshWrapper: sandbox-ssh"
          )
        );
        yield* fs.writeFileString(
          `${tmpRoot}/bin/sandbox-ssh`,
          '#!/bin/bash\nlast="${!#}"\n[[ "$last" == "check" ]] && exit 1\n[[ "$last" == "-fN" ]] && exit 0\nexec sh -c "$last"\n',
          { mode: 0o755 }
        );
        yield* fs.symlink(process.execPath, `${fakeHome}/.local/bin/node`);
        const runRemote = () =>
          Bun.spawnSync(
            [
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
            ],
            { env: sandboxEnv }
          );
        const remote = runRemote();
        expect(remote.exitCode, remote.stdout.toString() + remote.stderr.toString()).toBe(0);
        expect(remote.stdout.toString()).toContain("remote");
        yield* fs.writeFileString(`${fakeHome}/.t3/userdata/valid-target.json`, "{}");
        for (const target of ["settings.json", "absent-target.json", "valid-target.json"]) {
          yield* fs.symlink(target, settingsPath);
          const unreadableEnroll = yield* pool.enroll({
            hosts: ["local"],
            dryRun: false,
            manifestPath: manifestFile,
          });
          expect(unreadableEnroll.hadFailure).toBe(true);
          expect(unreadableEnroll.hosts[0]?.reachable).toBe(false);
          expect(runRemote().exitCode).toBe(1);
          const preservedTarget = yield* fs.readLink(settingsPath);
          expect(preservedTarget).toBe(target);
          yield* fs.remove(settingsPath);
        }
      }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ HOME: fakeHome })));
    })
  );
});
