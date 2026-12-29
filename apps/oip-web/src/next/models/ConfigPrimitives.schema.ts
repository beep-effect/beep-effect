/**
 * Shared schemas for named Next.js configuration declarations.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $OipWebId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $OipWebId.create("next/models/ConfigPrimitives.schema");

const StringArray = S.String.pipe(S.Array, S.mutable);
const RegExpArray = S.RegExp.pipe(S.Array, S.mutable);

class DomainLocale extends S.Opaque<DomainLocale, { readonly brand: unique symbol }>()(
  S.Struct({
    defaultLocale: S.NonEmptyString.annotateKey({
      description: "Default locale served for the configured domain.",
    }),
    domain: S.NonEmptyString.annotateKey({
      description: "Domain name used for locale routing.",
    }),
    http: S.optionalKey(S.Literal(true).annotateKey({ description: "Whether the domain uses HTTP." })),
    locales: S.optionalKey(StringArray.annotateKey({ description: "Locales served for this domain." })),
  }).pipe(
    $I.annoteSchema("DomainLocale", {
      description: "Locale-specific domain routing entry for Next.js internationalization.",
    })
  )
) {}

/**
 * **Example** (Make i18n configuration)
 *
 * ```ts
 * import { I18NConfig } from "@/next/models/ConfigPrimitives.schema"
 * const i18n = I18NConfig.make({
 *   defaultLocale: "en",
 *   locales: ["en", "es"]
 * })
 * console.log(i18n)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class I18NConfig extends S.Opaque<I18NConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    defaultLocale: S.NonEmptyString.annotateKey({
      description: "Default locale for the application.",
      documentation: "https://nextjs.org/docs/advanced-features/i18n-routing",
    }),
    domains: S.optionalKey(
      DomainLocale.pipe(S.Array, S.mutable, S.annotateKey({ description: "Domain locale routing entries." }))
    ),
    localeDetection: S.optionalKey(
      S.Literal(false).annotateKey({ description: "Disables automatic locale detection." })
    ),
    locales: StringArray.annotateKey({
      description: "Locales supported by the application.",
      documentation: "https://nextjs.org/docs/advanced-features/i18n-routing",
    }),
  }).pipe(
    $I.annoteSchema("I18NConfig", {
      description: "Internationalization configuration for a Next.js app.",
      documentation: "https://nextjs.org/docs/advanced-features/i18n-routing",
    })
  )
) {}

/**
 * **Example** (Make TypeScript config path)
 *
 * ```ts
 * import { TypeScriptConfig } from "@/next/models/ConfigPrimitives.schema"
 * const config = TypeScriptConfig.make({ tsconfigPath: "tsconfig.next.json" })
 * console.log(config)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class TypeScriptConfig extends S.Opaque<TypeScriptConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    ignoreBuildErrors: S.optionalKey(
      S.Boolean.annotateKey({ description: "Do not run TypeScript during production builds." })
    ),
    tsconfigPath: S.optionalKey(
      S.NonEmptyString.annotateKey({
        description: "Relative path to a custom tsconfig file.",
        documentation: "https://nextjs.org/docs/app/api-reference/config/typescript",
      })
    ),
  }).pipe(
    $I.annoteSchema("TypeScriptConfig", {
      description: "Next.js TypeScript configuration block.",
    })
  )
) {}

class FetchLoggingConfig extends S.Opaque<FetchLoggingConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    fullUrl: S.optionalKey(S.Boolean.annotateKey({ description: "Log full fetch request URLs." })),
    hmrRefreshes: S.optionalKey(
      S.Boolean.annotateKey({
        description: "If true, fetch requests restored from the HMR cache are logged during an HMR refresh request.",
      })
    ),
  }).pipe(
    $I.annoteSchema("FetchLoggingConfig", {
      description: "Fetch logging configuration.",
    })
  )
) {}

class IncomingRequestLoggingConfig extends S.Opaque<IncomingRequestLoggingConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    ignore: S.optionalKey(
      RegExpArray.annotateKey({
        description: "Regular expressions matching incoming requests that should not be logged.",
      })
    ),
  }).pipe(
    $I.annoteSchema("IncomingRequestLoggingConfig", {
      description: "Incoming request logging ignore rules.",
    })
  )
) {}

/**
 * **Example** (Make fetch logging config)
 *
 * ```ts
 * import { LoggingConfig } from "@/next/models/ConfigPrimitives.schema"
 * const logging = LoggingConfig.make({ fetches: { fullUrl: true } })
 * console.log(logging)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class LoggingConfig extends S.Opaque<LoggingConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    fetches: S.optionalKey(FetchLoggingConfig.annotateKey({ description: "Fetch logging configuration." })),
    incomingRequests: S.optionalKey(
      S.Union([S.Boolean, IncomingRequestLoggingConfig]).annotateKey({
        description: "Incoming request logging configuration.",
      })
    ),
    serverFunctions: S.optionalKey(
      S.Boolean.annotateKey({ description: "If false, Server Function invocation logging is disabled." })
    ),
    browserToTerminal: S.optionalKey(
      S.Union([S.Boolean, LiteralKit(["error", "warn"])]).annotateKey({
        description: "Forward browser console logs to the terminal.",
      })
    ),
  }).pipe(
    $I.annoteSchema("LoggingConfig", {
      description: "Logging configuration for Next.js.",
    })
  )
) {}

const LightningCssFeature = LiteralKit([
  "nesting",
  "not-selector-list",
  "dir-selector",
  "lang-selector-list",
  "is-selector",
  "text-decoration-thickness-percent",
  "media-interval-syntax",
  "media-range-syntax",
  "custom-media-queries",
  "clamp-function",
  "color-function",
  "oklab-colors",
  "lab-colors",
  "p3-colors",
  "hex-alpha-colors",
  "space-separated-color-notation",
  "font-family-system-ui",
  "double-position-gradients",
  "vendor-prefixes",
  "logical-properties",
  "light-dark",
  "selectors",
  "media-queries",
  "colors",
]).pipe(
  $I.annoteSchema("LightningCssFeature", {
    description: "Lightning CSS feature name accepted by Next.js.",
  })
);

type LightningCssFeature = typeof LightningCssFeature.Type;

/**
 * **Example** (Make features include nesting)
 *
 * ```ts
 * import { LightningCssFeatures } from "@/next/models/ConfigPrimitives.schema"
 * const features = LightningCssFeatures.make({ include: ["nesting"] })
 * console.log(features)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class LightningCssFeatures extends S.Opaque<LightningCssFeatures, { readonly brand: unique symbol }>()(
  S.Struct({
    include: S.optionalKey(
      LightningCssFeature.pipe(
        S.Array,
        S.mutable,
        S.annotateKey({ description: "Lightning CSS features to always include." })
      )
    ),
    exclude: S.optionalKey(
      LightningCssFeature.pipe(
        S.Array,
        S.mutable,
        S.annotateKey({ description: "Lightning CSS features to always exclude." })
      )
    ),
  }).pipe(
    $I.annoteSchema("LightningCssFeatures", {
      description: "Lightning CSS include/exclude feature configuration.",
    })
  )
) {}
