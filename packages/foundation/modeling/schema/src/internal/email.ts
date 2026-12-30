/**
 * Internal email normalization and validation schema implementation.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"

import { $SchemaId } from "./SchemaId.ts"

const $I = $SchemaId.create("Email")

const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/

const NormalizedString = S.NonEmptyString.pipe(
  S.decode(SchemaTransformation.trim()),
  S.decode(SchemaTransformation.toLowerCase())
)

const emailChecks = S.makeFilterGroup([
  S.isNonEmpty({ message: "Email cannot be empty" }),
  S.isTrimmed({ message: "Email must be trimmed" }),
  S.isLowercased({ message: "Email must be lowercase" }),
  S.isMaxLength(254, { message: "Email must not exceed 254 characters" }),
  S.isPattern(emailRegex, { message: "Invalid email format" })
])

const EmailBranded = NormalizedString.check(emailChecks).pipe(S.brand("Email"))

/**
 * Internal normalized, branded, non-redacted email string schema.
 *
 * **Example** (Decode and normalize email)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { EmailString } from "@beep/schema/Email"
 *
 * const email = S.decodeUnknownSync(EmailString)("Admin@Example.COM")
 * console.log(email) // "admin@example.com"
 * ```
 *
 * **Example** (Check an email address)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { EmailString } from "@beep/schema/Email"
 *
 * console.log(S.is(EmailString)("admin@example.com")) // true
 * ```
 *
 * @category constructors
 */
export const EmailString = EmailBranded.pipe(
  $I.annoteSchema("EmailString", {
    description: "RFC 5322 compliant normalized email address string."
  })
)
