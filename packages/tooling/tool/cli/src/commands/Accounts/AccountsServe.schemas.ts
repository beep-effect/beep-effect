/**
 * Loopback HTTP quota source for T3 Code.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Accounts/AccountsServe.schemas");
const QuotaWindowKind = LiteralKit(["session", "weekly", "monthly", "other"]).pipe(
  $I.annoteSchema("QuotaWindowKind", { description: "Window periods understood by T3 Code." })
);
/**
 * **Example** (Use QuotaWindow)
 *
 * ```ts
 * import { QuotaWindow } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(QuotaWindow.ast._tag)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QuotaWindow extends S.Opaque<QuotaWindow, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.NonEmptyString.check(S.isTrimmed()),
    kind: QuotaWindowKind,
    label: S.NonEmptyString.check(S.isTrimmed()),
    usedPercent: S.Finite.check(S.isBetween({ minimum: 0, maximum: 100 })),
    resetsAt: S.OptionFromOptionalKey(S.DateTimeUtcFromString),
  }).pipe($I.annoteSchema("QuotaWindow", { description: "One T3 usage window with an optional reset instant." }))
) {}

/**
 * **Example** (Use QuotaAccount)
 *
 * ```ts
 * import { QuotaAccount } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(QuotaAccount.ast._tag)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QuotaAccount extends S.Opaque<QuotaAccount, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.NonEmptyString.check(S.isTrimmed()),
    label: S.NonEmptyString.check(S.isTrimmed()),
    asOf: S.DateTimeUtcFromString,
    ageMs: S.Int.check(S.isGreaterThanOrEqualTo(0)),
    windows: S.Array(QuotaWindow),
  }).pipe($I.annoteSchema("QuotaAccount", { description: "Anonymous provider ordinal and age of the actual reading." }))
) {}

/**
 * **Example** (Use HttpQuotaResponse)
 *
 * ```ts
 * import { HttpQuotaResponse } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(HttpQuotaResponse.ast._tag)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class HttpQuotaResponse extends S.Opaque<HttpQuotaResponse, { readonly brand: unique symbol }>()(
  S.Struct({
    version: S.tag(1),
    generatedAt: S.DateTimeUtcFromString,
    ageMs: S.Int,
    accounts: S.Array(QuotaAccount),
  }).pipe($I.annoteSchema("HttpQuotaResponse", { description: "T3 HTTP quotas with snapshot and reading timestamps." }))
) {}
