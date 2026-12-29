/**
 * Runtime configuration models for the USPTO Open Data Portal driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Bool from "effect/Boolean"
import * as Effect from "effect/Effect"
import { identity } from "effect/Function"
import * as S from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import * as Str from "effect/String"

import { $UsptoId } from "@beep/identity"
import { URLStr } from "@beep/schema"

const $I = $UsptoId.create("Uspto.config")

/**
 * Default USPTO Open Data Portal API base URL.
 *
 * **Example** (Log default API URL)
 *
 * ```ts
 * import { USPTO_API_URL } from "@beep/uspto"
 *
 * console.log(USPTO_API_URL)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const USPTO_API_URL = "https://api.uspto.gov"

const stripTrailingSlash = Str.replace(/\/+$/, "")
const NormalizedUsptoApiUrl = S.String.check(
  S.makeFilter(
    (value) => Bool.and(URLStr.is(value), Bool.not(Str.endsWith("/")(value))),
    $I.annote("NormalizedUsptoApiUrlCheck", {
      title: "Normalized USPTO API URL",
      description: "A valid USPTO API base URL without trailing slashes.",
      message: "USPTO API URL must not end with a slash",
      arbitraryConstraint: { patterns: [{ source: "^https://[a-z]{1,12}\\.example(?:/[a-z0-9]{1,12})?$", flags: "" }] }
    })
  )
)

const UsptoApiUrl = S.String.pipe(
  S.decodeTo(
    NormalizedUsptoApiUrl,
    SchemaTransformation.transform({
      decode: stripTrailingSlash,
      encode: identity
    })
  ),
  S.withConstructorDefault(Effect.succeed(USPTO_API_URL)),
  S.withDecodingDefaultTypeKey(Effect.succeed(USPTO_API_URL))
)

/**
 * Runtime configuration accepted by {@link Uspto.makeLayer}.
 *
 * **Example** (Create config with redacted key)
 *
 * ```ts
 * import * as Redacted from "effect/Redacted";
 * import { UsptoConfigInput } from "@beep/uspto"
 *
 * const config = UsptoConfigInput.make({ apiKey: Redacted.make("test-key") })
 * console.log(config)
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export class UsptoConfigInput extends S.Opaque<UsptoConfigInput, { readonly brand: unique symbol }>()(
  S.Struct({
    apiKey: S.optionalKey(S.String.pipe(S.RedactedFromValue)).annotateKey({
      description: "USPTO API key used for authenticated Open Data Portal requests."
    }),
    apiUrl: UsptoApiUrl.annotateKey({
      description: "USPTO Open Data Portal API base URL with trailing slash normalization."
    })
  }).pipe(
    $I.annoteSchema("UsptoConfigInput", {
      description: "Typed configuration for the USPTO Open Data Portal driver: API key and base URL."
    })
  )
) {}
