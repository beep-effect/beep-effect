/**
 * Public email address schema exports.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { EmailString as InternalEmailString } from "./internal/email.ts";

/**
 * RFC 5322 compliant email address string schema.
 *
 * **Details**
 *
 * Accepts a string, trims whitespace, lowercases, validates against RFC 5322,
 * and keeps the decoded value as a branded string. Use this when the email
 * address must remain displayable or serializable as plain text.
 *
 * **Example** (Normalize email address strings)
 *
 * ```ts import.meta.vitest name="Normalize email address strings"
 * import * as S from "effect/Schema"
 * import { EmailString } from "@beep/schema/Email"
 *
 * const email = S.decodeUnknownSync(EmailString)("Admin@Example.COM")
 * email // => "admin@example.com"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const EmailString = InternalEmailString;

/**
 * Branded email address string type extracted from {@link EmailString}.
 *
 * **Example** (Type branded email strings)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import type { EmailString } from "@beep/schema/Email"
 * import { EmailString as EmailStringSchema } from "@beep/schema/Email"
 *
 * const email: EmailString = S.decodeUnknownSync(EmailStringSchema)("admin@example.com")
 * console.log(email)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type EmailString = typeof EmailString.Type;
