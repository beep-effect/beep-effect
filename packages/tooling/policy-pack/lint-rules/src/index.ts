/**
 * \@beep/lint-rules
 *
 * Repo-local Biome GritQL lint rules for Effect-aligned quality enforcement.
 * This module is the canonical registry of the GritQL rules shipped by the package:
 * each rule's slug, `.grit` file, advisory/mandatory severity, the CLI check it
 * supersedes (if any), and a one-line summary. Tooling (presets, the biome.jsonc
 * drift check, and the parity harness) reads the registry instead of hardcoding paths.
 *
 * @packageDocumentation
 * @since 0.1.0
 */

import * as NodeURL from "node:url";
import { $LintRulesId } from "@beep/identity/packages";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const $I = $LintRulesId;

/**
 * Slugs of the GritQL rules shipped by this package (one `.grit` file each).
 *
 * **Example** (List shipped rule names)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict"
 * import { RULE_NAMES } from "@beep/lint-rules"
 *
 * deepStrictEqual(RULE_NAMES, [
 *   "no-file-url-pathname",
 *   "no-native-error",
 *   "no-bigint-literals",
 *   "no-empty-named-blocks",
 *   "prefer-array-flat-map",
 *   "prefer-identity-annote-pipe",
 *   "no-hand-built-identity-annotation",
 *   "prefer-exact-optional-key",
 *   "no-hand-rolled-canonical-json",
 *   "no-citation-optional-invocation",
 *   "no-hand-rolled-git-gh-spawn",
 *   "no-unrecorded-spawner-double",
 *   "prefer-schema-make-option",
 *   "no-annotation-after-decoding-default",
 *   "no-replaced-archive-xml-imports"
 * ])
 * ```
 *
 * @category configuration
 * @since 0.1.0
 */
export const RULE_NAMES = [
  "no-file-url-pathname",
  "no-native-error",
  "no-bigint-literals",
  "no-empty-named-blocks",
  "prefer-array-flat-map",
  "prefer-identity-annote-pipe",
  "no-hand-built-identity-annotation",
  "prefer-exact-optional-key",
  "no-hand-rolled-canonical-json",
  "no-citation-optional-invocation",
  "no-hand-rolled-git-gh-spawn",
  "no-unrecorded-spawner-double",
  "prefer-schema-make-option",
  "no-annotation-after-decoding-default",
  "no-replaced-archive-xml-imports",
] as const;

/**
 * Schema-backed literal domain for rule slugs shipped by this package.
 *
 * **Example** (Decode valid rule name)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { RuleNameSchema } from "@beep/lint-rules"
 * import * as S from "effect/Schema"
 *
 * const decodeRuleName = S.decodeUnknownSync(RuleNameSchema)
 *
 * strictEqual(decodeRuleName("prefer-array-flat-map"), "prefer-array-flat-map")
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const RuleNameSchema = S.Literals(RULE_NAMES);

/**
 * The slug of a single GritQL rule shipped by this package.
 *
 * **Example** (Assign RuleName type)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import type { RuleName } from "@beep/lint-rules"
 *
 * const name: RuleName = "prefer-array-flat-map"
 *
 * strictEqual(name, "prefer-array-flat-map")
 * ```
 *
 * @category type-level
 * @since 0.1.0
 */
export type RuleName = typeof RuleNameSchema.Type;

/**
 * Schema-backed literal domain for rule diagnostic severities.
 *
 * **Example** (Decode severity value)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { RuleSeveritySchema } from "@beep/lint-rules"
 * import * as S from "effect/Schema"
 *
 * const decodeSeverity = S.decodeUnknownSync(RuleSeveritySchema)
 *
 * strictEqual(decodeSeverity("warn"), "warn")
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const RuleSeveritySchema = S.Literals(["warn", "error"]);

/**
 * Diagnostic severity used to gate a rule. `warn` is advisory (Biome exits 0);
 * `error` is mandatory (Biome exits 1). The advisory-to-mandatory transition flips
 * this value in the rule's `.grit` file.
 *
 * **Example** (Assign severity type)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import type { RuleSeverity } from "@beep/lint-rules"
 *
 * const severity: RuleSeverity = "warn"
 *
 * strictEqual(severity, "warn")
 * ```
 *
 * @category type-level
 * @since 0.1.0
 */
export type RuleSeverity = typeof RuleSeveritySchema.Type;

class RuleMetadataSchema extends S.Opaque<RuleMetadataSchema, { readonly brand: unique symbol }>()(
  S.Struct({
    name: RuleNameSchema,
    severity: RuleSeveritySchema,
    replaces: S.OptionFromNullOr(S.String),
    summary: S.String,
    scope: S.OptionFromNullOr(S.String),
  }).pipe($I.annoteSchema("RuleMetadataSchema"))
) {}

type RuleMetadata = RuleMetadataSchema;

/**
 * **Example** (Encode rule registry)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { RULES, RuleRegistrySchema } from "@beep/lint-rules"
 * import * as S from "effect/Schema"
 *
 * const encoded = S.encodeSync(RuleRegistrySchema)(RuleRegistrySchema.make(RULES))
 *
 * strictEqual(encoded["no-bigint-literals"].replaces, null)
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export class RuleRegistrySchema extends S.Opaque<RuleRegistrySchema, { readonly brand: unique symbol }>()(
  S.Struct({
    "no-file-url-pathname": RuleMetadataSchema,
    "no-native-error": RuleMetadataSchema,
    "no-bigint-literals": RuleMetadataSchema,
    "no-empty-named-blocks": RuleMetadataSchema,
    "prefer-array-flat-map": RuleMetadataSchema,
    "prefer-identity-annote-pipe": RuleMetadataSchema,
    "no-hand-built-identity-annotation": RuleMetadataSchema,
    "prefer-exact-optional-key": RuleMetadataSchema,
    "no-hand-rolled-canonical-json": RuleMetadataSchema,
    "no-citation-optional-invocation": RuleMetadataSchema,
    "no-hand-rolled-git-gh-spawn": RuleMetadataSchema,
    "no-unrecorded-spawner-double": RuleMetadataSchema,
    "prefer-schema-make-option": RuleMetadataSchema,
    "no-annotation-after-decoding-default": RuleMetadataSchema,
    "no-replaced-archive-xml-imports": RuleMetadataSchema,
  }).pipe(
    $I.annoteSchema("RuleRegistrySchema", {
      description: "Schema for the finite rule registry keyed by rule slug.",
    })
  )
) {}

/**
 * Canonical registry of GritQL rule metadata, keyed by rule slug.
 *
 * **Example** (Read rule severities)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { RULES } from "@beep/lint-rules"
 *
 * strictEqual(RULES["no-bigint-literals"].severity, "warn")
 * strictEqual(RULES["prefer-array-flat-map"].severity, "error")
 * ```
 *
 * @category configuration
 * @since 0.1.0
 */
export const RULES: { readonly [K in RuleName]: RuleMetadata } = RuleRegistrySchema.make({
  "no-citation-optional-invocation": RuleMetadataSchema.make({
    name: "no-citation-optional-invocation",
    severity: "error",
    replaces: O.none(),
    summary:
      "Require explicit citation authority; reject optional serviceOption/getOption/getOrUndefined and captured-context get/getUnsafe/getOrElse lookups of CitationTextBudget, CitationOperationAdmission and CitationInvocation. Not caught (syntactic rule): local aliases and aliased named imports, raw context map access, a picked or omitted Context passed along, and any Scope.Scope capture.",
    scope: O.some("packages/law-practice/server/src/internal/Citation/**"),
  }),
  "no-file-url-pathname": RuleMetadataSchema.make({
    name: "no-file-url-pathname",
    severity: "error",
    replaces: O.none(),
    summary: "Use fileURLToPath instead of pathname when converting module-relative file URLs to paths.",
    scope: O.none(),
  }),
  "no-native-error": RuleMetadataSchema.make({
    name: "no-native-error",
    severity: "error",
    replaces: O.some("lint tooling-tagged-errors"),
    summary: "Disallow native Error construction in tooling source; use S.TaggedError from effect/Schema.",
    scope: O.some("packages/tooling/**/src/**"),
  }),
  "no-bigint-literals": RuleMetadataSchema.make({
    name: "no-bigint-literals",
    severity: "warn",
    replaces: O.none(),
    summary: "Disallow bigint literals (1n, 0xFFn, ...); use BigInt(value).",
    scope: O.some("**/src/**"),
  }),
  "no-empty-named-blocks": RuleMetadataSchema.make({
    name: "no-empty-named-blocks",
    severity: "error",
    replaces: O.none(),
    summary: 'Disallow empty named import blocks: `import {} from "..."`.',
    scope: O.none(),
  }),
  "prefer-array-flat-map": RuleMetadataSchema.make({
    name: "prefer-array-flat-map",
    severity: "error",
    replaces: O.none(),
    summary: "Prefer `.flatMap(f)` over `.map(f).flat()`.",
    scope: O.none(),
  }),
  "prefer-identity-annote-pipe": RuleMetadataSchema.make({
    name: "prefer-identity-annote-pipe",
    severity: "error",
    replaces: O.none(),
    summary:
      "Pipe identity annotations onto non-class schemas: `X.pipe($I.annoteSchema(...))` and `X.pipe($I.annoteKey(...))`, not `.annotate($I.annote(...))` or `.annotateKey($I.annote(...))`.",
    scope: O.none(),
  }),
  "no-hand-built-identity-annotation": RuleMetadataSchema.make({
    name: "no-hand-built-identity-annotation",
    severity: "error",
    replaces: O.none(),
    summary:
      "Disallow hand-built `{ identifier: $I`Name` }` annotation objects; use `$I.annote(...)` or `X.pipe($I.annoteSchema(...))`.",
    scope: O.none(),
  }),
  "prefer-exact-optional-key": RuleMetadataSchema.make({
    name: "prefer-exact-optional-key",
    severity: "error",
    replaces: O.none(),
    summary:
      "Schema fields use exact optional keys (EF-40): `S.optionalKey`, `S.withDecodingDefaultKey` and `S.OptionFromOptionalKey`, never `S.optional`, `S.withDecodingDefault` or `S.OptionFromOptional`.",
    scope: O.none(),
  }),
  "no-hand-rolled-canonical-json": RuleMetadataSchema.make({
    name: "no-hand-rolled-canonical-json",
    severity: "error",
    replaces: O.none(),
    summary:
      "Disallow hand-rolled JSON object text (braces around a join of members) outside `@beep/jsonc`; canonical bytes come from `JsoncFingerprint.canonicalizeResult`.",
    scope: O.some("**/src/** except packages/foundation/modeling/jsonc/**"),
  }),
  "no-hand-rolled-git-gh-spawn": RuleMetadataSchema.make({
    name: "no-hand-rolled-git-gh-spawn",
    severity: "error",
    replaces: O.none(),
    summary:
      "Disallow hand-rolled git and gh spawns in repo-cli and ai-metrics source; use `@beep/git`, `@beep/github` or `@beep/commands`, or keep the spawn with a recorded `KEEP (D-nn)` biome-ignore.",
    scope: O.some("packages/tooling/tool/cli/src/**, packages/tooling/library/ai-metrics/src/**"),
  }),
  "no-unrecorded-spawner-double": RuleMetadataSchema.make({
    name: "no-unrecorded-spawner-double",
    severity: "error",
    replaces: O.none(),
    summary:
      "Disallow hand-rolled `ChildProcessSpawner.make(...)` test doubles in repo-cli and ai-metrics tests; use `ScriptedSpawner`, or keep the double with a recorded `Own double` biome-ignore. Never-spawn `Effect.die` guards are exempt.",
    scope: O.some("packages/tooling/tool/cli/test/**, packages/tooling/library/ai-metrics/test/**"),
  }),
  "prefer-schema-make-option": RuleMetadataSchema.make({
    name: "prefer-schema-make-option",
    severity: "error",
    replaces: O.none(),
    summary:
      "Build an `Option` of a schema value with the schema's own `makeOption` (EF-35b), never `O.some(X.make(...))`; non-schema receivers rooted at an `effect/<Module>` import are allowed, others take a recorded biome-ignore.",
    scope: O.some("packages/**, apps/**"),
  }),
  "no-annotation-after-decoding-default": RuleMetadataSchema.make({
    name: "no-annotation-after-decoding-default",
    severity: "error",
    replaces: O.none(),
    summary:
      "Annotate a schema field before `withDecodingDefault*`, never after it: an `annotate`, `annotateKey` or `$I.annoteKey` applied after the default lands on its decoded-side transformation node, and `toJsonSchemaDocument` drops its description and title.",
    scope: O.none(),
  }),
  "no-replaced-archive-xml-imports": RuleMetadataSchema.make({
    name: "no-replaced-archive-xml-imports",
    severity: "error",
    replaces: O.none(),
    summary:
      "Disallow `fflate`, `saxes` and `fast-xml-validator` imports in production source; read and write Zip and XML with `effect/encoding/Zip` and `effect/encoding/Xml`, and keep those libraries as test fixture builders and oracles.",
    scope: O.some(
      "packages/**/src/**, apps/**/src/**, apps/**/server/** except tests and the two repo-cli files that keep fast-xml-validator"
    ),
  }),
});

/**
 * Absolute filesystem path to a rule's `.grit` file, resolved relative to this
 * module so it works from `src/` (dev) and `dist/` (published) alike.
 *
 * **Example** (Resolve rule grit path)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import { rulePath } from "@beep/lint-rules"
 *
 * const grit = rulePath("no-bigint-literals")
 *
 * ok(grit.endsWith("/rules/no-bigint-literals.grit"))
 * ```
 *
 * @param name - The rule slug whose `.grit` file path to resolve.
 * @returns The absolute filesystem path to `<name>.grit`.
 * @category configuration
 * @since 0.1.0
 */
export const rulePath = (name: RuleName): string =>
  NodeURL.fileURLToPath(new URL(`../rules/${name}.grit`, import.meta.url));

/**
 * Absolute filesystem path to the directory holding the `.grit` rule files.
 *
 * **Example** (Get rules directory path)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import { rulesDir } from "@beep/lint-rules"
 *
 * const dir = rulesDir()
 *
 * ok(dir.endsWith("/rules/"))
 * ```
 *
 * @returns The absolute filesystem path to the `rules/` directory.
 * @category configuration
 * @since 0.1.0
 */
export const rulesDir = (): string => NodeURL.fileURLToPath(new URL("../rules/", import.meta.url));
