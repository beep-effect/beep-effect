/**
 * Agent and CI detection from a pure environment record.
 *
 * **Details**
 *
 * `AI_AGENT` names the agent family when set; otherwise std-env's agent table decides in its declared order. CI is
 * `github-actions` for an explicit provider signal and `generic` for any other truthy CI variable.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { $RuntimeEnvId } from "@beep/identity/packages"
import { LiteralKit } from "@beep/schema/LiteralKit"

import type { Env } from "./types.ts"

const $I = $RuntimeEnvId.create("internal/agentCi")

const CiNameBase = LiteralKit(["github-actions", "generic"])

/**
 * Names the CI providers recognized by the environment detector.
 *
 * **Example** (Validate a CI provider name)
 *
 * ```ts
 * import { CiName } from "@beep/runtime-env/internal/agentCi";
 * import * as S from "effect/Schema";
 *
 * console.log(S.is(CiName)("github-actions")) // true
 * ```
 *
 * @category schemas
 */
export const CiName = CiNameBase.pipe(
  $I.annoteSchema("CiName", {
    description: "GitHub Actions for its explicit provider signal, or generic for any other CI signal.",
    message: `Expected ${A.join(
      A.map(CiNameBase.literals, (name) => `"${name}"`),
      " | "
    )}`
  })
)

/**
 * @category type-level
 */
export type CiName = typeof CiName.Type

const AgentEnvKeyBase = LiteralKit([
  "CLAUDECODE",
  "CLAUDE_CODE",
  "REPL_ID",
  "GEMINI_CLI",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "OPENCODE",
  "AUGMENT_AGENT",
  "GOOSE_PROVIDER",
  "JUNIE_DATA",
  "JUNIE_SHIM_PATH",
  "COPILOT_AGENT",
  "COPILOT_CLI",
  "CURSOR_AGENT"
])

/**
 * **Details**
 *
 * The literals are the table's presence keys in its declared order; a set, non-empty value of any one of them
 * detects its agent. Three more variables decide detection without being presence keys: `AI_AGENT` names the
 * agent outright and wins over the table, and the `pi` and `devin` rows match a pattern in `PATH` and `EDITOR`.
 * A tool that forwards the agent signal to child processes forwards these keys and those three.
 *
 * **Example** (List the presence keys an environment allowlist must forward)
 *
 * ```ts
 * import { AgentEnvKey } from "@beep/runtime-env/RuntimeEnv";
 * import * as A from "effect/Array";
 * import * as S from "effect/Schema";
 *
 * console.log(A.contains(AgentEnvKey.literals, "CODEX_THREAD_ID")) // true
 * console.log(S.is(AgentEnvKey)("AI_AGENT")) // false
 * ```
 *
 * @category schemas
 */
export const AgentEnvKey = AgentEnvKeyBase.pipe(
  $I.annoteSchema("AgentEnvKey", {
    description: "An environment variable whose presence marks an AI agent in the std-env agent table."
  })
)

/**
 * @category type-level
 */
export type AgentEnvKey = typeof AgentEnvKey.Type

type AgentRule =
  | readonly [name: string, keys: ReadonlyArray<AgentEnvKey>]
  | readonly [name: string, test: (env: Env) => boolean]

const isSet = (value: string | undefined): value is string => value !== undefined && value !== ""

const matches: {
  (value: string | undefined, pattern: RegExp): boolean
  (pattern: RegExp): (value: string | undefined) => boolean
} = dual(2, (value: string | undefined, pattern: RegExp): boolean => isSet(value) && pattern.test(value))

const AGENT_RULES: ReadonlyArray<AgentRule> = [
  ["claude", ["CLAUDECODE", "CLAUDE_CODE"]],
  ["replit", ["REPL_ID"]],
  ["gemini", ["GEMINI_CLI"]],
  ["codex", ["CODEX_SANDBOX", "CODEX_THREAD_ID"]],
  ["opencode", ["OPENCODE"]],
  ["pi", (env) => matches(env.PATH, /\.pi[\\/]agent/)],
  ["auggie", ["AUGMENT_AGENT"]],
  ["goose", ["GOOSE_PROVIDER"]],
  ["junie", ["JUNIE_DATA", "JUNIE_SHIM_PATH"]],
  ["copilot", ["COPILOT_AGENT", "COPILOT_CLI"]],
  ["devin", (env) => matches(env.EDITOR, /devin/)],
  ["cursor", ["CURSOR_AGENT"]]
]

const AGENT_FAMILIES: ReadonlyArray<string> = [...A.map(AGENT_RULES, ([name]) => name), "kiro"]

const COPILOT_ALIASES: ReadonlyArray<string> = ["github_copilot_vscode_agent", "github_copilot_cloud_agent"]

const familyOf = (value: string): string =>
  O.getOrElse(
    A.findFirst(
      AGENT_FAMILIES,
      (family) => value === family || Str.startsWith(`${family}-`)(value) || Str.startsWith(`${family}_`)(value)
    ),
    () => value
  )

const announcedAgent = (env: Env): O.Option<string> =>
  O.map(O.liftPredicate(env.AI_AGENT, isSet), (raw) => {
    const name = Str.toLowerCase(raw)
    return A.contains(COPILOT_ALIASES, name) ? "copilot" : familyOf(name)
  })

const ruleMatches = (env: Env, rule: AgentRule[1]): boolean =>
  P.isFunction(rule) ? rule(env) : A.some(rule, (key) => isSet(env[key]))

const tableAgent = (env: Env): O.Option<string> =>
  O.map(
    A.findFirst(AGENT_RULES, ([, rule]) => ruleMatches(env, rule)),
    ([name]) => name
  )

/**
 * The name of the AI agent running this process, if any, as its family: `claude`, not the
 * `claude-code_2-1-285_agent` Claude Code puts in `AI_AGENT`.
 *
 * **Details**
 *
 * `AI_AGENT` wins over every table row. It is lower-cased, the two `github_copilot_*` names collapse to
 * `copilot`, and a value that is a known family or starts with one followed by `-` or `_` becomes that family.
 * An unrecognized value is returned as it was lower-cased.
 *
 * **Example** (Normalize an explicit agent family)
 *
 * ```ts
 * import { detectAgent } from "@beep/runtime-env/internal/agentCi";
 * import * as O from "effect/Option";
 *
 * console.log(O.getOrNull(detectAgent({ AI_AGENT: "CLAUDE-code_2-1-285_agent" }))) // claude
 * ```
 *
 * @category parsing
 */
export const detectAgent = (env: Env): O.Option<string> => O.orElse(announcedAgent(env), () => tableAgent(env))

const CiFalsyValue = LiteralKit(["false", "no", "off", "0", "n"]).pipe(
  $I.annoteSchema("CiFalsyValue", {
    description: "A lower-cased CI flag value that Config.Boolean reads as false."
  })
)

const isCiFalsyValue = S.is(CiFalsyValue)

const isTruthy = (value: string | undefined): boolean => isSet(value) && !isCiFalsyValue(Str.toLowerCase(value))

/**
 * The CI this process runs in: `github-actions` when `GITHUB_ACTIONS` is truthy (even under `CI=false`, since the
 * provider signal is explicit), else `generic` when `CI` or `CONTINUOUS_INTEGRATION` is truthy.
 *
 * **Details**
 *
 * A variable is falsy when it is unset, empty, or one of the spellings `Config.Boolean` reads as false (`false`,
 * `no`, `off`, `0`, `n`), compared case-insensitively. Any other value is truthy, untrimmed: where
 * `Config.Boolean` rejects an unknown value, a set CI variable still means CI.
 *
 * **Example** (Prefer an explicit CI provider signal)
 *
 * ```ts
 * import { detectCi } from "@beep/runtime-env/internal/agentCi";
 * import * as O from "effect/Option";
 *
 * console.log(O.getOrNull(detectCi({ GITHUB_ACTIONS: "true", CI: "false" }))) // github-actions
 * ```
 *
 * @category parsing
 */
export const detectCi = (env: Env): O.Option<CiName> => {
  if (isTruthy(env.GITHUB_ACTIONS)) return O.some("github-actions")
  if (isTruthy(env.CI) || isTruthy(env.CONTINUOUS_INTEGRATION)) return O.some("generic")
  return O.none()
}

/**
 * Every environment variable name the detectors read.
 *
 * **Example** (Locate the explicit agent override key)
 *
 * ```ts
 * import { agentCiKeys } from "@beep/runtime-env/internal/agentCi";
 * import * as A from "effect/Array";
 *
 * console.log(A.contains(agentCiKeys, "AI_AGENT")) // true
 * ```
 *
 * @category constants
 */
export const agentCiKeys: ReadonlyArray<string> = [
  "AI_AGENT",
  ...A.flatMap(AGENT_RULES, ([, rule]) => (P.isFunction(rule) ? [] : rule)),
  "PATH",
  "EDITOR",
  "GITHUB_ACTIONS",
  "CI",
  "CONTINUOUS_INTEGRATION"
]
