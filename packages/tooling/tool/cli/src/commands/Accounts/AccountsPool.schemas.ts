/**
 * Schemas for the `beep accounts pool` manifest, plan, enrollment, and status models.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Accounts/AccountsPool.schemas");

const DEFAULT_CONSOLE_MODELS: ReadonlyArray<string> = [
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-fable-5-2",
];

const DEFAULT_OPENAI_MODELS: ReadonlyArray<string> = ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna"];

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
 *   defaultModel: "claude-opus-5-5",
 *   tokenRef: "op://VAULT/claude-primary/credential",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const ClaudePlanEntry = S.Struct({
  name: AccountShortName,
  instanceId: ProviderInstanceSlug,
  displayName: S.NonEmptyString,
  defaultModel: S.NonEmptyString,
  tokenRef: OpSecretReference,
}).pipe(
  $I.annoteSchema("ClaudePlanEntry", {
    description: "Claude subscription entry in the account pool manifest.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type ClaudePlanEntry = typeof ClaudePlanEntry.Type;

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
 *   defaultModel: "claude-opus-5-5",
 *   customModels: ["claude-opus-5-5"],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const ConsoleCreditEntry = S.Struct({
  name: AccountShortName,
  instanceId: ProviderInstanceSlug,
  displayName: S.NonEmptyString,
  apiKeyRef: OpSecretReference,
  defaultModel: S.NonEmptyString,
  customModels: S.Array(S.NonEmptyString).pipe(S.withDecodingDefaultKey(Effect.succeed(DEFAULT_CONSOLE_MODELS))),
}).pipe(
  $I.annoteSchema("ConsoleCreditEntry", {
    description: "Anthropic Console credit organization entry routed through grokc.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type ConsoleCreditEntry = typeof ConsoleCreditEntry.Type;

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
 *   defaultModel: "gpt-6.2-sol",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const ChatGptPlanEntry = S.Struct({
  name: AccountShortName,
  instanceId: ProviderInstanceSlug,
  displayName: S.NonEmptyString,
  defaultModel: S.NonEmptyString,
}).pipe(
  $I.annoteSchema("ChatGptPlanEntry", {
    description: "Managed ChatGPT Codex connection entry in the account pool manifest.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type ChatGptPlanEntry = typeof ChatGptPlanEntry.Type;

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
 *   defaultModel: "gpt-6.2-sol",
 *   customModels: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna"],
 *   enabled: true,
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const OpenAiCreditEntry = S.Struct({
  name: AccountShortName,
  instanceId: ProviderInstanceSlug,
  displayName: S.NonEmptyString,
  apiKeyRef: OpSecretReference,
  defaultModel: S.NonEmptyString.pipe(S.withDecodingDefaultKey(Effect.succeed("gpt-6.2-sol"))),
  customModels: S.Array(S.NonEmptyString).pipe(S.withDecodingDefaultKey(Effect.succeed(DEFAULT_OPENAI_MODELS))),
  enabled: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(true))),
}).pipe(
  $I.annoteSchema("OpenAiCreditEntry", {
    description: "OpenAI API credit organization entry routed through grokx.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type OpenAiCreditEntry = typeof OpenAiCreditEntry.Type;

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
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PoolMachineEntry = S.Struct({
  name: AccountShortName,
  transport: PoolMachineTransport,
  sshWrapper: S.optionalKey(S.NonEmptyString),
  yubikey: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(false))),
  agent: S.optionalKey(S.NonEmptyString),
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
  );
/**
 * @category type-level
 * @since 0.0.0
 */
export type PoolMachineEntry = typeof PoolMachineEntry.Type;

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
export const PoolMcpVariable = S.Struct({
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
  );
/**
 * @category type-level
 * @since 0.0.0
 */
export type PoolMcpVariable = typeof PoolMcpVariable.Type;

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
export const PoolMcpStdioTransport = S.Struct({
  type: S.Literal("stdio"),
  command: S.NonEmptyString,
  args: S.Array(S.String).pipe(S.withDecodingDefaultKey(Effect.succeed([]))),
  env: S.Array(PoolMcpVariable).pipe(S.withDecodingDefaultKey(Effect.succeed([]))),
}).pipe(
  $I.annoteSchema("PoolMcpStdioTransport", {
    description: "Stdio transport configuration for a shared MCP server.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type PoolMcpStdioTransport = typeof PoolMcpStdioTransport.Type;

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
export const PoolMcpHttpTransport = S.Struct({
  type: S.Literal("http"),
  url: S.NonEmptyString,
  headers: S.Array(PoolMcpVariable).pipe(S.withDecodingDefaultKey(Effect.succeed([]))),
}).pipe(
  $I.annoteSchema("PoolMcpHttpTransport", {
    description: "HTTP transport configuration for a shared MCP server.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type PoolMcpHttpTransport = typeof PoolMcpHttpTransport.Type;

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
export const PoolMcpServerEntry = S.Struct({
  enabled: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(true))),
  transport: S.Union([PoolMcpStdioTransport, PoolMcpHttpTransport]),
}).pipe(
  $I.annoteSchema("PoolMcpServerEntry", {
    description: "Shared MCP server definition in T3 Code settings.mcpServers shape.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type PoolMcpServerEntry = typeof PoolMcpServerEntry.Type;

/**
 * **Example** (Check a failover member)
 *
 * ```ts
 * import { FailoverMember } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(FailoverMember)({
 *   instanceId: "claude_primary",
 *   model: "claude-opus-5-5",
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const FailoverMember = S.Struct({
  instanceId: ProviderInstanceSlug,
  model: S.NonEmptyString,
}).pipe(
  $I.annoteSchema("FailoverMember", {
    description: "ModelSelection entry inside a usage-limit failover pool.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type FailoverMember = typeof FailoverMember.Type;

/**
 * **Example** (Check a failover pool)
 *
 * ```ts
 * import { FailoverPool } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(FailoverPool)({
 *   name: "claude-plans",
 *   members: [{ instanceId: "claude_primary", model: "claude-opus-5-5" }],
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const FailoverPool = S.Struct({
  name: S.NonEmptyString,
  members: S.Array(FailoverMember),
}).pipe(
  $I.annoteSchema("FailoverPool", {
    description: "Ordered group of failover members sharing a tier.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type FailoverPool = typeof FailoverPool.Type;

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
export const UsageLimitFailoverConfig = S.Struct({
  enabled: S.Boolean,
  pools: S.Array(FailoverPool),
  waitForReset: S.Boolean,
}).pipe(
  $I.annoteSchema("UsageLimitFailoverConfig", {
    description: "T3 Code usageLimitFailover setting written to each machine.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type UsageLimitFailoverConfig = typeof UsageLimitFailoverConfig.Type;

const hasDuplicates = (values: ReadonlyArray<string>): boolean => new Set(values).size !== values.length;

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
export const collectManifestInstanceIds = (input: {
  readonly manifest: {
    readonly claudePlans: ReadonlyArray<{ readonly instanceId: string }>;
    readonly consoleCredits: ReadonlyArray<{ readonly instanceId: string }>;
    readonly chatgptPlans: ReadonlyArray<{ readonly instanceId: string }>;
    readonly openaiCredits: ReadonlyArray<{ readonly instanceId: string; readonly enabled: boolean }>;
  };
  readonly onlyEnabledOpenAi?: boolean;
}): ReadonlyArray<string> => [
  ...A.map(input.manifest.claudePlans, (entry) => entry.instanceId),
  ...A.map(input.manifest.consoleCredits, (entry) => entry.instanceId),
  ...A.map(input.manifest.chatgptPlans, (entry) => entry.instanceId),
  ...A.map(
    input.onlyEnabledOpenAi === true
      ? A.filter(input.manifest.openaiCredits, (entry) => entry.enabled)
      : input.manifest.openaiCredits,
    (entry) => entry.instanceId
  ),
];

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
 *   machines: [{ name: "local", transport: "local", yubikey: false }],
 *   mcpServers: {},
 *   failover: { enabled: true, pools: [], waitForReset: true },
 * })) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const AccountPoolManifest = S.Struct({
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
      return true;
    })
  )
  .pipe(
    $I.annoteSchema("AccountPoolManifest", {
      description: "Desired state manifest for the fleet account pool.",
    })
  );
/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountPoolManifest = typeof AccountPoolManifest.Type;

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
export const AccountPoolPlanItem = S.Struct({
  item: S.NonEmptyString,
  action: AccountPoolItemAction,
  detail: S.String,
}).pipe(
  $I.annoteSchema("AccountPoolPlanItem", {
    description: "Single planned or applied change on a host.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountPoolPlanItem = typeof AccountPoolPlanItem.Type;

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
export const AccountPoolHostPlan = S.Struct({
  host: S.NonEmptyString,
  reachable: S.Boolean,
  items: S.Array(AccountPoolPlanItem),
  warnings: S.Array(S.String),
  error: S.optionalKey(S.String),
}).pipe(
  $I.annoteSchema("AccountPoolHostPlan", {
    description: "Plan or enroll result for one target host.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountPoolHostPlan = typeof AccountPoolHostPlan.Type;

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
export const ClaudeCommandStatus = S.Struct({
  plan: AccountShortName,
  wrapperInstalled: S.Boolean,
  signedIn: S.Boolean,
  tier: S.String,
}).pipe(
  $I.annoteSchema("ClaudeCommandStatus", {
    description: "Subscription status reported by claude-<plan> auth status without account identifiers.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type ClaudeCommandStatus = typeof ClaudeCommandStatus.Type;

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
export const PoolInstanceStatus = S.Struct({
  instanceId: ProviderInstanceSlug,
  present: S.Boolean,
}).pipe(
  $I.annoteSchema("PoolInstanceStatus", {
    description: "Presence check for one provider instance in settings.json.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type PoolInstanceStatus = typeof PoolInstanceStatus.Type;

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
export const AccountPoolHostStatus = S.Struct({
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
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountPoolHostStatus = typeof AccountPoolHostStatus.Type;
