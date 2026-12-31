import { LiteralKit } from "@beep/schema/LiteralKit"
import { StoredDeadlineIdentity } from "@beep/shared-domain/identity/StoredIdentity"

/**
 * Outlook categories the docket intake overlay owns. It adds and removes only
 * these names.
 *
 * **Details**
 *
 * - `Docket - unverified`: a tentative dated entry awaiting the attorney.
 * - `Docket - needs review`: a docket item with no usable date, or one the
 *   two agents disagree on.
 * - `Docket - reminder`: a reminder ahead of an entry.
 * - `Docket - digest`: the daily digest entry.
 * - `Docket - verified`: reserved for the attorney to mark a confirmed entry.
 * - `Docket - entered`: applied to a message once its entry exists.
 *
 * **Example** (List the category names)
 *
 * ```ts
 * import { DocketCategory } from "@beep/intake-domain";
 *
 * console.log(DocketCategory.literals.length); // 6
 * ```
 *
 * @category value-objects
 */
export const DocketCategory = LiteralKit([
  "Docket - unverified",
  "Docket - needs review",
  "Docket - reminder",
  "Docket - digest",
  "Docket - verified",
  "Docket - entered"
]).annotate({
  description: "Outlook category names owned by the docket intake overlay.",
  ...StoredDeadlineIdentity.DocketCategory
})

/**
 * **Example** (Type a category)
 *
 * ```ts
 * import type { DocketCategory } from "@beep/intake-domain";
 *
 * const category: DocketCategory = "Docket - unverified";
 * console.log(category);
 * ```
 *
 * @category value-objects
 */
export type DocketCategory = typeof DocketCategory.Type
