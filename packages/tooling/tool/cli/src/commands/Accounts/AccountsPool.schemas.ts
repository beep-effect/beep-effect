/**
 * Schemas for the `beep accounts pool` manifest, plan, enrollment, and status models.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { Fn, LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Accounts/AccountsPool.schemas");

const DEFAULT_CONSOLE_MODELS: ReadonlyArray<string> = [
  "claude-opus-5-6",
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-fable-5-2",
];

const isT3TokenReference = S.is(
  S.String.check(
    S.isMaxLength(1024),
    S.isPattern(/^op:\/\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+){2,3}(?:\?[a-z-]+=[A-Za-z0-9_-]+)?$/)
  )
);
const UsagePermission = LiteralKit(["allowed", "denied"]);
const Grant = S.Struct({
  amount: S.Finite.check(S.isGreaterThan(0)),
  grantedAt: S.DateTimeUtcFromString,
  expiresAt: S.optionalKey(S.DateTimeUtcFromString),
  monthly: S.optionalKey(S.Boolean),
}).check(
  S.makeFilter((g) =>
    g.expiresAt === undefined
      ? g.monthly === true
        ? undefined
        : "Grant requires expiry or monthly recurrence"
      : DateTime.toEpochMillis(g.expiresAt) > DateTime.toEpochMillis(g.grantedAt)
        ? undefined
        : "Grant expiry must follow start"
  )
);
const DEFAULT_OPENAI_MODELS: ReadonlyArray<string> = ["gpt-6.3-astra", "gpt-6-luna"];

/**
 * **Example** (Identify a T3 1Password provider)
 *
 * ```ts
 * import { T3OnePasswordProvider } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(T3OnePasswordProvider)({ kind: "one_password" })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class T3OnePasswordProvider extends S.Opaque<T3OnePasswordProvider, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("one_password"),
    config: S.optionalKey(S.Unknown),
  }).pipe(
    $I.annoteSchema("T3OnePasswordProvider", {
      description: "T3 provider entry with the 1Password driver tag and a separately validated configuration.",
    })
  )
) {}

/**
 * **Example** (Check a T3 1Password account)
 *
 * ```ts
 * import { T3OnePasswordConfig } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(T3OnePasswordConfig)({ account: "work" })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class T3OnePasswordConfig extends S.Opaque<T3OnePasswordConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    account: S.String.check(S.isMaxLength(253), S.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)),
  }).pipe(
    $I.annoteSchema("T3OnePasswordConfig", {
      description: "Account selector accepted by the T3 1Password driver.",
    })
  )
) {}

/**
 * **Example** (Decode a 1Password reference)
 *
 * ```ts
 * import { OpSecretReference } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(OpSecretReference)("op://VAULT/item/credential")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const OpSecretReference = S.NonEmptyString.check(S.isPattern(/^op:\/\/[^/\s]+\/[^/\s]+\/[^\s]+$/)).pipe(
  $I.annoteSchema("OpSecretReference", {
    description: "A 1Password secret reference in op://<vault>/<item>/<field> form.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type OpSecretReference = typeof OpSecretReference.Type;

/**
 * **Example** (Check a short account name)
 *
 * ```ts
 * import { AccountShortName } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(AccountShortName)("gmail-2")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const AccountShortName = S.NonEmptyString.check(S.isPattern(/^[a-z0-9][a-z0-9-]*$/)).pipe(
  $I.annoteSchema("AccountShortName", {
    description: "Short lowercase identifier for an account inside a pool.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountShortName = typeof AccountShortName.Type;

/**
 * **Example** (Check a T3 Code provider instance slug)
 *
 * ```ts
 * import { ProviderInstanceSlug } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ProviderInstanceSlug)("claude_gmail")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const ProviderInstanceSlug = S.NonEmptyString.check(S.isPattern(/^[a-zA-Z][a-zA-Z0-9_]*$/)).pipe(
  $I.annoteSchema("ProviderInstanceSlug", {
    description: "T3 Code provider instance identifier without hyphens.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type ProviderInstanceSlug = typeof ProviderInstanceSlug.Type;

/**
 * **Example** (Decode a Claude plan entry)
 *
 * ```ts
 * import { ClaudePlanEntry } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ClaudePlanEntry)({
 *   name: "primary",
 *   instanceId: "claude_primary",
 *   displayName: "Claude (primary)",
 *   defaultModel: "claude-opus-5-6",
 *   tokenRef: "op://VAULT/claude-primary/credential",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class ClaudePlanEntry extends S.Opaque<ClaudePlanEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    name: AccountShortName,
    instanceId: ProviderInstanceSlug,
    displayName: S.NonEmptyString,
    defaultModel: S.NonEmptyString,
    email: S.optionalKey(S.NonEmptyString),
    tokenRef: OpSecretReference,
    t3SecretProvider: S.optionalKey(
      S.NonEmptyString.check(S.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/)).pipe(
        $I.annoteSchema("T3SecretProvider", {
          description: "Configured T3 1Password provider ID for resolving this plan's token at startup.",
        })
      )
    ),
  })
    .check(
      S.makeFilter(
        (plan) =>
          plan.t3SecretProvider === undefined ||
          isT3TokenReference(plan.tokenRef) ||
          "Expected a T3 1Password token reference of at most 1024 characters"
      )
    )
    .pipe(
      $I.annoteSchema("ClaudePlanEntry", {
        description: "Claude subscription entry in the account pool manifest.",
      })
    )
) {}

/**
 * **Example** (Decode a Console credit entry)
 *
 * ```ts
 * import { ConsoleCreditEntry } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ConsoleCreditEntry)({
 *   name: "primary",
 *   instanceId: "credits_primary",
 *   displayName: "Console Credits (primary)",
 *   apiKeyRef: "op://VAULT/console-primary/credential",
 *   defaultModel: "claude-opus-5-6",
 *   customModels: ["claude-opus-5-6"],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class ConsoleCreditEntry extends S.Opaque<ConsoleCreditEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    name: AccountShortName,
    instanceId: ProviderInstanceSlug,
    displayName: S.NonEmptyString,
    apiKeyRef: OpSecretReference,
    adminKeyRef: S.optionalKey(OpSecretReference),
    grants: Grant.pipe(S.NonEmptyArray, S.optionalKey),
    defaultModel: S.NonEmptyString,
    customModels: S.Array(S.NonEmptyString).pipe(S.withDecodingDefaultKey(Effect.succeed(DEFAULT_CONSOLE_MODELS))),
  }).pipe(
    $I.annoteSchema("ConsoleCreditEntry", {
      description: "Anthropic Console credit organization entry routed through grokc.",
    })
  )
) {}

/**
 * **Example** (Decode a ChatGPT plan entry)
 *
 * ```ts
 * import { ChatGptPlanEntry } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ChatGptPlanEntry)({
 *   name: "primary",
 *   instanceId: "codex_primary",
 *   displayName: "ChatGPT (primary)",
 *   defaultModel: "gpt-6.3-astra",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class ChatGptPlanEntry extends S.Opaque<ChatGptPlanEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    name: AccountShortName,
    instanceId: ProviderInstanceSlug,
    displayName: S.NonEmptyString,
    defaultModel: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("ChatGptPlanEntry", {
      description: "Managed ChatGPT Codex connection entry in the account pool manifest.",
    })
  )
) {}

/**
 * **Example** (Decode an OpenAI API credit entry)
 *
 * ```ts
 * import { OpenAiCreditEntry } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(OpenAiCreditEntry)({
 *   name: "gmail-2",
 *   instanceId: "openai_credits_gmail_2",
 *   displayName: "OpenAI Credits (gmail-2)",
 *   apiKeyRef: "op://VAULT/openai-api-credits-gmail-2/credential",
 *   defaultModel: "gpt-6.3-astra",
 *   customModels: ["gpt-6.3-astra", "gpt-6-luna"],
 *   enabled: true,
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class OpenAiCreditEntry extends S.Opaque<OpenAiCreditEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    name: AccountShortName,
    instanceId: ProviderInstanceSlug,
    displayName: S.NonEmptyString,
    apiKeyRef: OpSecretReference,
    adminKeyRef: S.optionalKey(OpSecretReference),
    grants: Grant.pipe(S.NonEmptyArray, S.optionalKey),
    defaultModel: S.NonEmptyString.pipe(S.withDecodingDefaultKey(Effect.succeed("gpt-6.3-astra"))),
    customModels: S.Array(S.NonEmptyString).pipe(S.withDecodingDefaultKey(Effect.succeed(DEFAULT_OPENAI_MODELS))),
    enabled: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(true))),
  }).pipe(
    $I.annoteSchema("OpenAiCreditEntry", {
      description: "OpenAI API credit organization entry routed through grokx.",
    })
  )
) {}

/**
 * **Example** (Check a machine transport kind)
 *
 * ```ts
 * import { PoolMachineTransport } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(PoolMachineTransport.is.ssh("ssh")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PoolMachineTransport = LiteralKit(["local", "ssh"]).pipe(
  $I.annoteSchema("PoolMachineTransport", {
    description: "How the account pool CLI reaches a machine.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type PoolMachineTransport = typeof PoolMachineTransport.Type;

/**
 * **Example** (Decode a machine entry)
 *
 * ```ts
 * import { PoolMachineEntry } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PoolMachineEntry)({
 *   name: "local",
 *   transport: "local",
 *   yubikey: false,
 *   disabledInstances: ["credits_primary"],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PoolMachineEntry extends S.Opaque<PoolMachineEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    name: AccountShortName,
    transport: PoolMachineTransport,
    sshWrapper: S.optionalKey(S.NonEmptyString),
    yubikey: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(false))),
    agent: S.optionalKey(S.NonEmptyString),
    disabledInstances: S.Array(ProviderInstanceSlug).pipe(
      S.withDecodingDefaultKey(Effect.succeed([])),
      $I.annoteSchema("PoolMachineDisabledInstances", {
        description: "Manifest provider instances that enrollment keeps off, and out of failover, on this machine.",
      })
    ),
  })
    .check(
      S.makeFilter((machine) =>
        machine.name === "grok-bot"
          ? "grok-bot is excluded from the account pool fleet."
          : machine.transport === "ssh" && machine.sshWrapper === undefined
            ? `SSH machine "${machine.name}" requires sshWrapper.`
            : true
      )
    )
    .pipe(
      $I.annoteSchema("PoolMachineEntry", {
        description: "Target machine definition for account pool enrollment.",
      })
    )
) {}

/**
 * **Example** (Decode an MCP variable entry)
 *
 * ```ts
 * import { PoolMcpVariable } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PoolMcpVariable)({
 *   name: "FIRECRAWL_API_KEY",
 *   secretRef: "op://VAULT/item/FIRECRAWL_API_KEY",
 *   sensitive: true,
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PoolMcpVariable extends S.Opaque<PoolMcpVariable, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.NonEmptyString,
    value: S.optionalKey(S.String),
    secretRef: S.optionalKey(OpSecretReference),
    prefix: S.optionalKey(S.String),
    sensitive: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(false))),
  })
    .check(
      S.makeFilter((entry) =>
        entry.value === undefined && entry.secretRef === undefined
          ? `MCP variable "${entry.name}" requires either value or secretRef.`
          : true
      )
    )
    .pipe(
      $I.annoteSchema("PoolMcpVariable", {
        description: "Environment variable or HTTP header on a shared T3 Code MCP server.",
      })
    )
) {}

/**
 * **Example** (Check a stdio MCP transport)
 *
 * ```ts
 * import { PoolMcpStdioTransport } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PoolMcpStdioTransport)({
 *   type: "stdio",
 *   command: "npx",
 *   args: ["-y", "firecrawl-mcp"],
 *   env: [],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PoolMcpStdioTransport extends S.Opaque<PoolMcpStdioTransport, { readonly brand: unique symbol }>()(
  S.Struct({
    type: S.tag("stdio"),
    command: S.NonEmptyString,
    args: S.Array(S.String).pipe(S.withDecodingDefaultKey(Effect.succeed([]))),
    env: S.Array(PoolMcpVariable).pipe(S.withDecodingDefaultKey(Effect.succeed([]))),
  }).pipe(
    $I.annoteSchema("PoolMcpStdioTransport", {
      description: "Stdio transport configuration for a shared MCP server.",
    })
  )
) {}

/**
 * **Example** (Check an HTTP MCP transport)
 *
 * ```ts
 * import { PoolMcpHttpTransport } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PoolMcpHttpTransport)({
 *   type: "http",
 *   url: "https://api.example.invalid/mcp",
 *   headers: [],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PoolMcpHttpTransport extends S.Opaque<PoolMcpHttpTransport, { readonly brand: unique symbol }>()(
  S.Struct({
    type: S.tag("http"),
    url: S.NonEmptyString,
    headers: S.Array(PoolMcpVariable).pipe(S.withDecodingDefaultKey(Effect.succeed([]))),
  }).pipe(
    $I.annoteSchema("PoolMcpHttpTransport", {
      description: "HTTP transport configuration for a shared MCP server.",
    })
  )
) {}

/**
 * **Example** (Check an MCP server entry)
 *
 * ```ts
 * import { PoolMcpServerEntry } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PoolMcpServerEntry)({
 *   enabled: true,
 *   transport: { type: "http", url: "https://api.example.invalid/mcp", headers: [] },
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PoolMcpServerEntry extends S.Opaque<PoolMcpServerEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    enabled: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(true))),
    transport: S.Union([PoolMcpStdioTransport, PoolMcpHttpTransport]),
  }).pipe(
    $I.annoteSchema("PoolMcpServerEntry", {
      description: "Shared MCP server definition in T3 Code settings.mcpServers shape.",
    })
  )
) {}

/**
 * **Example** (Check a failover member)
 *
 * ```ts
 * import { FailoverMember } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(FailoverMember)({
 *   instanceId: "claude_primary",
 *   model: "claude-opus-5-6",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class FailoverMember extends S.Opaque<FailoverMember, { readonly brand: unique symbol }>()(
  S.Struct({
    instanceId: ProviderInstanceSlug,
    model: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("FailoverMember", {
      description: "ModelSelection entry inside a usage-limit failover pool.",
    })
  )
) {}

/**
 * **Example** (Check a failover pool)
 *
 * ```ts
 * import { FailoverPool } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(FailoverPool)({
 *   name: "claude-plans",
 *   members: [{ instanceId: "claude_primary", model: "claude-opus-5-6" }],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class FailoverPool extends S.Opaque<FailoverPool, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.NonEmptyString,
    members: S.Array(FailoverMember),
  }).pipe(
    $I.annoteSchema("FailoverPool", {
      description: "Ordered group of failover members sharing a tier.",
    })
  )
) {}

/**
 * **Example** (Check a failover config)
 *
 * ```ts
 * import { UsageLimitFailoverConfig } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(UsageLimitFailoverConfig)({
 *   enabled: true,
 *   pools: [],
 *   waitForReset: true,
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class UsageLimitFailoverConfig extends S.Opaque<UsageLimitFailoverConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    enabled: S.Boolean,
    pools: S.Array(FailoverPool),
    waitForReset: S.Boolean,
  }).pipe(
    $I.annoteSchema("UsageLimitFailoverConfig", {
      description: "T3 Code usageLimitFailover setting written to each machine.",
    })
  )
) {}

const hasDuplicates = (values: ReadonlyArray<string>): boolean => A.dedupe(values).length !== values.length;

const InstanceIdEntry = S.Struct({ instanceId: ProviderInstanceSlug });
const CollectManifestInstanceIds = Fn({
  input: S.Struct({
    manifest: S.Struct({
      claudePlans: S.Array(InstanceIdEntry),
      consoleCredits: S.Array(InstanceIdEntry),
      chatgptPlans: S.Array(InstanceIdEntry),
      openaiCredits: S.Array(S.Struct({ ...InstanceIdEntry.fields, enabled: S.Boolean })),
    }),
    onlyEnabledOpenAi: S.optionalKey(S.Boolean),
  }),
  output: S.Array(ProviderInstanceSlug),
}).pipe(
  $I.annoteSchema("CollectManifestInstanceIds", { description: "Collects provider instance IDs in manifest order." })
);

/**
 * Collect all provider instance ids declared in a manifest.
 *
 * **Example** (Collect instance ids from a manifest)
 *
 * ```ts
 * import { collectManifestInstanceIds } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(
 *   collectManifestInstanceIds({
 *     manifest: {
 *       claudePlans: [],
 *       consoleCredits: [],
 *       chatgptPlans: [],
 *       openaiCredits: [],
 *     },
 *   })
 * ) // []
 * ```
 *
 * @param input - Manifest sections and optional OpenAI filter flag.
 * @returns Provider instance ids declared in the manifest.
 * @category utilities
 * @since 0.0.0
 */
export const collectManifestInstanceIds = CollectManifestInstanceIds.implementSync((input) => [
  ...A.map(input.manifest.claudePlans, (entry) => entry.instanceId),
  ...A.map(input.manifest.consoleCredits, (entry) => entry.instanceId),
  ...A.map(input.manifest.chatgptPlans, (entry) => entry.instanceId),
  ...A.map(
    input.onlyEnabledOpenAi === true
      ? A.filter(input.manifest.openaiCredits, (entry) => entry.enabled)
      : input.manifest.openaiCredits,
    (entry) => entry.instanceId
  ),
]);

/**
 * **Example** (Validate a minimal manifest)
 *
 * ```ts
 * import { AccountPoolManifest } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(AccountPoolManifest)({
 *   claudePlans: [],
 *   consoleCredits: [],
 *   chatgptPlans: [],
 *   openaiCredits: [],
 *   machines: [{ name: "local", transport: "local", yubikey: false, disabledInstances: [] }],
 *   mcpServers: {},
 *   failover: { enabled: true, pools: [], waitForReset: true },
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class AccountPoolManifest extends S.Opaque<AccountPoolManifest, { readonly brand: unique symbol }>()(
  S.Struct({
    instances: S.optionalKey(
      S.Record(
        S.String,
        S.Struct({ displayName: S.optionalKey(S.NonEmptyString), usageAccess: S.optionalKey(UsagePermission) })
      ).check(
        S.makeFilter(
          (overrides) =>
            A.every(R.keys(overrides), S.is(ProviderInstanceSlug)) || "Invalid provider instance override id"
        )
      )
    ),
    venice: S.optionalKey(S.Struct({ keyRef: OpSecretReference, monthlyAmount: S.Finite.check(S.isGreaterThan(0)) })),
    gemini: S.optionalKey(S.Struct({ monthlyAmount: S.Finite.check(S.isGreaterThan(0)) })),
    claudePlans: S.Array(ClaudePlanEntry),
    consoleCredits: S.Array(ConsoleCreditEntry),
    chatgptPlans: S.Array(ChatGptPlanEntry),
    openaiCredits: S.Array(OpenAiCreditEntry).pipe(S.withDecodingDefaultKey(Effect.succeed([]))),
    machines: S.Array(PoolMachineEntry),
    mcpServers: S.Record(S.NonEmptyString, PoolMcpServerEntry),
    failover: UsageLimitFailoverConfig,
  })
    .check(
      S.makeFilter((manifest) => {
        const instanceIds = collectManifestInstanceIds({ manifest });
        if (hasDuplicates(instanceIds)) return "Manifest contains duplicate provider instanceId values.";
        if (hasDuplicates(A.map(manifest.machines, (machine) => machine.name)))
          return "Manifest contains duplicate machine names.";
        if (hasDuplicates(A.map(manifest.claudePlans, (entry) => entry.name)))
          return "Manifest contains duplicate claudePlans short names.";
        if (hasDuplicates(A.map(manifest.consoleCredits, (entry) => entry.name)))
          return "Manifest contains duplicate consoleCredits short names.";
        if (hasDuplicates(A.map(manifest.chatgptPlans, (entry) => entry.name)))
          return "Manifest contains duplicate chatgptPlans short names.";
        if (hasDuplicates(A.map(manifest.openaiCredits, (entry) => entry.name)))
          return "Manifest contains duplicate openaiCredits short names.";
        const unknownDisabled = A.difference(
          A.flatMap(manifest.machines, (machine) => machine.disabledInstances),
          instanceIds
        );
        if (A.isReadonlyArrayNonEmpty(unknownDisabled))
          return `Manifest machines disable unknown provider instances: ${A.join(A.dedupe(unknownDisabled), ", ")}.`;
        return true;
      })
    )
    .pipe(
      $I.annoteSchema("AccountPoolManifest", {
        description: "Desired state manifest for the fleet account pool.",
      })
    )
) {}

/**
 * **Example** (Check a plan action literal)
 *
 * ```ts
 * import { AccountPoolItemAction } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountPoolItemAction.is.changed("changed")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const AccountPoolItemAction = LiteralKit([
  "changed",
  "unchanged",
  "would-change",
  "unverified",
  "skipped",
  "missing",
  "error",
]).pipe(
  $I.annoteSchema("AccountPoolItemAction", {
    description: "Outcome state for one managed item on a machine.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountPoolItemAction = typeof AccountPoolItemAction.Type;

/**
 * **Example** (Construct a plan item)
 *
 * ```ts
 * import { AccountPoolPlanItem } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(AccountPoolPlanItem)({
 *   item: "settings.json",
 *   action: "would-change",
 *   detail: "10 instances, 2 MCP servers, usageLimitFailover",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class AccountPoolPlanItem extends S.Opaque<AccountPoolPlanItem, { readonly brand: unique symbol }>()(
  S.Struct({
    item: S.NonEmptyString,
    action: AccountPoolItemAction,
    detail: S.String,
  }).pipe(
    $I.annoteSchema("AccountPoolPlanItem", {
      description: "Single planned or applied change on a host.",
    })
  )
) {}

/**
 * **Example** (Check a host plan result)
 *
 * ```ts
 * import { AccountPoolHostPlan } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(AccountPoolHostPlan)({
 *   host: "local",
 *   reachable: true,
 *   items: [],
 *   warnings: [],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class AccountPoolHostPlan extends S.Opaque<AccountPoolHostPlan, { readonly brand: unique symbol }>()(
  S.Struct({
    host: S.NonEmptyString,
    reachable: S.Boolean,
    items: S.Array(AccountPoolPlanItem),
    warnings: S.Array(S.String),
    error: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("AccountPoolHostPlan", {
      description: "Plan or enroll result for one target host.",
    })
  )
) {}

/**
 * **Example** (Check a Claude command status)
 *
 * ```ts
 * import { ClaudeCommandStatus } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ClaudeCommandStatus)({
 *   plan: "primary",
 *   wrapperInstalled: true,
 *   signedIn: true,
 *   tier: "max_20x",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class ClaudeCommandStatus extends S.Opaque<ClaudeCommandStatus, { readonly brand: unique symbol }>()(
  S.Struct({
    plan: AccountShortName,
    wrapperInstalled: S.Boolean,
    signedIn: S.Boolean,
    tier: S.String,
  }).pipe(
    $I.annoteSchema("ClaudeCommandStatus", {
      description: "Subscription status reported by claude-<plan> auth status without account identifiers.",
    })
  )
) {}

/**
 * **Example** (Check an instance presence record)
 *
 * ```ts
 * import { PoolInstanceStatus } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PoolInstanceStatus)({
 *   instanceId: "claude_primary",
 *   present: true,
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PoolInstanceStatus extends S.Opaque<PoolInstanceStatus, { readonly brand: unique symbol }>()(
  S.Struct({
    instanceId: ProviderInstanceSlug,
    driver: S.optionalKey(S.String),
    displayName: S.optionalKey(S.String),
    usageAccess: S.optionalKey(S.String),
    drift: S.optionalKey(S.String),
    present: S.Boolean,
  }).pipe(
    $I.annoteSchema("PoolInstanceStatus", {
      description: "Presence check for one provider instance in settings.json.",
    })
  )
) {}

/**
 * **Example** (Check a host status report)
 *
 * ```ts
 * import { AccountPoolHostStatus } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(AccountPoolHostStatus)({
 *   host: "local",
 *   reachable: true,
 *   instances: [],
 *   claudeCommands: [],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class AccountPoolHostStatus extends S.Opaque<AccountPoolHostStatus, { readonly brand: unique symbol }>()(
  S.Struct({
    host: S.NonEmptyString,
    reachable: S.Boolean,
    t3Version: S.optionalKey(S.String),
    instances: S.Array(PoolInstanceStatus),
    claudeCommands: S.Array(ClaudeCommandStatus),
    error: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("AccountPoolHostStatus", {
      description: "Read-back status for one target host.",
    })
  )
) {}
