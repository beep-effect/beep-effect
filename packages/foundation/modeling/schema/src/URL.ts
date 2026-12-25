/**
 * A module housing URL related schemas
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { O } from "@beep/utils";
import * as Brand from "effect/Brand";
import * as S from "effect/Schema";
import { $SchemaId } from "./internal/SchemaId.ts";
import * as SchemaUtils from "./SchemaUtils/index.ts";

const decodeURLFromStringOption = S.decodeOption(S.URLFromString);
// URL is deferred to an operator ruling (SPEC goal-time row 2026-09-29); the inner brand keeps
// URLStr's decoded type identical to the retired String concept's until then.
const NonEmptyTrimmedStr = S.Trim.check(S.isNonEmpty({ message: "String must not be empty" })).pipe(
  S.brand("NonEmptyTrimmedStr")
);
type NonEmptyTrimmedStr = typeof NonEmptyTrimmedStr.Type;
const isNonEmptyTrimmedStr = S.is(NonEmptyTrimmedStr);

const $I = $SchemaId.create("URL");

const isURLStr = (u: unknown): u is URLStr => isNonEmptyTrimmedStr(u) && O.isSome(decodeURLFromStringOption(u));

const filterURLStr = S.makeFilter(isURLStr, {
  message: "URL must be a valid URL encoded string",
  arbitraryConstraint: { patterns: [{ source: "^https?://[a-z]{1,12}\\.example(?:/[a-z0-9]{0,12})?$", flags: "" }] },
});

const urlStr = Brand.check<URLStr>(filterURLStr);

/**
 * A branded schema for URL-encoded strings validated against `new URL()`.
 *
 * **Example** (Decode URL-encoded string)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { URLStr } from "@beep/schema/URL"
 *
 * const url = S.decodeUnknownSync(URLStr)("https://example.com")
 * console.log(url)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const URLStr = NonEmptyTrimmedStr.pipe(
  S.check(filterURLStr),
  S.brand("URLStr"),
  SchemaUtils.withStatics(() => ({
    filter: filterURLStr,
    is: isURLStr,
    make: urlStr,
  })),
  $I.annoteSchema("URLStr", {
    description: "A URL encoded as a string",
  })
);

/**
 * Type for {@link URLStr}.
 *
 * **Example** (Type annotated URL string)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { URLStr } from "@beep/schema/URL"
 *
 * const endpoint: URLStr = S.decodeUnknownSync(URLStr)("https://api.example.com")
 * console.log(endpoint)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type URLStr = Brand.Branded<NonEmptyTrimmedStr, "URLStr">;
