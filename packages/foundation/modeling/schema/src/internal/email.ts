/**
 * Internal email normalization and validation schema implementation.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { $SchemaId } from "./SchemaId.ts";

const $I = $SchemaId.create("Email");

// --- Regex ---

/**
 * Regular expression used by the internal email schema.
 *
 * **Example** (Test email regex)
 *
 * ```ts
 * import { emailRegex } from "@beep/schema/internal/email"
 *
 * const matchesEmail = emailRegex.test("admin@example.com")
 *
 * console.log(matchesEmail)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
const emailRegex: RegExp =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/;

// --- Normalization base ---

const NormalizedString = S.NonEmptyString.pipe(
  S.decode(SchemaTransformation.trim()),
  S.decode(SchemaTransformation.toLowerCase())
);

// --- Filter group ---

const emailChecks = S.makeFilterGroup([
  S.isNonEmpty({ message: "Email cannot be empty" }),
  S.isTrimmed({ message: "Email must be trimmed" }),
  S.isLowercased({ message: "Email must be lowercase" }),
  S.isMaxLength(254, { message: "Email must not exceed 254 characters" }),
  S.isPattern(emailRegex, { message: "Invalid email format" }),
]);

// --- Branded Email ---

const EmailBranded = NormalizedString.check(emailChecks).pipe(S.brand("Email"));

// --- Public non-redacted schema: branded + annotated ---

/**
 * Internal normalized, branded, non-redacted email string schema.
 *
 * **Example** (Decode and normalize email)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { EmailString } from "@beep/schema/internal/email"
 *
 * const email = S.decodeUnknownSync(EmailString)("Admin@Example.COM")
 * console.log(email) // "admin@example.com"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const EmailString = EmailBranded.pipe(
  $I.annoteSchema("EmailString", {
    description: "RFC 5322 compliant normalized email address string.",
  })
);
