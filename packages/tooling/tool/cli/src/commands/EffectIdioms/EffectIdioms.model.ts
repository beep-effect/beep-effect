/**
 * Schemas for the generated Effect module index: the needs a module answers,
 * one installed public module, and the index of every installed module that
 * answers at least one need.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/EffectIdioms/EffectIdioms.model");

/**
 * **Example** (Name a need)
 *
 * ```ts import.meta.vitest name="Name a need"
 * import { EffectNeed } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EffectNeed.is.resilience("resilience") // => true
 * EffectNeed.literals.length // => 23
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const EffectNeed = LiteralKit([
  "time",
  "resilience",
  "concurrency",
  "caching",
  "collections",
  "mutable-state",
  "numbers",
  "text",
  "comparison",
  "streaming",
  "files-processes",
  "network",
  "storage",
  "config",
  "crypto",
  "observability",
  "cli",
  "ui",
  "ai",
  "distributed",
  "modeling",
  "wiring",
  "testing",
]).pipe(
  $I.annoteSchema("EffectNeed", {
    description:
      "A need a program has that an installed Effect module answers, such as scheduling, resilience or storage; each need is one slice of the module index.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type EffectNeed = typeof EffectNeed.Type;

/**
 * The human label of each need, as the module index titles its slice.
 *
 * **Example** (Read a need's label)
 *
 * ```ts import.meta.vitest name="Read a need's label"
 * import { EFFECT_NEED_TITLES } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EFFECT_NEED_TITLES["mutable-state"] // => "mutable state & transactions (Ref, Tx*)"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const EFFECT_NEED_TITLES: Readonly<Record<EffectNeed, string>> = {
  time: "time & scheduling",
  resilience: "resilience (retry, timeout, rate limit, circuit breaker)",
  concurrency: "concurrency & coordination",
  caching: "caching & request batching",
  collections: "collections & graphs",
  "mutable-state": "mutable state & transactions (Ref, Tx*)",
  numbers: "numbers, money & sizes",
  text: "text, formats & encoding",
  comparison: "comparison, hashing & identity",
  streaming: "streaming",
  "files-processes": "files, processes & terminal",
  network: "network, HTTP & RPC",
  storage: "storage (sql, persistence, eventlog)",
  config: "config & secrets",
  crypto: "crypto",
  observability: "observability",
  cli: "CLI",
  ui: "UI (components, views, routing, kit)",
  ai: "AI",
  distributed: "distributed (cluster, workflow, workers)",
  modeling: "modeling (Schema, Brand, Match, Option, Result)",
  wiring: "wiring & runtime (Layer, Context, Scope)",
  testing: "testing",
};

/**
 * **Example** (Describe an installed module)
 *
 * ```ts import.meta.vitest name="Describe an installed module"
 * import { EffectInstalledModule } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as O from "effect/Option"
 * import * as SemVer from "effect/SemVer"
 *
 * const module = EffectInstalledModule.make({
 *   specifier: "effect/Schedule",
 *   packageName: "effect",
 *   version: SemVer.make({ major: 4, minor: 1, patch: 7 }),
 *   summary: O.some("Describes policies for retrying, repeating, and pacing Effect programs."),
 * })
 * module.specifier // => "effect/Schedule"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectInstalledModule extends S.Opaque<EffectInstalledModule, { readonly brand: unique symbol }>()(
  S.Struct({
    specifier: S.NonEmptyString,
    packageName: S.NonEmptyString,
    version: S.SemVer,
    summary: S.Option(S.String),
  }).pipe(
    $I.annoteSchema("EffectInstalledModule", {
      description:
        "One public module of an installed Effect package: its import specifier, owning package and version, and the first sentence of its module documentation when it ships one.",
    })
  )
) {}

/**
 * **Example** (Describe an indexed module)
 *
 * ```ts import.meta.vitest name="Describe an indexed module"
 * import { EffectModuleEntry } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as O from "effect/Option"
 * import * as SemVer from "effect/SemVer"
 *
 * const entry = EffectModuleEntry.make({
 *   specifier: "effect/encoding/Ndjson",
 *   packageName: "effect",
 *   version: SemVer.make({ major: 4, minor: 1, patch: 7 }),
 *   summary: O.none(),
 *   needs: ["text", "streaming"],
 *   overlay: O.some("@beep/jsonl"),
 * })
 * O.getOrNull(entry.overlay) // => "@beep/jsonl"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectModuleEntry extends S.Opaque<EffectModuleEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    specifier: S.NonEmptyString,
    packageName: S.NonEmptyString,
    version: S.SemVer,
    summary: S.Option(S.String),
    needs: S.NonEmptyArray(EffectNeed),
    overlay: S.Option(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("EffectModuleEntry", {
      description:
        "One row of the Effect module index: an installed module, the needs it answers, and the @beep/* workspace package that is the repo's chosen home for that need, when one is.",
    })
  )
) {}

/**
 * **Example** (Describe an excluded module)
 *
 * ```ts import.meta.vitest name="Describe an excluded module"
 * import { EffectModuleExclusion } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const excluded = EffectModuleExclusion.make({ specifier: "effect/HKT", reason: "Type-level plumbing." })
 * excluded.reason // => "Type-level plumbing."
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectModuleExclusion extends S.Opaque<EffectModuleExclusion, { readonly brand: unique symbol }>()(
  S.Struct({
    specifier: S.NonEmptyString,
    reason: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("EffectModuleExclusion", {
      description: "An installed module the index leaves out on purpose, with the one-line reason.",
    })
  )
) {}

/**
 * **Example** (Hold an empty module index)
 *
 * ```ts import.meta.vitest name="Hold an empty module index"
 * import { EffectModuleIndex } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as SemVer from "effect/SemVer"
 *
 * const index = EffectModuleIndex.make({ effectVersion: SemVer.make({ major: 4, minor: 1, patch: 7 }), modules: [], excluded: [] })
 * SemVer.format(index.effectVersion) // => "4.1.7"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectModuleIndex extends S.Opaque<EffectModuleIndex, { readonly brand: unique symbol }>()(
  S.Struct({
    effectVersion: S.SemVer,
    modules: S.Array(EffectModuleEntry),
    excluded: S.Array(EffectModuleExclusion),
  }).pipe(
    $I.annoteSchema("EffectModuleIndex", {
      description:
        "Every installed Effect module the index lists, sorted by specifier, the modules it excludes, and the effect version they came from.",
    })
  )
) {}

/**
 * **Example** (List what the installed packages ship)
 *
 * ```ts import.meta.vitest name="List what the installed packages ship"
 * import { EffectInstalledModules } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as SemVer from "effect/SemVer"
 *
 * const installed = EffectInstalledModules.make({ effectVersion: SemVer.make({ major: 4, minor: 1, patch: 7 }), modules: [] })
 * installed.modules.length // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectInstalledModules extends S.Opaque<EffectInstalledModules, { readonly brand: unique symbol }>()(
  S.Struct({
    effectVersion: S.SemVer,
    modules: S.Array(EffectInstalledModule),
  }).pipe(
    $I.annoteSchema("EffectInstalledModules", {
      description:
        "Every public leaf module of the installed effect package and one entry per installed @effect/* catalog package, sorted by specifier, before any need is assigned.",
    })
  )
) {}

/**
 * **Example** (Hold empty module tables)
 *
 * ```ts import.meta.vitest name="Hold empty module tables"
 * import { EffectModuleTables } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const tables = EffectModuleTables.make({ needs: { "effect/Schedule": ["time"] }, exclusions: {}, overlay: {} })
 * tables.needs["effect/Schedule"] // => ["time"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectModuleTables extends S.Opaque<EffectModuleTables, { readonly brand: unique symbol }>()(
  S.Struct({
    needs: S.Record(S.String, S.NonEmptyArray(EffectNeed)),
    exclusions: S.Record(S.String, S.NonEmptyString),
    overlay: S.Record(S.String, S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("EffectModuleTables", {
      description:
        "The curated tables the module index joins with what is installed: the needs of each listed module, the excluded modules with their reasons, and the @beep/* overlay of a listed module.",
    })
  )
) {}
