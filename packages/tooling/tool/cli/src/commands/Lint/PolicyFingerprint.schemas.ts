/**
 * Schemas for the per-task lint policy fingerprint declaration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Lint/PolicyFingerprint.schemas");

/**
 * The key of one generated seal task, `@beep/repo-cli#lint:policy-fingerprint:<key>`.
 *
 * **Example** (Accept a key)
 *
 * ```ts
 * import { PolicyFingerprintKey } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PolicyFingerprintKey)("lint-holds")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PolicyFingerprintKey = S.String.check(S.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)).pipe(
  $I.annoteSchema("PolicyFingerprintKey", {
    description: "Kebab-case slug of the command path a seal task fingerprints.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type PolicyFingerprintKey = typeof PolicyFingerprintKey.Type;

/**
 * One seal task: a command-path prefix, the policy tasks whose path ends
 * there, and the code that prefix's command reaches beyond its parent seals.
 *
 * **Details**
 *
 * Seals chain along the command path (`quality` → `quality-fallow`), each
 * depending on its parent, so a group module's imports are declared once.
 *
 * **Example** (Describe a seal task)
 *
 * ```ts
 * import { PolicyFingerprintEntry } from "@beep/repo-cli/commands/Lint"
 *
 * const entry = PolicyFingerprintEntry.make({
 *   key: "topo-sort",
 *   command: ["topo-sort"],
 *   module: "packages/tooling/tool/cli/src/commands/TopoSort/TopoSort.command.ts",
 *   parent: "shared",
 *   tasks: ["//#topo-sort"],
 *   inputs: ["packages/tooling/tool/cli/src/commands/TopoSort/TopoSort.command.ts"],
 * })
 * console.log(entry.key) // "topo-sort"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PolicyFingerprintEntry extends S.Opaque<PolicyFingerprintEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    key: PolicyFingerprintKey.pipe($I.annoteKey("PolicyFingerprintEntry.key", { description: "Seal task suffix." })),
    command: S.Array(S.String).pipe(
      $I.annoteKey("PolicyFingerprintEntry.command", {
        description: "The beep command-path prefix this seal covers, root excluded.",
      })
    ),
    module: S.String.pipe(
      $I.annoteKey("PolicyFingerprintEntry.module", {
        description: "The module defining the command this prefix ends at.",
      })
    ),
    parent: S.String.pipe(
      $I.annoteKey("PolicyFingerprintEntry.parent", {
        description: "The seal this one depends on: the nearest ancestor prefix with inputs, or `shared`.",
      })
    ),
    tasks: S.Array(S.String).pipe(
      $I.annoteKey("PolicyFingerprintEntry.tasks", {
        description: "Turbo task ids whose command path ends at this seal.",
      })
    ),
    inputs: S.Array(S.String).pipe(
      $I.annoteKey("PolicyFingerprintEntry.inputs", {
        description: "What this prefix's command reaches beyond its parent seals, in string order.",
      })
    ),
  }).pipe(
    $I.annoteSchema("PolicyFingerprintEntry", {
      description: "One generated seal task of the per-task policy fingerprint.",
    })
  )
) {}

/**
 * The generated per-task fingerprint declaration in
 * `standards/policy-tools.fingerprint.json`.
 *
 * **Details**
 *
 * `shared` seals what every command loads (the CLI shell, the root command
 * module, root checker configuration, the root manifest); each entry seals
 * what one command-path prefix reaches beyond its parents. `check` is the input set of the drift check task,
 * which no policy task depends on.
 *
 * **Example** (Recognize a missing declaration)
 *
 * ```ts
 * import { PolicyToolsFingerprint } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PolicyToolsFingerprint)(undefined)) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PolicyToolsFingerprint extends S.Opaque<PolicyToolsFingerprint, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("policy-tools-fingerprint/v2"),
    shared: S.Array(S.String).pipe(
      $I.annoteKey("PolicyToolsFingerprint.shared", {
        description: "Inputs of the shared seal task every entry depends on.",
      })
    ),
    sharedTasks: S.Array(S.String).pipe(
      $I.annoteKey("PolicyToolsFingerprint.sharedTasks", {
        description: "Policy tasks whose command reaches nothing beyond the shared seal.",
      })
    ),
    check: S.Array(S.String).pipe(
      $I.annoteKey("PolicyToolsFingerprint.check", {
        description: "Inputs of the drift check task: every workspace a seal reaches and the policy task manifests.",
      })
    ),
    entries: S.Array(PolicyFingerprintEntry).pipe(
      $I.annoteKey("PolicyToolsFingerprint.entries", { description: "Seal tasks in key order." })
    ),
  }).pipe(
    $I.annoteSchema("PolicyToolsFingerprint", {
      description: "Generated per-task code inputs of the lint policy tasks.",
    })
  )
) {}

/**
 * One family of repository-root files a policy command reads instead of
 * importing, and the code-level string literals that mark a module as its
 * reader.
 *
 * **Details**
 *
 * A literal containing one of `names` names a family file; a literal equal to
 * one of `tools` runs a tool that discovers a family file without being told.
 *
 * **Example** (Route the Biome configuration)
 *
 * ```ts
 * import { PolicyRootFileRoute } from "@beep/repo-cli/commands/Lint"
 *
 * const route = PolicyRootFileRoute.make({ files: ["biome.jsonc"], names: ["biome.json"], tools: ["biome"] })
 * console.log(route.files) // ["biome.jsonc"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PolicyRootFileRoute extends S.Opaque<PolicyRootFileRoute, { readonly brand: unique symbol }>()(
  S.Struct({
    files: S.Array(S.String).pipe(
      $I.annoteKey("PolicyRootFileRoute.files", { description: "Root-relative files a reader may open." })
    ),
    names: S.Array(S.String).pipe(
      $I.annoteKey("PolicyRootFileRoute.names", { description: "Substrings whose literal names a family file." })
    ),
    tools: S.Array(S.String).pipe(
      $I.annoteKey("PolicyRootFileRoute.tools", {
        description: "Exact tool names whose process discovers a family file on its own.",
      })
    ),
  }).pipe(
    $I.annoteSchema("PolicyRootFileRoute", {
      description: "A root file family routed to the seals whose command closure reads it.",
    })
  )
) {}
