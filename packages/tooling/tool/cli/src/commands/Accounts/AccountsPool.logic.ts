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
import * as HashMap from "effect/HashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { AccountsError } from "./Accounts.errors.ts";
import { AccountPoolManifest, T3OnePasswordConfig, T3OnePasswordProvider } from "./AccountsPool.schemas.ts";
import type {
  AccountPoolHostPlan,
  AccountPoolHostStatus,
  ClaudeCommandStatus,
  ConsoleCreditEntry,
  FailoverMember,
  OpenAiCreditEntry,
  PoolInstanceStatus,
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
 * @param input - Prefix and short account name.
 * @returns Hyphen-free provider instance id.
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
 * @param reference - 1Password `op://vault/item/field` reference string.
 * @returns Parsed vault, item, and field tuple when valid.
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
 * @param yamlText - Raw YAML manifest text.
 * @returns Effect decoding and validating an `AccountPoolManifest`.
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
 * @param input - Reference and optional prefix.
 * @returns Redacted placeholder string.
 * @category formatting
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
 * @param input - Text to scrub and known literal secret values.
 * @returns Text with every known secret replaced by `<redacted>`.
 * @category formatting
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
 * @param text - Terminal output text to scan.
 * @returns Extracted Claude setup-token when present.
 * @category parsing
 * @since 0.0.0
 */
export const extractClaudeSetupToken = (text: string): O.Option<string> =>
  pipe(
    text,
    Str.match(TOKEN_PATTERN),
    O.map((match) => match[0])
  );

const renderCreditCase = (entry: ConsoleCreditEntry | OpenAiCreditEntry): string =>
  `  ${entry.name}) ref='${Str.replaceAll(entry.apiKeyRef, "'", "'\\''")}'; ref_hash=${sha256Hex(entry.apiKeyRef)} ;;`;

/**
 * **Example** (Render the grokc Console-credit wrapper)
 *
 * ```ts
 * import { renderGrokcScript } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderGrokcScript([]).startsWith("#!/usr/bin/env bash")) // true
 * ```
 *
 * @param consoleCredits - Configured Console credit accounts.
 * @returns Rendered `grokc` bash wrapper script.
 * @category formatting
 * @since 0.0.0
 */
export const renderGrokcScript = (consoleCredits: ReadonlyArray<ConsoleCreditEntry>): string => {
  const names = A.join(
    A.map(consoleCredits, (entry) => entry.name),
    "|"
  );
  const cases = A.join(A.map(consoleCredits, renderCreditCase), "\n");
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
      'if [[ "${1:-}" == agent && " $* " != *" --always-approve "* && " $* " != *" --yolo "* ]]; then',
      '  shift; set -- agent --always-approve "$@"',
      "fi",
      '[[ -r "$HOME/.grok-console/config.toml" ]] || { printf "grokc: missing ~/.grok-console/config.toml\\n" >&2; exit 78; }',
      'key_file="$HOME/.config/beep/account-pool/console-${account}-${ref_hash}.key"',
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
 * @returns Rendered `~/.grok-console/config.toml` content.
 * @category formatting
 * @since 0.0.0
 */
export const renderGrokConsoleConfigToml = (): string =>
  A.join(
    [
      "[models]",
      'default = "claude-opus-5-6"',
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
      "[model.claude-opus-5-6]",
      'model = "claude-opus-5-6"',
      'model_provider = "anthropic-console"',
      'name = "Claude Opus 5.6 (Console credits)"',
      "context_window = 1_000_000",
      "max_completion_tokens = 128_000",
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
 * @param openaiCredits - Configured OpenAI credit accounts.
 * @returns Rendered `grokx` bash wrapper script.
 * @category formatting
 * @since 0.0.0
 */
export const renderGrokxScript = (openaiCredits: ReadonlyArray<OpenAiCreditEntry>): string => {
  const enabled = A.filter(openaiCredits, (entry) => entry.enabled);
  const names = A.join(
    A.map(enabled, (entry) => entry.name),
    "|"
  );
  const cases = A.join(A.map(enabled, renderCreditCase), "\n");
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
      'if [[ "${1:-}" == agent && " $* " != *" --always-approve "* && " $* " != *" --yolo "* ]]; then',
      '  shift; set -- agent --always-approve "$@"',
      "fi",
      '[[ -r "$HOME/.grok-openai/config.toml" ]] || { printf "grokx: missing ~/.grok-openai/config.toml\\n" >&2; exit 78; }',
      'key_file="$HOME/.config/beep/account-pool/openai-${account}-${ref_hash}.key"',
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

const R16_OPENAI_MODELS: ReadonlyArray<string> = ["gpt-6.3-astra", "gpt-6-luna"];

const TOML_SHORT_ESCAPES: Readonly<Record<string, string>> = {
  "\\": "\\\\",
  '"': '\\"',
  "\b": "\\b",
  "\t": "\\t",
  "\n": "\\n",
  "\f": "\\f",
  "\r": "\\r",
};

const tomlEscape = (character: string): string =>
  O.getOrElse(R.get(TOML_SHORT_ESCAPES, character), () =>
    pipe(
      Str.charCodeAt(0)(character),
      O.filter((code) => code < 0x20 || code === 0x7f),
      O.match({
        onNone: () => character,
        onSome: (code) => `\\u${Str.slice(-4)(`0000${Str.toUpperCase(code.toString(16))}`)}`,
      })
    )
  );

const tomlString = (value: string): string => `"${A.join(A.map(Str.split("")(value), tomlEscape), "")}"`;

const tomlTableKey = (id: string): string => (/^[A-Za-z0-9_-]+$/.test(id) ? id : tomlString(id));

/**
 * Renders the shared Grok configuration for enabled OpenAI credit accounts.
 *
 * **Details**
 * The model table and default come from the enabled OpenAI credit entries, so
 * every id T3 advertises through an entry's `customModels` has a definition in
 * the shared Grok runtime and the default is one of them. A failover member
 * that selects an enabled entry's instance adds its model too, so T3 never
 * fails over to a model the runtime does not define.
 *
 * **Example** (Render the OpenAI Grok configuration)
 *
 * ```ts
 * import { renderGrokOpenAiConfigToml } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderGrokOpenAiConfigToml({ openaiCredits: [], failoverMembers: [] }).includes("openai-credits")) // true
 * ```
 *
 * @param input - The OpenAI credit accounts and the usage-limit failover members across every pool.
 * @returns Rendered `~/.grok-openai/config.toml` content.
 * @category formatting
 * @since 0.0.0
 */
export const renderGrokOpenAiConfigToml = ({
  openaiCredits,
  failoverMembers,
}: {
  readonly openaiCredits: ReadonlyArray<OpenAiCreditEntry>;
  readonly failoverMembers: ReadonlyArray<FailoverMember>;
}): string => {
  const enabled = A.filter(openaiCredits, (entry) => entry.enabled);
  const enabledInstances = A.map(enabled, (entry) => entry.instanceId);
  const failoverModels = A.map(
    A.filter(failoverMembers, (member) => A.contains(enabledInstances, member.instanceId)),
    (member) => member.model
  );
  const defaultModel = O.getOrElse(
    O.map(A.head(enabled), (entry) => entry.defaultModel),
    () => "gpt-6.3-astra"
  );
  const advertised = [...A.flatMap(enabled, (entry) => [entry.defaultModel, ...entry.customModels]), ...failoverModels];
  const models = A.dedupe(A.isReadonlyArrayNonEmpty(advertised) ? advertised : R16_OPENAI_MODELS);
  return A.join(
    [
      "[models]",
      `default = ${tomlString(defaultModel)}`,
      'default_reasoning_effort = "medium"',
      "",
      "[model_providers.openai-credits]",
      'base_url = "https://api.openai.com/v1"',
      'api_backend = "responses"',
      'env_key = "OPENAI_API_KEY"',
      "",
      ...A.flatMap(models, (id) => [
        `[model.${tomlTableKey(id)}]`,
        `model = ${tomlString(id)}`,
        'model_provider = "openai-credits"',
        `name = ${tomlString(`${id} (OpenAI API credits)`)}`,
        "context_window = 400_000",
        "",
      ]),
      "[marketplace]",
      "default_skills_installs_purged = true",
      "",
    ],
    "\n"
  );
};

/**
 * **Example** (Render a per-plan Claude CLI wrapper)
 *
 * ```ts
 * import { renderClaudePlanWrapper } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderClaudePlanWrapper("primary").includes("claude-primary.token")) // true
 * ```
 *
 * @param planName - Claude plan short name.
 * @returns Rendered `claude-<plan>` bash wrapper script.
 * @category formatting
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
 * @param input - Base wrapper name (`grokc` or `grokx`) and account short name.
 * @returns Rendered per-account wrapper script.
 * @category formatting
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

const comparisonRecord = (value: Record<string, unknown>, maskSecrets: boolean) =>
  maskSecrets && value.sensitive === true && P.isString(value.value) ? { ...value, value: "<unverified>" } : value;

const canonicalize = (value: unknown, maskSecrets = false): unknown => {
  if (A.isArray(value)) return A.map(value, (entry) => canonicalize(entry, maskSecrets));
  if (isPlainRecord(value)) {
    const sorted: Record<string, unknown> = {};
    const record = comparisonRecord(value, maskSecrets);
    for (const key of A.sort(R.keys(record), Order.String)) {
      const entry = record[key];
      if (entry !== undefined) sorted[key] = canonicalize(entry, maskSecrets);
    }
    return sorted;
  }
  return value;
};

const canonicalEqual = (left: unknown, right: unknown, maskSecrets = false): boolean => {
  if (left === undefined || right === undefined) return left === right;
  const encodedLeft = encodeUnknownJsonOption(canonicalize(left, maskSecrets));
  const encodedRight = encodeUnknownJsonOption(canonicalize(right, maskSecrets));
  return O.isSome(encodedLeft) && O.isSome(encodedRight) && encodedLeft.value === encodedRight.value;
};

interface ResolvedMcpVariable {
  readonly name: string;
  readonly sensitive: boolean;
  readonly value: string;
}

const sha256Hex = (value: string): string => {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(value);
  return hasher.digest("hex");
};

const keepRedactedVariables = (input: {
  readonly existing: unknown;
  readonly desired: ReadonlyArray<ResolvedMcpVariable>;
  readonly fingerprintPrefix: string;
  readonly knownSecretFingerprints: Readonly<Record<string, string>>;
  readonly nextSecretFingerprints: Record<string, string>;
  readonly redactForPlan: boolean;
}): Array<Record<string, unknown>> => {
  const stored = A.isArray(input.existing) ? A.filter(input.existing, isPlainRecord) : [];
  return A.map(input.desired, (variable) => {
    if (!variable.sensitive) return { ...variable };
    const fpKey = `${input.fingerprintPrefix}:${variable.name}`;
    const digest = sha256Hex(variable.value);
    if (!input.redactForPlan) {
      input.nextSecretFingerprints[fpKey] = digest;
    }
    const unchangedSecret = input.redactForPlan || input.knownSecretFingerprints[fpKey] === digest;
    if (!unchangedSecret) return { ...variable };
    const kept = A.findFirst(stored, (entry) => entry.name === variable.name && entry.valueRedacted === true);
    return O.getOrElse(kept, () => ({ ...variable }));
  });
};

const mergeInstanceEnvironment = (existing: unknown, desired: ReadonlyArray<unknown>) => {
  const environment = A.isArray(existing) ? existing : [];
  const managed = A.filter(desired, isPlainRecord);
  const byName = HashMap.fromIterable(A.map(managed, (entry) => [entry.name, entry] as const));
  const replaced = MutableHashSet.empty<unknown>();
  const merged = A.flatMap(environment, (entry) => {
    if (!isPlainRecord(entry)) return [entry];
    const replacement = HashMap.get(byName, entry.name);
    if (O.isNone(replacement)) return [entry];
    if (MutableHashSet.has(replaced, entry.name)) return [];
    MutableHashSet.add(replaced, entry.name);
    return [replacement.value];
  });
  return A.appendAll(
    merged,
    A.filter(managed, (entry) => !MutableHashSet.has(replaced, entry.name))
  );
};

const overlayInstance = (existing: unknown, desired: Record<string, unknown>): Record<string, unknown> => {
  if (!isPlainRecord(existing) || existing.driver !== desired.driver) return desired;
  const config =
    isPlainRecord(existing.config) && isPlainRecord(desired.config)
      ? { ...existing.config, ...desired.config }
      : (desired.config ?? existing.config);
  const environment = A.isArray(desired.environment)
    ? mergeInstanceEnvironment(existing.environment, desired.environment)
    : existing.environment;
  return {
    ...existing,
    ...desired,
    ...(config === undefined ? {} : { config }),
    ...(environment === undefined ? {} : { environment }),
  };
};

type SecretValue = string | Redacted.Redacted<string>;
type ResolvedSecrets = ReadonlyMap<string, SecretValue> | HashMap.HashMap<string, SecretValue>;
const lookupSecret = (secrets: ResolvedSecrets, reference: string) =>
  HashMap.isHashMap(secrets) ? O.getOrUndefined(HashMap.get(secrets, reference)) : secrets.get(reference);

const resolveSecretMcpVariable = (
  variable: PoolMcpVariable,
  secretRef: string,
  resolvedSecrets: ResolvedSecrets,
  redactForPlan: boolean
): O.Option<ResolvedMcpVariable> => {
  if (redactForPlan) {
    const value = redactSecretReference({
      reference: secretRef,
      ...(variable.prefix === undefined ? {} : { prefix: variable.prefix }),
    });
    return O.some({ name: variable.name, value, sensitive: true });
  }
  const secret = lookupSecret(resolvedSecrets, secretRef);
  return secret === undefined
    ? O.none()
    : O.some({
        name: variable.name,
        value: `${variable.prefix ?? ""}${Redacted.isRedacted(secret) ? Redacted.value(secret) : secret}`,
        sensitive: true,
      });
};

const resolveMcpVariable = (
  variable: PoolMcpVariable,
  resolvedSecrets: ResolvedSecrets,
  redactForPlan: boolean
): O.Option<ResolvedMcpVariable> =>
  variable.secretRef !== undefined
    ? resolveSecretMcpVariable(variable, variable.secretRef, resolvedSecrets, redactForPlan)
    : O.some({
        name: variable.name,
        value: `${variable.prefix ?? ""}${variable.value ?? ""}`,
        sensitive: variable.sensitive,
      });

const resolveMcpVariableList = (
  serverName: string,
  variables: ReadonlyArray<PoolMcpVariable>,
  resolvedSecrets: ResolvedSecrets,
  redactForPlan: boolean
): { readonly resolved: ReadonlyArray<ResolvedMcpVariable>; readonly skipped: ReadonlyArray<string> } => {
  const resolved: Array<ResolvedMcpVariable> = [];
  const skipped: Array<string> = [];
  for (const variable of variables) {
    const value = resolveMcpVariable(variable, resolvedSecrets, redactForPlan);
    if (O.isNone(value)) {
      skipped.push(`${serverName}.${variable.name}`);
    } else {
      resolved.push(value.value);
    }
  }
  return { resolved, skipped };
};

interface BuiltMcpServer {
  readonly enabled: boolean;
  readonly skipped: ReadonlyArray<string>;
  readonly transportBase: Record<string, unknown>;
  readonly transportType: "stdio" | "http";
  readonly variables: ReadonlyArray<ResolvedMcpVariable>;
  readonly variablesKey: "env" | "headers";
}

const buildMcpServerConfig = (
  serverName: string,
  entry: PoolMcpServerEntry,
  resolvedSecrets: ResolvedSecrets,
  redactForPlan: boolean
): BuiltMcpServer => {
  if (entry.transport.type === "stdio") {
    const { resolved, skipped } = resolveMcpVariableList(
      serverName,
      entry.transport.env,
      resolvedSecrets,
      redactForPlan
    );
    return {
      enabled: entry.enabled,
      skipped,
      transportType: "stdio",
      variablesKey: "env",
      variables: resolved,
      transportBase: {
        type: "stdio",
        command: entry.transport.command,
        args: [...entry.transport.args],
      },
    };
  }
  const { resolved, skipped } = resolveMcpVariableList(
    serverName,
    entry.transport.headers,
    resolvedSecrets,
    redactForPlan
  );
  return {
    enabled: entry.enabled,
    skipped,
    transportType: "http",
    variablesKey: "headers",
    variables: resolved,
    transportBase: {
      type: "http",
      url: entry.transport.url,
    },
  };
};

const usageDrivers = ["codex", "claudeAgent", "cursor", "opencode", "antigravity", "pi", "muse", "grok"];

/**
 * Compute the name and usage permission changes for a machine's provider.
 *
 * **Example** (Skip an unsupported permission)
 *
 * ```ts
 * import { presentationDiff } from "@beep/repo-cli/test/Accounts"
 * console.log(presentationDiff({current:{driver:"acpRegistry"},desired:{usageAccess:"allowed"}}).detail)
 * ```
 *
 * @returns The supported settings to apply and a description of each change.
 * @category utilities
 * @since 0.0.0
 */
export const presentationDiff = ({
  current,
  desired,
}: {
  current: Readonly<Record<string, unknown>>;
  desired: NonNullable<AccountPoolManifest["instances"]>[string];
}) => {
  const patch: Record<string, string> = {};
  if (desired.displayName !== undefined && desired.displayName !== current.displayName)
    patch.displayName = desired.displayName;
  if (
    desired.usageAccess !== undefined &&
    desired.usageAccess !== current.usageAccess &&
    P.isString(current.driver) &&
    A.contains(usageDrivers, current.driver)
  )
    patch.usageAccess = desired.usageAccess;
  return {
    patch,
    detail: A.join(
      A.map(R.toEntries(patch), ([key, value]) => `${key} ${current[key] ?? "unset"} → ${value}`),
      ", "
    ),
  };
};

interface InstanceChangeEntry {
  readonly action: "changed" | "unchanged" | "skipped" | "unverified";
  readonly detail: string;
  readonly instanceId: string;
  readonly literalFallback?: string;
}

interface McpServerChangeEntry {
  readonly action: "changed" | "unchanged" | "skipped" | "unverified";
  readonly serverName: string;
}

/**
 * **Details**
 *
 * Returned by `mergeT3Settings` so callers can inspect per-instance diffs,
 * skipped plans, secret fingerprints, and whether the merged JSON differs from disk.
 *
 * @category type-level
 * @since 0.0.0
 */
export type MergeT3SettingsResult = ReturnType<typeof mergeT3Settings>;

interface ClaudePlanMergeInput {
  readonly existingInstances: Readonly<Record<string, unknown>>;
  readonly instanceChanges: Array<InstanceChangeEntry>;
  readonly knownSecretFingerprints: Readonly<Record<string, string>>;
  readonly nextInstances: Record<string, unknown>;
  readonly nextSecretFingerprints: Record<string, string>;
  readonly plan: AccountPoolManifest["claudePlans"][number];
  readonly redactForPlan: boolean;
  readonly resolvedSecrets: ResolvedSecrets;
  readonly secretProviders: Readonly<Record<string, unknown>>;
  readonly skippedInstanceIds: MutableHashSet.MutableHashSet<string>;
  readonly skippedPlans: Array<string>;
}

const isOnePasswordProvider = S.is(T3OnePasswordProvider);
const isOnePasswordConfig = S.is(T3OnePasswordConfig);

const literalFallbackReason = (providers: ClaudePlanMergeInput["secretProviders"], id: string) => {
  const provider = O.getOrUndefined(R.get(providers, id));
  const label = `T3 secret provider ${id}`;
  if (provider === undefined) return `${label} not configured on this host`;
  if (!isOnePasswordProvider(provider)) return `${label} is not a 1Password provider on this host`;
  if (!isOnePasswordConfig(provider.config)) return `${label} has an invalid 1Password account on this host`;
  return undefined;
};

const claudeTokenEnvironment = (input: ClaudePlanMergeInput, existingInstance: unknown) => {
  const { t3SecretProvider: provider, tokenRef, instanceId } = input.plan;
  const name = "CLAUDE_CODE_OAUTH_TOKEN";
  const token = input.redactForPlan
    ? redactSecretReference({ reference: tokenRef })
    : lookupSecret(input.resolvedSecrets, tokenRef);
  if (token === undefined) return Result.fail(`token missing in 1Password (${tokenRef})`);
  const reason = provider === undefined ? undefined : literalFallbackReason(input.secretProviders, provider);
  if (provider !== undefined && reason === undefined) {
    return Result.succeed({
      environment: [{ name, value: "", sensitive: true, secret: { provider, reference: tokenRef } }],
      literal: false,
      fallback: undefined,
    });
  }
  return Result.succeed({
    literal: true,
    fallback: reason === undefined ? undefined : `${reason}, using literal token`,
    environment: keepRedactedVariables({
      existing: isPlainRecord(existingInstance) ? existingInstance.environment : undefined,
      desired: [{ name, value: Redacted.isRedacted(token) ? Redacted.value(token) : token, sensitive: true }],
      fingerprintPrefix: `instance:${instanceId}`,
      knownSecretFingerprints: input.knownSecretFingerprints,
      nextSecretFingerprints: input.nextSecretFingerprints,
      redactForPlan: input.redactForPlan,
    }),
  });
};

const mergeSingleClaudePlan = (input: ClaudePlanMergeInput): void => {
  const existingInstance = input.existingInstances[input.plan.instanceId];
  const environment = claudeTokenEnvironment(input, existingInstance);
  if (Result.isFailure(environment)) {
    input.skippedPlans.push(input.plan.name);
    MutableHashSet.add(input.skippedInstanceIds, input.plan.instanceId);
    input.instanceChanges.push({
      instanceId: input.plan.instanceId,
      action: "skipped",
      detail: environment.failure,
    });
    return;
  }
  const desired = overlayInstance(existingInstance, {
    driver: "claudeAgent",
    displayName: input.plan.displayName,
    enabled: true,
    environment: environment.success.environment,
  });
  const isUnchanged = canonicalEqual(existingInstance, desired, input.redactForPlan);
  input.nextInstances[input.plan.instanceId] = desired;
  input.instanceChanges.push({
    instanceId: input.plan.instanceId,
    action: !isUnchanged ? "changed" : input.redactForPlan && environment.success.literal ? "unverified" : "unchanged",
    detail: environment.success.fallback ?? `claudeAgent (${input.plan.displayName})`,
    ...(environment.success.fallback === undefined ? {} : { literalFallback: environment.success.fallback }),
  });
};

const mergeClaudePlanInstances = (
  input: Omit<ClaudePlanMergeInput, "plan"> & { readonly manifest: AccountPoolManifest }
): void => {
  for (const plan of input.manifest.claudePlans) {
    mergeSingleClaudePlan({ ...input, plan });
  }
};

const mergeAcpCreditInstance = (input: {
  readonly existingInstances: Readonly<Record<string, unknown>>;
  readonly nextInstances: Record<string, unknown>;
  readonly instanceChanges: Array<InstanceChangeEntry>;
  readonly remoteHome: string;
  readonly wrapperPrefix: "grokc" | "grokx";
  readonly credit: {
    readonly name: string;
    readonly instanceId: string;
    readonly displayName: string;
    readonly customModels: ReadonlyArray<string>;
  };
}): void => {
  const wrapperName = `${input.wrapperPrefix}-${input.credit.name}`;
  const wrapperPath = `${input.remoteHome}/.local/bin/${wrapperName}`;
  const existingInstance = input.existingInstances[input.credit.instanceId];
  const desired = overlayInstance(existingInstance, {
    driver: "acpRegistry",
    displayName: input.credit.displayName,
    enabled: true,
    config: {
      source: "local",
      agentId: wrapperName,
      commandPath: wrapperPath,
      commandArgs: ["agent", "--always-approve", "stdio"],
      customModels: [...input.credit.customModels],
    },
  });
  const isUnchanged = canonicalEqual(existingInstance, desired);
  input.nextInstances[input.credit.instanceId] = desired;
  input.instanceChanges.push({
    instanceId: input.credit.instanceId,
    action: isUnchanged ? "unchanged" : "changed",
    detail: `acpRegistry local (${wrapperPath} agent --always-approve stdio)`,
  });
};

const isManagedOpenAiProvider = (existing: unknown, name: string): existing is Record<string, unknown> =>
  isPlainRecord(existing) &&
  existing.driver === "acpRegistry" &&
  isPlainRecord(existing.config) &&
  existing.config.agentId === `grokx-${name}`;

const mergeOpenAiCreditInstances = (input: {
  readonly existingInstances: Readonly<Record<string, unknown>>;
  readonly nextInstances: Record<string, unknown>;
  readonly instanceChanges: Array<InstanceChangeEntry>;
  readonly skippedInstanceIds: MutableHashSet.MutableHashSet<string>;
  readonly remoteHome: string;
  readonly entries: ReadonlyArray<OpenAiCreditEntry>;
}): void => {
  for (const credit of input.entries) {
    if (credit.enabled) {
      mergeAcpCreditInstance({
        existingInstances: input.existingInstances,
        nextInstances: input.nextInstances,
        instanceChanges: input.instanceChanges,
        remoteHome: input.remoteHome,
        wrapperPrefix: "grokx",
        credit,
      });
      continue;
    }
    MutableHashSet.add(input.skippedInstanceIds, credit.instanceId);
    const existing = input.existingInstances[credit.instanceId];
    if (!isManagedOpenAiProvider(existing, credit.name)) {
      input.instanceChanges.push({ instanceId: credit.instanceId, action: "skipped", detail: "not claimed" });
      continue;
    }
    input.nextInstances[credit.instanceId] = { ...existing, enabled: false };
    input.instanceChanges.push({
      instanceId: credit.instanceId,
      action: existing.enabled === false ? "unchanged" : "changed",
      detail: "disabled",
    });
  }
};

const mergeChatGptInstances = (input: {
  readonly existingInstances: Readonly<Record<string, unknown>>;
  readonly nextInstances: Record<string, unknown>;
  readonly instanceChanges: Array<InstanceChangeEntry>;
  readonly manifest: AccountPoolManifest;
}): void => {
  for (const chatgpt of input.manifest.chatgptPlans) {
    const existingInstance = input.existingInstances[chatgpt.instanceId];
    const desired = overlayInstance(existingInstance, {
      driver: "codex",
      displayName: chatgpt.displayName,
      enabled: true,
      config: { setupMode: "managed" },
    });
    const isUnchanged = canonicalEqual(existingInstance, desired);
    input.nextInstances[chatgpt.instanceId] = desired;
    input.instanceChanges.push({
      instanceId: chatgpt.instanceId,
      action: isUnchanged ? "unchanged" : "changed",
      detail: `codex managed (${chatgpt.displayName})`,
    });
  }
};

const extractExistingTransportVars = (
  existingServer: unknown,
  transportType: "stdio" | "http",
  variablesKey: "env" | "headers"
): unknown => {
  const existingTransport = isPlainRecord(existingServer) ? existingServer.transport : undefined;
  return isPlainRecord(existingTransport) && existingTransport.type === transportType
    ? existingTransport[variablesKey]
    : undefined;
};

const previewMcpVariable = (
  variable: PoolMcpVariable,
  prior: Record<string, unknown> | undefined
): McpServerChangeEntry["action"] => {
  if (variable.secretRef !== undefined) return "unverified";
  if (!variable.sensitive) return "unchanged";
  if (prior?.valueRedacted === true) return "unverified";
  return prior?.value === `${variable.prefix ?? ""}${variable.value ?? ""}` ? "unchanged" : "changed";
};

const previewMcpValues = (entry: PoolMcpServerEntry, prior: unknown): McpServerChangeEntry["action"] => {
  const stored = A.isArray(prior) ? A.filter(prior, isPlainRecord) : [];
  const transport = entry.transport;
  const variables = transport.type === "stdio" ? transport.env : transport.headers;
  const actions = A.map(variables, (variable) =>
    previewMcpVariable(variable, O.getOrUndefined(A.findFirst(stored, (candidate) => candidate.name === variable.name)))
  );
  if (A.contains(actions, "changed")) return "changed";
  return A.contains(actions, "unverified") ? "unverified" : "unchanged";
};

const mergeSingleMcpServer = (input: {
  readonly serverName: string;
  readonly entry: PoolMcpServerEntry;
  readonly existingMcp: Readonly<Record<string, unknown>>;
  readonly nextMcp: Record<string, unknown>;
  readonly resolvedSecrets: ResolvedSecrets;
  readonly redactForPlan: boolean;
  readonly knownSecretFingerprints: Readonly<Record<string, string>>;
  readonly nextSecretFingerprints: Record<string, string>;
  readonly skippedMcpSecrets: Array<string>;
  readonly mcpServerChanges: Array<McpServerChangeEntry>;
}): void => {
  const built = buildMcpServerConfig(input.serverName, input.entry, input.resolvedSecrets, input.redactForPlan);
  const existingServer = input.existingMcp[input.serverName];
  if (built.skipped.length > 0) {
    if (!input.entry.enabled && isPlainRecord(existingServer) && existingServer.enabled !== false) {
      input.nextMcp[input.serverName] = { ...existingServer, enabled: false };
      input.mcpServerChanges.push({ serverName: input.serverName, action: "changed" });
      input.skippedMcpSecrets.push(...built.skipped);
      return;
    }
    input.skippedMcpSecrets.push(...built.skipped);
    input.mcpServerChanges.push({ serverName: input.serverName, action: "skipped" });
    return;
  }
  const desired = {
    enabled: built.enabled,
    transport: {
      ...built.transportBase,
      [built.variablesKey]: keepRedactedVariables({
        existing: extractExistingTransportVars(existingServer, built.transportType, built.variablesKey),
        desired: built.variables,
        fingerprintPrefix: `mcp:${input.serverName}`,
        knownSecretFingerprints: input.knownSecretFingerprints,
        nextSecretFingerprints: input.nextSecretFingerprints,
        redactForPlan: input.redactForPlan,
      }),
    },
  };
  const action = canonicalEqual(existingServer, desired, input.redactForPlan)
    ? input.redactForPlan
      ? previewMcpValues(
          input.entry,
          extractExistingTransportVars(existingServer, built.transportType, built.variablesKey)
        )
      : "unchanged"
    : "changed";
  input.nextMcp[input.serverName] = desired;
  input.mcpServerChanges.push({ serverName: input.serverName, action });
};

const mergeMcpServers = (input: {
  readonly existingMcp: Readonly<Record<string, unknown>>;
  readonly manifest: AccountPoolManifest;
  readonly resolvedSecrets: ResolvedSecrets;
  readonly redactForPlan: boolean;
  readonly knownSecretFingerprints: Readonly<Record<string, string>>;
  readonly nextSecretFingerprints: Record<string, string>;
}): {
  readonly nextMcp: Record<string, unknown>;
  readonly skippedMcpSecrets: ReadonlyArray<string>;
  readonly mcpServerChanges: ReadonlyArray<McpServerChangeEntry>;
} => {
  const nextMcp: Record<string, unknown> = { ...input.existingMcp };
  const skippedMcpSecrets: Array<string> = [];
  const mcpServerChanges: Array<McpServerChangeEntry> = [];

  for (const [serverName, entry] of R.toEntries(input.manifest.mcpServers)) {
    mergeSingleMcpServer({ ...input, serverName, entry, nextMcp, skippedMcpSecrets, mcpServerChanges });
  }

  return { nextMcp, skippedMcpSecrets, mcpServerChanges };
};

const desiredFor = (
  manifest: AccountPoolManifest,
  id: string,
  override: NonNullable<AccountPoolManifest["instances"]>[string] | undefined
) => {
  const managed = A.some([...manifest.claudePlans, ...manifest.chatgptPlans], (p) => p.instanceId === id);
  return { ...(managed ? { usageAccess: "allowed" as const } : {}), ...override };
};
const presentationEntry = (
  id: string,
  previous: unknown,
  next: Record<string, unknown>,
  desired: ReturnType<typeof desiredFor>,
  change: InstanceChangeEntry | undefined,
  redactForPlan: boolean
): InstanceChangeEntry => {
  const before = isPlainRecord(previous) ? previous : {};
  const diff = presentationDiff({
    current: { ...before, driver: next.driver },
    desired: { ...desired, ...(P.isString(next.displayName) ? { displayName: next.displayName } : {}) },
  });
  return {
    ...change,
    instanceId: id,
    action: canonicalEqual(previous, next, redactForPlan)
      ? change?.action === "unverified"
        ? ("unverified" as const)
        : ("unchanged" as const)
      : ("changed" as const),
    detail: A.join(A.filter([change?.detail ?? "override", diff.detail], Str.isNonEmpty), ", "),
  };
};
const recordPresentation = (changes: Array<InstanceChangeEntry>, index: number, entry: InstanceChangeEntry) => {
  const change = changes[index];
  if (change === undefined) changes.push(entry);
  else if (change.action !== "skipped" || entry.action === "changed") changes[index] = entry;
};
const presentationTargets = (manifest: AccountPoolManifest, changes: ReadonlyArray<InstanceChangeEntry>) => {
  const targets = A.dedupe([...A.map(changes, (change) => change.instanceId), ...R.keys(manifest.instances ?? {})]);
  const skippedClaude = A.filter(
    changes,
    (change) =>
      change.action === "skipped" && A.some(manifest.claudePlans, (plan) => plan.instanceId === change.instanceId)
  );
  return A.difference(
    targets,
    A.map(skippedClaude, (change) => change.instanceId)
  );
};
const applyPresentations = (
  manifest: AccountPoolManifest,
  instanceChanges: Array<InstanceChangeEntry>,
  existingInstances: Readonly<Record<string, unknown>>,
  nextInstances: Record<string, unknown>,
  redactForPlan: boolean
) => {
  const overrides = manifest.instances ?? {};
  for (const id of presentationTargets(manifest, instanceChanges)) {
    const current = nextInstances[id];
    const previous = existingInstances[id];
    const override = O.getOrUndefined(R.get(overrides, id));
    const index = O.getOrElse(
      A.findFirstIndex(instanceChanges, (c) => c.instanceId === id),
      () => -1
    );
    const change = instanceChanges[index];
    if (!isPlainRecord(current) || !R.has(nextInstances, id)) {
      if (override !== undefined)
        instanceChanges.push({ instanceId: id, action: "skipped", detail: "instance missing on host" });
      continue;
    }
    const desired = desiredFor(manifest, id, override);
    const next = { ...current, ...presentationDiff({ current, desired }).patch };
    nextInstances[id] = next;

    const entry = presentationEntry(id, previous, next, desired, change, redactForPlan);
    recordPresentation(instanceChanges, index, entry);
  }
};
const buildDesiredFailover = (
  manifest: AccountPoolManifest,
  skippedInstanceIds: MutableHashSet.MutableHashSet<string>,
  disabledInstances: ReadonlyArray<string>
) => ({
  enabled: manifest.failover.enabled,
  pools: A.flatMap(manifest.failover.pools, (pool) => {
    const isDisabled = (member: FailoverMember) => A.contains(disabledInstances, member.instanceId);
    const members = A.map(
      A.filter(
        pool.members,
        (member) => !isDisabled(member) && !MutableHashSet.has(skippedInstanceIds, member.instanceId)
      ),
      (member) => ({ instanceId: member.instanceId, model: member.model })
    );
    return A.isReadonlyArrayEmpty(members) && A.some(pool.members, isDisabled) ? [] : [{ name: pool.name, members }];
  }),
  waitForReset: manifest.failover.waitForReset,
});

const withoutDisabledInstances = (
  manifest: AccountPoolManifest,
  disabledInstances: ReadonlyArray<string>
): AccountPoolManifest => {
  const isEnabled = (entry: { readonly instanceId: string }) => !A.contains(disabledInstances, entry.instanceId);
  return {
    ...manifest,
    claudePlans: A.filter(manifest.claudePlans, isEnabled),
    consoleCredits: A.filter(manifest.consoleCredits, isEnabled),
    chatgptPlans: A.filter(manifest.chatgptPlans, isEnabled),
    openaiCredits: A.filter(manifest.openaiCredits, isEnabled),
  };
};

const turnOffDisabledInstances = (input: {
  readonly disabledInstances: ReadonlyArray<string>;
  readonly existingInstances: Readonly<Record<string, unknown>>;
  readonly nextInstances: Record<string, unknown>;
  readonly instanceChanges: Array<InstanceChangeEntry>;
}): void => {
  for (const instanceId of A.dedupe(input.disabledInstances)) {
    const existing = input.existingInstances[instanceId];
    if (!isPlainRecord(existing)) {
      input.instanceChanges.push({ instanceId, action: "skipped", detail: "disabled on this machine" });
      continue;
    }
    input.nextInstances[instanceId] = { ...existing, enabled: false };
    input.instanceChanges.push({
      instanceId,
      action: existing.enabled === false ? "unchanged" : "changed",
      detail: "disabled on this machine",
    });
  }
};

/**
 * **Example** (Merge account pool settings into an existing settings object)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { AccountPoolManifest, mergeT3Settings } from "@beep/repo-cli/test/Accounts"
 *
 * const merged = mergeT3Settings({
 *   existing: { theme: "dark" },
 *   manifest: S.decodeUnknownSync(AccountPoolManifest)({
 *     claudePlans: [],
 *     consoleCredits: [],
 *     chatgptPlans: [],
 *     openaiCredits: [],
 *     machines: [{ name: "local", transport: "local", yubikey: false }],
 *     mcpServers: {},
 *     failover: { enabled: true, pools: [], waitForReset: true },
 *   }),
 *   remoteHome: "/home/user",
 *   resolvedSecrets: new Map(),
 *   redactForPlan: true,
 * })
 * console.log(merged.next.theme) // "dark"
 * ```
 *
 * @param input - Existing settings, manifest, home path, secrets, optional fingerprints, and the machine's disabled instances.
 * @returns Merged settings object, change summaries, and updated secret fingerprints.
 * @category combinators
 * @since 0.0.0
 */
export const mergeT3Settings = (input: {
  readonly existing: Readonly<Record<string, unknown>>;
  readonly manifest: AccountPoolManifest;
  readonly remoteHome: string;
  readonly resolvedSecrets: ResolvedSecrets;
  readonly redactForPlan?: boolean;
  readonly knownSecretFingerprints?: Readonly<Record<string, string>>;
  readonly disabledInstances?: ReadonlyArray<string>;
}) => {
  const { existing, remoteHome, resolvedSecrets } = input;
  const disabledInstances = input.disabledInstances ?? [];
  const manifest = withoutDisabledInstances(input.manifest, disabledInstances);
  const redactForPlan = input.redactForPlan ?? false;
  const knownSecretFingerprints = input.knownSecretFingerprints ?? {};
  const nextSecretFingerprints: Record<string, string> = { ...knownSecretFingerprints };
  const existingInstances = isPlainRecord(existing.providerInstances) ? existing.providerInstances : {};
  const nextInstances: Record<string, unknown> = { ...existingInstances };
  const skippedPlans: Array<string> = [];
  const skippedInstanceIds = MutableHashSet.empty<string>();
  const instanceChanges: Array<InstanceChangeEntry> = [];

  mergeClaudePlanInstances({
    secretProviders: isPlainRecord(existing.secretProviders) ? existing.secretProviders : {},
    existingInstances,
    nextInstances,
    manifest,
    resolvedSecrets,
    redactForPlan,
    knownSecretFingerprints,
    nextSecretFingerprints,
    skippedPlans,
    skippedInstanceIds,
    instanceChanges,
  });

  for (const credit of manifest.consoleCredits) {
    mergeAcpCreditInstance({
      existingInstances,
      nextInstances,
      instanceChanges,
      remoteHome,
      wrapperPrefix: "grokc",
      credit,
    });
  }

  mergeChatGptInstances({ existingInstances, nextInstances, instanceChanges, manifest });
  mergeOpenAiCreditInstances({
    existingInstances,
    nextInstances,
    instanceChanges,
    skippedInstanceIds,
    remoteHome,
    entries: manifest.openaiCredits,
  });

  turnOffDisabledInstances({ disabledInstances, existingInstances, nextInstances, instanceChanges });
  applyPresentations(manifest, instanceChanges, existingInstances, nextInstances, redactForPlan);
  const existingMcp = isPlainRecord(existing.mcpServers) ? existing.mcpServers : {};
  const { nextMcp, skippedMcpSecrets, mcpServerChanges } = mergeMcpServers({
    existingMcp,
    manifest,
    resolvedSecrets,
    redactForPlan,
    knownSecretFingerprints,
    nextSecretFingerprints,
  });

  const desiredFailover = buildDesiredFailover(manifest, skippedInstanceIds, disabledInstances);
  const failoverChanged = !canonicalEqual(existing.usageLimitFailover, desiredFailover);
  const next: Record<string, unknown> = {
    ...existing,
    providerInstances: nextInstances,
    mcpServers: nextMcp,
    usageLimitFailover: desiredFailover,
  };

  return {
    next,
    changed:
      !canonicalEqual(existing, next, redactForPlan) ||
      A.some(mcpServerChanges, (change) => change.action === "changed"),
    skippedPlans,
    skippedMcpSecrets,
    instanceChanges,
    mcpServerChanges,
    failoverChanged,
    failoverPoolCount: desiredFailover.pools.length,
    secretFingerprints: nextSecretFingerprints,
  };
};

const extractTierLabel = (parsed: Readonly<Record<string, unknown>>): string =>
  pipe(
    [parsed.subscriptionType, parsed.plan, parsed.billingType],
    A.findFirst(P.isString),
    O.map(Str.trim),
    O.filter((label) => label.length > 0),
    O.getOrElse(() => "signed-in")
  );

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
 * @param stdout - Combined output from `claude auth status`.
 * @returns Sign-in status and subscription tier label.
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
  if (O.isNone(decoded) || !isPlainRecord(decoded.value) || decoded.value.loggedIn !== true) {
    return { signedIn: false, tier: "signed-out" };
  }
  return { signedIn: true, tier: extractTierLabel(decoded.value) };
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
 * @param plan - Host plan report data.
 * @returns Formatted multi-line terminal report.
 * @category formatting
 * @since 0.0.0
 */
export const formatHostPlanReport = (plan: typeof AccountPoolHostPlan.Encoded): string => {
  const lines: Array<string> = [`[${plan.host}] ${plan.reachable ? "reachable" : "unreachable"}`];
  if (plan.error !== undefined) lines.push(`  error: ${plan.error}`);
  for (const warning of plan.warnings) lines.push(`  warning: ${warning}`);
  for (const item of plan.items) {
    lines.push(`  ${Str.padEnd(12)(item.action)} ${item.item}${item.detail.length > 0 ? ` — ${item.detail}` : ""}`);
  }
  return A.join(lines, "\n");
};

const formatInstanceStatusLine = (instance: typeof PoolInstanceStatus.Encoded): string =>
  `  instance  ${Str.padEnd(24)(instance.instanceId)} ${instance.present ? (instance.drift !== undefined ? `drift: ${instance.drift}` : "present") : "missing"}`;

const formatClaudeCommandLine = (command: typeof ClaudeCommandStatus.Encoded): string => {
  const summary = !command.wrapperInstalled ? "missing-wrapper" : command.signedIn ? command.tier : "signed-out";
  return `  command   claude-${Str.padEnd(9)(command.plan)} ${summary}`;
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
 * @param status - Host status report data.
 * @returns Formatted multi-line terminal report.
 * @category formatting
 * @since 0.0.0
 */
export const formatHostStatusReport = (status: typeof AccountPoolHostStatus.Encoded): string => {
  const lines: Array<string> = [`[${status.host}] ${status.reachable ? "reachable" : "unreachable"}`];
  if (status.error !== undefined) lines.push(`  error: ${status.error}`);
  if (status.t3Version !== undefined) lines.push(`  version   ${status.t3Version}`);
  lines.push(...A.map(status.instances, formatInstanceStatusLine));
  lines.push(...A.map(status.claudeCommands, formatClaudeCommandLine));
  return A.join(lines, "\n");
};
