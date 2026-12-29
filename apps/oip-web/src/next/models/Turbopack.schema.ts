/**
 * Schemas for Next.js Turbopack configuration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $OipWebId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $OipWebId.create("next/models/Turbopack.schema");

type JSONValue = string | number | boolean | Array<JSONValue> | { [key: string]: JSONValue };
/**
 * **Example** (Make JSON value schema)
 *
 * ```ts
 * import { JSONValue } from "@/next/models/Turbopack.schema"
 * const value = JSONValue.make({ enabled: true })
 * console.log(value)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const JSONValue: S.Codec<JSONValue, JSONValue> = S.suspend(() =>
  S.Union([S.String, S.Finite, S.Boolean, JSONValue.pipe(S.Array, S.mutable), S.Record(S.String, JSONValue)])
).pipe(
  $I.annoteSchema("JSONValue", {
    description: "JSON-compatible value accepted by Turbopack loader options.",
  })
);

const TurbopackLoaderOptions = S.Record(S.String, JSONValue).pipe(
  $I.annoteSchema("TurbopackLoaderOptions", {
    description: "Record of Turbopack loader options.",
  })
);

type TurbopackLoaderOptions = typeof TurbopackLoaderOptions.Type;

class TurbopackLoaderItemConfig extends S.Opaque<TurbopackLoaderItemConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    loader: S.String,
    options: S.optionalKey(TurbopackLoaderOptions),
  }).pipe(
    $I.annoteSchema("TurbopackLoaderItemConfig", {
      description: "Object-form loader entry accepted by a Turbopack rule.",
    })
  )
) {}

const TurbopackLoaderItem = S.Union([S.String, TurbopackLoaderItemConfig]).pipe(
  $I.annoteSchema("TurbopackLoaderItem", {
    description: "Loader entry accepted by a Turbopack rule.",
  })
);

type TurbopackLoaderItem = typeof TurbopackLoaderItem.Type;

const TurbopackLoaderBuiltinCondition = LiteralKit([
  "browser",
  "foreign",
  "development",
  "production",
  "node",
  "edge-light",
]).pipe(
  $I.annoteSchema("TurbopackLoaderBuiltinCondition", {
    description: "Built-in Turbopack rule condition.",
  })
);

type TurbopackLoaderBuiltinCondition = typeof TurbopackLoaderBuiltinCondition.Type;

type TurbopackRuleCondition =
  | { readonly all: Array<TurbopackRuleCondition> }
  | { readonly any: Array<TurbopackRuleCondition> }
  | { readonly not: TurbopackRuleCondition }
  | TurbopackLoaderBuiltinCondition
  | {
      readonly path?: string | RegExp;
      readonly content?: RegExp;
      readonly query?: string | RegExp;
      readonly contentType?: string | RegExp;
    };

class TurbopackRuleAllCondition extends S.Opaque<TurbopackRuleAllCondition, { readonly brand: unique symbol }>()(
  S.Struct({
    all: S.suspend(() => TurbopackRuleCondition).pipe(S.Array, S.mutable),
  }).pipe(
    $I.annoteSchema("TurbopackRuleAllCondition", {
      description: "Turbopack rule condition requiring all nested conditions to match.",
    })
  )
) {}

class TurbopackRuleAnyCondition extends S.Opaque<TurbopackRuleAnyCondition, { readonly brand: unique symbol }>()(
  S.Struct({
    any: S.suspend(() => TurbopackRuleCondition).pipe(S.Array, S.mutable),
  }).pipe(
    $I.annoteSchema("TurbopackRuleAnyCondition", {
      description: "Turbopack rule condition requiring any nested condition to match.",
    })
  )
) {}

class TurbopackRuleNotCondition extends S.Opaque<TurbopackRuleNotCondition, { readonly brand: unique symbol }>()(
  S.Struct({
    not: S.suspend(() => TurbopackRuleCondition),
  }).pipe(
    $I.annoteSchema("TurbopackRuleNotCondition", {
      description: "Turbopack rule condition negating a nested condition.",
    })
  )
) {}

class TurbopackRuleMatcherCondition extends S.Opaque<
  TurbopackRuleMatcherCondition,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    path: S.optionalKey(S.Union([S.String, S.RegExp])),
    content: S.optionalKey(S.RegExp),
    query: S.optionalKey(S.Union([S.String, S.RegExp])),
    contentType: S.optionalKey(S.Union([S.String, S.RegExp])),
  }).pipe(
    $I.annoteSchema("TurbopackRuleMatcherCondition", {
      description: "Turbopack rule condition matching file path, content, query, or content type.",
    })
  )
) {}

/**
 * **Example** (Make recursive rule condition)
 *
 * ```ts
 * import { TurbopackRuleCondition } from "@/next/models/Turbopack.schema"
 * const condition = TurbopackRuleCondition.make({ all: ["browser"] })
 * console.log(condition)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const TurbopackRuleCondition: S.Codec<TurbopackRuleCondition, TurbopackRuleCondition> = S.suspend(() =>
  S.Union([
    TurbopackRuleAllCondition,
    TurbopackRuleAnyCondition,
    TurbopackRuleNotCondition,
    TurbopackLoaderBuiltinCondition,
    TurbopackRuleMatcherCondition,
  ])
).pipe(
  $I.annoteSchema("TurbopackRuleCondition", {
    description: "Recursive condition object used by Turbopack rules.",
  })
);

const TurbopackModuleType = LiteralKit([
  "asset",
  "ecmascript",
  "typescript",
  "css",
  "css-module",
  "wasm",
  "raw",
  "node",
  "bytes",
  "text",
]).pipe(
  $I.annoteSchema("TurbopackModuleType", {
    description: "Module type used by Turbopack for matched files.",
    documentation: "https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack#module-types",
  })
);

type TurbopackModuleType = typeof TurbopackModuleType.Type;

class TurbopackRuleConfigItem extends S.Opaque<TurbopackRuleConfigItem, { readonly brand: unique symbol }>()(
  S.Struct({
    loaders: S.optionalKey(
      TurbopackLoaderItem.pipe(S.Array, S.mutable, S.annotateKey({ description: "Loaders to apply." }))
    ),
    as: S.optionalKey(S.String.annotateKey({ description: "Rename the file extension for loader output." })),
    condition: S.optionalKey(
      TurbopackRuleCondition.annotateKey({ description: "Condition for when this rule applies." })
    ),
    type: S.optionalKey(
      TurbopackModuleType.annotateKey({ description: "Module type to use for matched files without a custom loader." })
    ),
  }).pipe(
    $I.annoteSchema("TurbopackRuleConfigItem", {
      description: "Object-form Turbopack rule configuration.",
    })
  )
) {}

const TurbopackRuleConfigCollection = S.Union([
  TurbopackRuleConfigItem,
  S.Union([TurbopackLoaderItem, TurbopackRuleConfigItem]).pipe(S.Array, S.mutable),
]).pipe(
  $I.annoteSchema("TurbopackRuleConfigCollection", {
    description: "Turbopack rule configuration collection.",
  })
);

type TurbopackRuleConfigCollection = typeof TurbopackRuleConfigCollection.Type;

class TurbopackIgnoredIssue extends S.Opaque<TurbopackIgnoredIssue, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.Union([S.String, S.RegExp]),
    title: S.optionalKey(S.Union([S.String, S.RegExp])),
    description: S.optionalKey(S.Union([S.String, S.RegExp])),
  }).pipe(
    $I.annoteSchema("TurbopackIgnoredIssue", {
      description: "Issue filter rule ignored by Turbopack.",
    })
  )
) {}

/**
 * **Example** (Make options with root)
 *
 * ```ts
 * import { TurbopackOptions } from "@/next/models/Turbopack.schema"
 * const options = TurbopackOptions.make({ root: process.cwd() })
 * console.log(options)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class TurbopackOptions extends S.Opaque<TurbopackOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    resolveAlias: S.optionalKey(
      S.Record(
        S.String,
        S.Union([
          S.String,
          S.String.pipe(S.Array, S.mutable),
          S.Record(S.String, S.Union([S.String, S.String.pipe(S.Array, S.mutable)])),
        ])
      ).annotateKey({
        description: "Mapping of aliased imports to modules loaded in their place.",
        documentation: "https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack#resolving-aliases",
      })
    ),
    resolveExtensions: S.optionalKey(
      S.String.pipe(
        S.Array,
        S.mutable,
        S.annotateKey({
          description: "Extensions to resolve when importing files.",
          documentation:
            "https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack#resolving-custom-extensions",
        })
      )
    ),
    rules: S.optionalKey(
      S.Record(S.String, TurbopackRuleConfigCollection).annotateKey({
        description: "Webpack loaders to apply when running with Turbopack.",
        documentation:
          "https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack#configuring-webpack-loaders",
      })
    ),
    root: S.optionalKey(S.String.annotateKey({ description: "Repo root available for Turbopack resolution." })),
    debugIds: S.optionalKey(
      S.Boolean.annotateKey({ description: "Enables generation of debug IDs in JavaScript bundles and source maps." })
    ),
    ignoreIssue: S.optionalKey(
      TurbopackIgnoredIssue.pipe(
        S.Array,
        S.mutable,
        S.annotateKey({ description: "Issue filter rules ignored by Turbopack." })
      )
    ),
  }).pipe(
    $I.annoteSchema("TurbopackOptions", {
      description: "Options for Turbopack in next.config.js.",
    })
  )
) {}
