/**
 * Redaction of secrets and home paths in text bound for logs, reports and
 * client-visible channels.
 *
 * **Example** (Redact a credential assignment)
 *
 * ```ts import.meta.vitest name="Redact a credential assignment"
 * import { sanitizeSensitiveText } from "@beep/observability/CauseRedaction"
 *
 * sanitizeSensitiveText("connect ECONNREFUSED token=sk-EXAMPLEKEY00") // => "connect ECONNREFUSED token=[REDACTED]"
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { CredentialPatternBank as Bank } from "@beep/schema";
import { A, Str } from "@beep/utils";
import { flow } from "effect/Function";

const { maskCredentialCategory, replaceCredentialCategory } = Bank;

/**
 * Placeholder substituted for any redacted secret-shaped token or home path.
 *
 * **Example** (Check redaction placeholder presence)
 *
 * ```ts import.meta.vitest name="Check redaction placeholder presence"
 * import { REDACTION_PLACEHOLDER, sanitizeSensitiveText } from "@beep/observability/CauseRedaction"
 *
 * const sanitized = sanitizeSensitiveText("Authorization: Bearer sk-EXAMPLEKEY00")
 * sanitized.includes(REDACTION_PLACEHOLDER) // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const REDACTION_PLACEHOLDER = "[REDACTED]" as const;

const bankRedactions: ReadonlyArray<(input: string) => string> = A.make(
  maskCredentialCategory("secret-assignment"),
  replaceCredentialCategory("auth-header", `$1$2${REDACTION_PLACEHOLDER}`),
  replaceCredentialCategory("bearer-token", `$1$2${REDACTION_PLACEHOLDER}`),
  replaceCredentialCategory("provider-key", REDACTION_PLACEHOLDER),
  replaceCredentialCategory("jwt", REDACTION_PLACEHOLDER),
  replaceCredentialCategory("home-path", `$1$3${REDACTION_PLACEHOLDER}`)
);

const applyRedactionSteps = (input: string): string => A.reduce(bankRedactions, input, (acc, step) => step(acc));

/**
 * Strip secret-shaped tokens and home-directory paths from a single string.
 *
 * **Details**
 *
 * Redacts secret/token assignments, `Authorization`/`Cookie` headers, bearer
 * and basic credentials, OpenAI-style keys, JWTs, and POSIX/Windows home paths,
 * collapses runs of horizontal whitespace, and trims the result. Length is not
 * bounded here.
 *
 * **Example** (Redact tokens and home paths)
 *
 * ```typescript
 * import { sanitizeSensitiveText } from "@beep/observability/CauseRedaction"
 *
 * console.log(sanitizeSensitiveText("Bearer sk-EXAMPLEKEY00"))
 * // "Bearer [REDACTED]"
 * console.log(sanitizeSensitiveText("at /home/ada/app/index.ts:10"))
 * // "at /home/[REDACTED]/app/index.ts:10"
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const sanitizeSensitiveText: (input: string) => string = flow(
  applyRedactionSteps,
  Str.replaceAll(/[ \t]+/g, " "),
  Str.trim
);
