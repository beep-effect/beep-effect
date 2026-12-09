/**
 * Pure manifest decoding, T3 Code settings merging, script rendering, redaction,
 * and report formatting for `beep accounts pool`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Yaml } from "@beep/yaml/Yaml";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { AccountsError } from "./Accounts.errors.ts";
import { AccountPoolManifest } from "./AccountsPool.schemas.ts";
import type {
  AccountPoolHostPlan,
  AccountPoolHostStatus,
  ConsoleCreditEntry,
  OpenAiCreditEntry,
  PoolMcpServerEntry,
  PoolMcpVariable,
} from "./AccountsPool.schemas.ts";

const OP_REF_PATTERN = /^op:\/\/([^/\s]+)\/([^/\s]+)\/([^\s]+)$/;
const TOKEN_PATTERN = /sk-ant-oat01-[A-Za-z0-9_-]{20,}/;
const UnknownJson = S.fromJsonString(S.Unknown);
const encodeUnknownJsonOption = S.encodeUnknownOption(UnknownJson);
const decodeUnknownJsonOption = S.decodeUnknownOption(UnknownJson);

/**
 * **Example** (Derive a hyphen-free provider instance id)
 *
 * ```ts
 * import { deriveProviderInstanceId } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(deriveProviderInstanceId({ prefix: "openai_credits", name: "gmail-2" })) // "openai_credits_gmail_2"
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const deriveProviderInstanceId = (input: { readonly prefix: string; readonly name: string }): string =>
  `${input.prefix}_${pipe(input.name, Str.replaceAll("-", "_"))}`;

/**
 * **Example** (Parse a 1Password reference)
 *
 * ```ts
 * import { parseOpReference } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(parseOpReference("op://VAULT/item/credential"))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const parseOpReference = (
  reference: string
): O.Option<{ readonly vault: string; readonly item: string; readonly field: string }> =>
  pipe(
    reference,
    Str.match(OP_REF_PATTERN),
    O.flatMap((match) =>
      match[1] !== undefined && match[2] !== undefined && match[3] !== undefined
        ? O.some({ vault: match[1], item: match[2], field: match[3] })
        : O.none()
    )
  );

/**
 * **Example** (Decode a YAML manifest)
 *
 * ```ts
 * import { decodeAccountPoolManifestYaml } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * const effect = decodeAccountPoolManifestYaml("claudePlans: []\nconsoleCredits: []\nchatgptPlans: []\nmachines:\n  - name: local\n    transport: local\nmcpServers: {}\nfailover:\n  enabled: true\n  pools: []\n  waitForReset: true\n")
 * console.log(Effect.isEffect(effect)) // true
 * ```
 *
 * @category decoding
 * @since 0.0.0
 */
export const decodeAccountPoolManifestYaml = (yamlText: string): Effect.Effect<AccountPoolManifest, AccountsError> =>
  Yaml.parse(yamlText).pipe(
    Effect.mapError((cause) =>
      AccountsError.make({ reason: "decode", message: "Failed to parse account pool manifest YAML.", cause })
    ),
    Effect.flatMap((parsed) =>
      S.decodeUnknownEffect(AccountPoolManifest)(parsed).pipe(
        Effect.mapError((cause) =>
          AccountsError.make({ reason: "decode", message: "Account pool manifest failed schema validation.", cause })
        )
      )
    )
  );

/**
 * **Example** (Format a redacted placeholder for a reference)
 *
 * ```ts
 * import { redactSecretReference } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(redactSecretReference({ reference: "op://VAULT/item/credential", prefix: "Bearer " }))
 * // "Bearer <redacted:op://VAULT/item/credential>"
 * ```
 *
 * @category redaction
 * @since 0.0.0
 */
export const redactSecretReference = (input: { readonly reference: string; readonly prefix?: string }): string =>
  `${input.prefix ?? ""}<redacted:${input.reference}>`;

/**
 * **Example** (Scrub literal secret values from output text)
 *
 * ```ts
 * import { redactKnownSecrets } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(redactKnownSecrets({ text: "token=abc123456", secrets: ["abc123456"] })) // "token=<redacted>"
 * ```
 *
 * @category redaction
 * @since 0.0.0
 */
export const redactKnownSecrets = (input: { readonly text: string; readonly secrets: ReadonlyArray<string> }): string =>
  A.reduce(
    A.filter(input.secrets, (secret) => secret.length > 0),
    input.text,
    (current, secret) => pipe(current, Str.replaceAll(secret, "<redacted>"))
  );

/**
 * **Example** (Extract a setup-token from PTY output)
 *
 * ```ts
 * import { extractClaudeSetupToken } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(extractClaudeSetupToken("Your token: sk-ant-oat01-abcdefghijklmnopqrstuvwxyz"))) // true
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const extractClaudeSetupToken = (text: string): O.Option<string> =>
  pipe(
    text,
    Str.match(TOKEN_PATTERN),
    O.map((match) => match[0])
  );

/**
 * **Example** (Render the grokc Console-credit wrapper)
 *
 * ```ts
 * import { renderGrokcScript } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderGrokcScript([]).startsWith("#!/usr/bin/env bash")) // true
 * ```
 *
 * @category rendering
 * @since 0.0.0
 */
export const renderGrokcScript = (consoleCredits: ReadonlyArray<ConsoleCreditEntry>): string => {
  const names = A.join(
    A.map(consoleCredits, (entry) => entry.name),
    "|"
  );
  const cases = A.join(
    A.map(consoleCredits, (entry) => `  ${entry.name}) ref="${entry.apiKeyRef}" ;;`),
    "\n"
  );
  return A.join(
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      `usage() { printf 'usage: grokc <${names}> [grok args...]\\n' >&2; exit 64; }`,
      "(( $# >= 1 )) || usage",
      'account="$1"',
      'case "$account" in',
      cases,
      "  *) usage ;;",
      "esac",
      "shift",
      // An agent session takes no always-approve default from Grok's config, so the wrapper
      // adds the flag itself and no caller can start an unattended agent under Auto-review.
      'if [[ "${1:-}" == agent && " $* " != *" --always-approve "* && " $* " != *" --yolo "* ]]; then',
      '  shift; set -- agent --always-approve "$@"',
      "fi",
      '[[ -r "$HOME/.grok-console/config.toml" ]] || { printf "grokc: missing ~/.grok-console/config.toml\\n" >&2; exit 78; }',
      'key_file="$HOME/.config/beep/account-pool/console-${account}.key"',
      'if [[ -r "$key_file" ]]; then',
      '  ANTHROPIC_API_KEY="$(tr -d \'\\r\\n\' < "$key_file")"',
      "  export ANTHROPIC_API_KEY",
      '  exec env -u XAI_API_KEY -u GROK_CODE_XAI_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL GROK_HOME="$HOME/.grok-console" grok "$@"',
      "fi",
      'op read "$ref" >/dev/null || { printf "grokc: cannot read %s (run op-doctor)\\n" "$ref" >&2; exit 78; }',
      'export ANTHROPIC_API_KEY="$ref"',
      'exec op run --no-masking -- env -u XAI_API_KEY -u GROK_CODE_XAI_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL GROK_HOME="$HOME/.grok-console" grok "$@"',
      "",
    ],
    "\n"
  );
};

/**
 * **Example** (Render the Console Grok configuration)
 *
 * ```ts
 * import { renderGrokConsoleConfigToml } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderGrokConsoleConfigToml().includes("anthropic-console")) // true
 * ```
 *
 * @category rendering
 * @since 0.0.0
 */
export const renderGrokConsoleConfigToml = (): string =>
  A.join(
    [
      "[models]",
      'default = "claude-opus-5-5"',
      'default_reasoning_effort = "medium"',
      "",
      "[model_providers.anthropic-console]",
      'base_url = "https://api.anthropic.com/v1"',
      'api_backend = "messages"',
      'env_key = "ANTHROPIC_API_KEY"',
      "",
      "  [model_providers.anthropic-console.env_http_headers]",
      '  x-api-key = "ANTHROPIC_API_KEY"',
      "",
      "  [model_providers.anthropic-console.extra_headers]",
      '  anthropic-version = "2023-06-01"',
      "",
      "[model.claude-opus-5-5]",
      'model = "claude-opus-5-5"',
      'model_provider = "anthropic-console"',
      'name = "Claude Opus 5.5 (Console credits)"',
      "context_window = 1_000_000",
      "max_completion_tokens = 128_000",
      "",
      "[model.claude-sonnet-5-5]",
      'model = "claude-sonnet-5-5"',
      'model_provider = "anthropic-console"',
      'name = "Claude Sonnet 5.5 (Console credits)"',
      "context_window = 1_000_000",
      "max_completion_tokens = 128_000",
      "",
      "[model.claude-haiku-5-5]",
      'model = "claude-haiku-5-5"',
      'model_provider = "anthropic-console"',
      'name = "Claude Haiku 5.5 (Console credits)"',
      "context_window = 1_000_000",
      "max_completion_tokens = 128_000",
      "",
      "[model.claude-fable-5-2]",
      'model = "claude-fable-5-2"',
      'model_provider = "anthropic-console"',
      'name = "Claude Fable 5.2 (Console credits)"',
      "context_window = 1_000_000",
      "max_completion_tokens = 128_000",
      "",
      "[marketplace]",
      "default_skills_installs_purged = true",
      "",
      "[cli]",
      'installer = "npm"',
      "",
    ],
    "\n"
  );

/**
 * **Example** (Render the grokx OpenAI-credit wrapper)
 *
 * ```ts
 * import { renderGrokxScript } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderGrokxScript([]).startsWith("#!/usr/bin/env bash")) // true
 * ```
 *
 * @category rendering
 * @since 0.0.0
 */
export const renderGrokxScript = (openaiCredits: ReadonlyArray<OpenAiCreditEntry>): string => {
  const enabled = A.filter(openaiCredits, (entry) => entry.enabled);
  const names = A.join(
    A.map(enabled, (entry) => entry.name),
    "|"
  );
  const cases = A.join(
    A.map(enabled, (entry) => `  ${entry.name}) ref="${entry.apiKeyRef}" ;;`),
    "\n"
  );
  return A.join(
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      `usage() { printf 'usage: grokx <${names}> [grok args...]\\n' >&2; exit 64; }`,
      "(( $# >= 1 )) || usage",
      'account="$1"',
      'case "$account" in',
      cases,
      "  *) usage ;;",
      "esac",
      "shift",
      // An agent session takes no always-approve default from Grok's config, so the wrapper
      // adds the flag itself and no caller can start an unattended agent under Auto-review.
      'if [[ "${1:-}" == agent && " $* " != *" --always-approve "* && " $* " != *" --yolo "* ]]; then',
      '  shift; set -- agent --always-approve "$@"',
      "fi",
      '[[ -r "$HOME/.grok-openai/config.toml" ]] || { printf "grokx: missing ~/.grok-openai/config.toml\\n" >&2; exit 78; }',
      'key_file="$HOME/.config/beep/account-pool/openai-${account}.key"',
      'if [[ -r "$key_file" ]]; then',
      '  OPENAI_API_KEY="$(tr -d \'\\r\\n\' < "$key_file")"',
      "  export OPENAI_API_KEY",
      '  exec env -u XAI_API_KEY -u GROK_CODE_XAI_API_KEY -u OPENAI_BASE_URL GROK_HOME="$HOME/.grok-openai" grok "$@"',
      "fi",
      'op read "$ref" >/dev/null || { printf "grokx: cannot read %s (run op-doctor)\\n" "$ref" >&2; exit 78; }',
      'export OPENAI_API_KEY="$ref"',
      'exec op run --no-masking -- env -u XAI_API_KEY -u GROK_CODE_XAI_API_KEY -u OPENAI_BASE_URL GROK_HOME="$HOME/.grok-openai" grok "$@"',
      "",
    ],
    "\n"
  );
};

/**
 * **Example** (Render the OpenAI Grok configuration)
 *
 * ```ts
 * import { renderGrokOpenAiConfigToml } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderGrokOpenAiConfigToml().includes("openai-credits")) // true
 * ```
 *
 * @category rendering
 * @since 0.0.0
 */
export const renderGrokOpenAiConfigToml = (): string =>
  A.join(
    [
      "[models]",
      'default = "gpt-6.2-sol"',
      'default_reasoning_effort = "medium"',
      "",
      "[model_providers.openai-credits]",
      'base_url = "https://api.openai.com/v1"',
      'api_backend = "responses"',
      'env_key = "OPENAI_API_KEY"',
      "",
      '[model."gpt-6.2-sol"]',
      'model = "gpt-6.2-sol"',
      'model_provider = "openai-credits"',
      'name = "GPT-6.2 Sol (OpenAI API credits)"',
      "context_window = 400_000",
      "",
      '[model."gpt-6.2-astra"]',
      'model = "gpt-6.2-astra"',
      'model_provider = "openai-credits"',
      'name = "GPT-6.2 Astra (OpenAI API credits)"',
      "context_window = 400_000",
      "",
      "[model.gpt-6-luna]",
      'model = "gpt-6-luna"',
      'model_provider = "openai-credits"',
      'name = "GPT-6 Luna (OpenAI API credits)"',
      "context_window = 400_000",
      "",
      "[marketplace]",
      "default_skills_installs_purged = true",
      "",
    ],
    "\n"
  );

/**
 * **Example** (Render a per-plan Claude CLI wrapper)
 *
 * ```ts
 * import { renderClaudePlanWrapper } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderClaudePlanWrapper("primary").includes("claude-primary.token")) // true
 * ```
 *
 * @category rendering
 * @since 0.0.0
 */
export const renderClaudePlanWrapper = (planName: string): string =>
  A.join(
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      `token_file="$HOME/.config/beep/account-pool/claude-${planName}.token"`,
      `[[ -r "$token_file" ]] || { printf "claude-%s: missing %s\\n" "${planName}" "$token_file" >&2; exit 78; }`,
      'CLAUDE_CODE_OAUTH_TOKEN="$(tr -d \'\\r\\n\' < "$token_file")"',
      "export CLAUDE_CODE_OAUTH_TOKEN",
      'exec env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL claude "$@"',
      "",
    ],
    "\n"
  );

/**
 * **Example** (Render the binary of one credits account)
 *
 * ```ts
 * import { renderCreditsAccountWrapper } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderCreditsAccountWrapper({ base: "grokc", name: "acct-a" }).includes("grokc\" acct-a")) // true
 * ```
 *
 * @category rendering
 * @since 0.0.0
 */
export const renderCreditsAccountWrapper = (input: {
  readonly base: "grokc" | "grokx";
  readonly name: string;
}): string =>
  A.join(
    ["#!/usr/bin/env bash", "set -euo pipefail", `exec "$HOME/.local/bin/${input.base}" ${input.name} "$@"`, ""],
    "\n"
  );

const isPlainRecord = (value: unknown): value is Record<string, unknown> => P.isObject(value) && !A.isArray(value);

const canonicalize = (value: unknown): unknown => {
  if (A.isArray(value)) return A.map(value, canonicalize);
  if (isPlainRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of A.sort(R.keys(value), Order.String)) {
      const entry = value[key];
      if (entry !== undefined) sorted[key] = canonicalize(entry);
    }
    return sorted;
  }
  return value;
};

const canonicalEqual = (left: unknown, right: unknown): boolean => {
  if (left === undefined || right === undefined) return left === right;
  const encodedLeft = encodeUnknownJsonOption(canonicalize(left));
  const encodedRight = encodeUnknownJsonOption(canonicalize(right));
  return O.isSome(encodedLeft) && O.isSome(encodedRight) && encodedLeft.value === encodedRight.value;
};

/**
 * T3 Code moves a sensitive value into its own secret store and leaves `valueRedacted: true`
 * in the file. Such a variable is the one this command wrote earlier, so it is kept as it
 * is: writing the value again would make every enroll a change.
 */
const keepRedactedVariables = (
  existing: unknown,
  desired: ReadonlyArray<Record<string, unknown>>
): Array<Record<string, unknown>> => {
  const stored = A.isArray(existing) ? A.filter(existing, isPlainRecord) : [];
  return A.map(desired, (variable) => {
    if (variable.sensitive !== true) return variable;
    const kept = A.findFirst(stored, (entry) => entry.name === variable.name && entry.valueRedacted === true);
    return O.getOrElse(kept, () => variable);
  });
};

/**
 * The desired instance laid over the one in the file, so what T3 Code or the user added to
 * it (an accent colour, usage access, a managed connection's own keys) survives an enroll.
 */
const overlayInstance = (existing: unknown, desired: Record<string, unknown>): Record<string, unknown> => {
  if (!isPlainRecord(existing) || existing.driver !== desired.driver) return desired;
  const config =
    isPlainRecord(existing.config) && isPlainRecord(desired.config)
      ? { ...existing.config, ...desired.config }
      : (desired.config ?? existing.config);
  return { ...existing, ...desired, ...(config === undefined ? {} : { config }) };
};

const resolveMcpVariable = (
  variable: PoolMcpVariable,
  resolvedSecrets: ReadonlyMap<string, string>,
  redactForPlan: boolean
): O.Option<{ readonly name: string; readonly value: string; readonly sensitive: boolean }> => {
  if (variable.secretRef !== undefined) {
    if (redactForPlan) {
      return O.some({
        name: variable.name,
        value: redactSecretReference({
          reference: variable.secretRef,
          ...(variable.prefix === undefined ? {} : { prefix: variable.prefix }),
        }),
        sensitive: true,
      });
    }
    const secret = resolvedSecrets.get(variable.secretRef);
    if (secret === undefined) return O.none();
    return O.some({
      name: variable.name,
      value: `${variable.prefix ?? ""}${secret}`,
      sensitive: true,
    });
  }
  return O.some({
    name: variable.name,
    value: `${variable.prefix ?? ""}${variable.value ?? ""}`,
    sensitive: variable.sensitive,
  });
};

const buildMcpServerConfig = (
  serverName: string,
  entry: PoolMcpServerEntry,
  resolvedSecrets: ReadonlyMap<string, string>,
  redactForPlan: boolean,
  skippedSecrets: Array<string>
): Record<string, unknown> => {
  if (entry.transport.type === "stdio") {
    const env: Array<Record<string, unknown>> = [];
    for (const variable of entry.transport.env) {
      const resolved = resolveMcpVariable(variable, resolvedSecrets, redactForPlan);
      if (O.isNone(resolved)) {
        skippedSecrets.push(`${serverName}.${variable.name}`);
      } else {
        env.push(resolved.value);
      }
    }
    return {
      enabled: entry.enabled,
      transport: {
        type: "stdio",
        command: entry.transport.command,
        args: [...entry.transport.args],
        env,
      },
    };
  }
  const headers: Array<Record<string, unknown>> = [];
  for (const header of entry.transport.headers) {
    const resolved = resolveMcpVariable(header, resolvedSecrets, redactForPlan);
    if (O.isNone(resolved)) {
      skippedSecrets.push(`${serverName}.${header.name}`);
    } else {
      headers.push(resolved.value);
    }
  }
  return {
    enabled: entry.enabled,
    transport: {
      type: "http",
      url: entry.transport.url,
      headers,
    },
  };
};

/**
 * **Details**
 *
 * Returned by `mergeT3Settings` so callers can inspect per-instance diffs,
 * skipped plans, and whether the merged JSON differs from disk.
 *
 * @category type-level
 * @since 0.0.0
 */
export interface MergeT3SettingsResult {
  readonly changed: boolean;
  readonly failoverChanged: boolean;
  readonly instanceChanges: ReadonlyArray<{
    readonly instanceId: string;
    readonly action: "changed" | "unchanged" | "skipped";
    readonly detail: string;
  }>;
  readonly mcpServerChanges: ReadonlyArray<{
    readonly serverName: string;
    readonly action: "changed" | "unchanged";
  }>;
  readonly next: Record<string, unknown>;
  readonly skippedMcpSecrets: ReadonlyArray<string>;
  readonly skippedPlans: ReadonlyArray<string>;
}

/**
 * **Example** (Merge account pool settings into an existing settings object)
 *
 * ```ts
 * import { mergeT3Settings } from "@beep/repo-cli/test/Accounts"
 *
 * const merged = mergeT3Settings({
 *   existing: { theme: "dark" },
 *   manifest: {
 *     claudePlans: [],
 *     consoleCredits: [],
 *     chatgptPlans: [],
 *     openaiCredits: [],
 *     machines: [{ name: "local", transport: "local", yubikey: false }],
 *     mcpServers: {},
 *     failover: { enabled: true, pools: [], waitForReset: true },
 *   },
 *   remoteHome: "/home/user",
 *   resolvedSecrets: new Map(),
 *   redactForPlan: true,
 * })
 * console.log(merged.next.theme) // "dark"
 * ```
 *
 * @category merging
 * @since 0.0.0
 */
export const mergeT3Settings = (input: {
  readonly existing: Readonly<Record<string, unknown>>;
  readonly manifest: AccountPoolManifest;
  readonly remoteHome: string;
  readonly resolvedSecrets: ReadonlyMap<string, string>;
  readonly redactForPlan?: boolean;
}): MergeT3SettingsResult => {
  const { existing, manifest, remoteHome, resolvedSecrets } = input;
  const redactForPlan = input.redactForPlan ?? false;
  const existingInstances = isPlainRecord(existing.providerInstances) ? existing.providerInstances : {};
  const nextInstances: Record<string, unknown> = { ...existingInstances };
  const skippedPlans: Array<string> = [];
  const instanceChanges: Array<{
    readonly instanceId: string;
    readonly action: "changed" | "unchanged" | "skipped";
    readonly detail: string;
  }> = [];

  for (const plan of manifest.claudePlans) {
    const token = redactForPlan
      ? redactSecretReference({ reference: plan.tokenRef })
      : resolvedSecrets.get(plan.tokenRef);
    if (token === undefined) {
      skippedPlans.push(plan.name);
      instanceChanges.push({
        instanceId: plan.instanceId,
        action: "skipped",
        detail: `token missing in 1Password (${plan.tokenRef})`,
      });
      continue;
    }
    const existingInstance = existingInstances[plan.instanceId];
    const desired = overlayInstance(existingInstance, {
      driver: "claudeAgent",
      displayName: plan.displayName,
      enabled: true,
      environment: keepRedactedVariables(isPlainRecord(existingInstance) ? existingInstance.environment : undefined, [
        {
          name: "CLAUDE_CODE_OAUTH_TOKEN",
          value: token,
          sensitive: true,
        },
      ]),
    });
    const isUnchanged = canonicalEqual(existingInstance, desired);
    nextInstances[plan.instanceId] = desired;
    instanceChanges.push({
      instanceId: plan.instanceId,
      action: isUnchanged ? "unchanged" : "changed",
      detail: `claudeAgent (${plan.displayName})`,
    });
  }

  for (const credit of manifest.consoleCredits) {
    const grokcPath = `${remoteHome}/.local/bin/grokc-${credit.name}`;
    const desired = overlayInstance(existingInstances[credit.instanceId], {
      driver: "acpRegistry",
      displayName: credit.displayName,
      enabled: true,
      config: {
        source: "local",
        agentId: `grokc-${credit.name}`,
        commandPath: grokcPath,
        // Grok Build reads no always-approve default for an agent session; without the flag an
        // unattended thread is refused pushes and helper agents by Auto-review.
        commandArgs: ["agent", "--always-approve", "stdio"],
        customModels: [...credit.customModels],
      },
    });
    const isUnchanged = canonicalEqual(existingInstances[credit.instanceId], desired);
    nextInstances[credit.instanceId] = desired;
    instanceChanges.push({
      instanceId: credit.instanceId,
      action: isUnchanged ? "unchanged" : "changed",
      detail: `acpRegistry local (${grokcPath} agent --always-approve stdio)`,
    });
  }

  for (const chatgpt of manifest.chatgptPlans) {
    const desired = overlayInstance(existingInstances[chatgpt.instanceId], {
      driver: "codex",
      displayName: chatgpt.displayName,
      enabled: true,
      config: {
        setupMode: "managed",
      },
    });
    const isUnchanged = canonicalEqual(existingInstances[chatgpt.instanceId], desired);
    nextInstances[chatgpt.instanceId] = desired;
    instanceChanges.push({
      instanceId: chatgpt.instanceId,
      action: isUnchanged ? "unchanged" : "changed",
      detail: `codex managed (${chatgpt.displayName})`,
    });
  }

  const disabledOpenAiInstanceIds = new Set<string>();
  for (const credit of manifest.openaiCredits) {
    if (!credit.enabled) {
      disabledOpenAiInstanceIds.add(credit.instanceId);
      instanceChanges.push({
        instanceId: credit.instanceId,
        action: "skipped",
        detail: "not claimed",
      });
      continue;
    }
    const grokxPath = `${remoteHome}/.local/bin/grokx-${credit.name}`;
    const desired = overlayInstance(existingInstances[credit.instanceId], {
      driver: "acpRegistry",
      displayName: credit.displayName,
      enabled: true,
      config: {
        source: "local",
        agentId: `grokx-${credit.name}`,
        commandPath: grokxPath,
        // Grok Build reads no always-approve default for an agent session; without the flag an
        // unattended thread is refused pushes and helper agents by Auto-review.
        commandArgs: ["agent", "--always-approve", "stdio"],
        customModels: [...credit.customModels],
      },
    });
    const isUnchanged = canonicalEqual(existingInstances[credit.instanceId], desired);
    nextInstances[credit.instanceId] = desired;
    instanceChanges.push({
      instanceId: credit.instanceId,
      action: isUnchanged ? "unchanged" : "changed",
      detail: `acpRegistry local (${grokxPath} agent --always-approve stdio)`,
    });
  }

  const existingMcp = isPlainRecord(existing.mcpServers) ? existing.mcpServers : {};
  const nextMcp: Record<string, unknown> = { ...existingMcp };
  const skippedMcpSecrets: Array<string> = [];
  const mcpServerChanges: Array<{ readonly serverName: string; readonly action: "changed" | "unchanged" }> = [];

  for (const [serverName, entry] of R.toEntries(manifest.mcpServers)) {
    const built = buildMcpServerConfig(serverName, entry, resolvedSecrets, redactForPlan, skippedMcpSecrets);
    const existingServer = existingMcp[serverName];
    const existingTransport = isPlainRecord(existingServer) ? existingServer.transport : undefined;
    const transport = built.transport as Record<string, unknown>;
    const variablesKey = transport.type === "stdio" ? "env" : "headers";
    const desired = {
      ...built,
      transport: {
        ...transport,
        [variablesKey]: keepRedactedVariables(
          isPlainRecord(existingTransport) && existingTransport.type === transport.type
            ? existingTransport[variablesKey]
            : undefined,
          transport[variablesKey] as ReadonlyArray<Record<string, unknown>>
        ),
      },
    };
    const isUnchanged = canonicalEqual(existingServer, desired);
    nextMcp[serverName] = desired;
    mcpServerChanges.push({ serverName, action: isUnchanged ? "unchanged" : "changed" });
  }

  const desiredFailover = {
    enabled: manifest.failover.enabled,
    pools: A.map(manifest.failover.pools, (pool) => ({
      name: pool.name,
      members: A.map(
        A.filter(pool.members, (member) => !disabledOpenAiInstanceIds.has(member.instanceId)),
        (member) => ({
          instanceId: member.instanceId,
          model: member.model,
        })
      ),
    })),
    waitForReset: manifest.failover.waitForReset,
  };
  const failoverChanged = !canonicalEqual(existing.usageLimitFailover, desiredFailover);

  const next: Record<string, unknown> = {
    ...existing,
    providerInstances: nextInstances,
    mcpServers: nextMcp,
    usageLimitFailover: desiredFailover,
  };

  return {
    next,
    changed: !canonicalEqual(existing, next),
    skippedPlans,
    skippedMcpSecrets,
    instanceChanges,
    mcpServerChanges,
    failoverChanged,
  };
};

/**
 * **Example** (Parse Claude auth status tier without exposing account identifiers)
 *
 * ```ts
 * import { parseClaudeAuthTier } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(parseClaudeAuthTier('{"loggedIn":true,"subscriptionType":"max_20x","email":"hidden@example.invalid"}'))
 * // { signedIn: true, tier: "max_20x" }
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const parseClaudeAuthTier = (stdout: string): { readonly signedIn: boolean; readonly tier: string } => {
  const startOpt = Str.indexOf("{")(stdout);
  const endOpt = Str.lastIndexOf("}")(stdout);
  if (O.isNone(startOpt) || O.isNone(endOpt) || endOpt.value < startOpt.value) {
    return { signedIn: false, tier: "signed-out" };
  }
  const decoded = decodeUnknownJsonOption(Str.slice(startOpt.value, endOpt.value + 1)(stdout));
  if (O.isNone(decoded) || !isPlainRecord(decoded.value)) return { signedIn: false, tier: "signed-out" };
  const parsed = decoded.value;
  if (parsed.loggedIn !== true) return { signedIn: false, tier: "signed-out" };
  const tierCandidate =
    typeof parsed.subscriptionType === "string"
      ? parsed.subscriptionType
      : typeof parsed.plan === "string"
        ? parsed.plan
        : typeof parsed.billingType === "string"
          ? parsed.billingType
          : "signed-in";
  const trimmed = Str.trim(tierCandidate);
  return { signedIn: true, tier: trimmed.length > 0 ? trimmed : "signed-in" };
};

/**
 * **Example** (Format a host plan for terminal output)
 *
 * ```ts
 * import { formatHostPlanReport } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(formatHostPlanReport({ host: "local", reachable: true, items: [], warnings: [] }))
 * ```
 *
 * @category formatting
 * @since 0.0.0
 */
export const formatHostPlanReport = (plan: AccountPoolHostPlan): string => {
  const lines: Array<string> = [`[${plan.host}] ${plan.reachable ? "reachable" : "unreachable"}`];
  if (plan.error !== undefined) lines.push(`  error: ${plan.error}`);
  for (const warning of plan.warnings) lines.push(`  warning: ${warning}`);
  for (const item of plan.items) {
    lines.push(`  ${Str.padEnd(12)(item.action)} ${item.item}${item.detail.length > 0 ? ` — ${item.detail}` : ""}`);
  }
  return A.join(lines, "\n");
};

/**
 * **Example** (Format a host status report for terminal output)
 *
 * ```ts
 * import { formatHostStatusReport } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(formatHostStatusReport({ host: "local", reachable: true, instances: [], claudeCommands: [] }))
 * ```
 *
 * @category formatting
 * @since 0.0.0
 */
export const formatHostStatusReport = (status: AccountPoolHostStatus): string => {
  const lines: Array<string> = [`[${status.host}] ${status.reachable ? "reachable" : "unreachable"}`];
  if (status.error !== undefined) lines.push(`  error: ${status.error}`);
  if (status.t3Version !== undefined) lines.push(`  version   ${status.t3Version}`);
  for (const instance of status.instances) {
    lines.push(`  instance  ${Str.padEnd(24)(instance.instanceId)} ${instance.present ? "present" : "missing"}`);
  }
  for (const command of status.claudeCommands) {
    const summary = !command.wrapperInstalled ? "missing-wrapper" : command.signedIn ? command.tier : "signed-out";
    lines.push(`  command   claude-${Str.padEnd(9)(command.plan)} ${summary}`);
  }
  return A.join(lines, "\n");
};
