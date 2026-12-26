/**
 * Shared schemas for Lint command inventory-backed checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit, SchemaUtils } from "@beep/schema";
import { ArrayKeyDefaultEmpty } from "@beep/schema/SchemaUtils/withKeyDefaults";
import { A } from "@beep/utils";
import * as Effect from "effect/Effect";
import { dual, flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";
import type { Ordering } from "effect/Ordering";
import type * as AST from "effect/SchemaAST";

const $I = $RepoCliId.create("commands/Lint/Lint.schemas");

/**
 * Committed schema-first inventory path.
 *
 * **Example** (Check inventory path length)
 *
 * ```ts
 * import { SchemaFirstInventoryPath } from "@beep/repo-cli/commands/Lint"
 *
 * console.log(SchemaFirstInventoryPath.length > 0) // true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const SchemaFirstInventoryPath = "standards/schema-first.inventory.jsonc";

/**
 * Committed schema-crispening policy path.
 *
 * **Example** (Check policy path length)
 *
 * ```ts
 * import { SchemaCrispeningPolicyPath } from "@beep/repo-cli/commands/Lint"
 *
 * console.log(SchemaCrispeningPolicyPath.length > 0) // true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const SchemaCrispeningPolicyPath = "standards/schema-crispening.policy.jsonc";
const INCLUDED_GLOBS = ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"] as const;
const SOURCE_FILE_GLOBS = [...INCLUDED_GLOBS, "!**/docs/**"] as const;

/**
 * Source glob scope used by schema-first lint.
 *
 * **Example** (Check schema-first source globs)
 *
 * ```ts
 * import { SchemaFirstIncludedGlobs } from "@beep/repo-cli/commands/Lint"
 *
 * console.log(SchemaFirstIncludedGlobs.includes("packages/**\/*.{ts,tsx}")) // true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const SchemaFirstIncludedGlobs: ReadonlyArray<string> = A.fromIterable(INCLUDED_GLOBS);

/**
 * Source glob scope plus scan exclusions used by schema-first ts-morph projects.
 *
 * **Example** (Check docs exclusion glob)
 *
 * ```ts
 * import { SchemaFirstSourceFileGlobs } from "@beep/repo-cli/commands/Lint"
 *
 * console.log(SchemaFirstSourceFileGlobs.includes("!**\/docs/**")) // true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const SchemaFirstSourceFileGlobs: ReadonlyArray<string> = A.fromIterable(SOURCE_FILE_GLOBS);

/**
 * **Example** (Import policy rule identifiers)
 *
 * ```ts
 * import { SchemaFirstPolicyRuleId } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * console.log(typeof SchemaFirstPolicyRuleId !== "undefined") // true
 * ```
 *
 * @internal
 * @category schema
 * @since 0.0.0
 */
export const SchemaFirstPolicyRuleId = LiteralKit([
  "schema-first-inventory",
  "literal-kit-const-assertion",
  "SFV4-defaults",
  "SFV4-static-api",
  "SFV4-precision-audit",
  "SFV4-arbitrary-tests",
  "SFV4-equivalence",
  "SFV4-numeric-domain",
  "SFV4-boundary-codec",
  "SFV4-fn-schema",
  "SFV4-normalization",
  "SFV4-null-return",
  "SFV4-getsomes-struct",
  "SFV4-default-wrapper",
  "SFV4-opaque-wrapper",
  "SFV4-codec-static",
]).pipe(
  $I.annoteSchema("SchemaFirstPolicyRuleId", {
    description: "Stable schema-first policy rule identifiers emitted for lint and Yeet issue routing.",
  })
);

/**
 * **Example** (Type inventory rule identifier)
 *
 * ```ts
 * import type { SchemaFirstPolicyRuleId } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * const ruleId: SchemaFirstPolicyRuleId = "schema-first-inventory"
 * console.log(ruleId) // "schema-first-inventory"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type SchemaFirstPolicyRuleId = typeof SchemaFirstPolicyRuleId.Type;

/**
 * **Details**
 *
 * These rules gate the Effect Schema parity backlog: every live occurrence is
 * keyed by its line-free occurrence anchor, the committed `backlog` rows of
 * `standards/schema-first.inventory.jsonc` are the membership floor, a new
 * occurrence fails the lint, and a removed one only asks for a tighter
 * baseline.
 *
 * **Example** (Guard a parity rule id)
 *
 * ```ts
 * import { SchemaFirstParityRuleId } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const isParityRule = S.is(SchemaFirstParityRuleId)
 * console.log(isParityRule("SFV4-default-wrapper")) // true
 * console.log(isParityRule("SFV4-defaults")) // false
 * ```
 *
 * @category schema
 * @since 0.0.0
 */
export const SchemaFirstParityRuleId = SchemaFirstPolicyRuleId.pick([
  "SFV4-default-wrapper",
  "SFV4-opaque-wrapper",
  "SFV4-codec-static",
]).pipe(
  $I.annoteSchema("SchemaFirstParityRuleId", {
    description: "Upstream-parity schema-first rules whose findings ratchet on occurrence membership.",
  })
);

/**
 * **Example** (Type an opaque-wrapper rule id)
 *
 * ```ts
 * import type { SchemaFirstParityRuleId } from "@beep/repo-cli/commands/Lint"
 *
 * const ruleId: SchemaFirstParityRuleId = "SFV4-opaque-wrapper"
 * console.log(ruleId) // "SFV4-opaque-wrapper"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type SchemaFirstParityRuleId = typeof SchemaFirstParityRuleId.Type;

/**
 * Content anchor that identifies one parity occurrence inside a file.
 *
 * **Details**
 *
 * The anchor is `<lexical path>::<export>@<hash>`, with `#<n>` appended only
 * to the second and later of byte-identical calls on one path. The lexical
 * path names the enclosing declarations and property keys (for example
 * `Widget.title`) for display; the export names the flagged wrapper; the hash
 * is the first 12 hex digits of the SHA-256 of the wrapper call's tokens
 * (widened to the call that receives it as an argument), ignoring whitespace,
 * comments, trailing commas and quote style. Line shifts and reformatting
 * leave every anchor unchanged, and adding or removing one occurrence never
 * re-keys another unless the two calls are byte-identical on the same path.
 *
 * **Example** (Validate an occurrence anchor)
 *
 * ```ts
 * import { SchemaFirstOccurrenceAnchor } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const isAnchor = S.is(SchemaFirstOccurrenceAnchor)
 * console.log(isAnchor("Widget.title::withNoneDefault@3f2a9c41b0de")) // true
 * console.log(isAnchor("Widget.title::withNoneDefault@3f2a9c41b0de#2")) // true
 * console.log(isAnchor("Widget.title::withNoneDefault#1")) // false
 * ```
 *
 * @category schema
 * @since 0.0.0
 */
export const SchemaFirstOccurrenceAnchor = S.String.check(
  S.isPattern(/^[^\n]+::[A-Za-z_$][\w$]*@[0-9a-f]{12}(?:#(?:[2-9]|[1-9]\d+))?$/u)
).pipe(
  $I.annoteSchema("SchemaFirstOccurrenceAnchor", {
    description:
      "Content anchor `<lexical path>::<export>@<hash>` (plus `#<n>` for byte-identical calls on one path) for one parity occurrence in a file.",
  })
);

/**
 * Line-free anchor that identifies one parity occurrence inside a file.
 *
 * **Example** (Type an occurrence anchor)
 *
 * ```ts
 * import type { SchemaFirstOccurrenceAnchor } from "@beep/repo-cli/commands/Lint"
 *
 * const anchor: SchemaFirstOccurrenceAnchor = "Widget.cause::Defect@9b1c02de77aa"
 * console.log(anchor) // "Widget.cause::Defect@9b1c02de77aa"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type SchemaFirstOccurrenceAnchor = typeof SchemaFirstOccurrenceAnchor.Type;

/**
 * **Details**
 *
 * Rows group occurrence anchors by file so the baseline stays compact; each
 * anchor is one tracked occurrence. The live scan writes these rows with
 * `--write`; the check compares memberships and never counts.
 *
 * **Example** (Make a backlog row)
 *
 * ```ts
 * import { SchemaFirstBacklogRow } from "@beep/repo-cli/commands/Lint"
 *
 * const row = SchemaFirstBacklogRow.make({
 *   ruleId: "SFV4-default-wrapper",
 *   file: "packages/example/src/Widget.ts",
 *   occurrences: ["Widget.title::withNoneDefault@3f2a9c41b0de"]
 * })
 * console.log(row.occurrences.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstBacklogRow extends S.Opaque<SchemaFirstBacklogRow, { readonly brand: unique symbol }>()(
  S.Struct({
    ruleId: SchemaFirstParityRuleId,
    file: S.String,
    occurrences: S.Array(SchemaFirstOccurrenceAnchor),
  }).pipe(
    $I.annoteSchema("SchemaFirstBacklogRow", {
      description: "Committed parity-backlog membership for one source file and rule, one anchor per occurrence.",
    })
  )
) {}

/**
 * **Example** (Import entry kind enum)
 *
 * ```ts
 * import { SchemaFirstEntryKind } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * console.log(typeof SchemaFirstEntryKind !== "undefined") // true
 * ```
 *
 * @internal
 * @category schema
 * @since 0.0.0
 */
export const SchemaFirstEntryKind = LiteralKit([
  "exported-interface",
  "exported-type-literal",
  "object-struct-schema",
  "plain-data-schema-class",
  "schema-policy-advisory",
  "unbranded-schema-class",
]).pipe(
  $I.annoteSchema("SchemaFirstEntryKind", {
    description: "Kinds of schema-first inventory findings.",
  })
);

/**
 * **Example** (Type exported interface kind)
 *
 * ```ts
 * import type { SchemaFirstEntryKind } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * const kind: SchemaFirstEntryKind = "exported-interface"
 * console.log(kind) // "exported-interface"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type SchemaFirstEntryKind = typeof SchemaFirstEntryKind.Type;

/**
 * **Example** (Import entry status enum)
 *
 * ```ts
 * import { SchemaFirstEntryStatus } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * console.log(typeof SchemaFirstEntryStatus !== "undefined") // true
 * ```
 *
 * @internal
 * @category schema
 * @since 0.0.0
 */
export const SchemaFirstEntryStatus = LiteralKit(["candidate", "exception", "advisory"]).pipe(
  $I.annoteSchema("SchemaFirstEntryStatus", {
    description: "Tracked status for a schema-first inventory finding.",
  })
);

/**
 * **Example** (Type advisory entry status)
 *
 * ```ts
 * import type { SchemaFirstEntryStatus } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * const status: SchemaFirstEntryStatus = "advisory"
 * console.log(status) // "advisory"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type SchemaFirstEntryStatus = typeof SchemaFirstEntryStatus.Type;

/**
 * **Example** (Validate inventory entry candidate)
 *
 * ```ts
 * import { SchemaFirstInventoryEntry } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const candidate = {
 *   file: "packages/example/src/Foo.ts",
 *   kind: "exported-interface",
 *   line: 12,
 *   owner: "@beep/example",
 *   reason: "exported schema carries annotations",
 *   status: "candidate",
 *   symbol: "Foo"
 * }
 * console.log(S.is(SchemaFirstInventoryEntry)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstInventoryEntry extends S.Opaque<SchemaFirstInventoryEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    file: S.String,
    symbol: S.String,
    kind: SchemaFirstEntryKind,
    status: SchemaFirstEntryStatus,
    ruleId: S.optionalKey(SchemaFirstPolicyRuleId),
    line: S.optionalKey(S.Finite),
    occurrence: S.optionalKey(SchemaFirstOccurrenceAnchor),
    owner: S.String,
    reason: S.String,
  }).pipe(
    $I.annoteSchema("SchemaFirstInventoryEntry", {
      description: "Single tracked schema-first finding for a source file symbol.",
    })
  )
) {}

/**
 * **Example** (Log companion namespace name)
 *
 * ```ts
 * console.log("SchemaFirstInventoryEntry")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export declare namespace SchemaFirstInventoryEntry {
  /**
   * Encoded representation of {@link SchemaFirstInventoryEntry}.
   *
   * **Example** (Log encoded type name)
   *
   * ```ts
   * console.log("Encoded")
   * ```
   *
   * @category models
   * @since 0.0.0
   */
  export type Encoded = typeof SchemaFirstInventoryEntry.Encoded;
}

/**
 * **Example** (Validate inventory document)
 *
 * ```ts
 * import { SchemaFirstInventoryDocument } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const candidate = { entries: [], generatedAt: "2026-07-08T00:00:00.000Z", version: 1 }
 * console.log(S.is(SchemaFirstInventoryDocument)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstInventoryDocument extends S.Opaque<
  SchemaFirstInventoryDocument,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    version: S.tag(1),
    generatedOn: S.String,
    scope: S.Array(S.String).pipe(
      S.withConstructorDefault(Effect.succeed(A.fromIterable(INCLUDED_GLOBS))),
      S.withDecodingDefaultKey(Effect.succeed(A.fromIterable(INCLUDED_GLOBS)))
    ),
    entries: ArrayKeyDefaultEmpty(SchemaFirstInventoryEntry),
    backlog: ArrayKeyDefaultEmpty(SchemaFirstBacklogRow),
  }).pipe(
    $I.annoteSchema("SchemaFirstInventoryDocument", {
      description: "Committed schema-first inventory baseline for repo-wide lint enforcement.",
    })
  )
) {}

/**
 * **Details**
 *
 * `write` refreshes the committed inventory; for the parity backlog it only
 * removes resolved occurrences and still fails on new ones.
 * `admitParityBacklog` (with `write`) also admits new parity occurrences into
 * the backlog; it exists for the initial capture, not for routine repair.
 * `files` limits the check to the named files; empty means the whole repository.
 *
 * **Example** (Validate lint options)
 *
 * ```ts
 * import { SchemaFirstLintOptions } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const candidate = { fix: false, write: false }
 * console.log(S.is(SchemaFirstLintOptions)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstLintOptions extends S.Opaque<SchemaFirstLintOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    write: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    admitParityBacklog: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    files: ArrayKeyDefaultEmpty(S.String),
  }).pipe(
    $I.annoteSchema("SchemaFirstLintOptions", {
      description: "CLI options for schema-first inventory verification.",
    })
  )
) {}

/**
 * **Details**
 *
 * `live` counts current occurrences and `baseline` counts committed backlog
 * anchors. `introduced` occurrences fail the check; `resolved` ones only ask
 * for `--write` to tighten the committed backlog.
 *
 * **Example** (Make a parity rule summary)
 *
 * ```ts
 * import { SchemaFirstParityRuleSummary } from "@beep/repo-cli/commands/Lint"
 *
 * const summary = SchemaFirstParityRuleSummary.make({
 *   ruleId: "SFV4-opaque-wrapper",
 *   live: 3,
 *   baseline: 4,
 *   introduced: 0,
 *   resolved: 1
 * })
 * console.log(summary.resolved) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstParityRuleSummary extends S.Opaque<
  SchemaFirstParityRuleSummary,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    ruleId: SchemaFirstParityRuleId,
    live: S.Finite,
    baseline: S.Finite,
    introduced: S.Finite,
    resolved: S.Finite,
  }).pipe(
    $I.annoteSchema("SchemaFirstParityRuleSummary", {
      description: "Occurrence-membership counts for one upstream-parity schema-first rule.",
    })
  )
) {}

/**
 * Classified parity-ratchet outcome shared by the scan and render stages.
 *
 * **Details**
 *
 * `introduced` holds the live entries whose occurrence anchors are missing
 * from the committed backlog; `resolved` holds committed rows whose anchors no
 * longer occur. The floor is membership, so only `introduced` fails the check.
 *
 * **Example** (Make an empty parity outcome)
 *
 * ```ts
 * import { SchemaFirstParityFindings } from "@beep/repo-cli/commands/Lint"
 *
 * const findings = SchemaFirstParityFindings.make({
 *   introduced: [],
 *   resolved: [],
 *   rules: [],
 *   liveCount: 0,
 *   baselineCount: 0
 * })
 * console.log(findings.introduced.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstParityFindings extends S.Opaque<SchemaFirstParityFindings, { readonly brand: unique symbol }>()(
  S.Struct({
    introduced: S.Array(SchemaFirstInventoryEntry),
    resolved: S.Array(SchemaFirstBacklogRow),
    rules: S.Array(SchemaFirstParityRuleSummary),
    liveCount: S.Finite,
    baselineCount: S.Finite,
  }).pipe(
    $I.annoteSchema("SchemaFirstParityFindings", {
      description: "Parity-ratchet outcome: introduced live occurrences, resolved backlog rows, and per-rule counts.",
    })
  )
) {}

/**
 * **Example** (Validate lint summary)
 *
 * ```ts
 * import { SchemaFirstLintSummary } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const candidate = { checked: 3, violations: [] }
 * console.log(S.is(SchemaFirstLintSummary)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstLintSummary extends S.Opaque<SchemaFirstLintSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    liveEntries: S.Finite,
    trackedEntries: S.Finite,
    missingEntries: S.Finite,
    staleEntries: S.Finite,
    enforcedCandidates: S.Finite,
    literalKitConstAssertions: S.Finite,
    boundaryCodecAdvisories: S.Finite,
    defaultsAdvisories: S.Finite,
    staticApiAdvisories: S.Finite,
    equivalenceAdvisories: S.Finite,
    precisionAuditAdvisories: S.Finite,
    arbitraryTestsAdvisories: S.Finite,
    numericDomainAdvisories: S.Finite,
    fnSchemaAdvisories: S.Finite,
    normalizationAdvisories: S.Finite,
    nullReturnAdvisories: S.Finite,
    getsomesStructAdvisories: S.Finite,
    parityRules: S.Array(SchemaFirstParityRuleSummary),
    crispeningPolicyExempt: S.Finite,
    wroteInventory: S.Boolean,
  }).pipe(
    $I.annoteSchema("SchemaFirstLintSummary", {
      description: "Summary of schema-first inventory verification results.",
    })
  )
) {}

/**
 * **Example** (Import crispening family enum)
 *
 * ```ts
 * import { SchemaCrispeningFamily } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * console.log(typeof SchemaCrispeningFamily !== "undefined") // true
 * ```
 *
 * @internal
 * @category schema
 * @since 0.0.0
 */
export const SchemaCrispeningFamily = LiteralKit(["foundation", "drivers", "tooling", "apps-slices"]).pipe(
  $I.annoteSchema("SchemaCrispeningFamily", {
    description: "Wave-family keys used to resolve the schema-crispening policy blocking flag by path prefix.",
  })
);

/**
 * **Example** (Type tooling family key)
 *
 * ```ts
 * import type { SchemaCrispeningFamily } from "@beep/repo-cli/commands/Lint/Lint.schemas"
 *
 * const family: SchemaCrispeningFamily = "tooling"
 * console.log(family) // "tooling"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type SchemaCrispeningFamily = typeof SchemaCrispeningFamily.Type;

/**
 * **Example** (Validate family policy)
 *
 * ```ts
 * import { SchemaCrispeningFamilyPolicy } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const candidate = { family: "tooling", rules: [] }
 * console.log(S.is(SchemaCrispeningFamilyPolicy)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaCrispeningFamilyPolicy extends S.Opaque<
  SchemaCrispeningFamilyPolicy,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    blocking: S.Boolean,
  }).pipe(
    $I.annoteSchema("SchemaCrispeningFamilyPolicy", {
      description: "Blocking flag for a schema-crispening wave family or per-owner override.",
    })
  )
) {}

/**
 * Schema-crispening policy ratchet document: novel lint cards and the
 * per-family / per-owner blocking flags that resolve whether a card's
 * findings currently fail the repo-wide schema-first lint.
 *
 * **Example** (Validate policy document)
 *
 * ```ts
 * import { SchemaCrispeningPolicyDocument } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const candidate = { families: [] }
 * console.log(S.is(SchemaCrispeningPolicyDocument)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaCrispeningPolicyDocument extends S.Opaque<
  SchemaCrispeningPolicyDocument,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    schemaVersion: S.tag("schema-crispening-policy/v1"),
    cards: ArrayKeyDefaultEmpty(S.String),
    families: S.Record(S.String, SchemaCrispeningFamilyPolicy).pipe(
      S.withConstructorDefault(Effect.succeed(R.empty<string, SchemaCrispeningFamilyPolicy>())),
      S.withDecodingDefaultKey(Effect.succeed(R.empty<string, SchemaCrispeningFamilyPolicy>()))
    ),
    ownerOverrides: S.Record(S.String, SchemaCrispeningFamilyPolicy).pipe(
      S.withConstructorDefault(Effect.succeed(R.empty<string, SchemaCrispeningFamilyPolicy>())),
      S.withDecodingDefaultKey(Effect.succeed(R.empty<string, SchemaCrispeningFamilyPolicy>()))
    ),
  }).pipe(
    $I.annoteSchema("SchemaCrispeningPolicyDocument", {
      description: "Schema-crispening policy ratchet: novel lint cards and per-family/per-owner blocking flags.",
    })
  )
) {}

/**
 * **Example** (Validate const assertion violation)
 *
 * ```ts
 * import { LiteralKitConstAssertionViolation } from "@beep/repo-cli/commands/Lint"
 * import * as S from "effect/Schema"
 *
 * const candidate = { file: "packages/example/src/Foo.ts", line: 12, name: "FooKind" }
 * console.log(S.is(LiteralKitConstAssertionViolation)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class LiteralKitConstAssertionViolation extends S.Opaque<
  LiteralKitConstAssertionViolation,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    file: S.String,
    line: S.Finite,
    argument: S.Finite,
  }).pipe(
    $I.annoteSchema("LiteralKitConstAssertionViolation", {
      description: "Direct LiteralKit call argument that redundantly asserts an inline array as const.",
    })
  )
) {}

/**
 * Encoder for persisted schema-first inventory documents.
 *
 * **Example** (Wrap encoder as Effect)
 *
 * ```ts
 * import { encodeSchemaFirstInventoryDocument } from "@beep/repo-cli/commands/Lint"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.succeed(encodeSchemaFirstInventoryDocument)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const encodeSchemaFirstInventoryDocument: {
  (
    input: unknown,
    options?: AST.ParseOptions
  ): Effect.Effect<typeof SchemaFirstInventoryDocument.Encoded, S.SchemaError>;
  (
    options?: AST.ParseOptions
  ): (input: unknown) => Effect.Effect<typeof SchemaFirstInventoryDocument.Encoded, S.SchemaError>;
} = dual(SchemaUtils.isCodecDataFirst, S.encodeUnknownEffect(SchemaFirstInventoryDocument));

const makeParityMembershipKey = (file: string, ruleId: string, occurrence: string): string =>
  `${file}::${ruleId}::${occurrence}`;

/**
 * Stable key used to reconcile live schema-first scan results with the baseline.
 *
 * **Details**
 *
 * An entry that carries an occurrence anchor (the upstream-parity rules) is
 * keyed by file, rule id and anchor only, so line shifts never change its
 * membership. Every other entry keeps the historical key, which includes the
 * symbol, kind and line.
 *
 * **Example** (Build reconciliation entry key)
 *
 * ```ts
 * import { makeSchemaFirstEntryKey, SchemaFirstInventoryEntry } from "@beep/repo-cli/commands/Lint"
 *
 * const result = makeSchemaFirstEntryKey(
 *   SchemaFirstInventoryEntry.make({
 *     file: "packages/example/src/Foo.ts",
 *     kind: "exported-interface",
 *     line: 12,
 *     owner: "@beep/example",
 *     reason: "exported schema carries annotations",
 *     status: "candidate",
 *     symbol: "Foo"
 *   })
 * )
 * console.log(result) // rendered command output
 * ```
 *
 * @param entry - The schema-first inventory entry to derive a reconciliation key for.
 * @returns The anchored membership key, or the historical file, symbol, kind, rule id, and line key.
 * @category utilities
 * @since 0.0.0
 */
export const makeSchemaFirstEntryKey = (entry: SchemaFirstInventoryEntry): string =>
  pipe(
    O.fromUndefinedOr(entry.occurrence),
    O.map((occurrence) => makeParityMembershipKey(entry.file, entry.ruleId ?? "", occurrence)),
    O.getOrElse(() => `${entry.file}::${entry.symbol}::${entry.kind}::${entry.ruleId ?? ""}::${entry.line ?? ""}`)
  );

/**
 * **Details**
 *
 * `--write` regeneration matches committed entries to live findings by this
 * identity, so an edit that only shifts lines keeps a committed `exception`
 * and its `reason`. Values compare structurally, so they key `HashMap` and
 * `HashSet` directly.
 *
 * **Example** (Compare identities across a line shift)
 *
 * ```ts
 * import { makeSchemaFirstEntryIdentity, SchemaFirstInventoryEntry } from "@beep/repo-cli/commands/Lint"
 * import * as Equal from "effect/Equal"
 *
 * const entry = (line: number) =>
 *   SchemaFirstInventoryEntry.make({
 *     file: "packages/example/src/Users.ts",
 *     kind: "schema-policy-advisory",
 *     line,
 *     owner: "@beep/example",
 *     reason: "kept",
 *     ruleId: "SFV4-null-return",
 *     status: "exception",
 *     symbol: "findUser"
 *   })
 * console.log(Equal.equals(makeSchemaFirstEntryIdentity(entry(1)), makeSchemaFirstEntryIdentity(entry(6)))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SchemaFirstEntryIdentity extends S.Opaque<SchemaFirstEntryIdentity, { readonly brand: unique symbol }>()(
  S.Struct(Struct.pick(SchemaFirstInventoryEntry.fields, ["file", "symbol", "kind", "ruleId"])).pipe(
    $I.annoteSchema("SchemaFirstEntryIdentity", {
      description: "Line-independent identity of a schema-first inventory entry: file, symbol, kind and rule id.",
    })
  )
) {}

/**
 * Project an inventory entry onto its line-independent {@link SchemaFirstEntryIdentity}.
 *
 * **Example** (Project an entry identity)
 *
 * ```ts
 * import { makeSchemaFirstEntryIdentity, SchemaFirstInventoryEntry } from "@beep/repo-cli/commands/Lint"
 *
 * const identity = makeSchemaFirstEntryIdentity(
 *   SchemaFirstInventoryEntry.make({
 *     file: "packages/example/src/Foo.ts",
 *     kind: "exported-interface",
 *     line: 12,
 *     owner: "@beep/example",
 *     reason: "exported schema carries annotations",
 *     status: "candidate",
 *     symbol: "Foo"
 *   })
 * )
 * console.log(identity.symbol) // "Foo"
 * ```
 *
 * @param entry - The schema-first inventory entry to project.
 * @returns The entry's file, symbol, kind and rule id.
 * @category utilities
 * @since 0.0.0
 */
export const makeSchemaFirstEntryIdentity = (entry: SchemaFirstInventoryEntry): SchemaFirstEntryIdentity =>
  SchemaFirstEntryIdentity.make(Struct.pick(entry, ["file", "symbol", "kind", "ruleId"]));

/**
 * Membership keys for every occurrence a committed backlog row tracks.
 *
 * **Details**
 *
 * The keys match {@link makeSchemaFirstEntryKey} for the live entry that
 * reported the same occurrence, so a backlog row and a live scan compare as
 * plain key sets.
 *
 * **Example** (Expand a backlog row into membership keys)
 *
 * ```ts
 * import { SchemaFirstBacklogRow, schemaFirstBacklogRowKeys } from "@beep/repo-cli/commands/Lint"
 *
 * const row = SchemaFirstBacklogRow.make({
 *   ruleId: "SFV4-opaque-wrapper",
 *   file: "packages/example/src/Widget.ts",
 *   occurrences: ["WidgetError.cause::Defect@9b1c02de77aa"]
 * })
 * console.log(schemaFirstBacklogRowKeys(row))
 * // ["packages/example/src/Widget.ts::SFV4-opaque-wrapper::WidgetError.cause::Defect@9b1c02de77aa"]
 * ```
 *
 * @param row - The committed backlog row to expand.
 * @returns One membership key per tracked occurrence, in row order.
 * @category utilities
 * @since 0.0.0
 */
export const schemaFirstBacklogRowKeys = (row: SchemaFirstBacklogRow): ReadonlyArray<string> =>
  A.map(row.occurrences, (occurrence) => makeParityMembershipKey(row.file, row.ruleId, occurrence));

/**
 * Sort order for schema-first inventory entries.
 *
 * **Example** (Compare identical inventory entries)
 *
 * ```ts
 * import { schemaFirstEntryOrder, SchemaFirstInventoryEntry } from "@beep/repo-cli/commands/Lint"
 *
 * const entry = SchemaFirstInventoryEntry.make({
 *   file: "packages/example/src/Foo.ts",
 *   kind: "exported-interface",
 *   line: 12,
 *   owner: "@beep/example",
 *   reason: "exported schema carries annotations",
 *   status: "candidate",
 *   symbol: "Foo"
 * })
 * console.log(schemaFirstEntryOrder(entry, entry)) // 0
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const schemaFirstEntryOrder: {
  (that: SchemaFirstInventoryEntry): (self: SchemaFirstInventoryEntry) => Ordering;
  (self: SchemaFirstInventoryEntry, that: SchemaFirstInventoryEntry): Ordering;
} = dual(2, Order.mapInput(Order.String, makeSchemaFirstEntryKey));

/**
 * Sort schema-first inventory entries in committed baseline order.
 *
 * **Example** (Sort empty entries array)
 *
 * ```ts
 * import { sortSchemaFirstEntries } from "@beep/repo-cli/commands/Lint"
 *
 * const result = sortSchemaFirstEntries([])
 * console.log(result) // rendered command output
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const sortSchemaFirstEntries: (
  entries: ReadonlyArray<SchemaFirstInventoryEntry>
) => ReadonlyArray<SchemaFirstInventoryEntry> = flow(A.sort(schemaFirstEntryOrder));

/**
 * Test whether an inventory entry is an active advisory for the supplied schema-first rule.
 *
 * **Example** (Create advisory rule predicate)
 *
 * ```ts
 * import { isActiveSchemaFirstRuleAdvisory } from "@beep/repo-cli/commands/Lint"
 *
 * const result = isActiveSchemaFirstRuleAdvisory("literal-kit-const-assertion")
 * console.log(result) // rendered command output
 * ```
 *
 * @param ruleId - The schema-first policy rule id to match advisories against.
 * @returns A predicate that reports whether an entry is an active advisory for that rule id.
 * @category predicates
 * @since 0.0.0
 */
export const isActiveSchemaFirstRuleAdvisory =
  (ruleId: SchemaFirstPolicyRuleId) =>
  (entry: SchemaFirstInventoryEntry): boolean =>
    entry.ruleId === ruleId && entry.status === "advisory";
